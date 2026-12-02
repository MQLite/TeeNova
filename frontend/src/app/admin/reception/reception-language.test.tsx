import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReceptionDesk } from './ReceptionDesk'
import { fetchSheet } from './sheets'

vi.mock('./InkPad', () => ({ InkPad: () => null }))
vi.mock('./SheetSignatures', () => ({
  SheetSignatures: ({onPendingChange}: {onPendingChange: (pending: boolean) => void}) =>
    <button onClick={() => onPendingChange(true)}>Mark signature pending</button>,
}))
vi.mock('./sheets', async importOriginal => ({
  ...await importOriginal<typeof import('./sheets')>(),
  fetchQueue: async () => ({ items: [], hasMore: false }),
  fetchSheet: vi.fn(),
}))

afterEach(() => localStorage.clear())

it('switches the desk in place, keeps entered text, and remembers the preference on the next visit', async () => {
  const desk = render(<ReceptionDesk />)
  const search = screen.getByRole('searchbox', {name: '搜索工单'})
  fireEvent.change(search, {target: {value: '张 Chen'}})
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  expect(screen.getByRole('searchbox', {name: 'Search work orders'})).toBe(search)
  expect(search).toHaveValue('张 Chen')
  expect(search.closest('[lang]')).toHaveAttribute('lang', 'en')
  expect(screen.getByRole('button', {name: 'English'})).toHaveAttribute('aria-pressed', 'true')
  desk.unmount()
  render(<ReceptionDesk />)
  expect(await screen.findByRole('searchbox', {name: 'Search work orders'})).toBeVisible()
  fireEvent.click(screen.getByRole('button', {name: '中文'}))
  expect(screen.getByRole('searchbox', {name: '搜索工单'})).toBeVisible()
})

it('preserves a pending signature across language changes and confirms when leaving its order', async () => {
  vi.mocked(fetchSheet).mockResolvedValue({id: 'sheet', stage: 'Preparing', version: 'v1', customer: '李 Lin',
    phone: '', pickupDate: null, instructions: '', creationTime: '2026-11-20'})
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<ReceptionDesk initialSheet="sheet"/>)
  fireEvent.click(await screen.findByText('Mark signature pending'))
  fireEvent.click(screen.getByRole('button', {name: 'English'}))
  expect(screen.getByRole('textbox', {name: 'Customer name'})).toHaveValue('李 Lin')
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', {name: 'Work orders'}))
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/signature/i))
  expect(screen.getByRole('heading', {name: 'Edit work order'})).toBeVisible()
  confirm.mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', {name: 'Work orders'}))
  expect(screen.getByRole('heading', {name: 'Work orders'})).toBeVisible()
})
