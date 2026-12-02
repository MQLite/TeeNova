import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { adminApiClient } from '@/lib/admin-client'
import { ApiError } from '@/lib/api-client'
import type { Stroke } from './InkPad'
import { ReceptionLanguageProvider, ReceptionLanguageSwitch } from './ReceptionLanguage'
import { SheetSignatures } from './SheetSignatures'

const blank = { strokes: [], version: null }
const dot = (x: number): Stroke => ({ points: [{ x, y: 20 }], erase: false })
const designPath = '/api/admin/reception-sheets/sheet/signatures/design'
const pickupPath = '/api/admin/reception-sheets/sheet/signatures/pickup'

function setup() {
  const get = vi.spyOn(adminApiClient, 'get').mockResolvedValue(blank)
  const put = vi.spyOn(adminApiClient, 'put').mockImplementation(async (_path, body) => ({
    strokes: (body as { strokes: Stroke[] }).strokes, version: 'ack',
  }))
  const pending = vi.fn()
  const { unmount } = render(<SheetSignatures sheetId="sheet" onPendingChange={pending} />)
  const toggle = screen.getByRole('button', { name: '签字确认（选填）' })
  return { get, put, pending, toggle, unmount }
}

async function pen(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }))
  const pad = await screen.findByRole('img', { name: label })
  await within(screen.getByRole('region', { name: label })).findByRole('button', { name: '撤销一笔' })
  pad.setPointerCapture = vi.fn()
  vi.spyOn(pad, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 220))
  function pointer(type: string, x: number, pointerType = 'pen', pointerId = 1) {
    fireEvent(pad, Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 20 }), { pointerId, pointerType }))
  }
  function tap(x: number, pointerType = 'pen') {
    pointer('pointerdown', x, pointerType)
    pointer('pointerup', x, pointerType)
  }
  return { pad, pointer, tap }
}

it('opens both optional agreements, restores existing ink, and saves each kind independently', async () => {
  const { get, put, toggle } = setup()
  get.mockImplementation(async path => path === designPath ? { strokes: [dot(10)], version: 'd1' } : blank)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(get).not.toHaveBeenCalled()
  fireEvent.click(toggle)
  expect(screen.queryByRole('img')).toBeNull()
  const design = await pen('设计确认签名')
  expect(screen.getByText('我确认所有设计已通过，不再更改，定金无法退款')).toBeVisible()
  expect(screen.queryByText('已确认全尺寸数量无误并领取')).toBeNull()
  expect(design.pad.querySelector('circle')).toHaveAttribute('cx', '10')
  design.tap(25, 'touch')
  fireEvent.click(toggle)
  fireEvent.click(toggle)
  expect(screen.queryByRole('img')).toBeNull()
  const pickup = await pen('领取确认签名')
  expect(screen.getByText('已确认全尺寸数量无误并领取')).toBeVisible()
  expect(screen.queryByText('我确认所有设计已通过，不再更改，定金无法退款')).toBeNull()
  pickup.tap(50, 'mouse')
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  expect(put).toHaveBeenCalledWith(designPath, { strokes: [dot(10), dot(25)], version: 'd1', requestId: expect.any(String) })
  expect(put).toHaveBeenCalledWith(pickupPath, { strokes: [dot(50)], version: null, requestId: expect.any(String) })
})

it('protects both active pads and queues complete newer ink behind the acknowledged version', async () => {
  const { put, pending, toggle } = setup()
  let finish!: (saved: { strokes: Stroke[]; version: string }) => void
  put.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  fireEvent.click(toggle)
  const design = await pen('设计确认签名')
  design.pointer('pointerdown', 10)
  expect(pending).toHaveBeenLastCalledWith(true)
  expect(screen.getByRole('button', { name: '领取确认签名' })).toBeDisabled()
  design.pointer('pointerup', 10)
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  design.tap(20)
  const pickup = await pen('领取确认签名')
  pickup.pointer('pointerdown', 30)
  await act(async () => finish({ strokes: [dot(10)], version: 'd1' }))
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  expect(put.mock.calls[0][1]).toMatchObject({ strokes: [dot(10)], version: null })
  expect(put.mock.calls[1][1]).toMatchObject({ strokes: [dot(10), dot(20)], version: 'd1' })
  expect(pending).toHaveBeenLastCalledWith(true)
  pickup.pointer('pointermove', 40, 'touch', 2)
  pickup.pointer('pointercancel', 30)
  await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false))
  expect(put).toHaveBeenLastCalledWith(pickupPath, expect.objectContaining({ strokes: [dot(30)], version: null }))
})

it('retries uncertain writes using the identical request and preserves queued strokes', async () => {
  const { put, toggle, pending } = setup()
  let fail!: (reason: Error) => void
  put.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject }))
  fireEvent.click(toggle)
  const design = await pen('设计确认签名')
  design.tap(10)
  design.tap(20)
  await act(async () => fail(new Error('connection lost')))
  expect(screen.getByRole('alert')).toHaveTextContent('保存失败')
  expect(pending).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
  await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false))
  expect(put).toHaveBeenCalledTimes(3)
  expect(put.mock.calls[1]).toEqual(put.mock.calls[0])
  expect(put.mock.calls[2][1]).toMatchObject({ strokes: [dot(10), dot(20)], version: 'ack' })
})

it('preserves local ink after a conflict until the operator explicitly loads the other signature', async () => {
  const { get, put, pending, toggle } = setup()
  put.mockRejectedValueOnce(new ApiError(409, 'conflict'))
  fireEvent.click(toggle)
  const design = await pen('设计确认签名')
  design.tap(10)
  expect(await screen.findByRole('alert')).toHaveTextContent('其他')
  expect(design.pad.querySelector('circle')).toHaveAttribute('cx', '10')
  expect(pending).toHaveBeenLastCalledWith(true)
  get.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('button', { name: /放弃本机笔迹/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('加载失败')
  expect(design.pad.querySelector('circle')).toHaveAttribute('cx', '10')
  expect(pending).toHaveBeenLastCalledWith(true)
  get.mockResolvedValueOnce({ strokes: [dot(90)], version: 'other' })
  fireEvent.click(screen.getByRole('button', { name: '重试加载' }))
  await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false))
  expect(design.pad.querySelector('circle')).toHaveAttribute('cx', '90')
  expect(put).toHaveBeenCalledTimes(1)
})

it('clears the pending guard when leaving a sheet and ignores its late acknowledgement', async () => {
  const { get, put, pending, toggle, unmount } = setup()
  let finish!: (saved: { strokes: Stroke[]; version: string }) => void
  put.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  fireEvent.click(toggle)
  const design = await pen('设计确认签名')
  design.tap(10)
  design.tap(20)
  expect(pending).toHaveBeenLastCalledWith(true)
  unmount()
  expect(pending).toHaveBeenLastCalledWith(false)
  await act(async () => finish({ strokes: [dot(10)], version: 'ack' }))
  expect(put).toHaveBeenCalledTimes(1)
  get.mockResolvedValueOnce({ strokes: [dot(10)], version: 'ack' })
  render(<SheetSignatures sheetId="sheet" onPendingChange={pending} />)
  fireEvent.click(screen.getByRole('button', { name: '签字确认（选填）' }))
  const reopened = await pen('设计确认签名')
  expect(reopened.pad.querySelectorAll('circle')).toHaveLength(1)
  reopened.tap(30)
  await waitFor(() => expect(pending).toHaveBeenLastCalledWith(false))
  expect(put).toHaveBeenLastCalledWith(designPath, expect.objectContaining({ strokes: [dot(10), dot(30)], version: 'ack' }))
})

it('keeps multi-point signatures in fixed coordinates across screen sizes and autosaves undo', async () => {
  const { put, toggle } = setup()
  fireEvent.click(toggle)
  const design = await pen('设计确认签名')
  vi.mocked(design.pad.getBoundingClientRect).mockReturnValue(new DOMRect(10, 10, 450, 110))
  design.pointer('pointerdown', 20, 'touch')
  design.pointer('pointermove', 25, 'touch')
  design.pointer('pointermove', 25, 'touch')
  design.pointer('pointerup', 500, 'touch')
  design.pointer('lostpointercapture', 500, 'touch')
  await screen.findByText('签名已保存')
  expect(put).toHaveBeenCalledTimes(1)
  expect(put).toHaveBeenCalledWith(designPath, expect.objectContaining({
    strokes: [{ erase: false, points: [{ x: 20, y: 20 }, { x: 30, y: 20 }, { x: 900, y: 20 }] }],
  }))
  fireEvent.click(screen.getByRole('button', { name: '撤销一笔' }))
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  expect(put).toHaveBeenLastCalledWith(designPath, expect.objectContaining({ strokes: [], version: 'ack' }))
})

it('switches the signing statement to English without interrupting the stroke', async () => {
  vi.spyOn(adminApiClient, 'get').mockResolvedValue(blank)
  const put = vi.spyOn(adminApiClient, 'put').mockResolvedValue({ strokes: [dot(10)], version: 'ack' })
  render(<ReceptionLanguageProvider><ReceptionLanguageSwitch /><SheetSignatures sheetId="sheet" /></ReceptionLanguageProvider>)
  fireEvent.click(screen.getByRole('button', { name: '签字确认（选填）' }))
  const pickup = await pen('领取确认签名')
  pickup.pointer('pointerdown', 10)
  fireEvent.click(screen.getByRole('button', { name: 'English' }))
  expect(screen.getByText(/I confirm that the quantities for all sizes are correct/)).toBeVisible()
  expect(screen.getByRole('img', { name: 'Pickup confirmation signature' })).toBe(pickup.pad)
  pickup.pointer('pointerup', 10)
  await screen.findByText('Signature saved')
  expect(put).toHaveBeenCalledWith(pickupPath, expect.objectContaining({ strokes: [dot(10)] }))
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
})
