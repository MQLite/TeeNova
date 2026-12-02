'use client'

import { memo, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import { adminApiClient } from '@/lib/admin-client'
import { ApiError } from '@/lib/api-client'
import type { Stroke } from './InkPad'
import { useReceptionLanguage } from './ReceptionLanguage'
import './sheet-signatures.css'

type Kind = 'design' | 'pickup'
type Point = Stroke['points'][number]
type Saved = { strokes: Stroke[]; version: string | null }
type Write = Saved & { requestId: string }
type Phase = 'loading' | 'loadFailed' | 'ready' | 'saving' | 'saveFailed' | 'conflict'
type State = Saved & { phase: Phase; write: Write | null }
const initialState: State = { phase: 'loading', strokes: [], version: null, write: null }
const width = 900
const height = 220
const maxStrokes = 1000
const maxPoints = 20000

function useSignature(path: string, enabled: boolean) {
  const [state, setState] = useState<State>(initialState)
  const { phase, write } = state
  useEffect(() => {
    if (!enabled || phase !== 'loading') return
    const controller = new AbortController()
    adminApiClient.get<Saved>(path, undefined, { signal: controller.signal }).then(saved => {
      if (!controller.signal.aborted) setState({ ...saved, phase: 'ready', write: null })
    }).catch(() => {
      if (!controller.signal.aborted) setState(s => ({ ...s, phase: 'loadFailed' }))
    })
    return () => controller.abort()
  }, [enabled, path, phase])

  useEffect(() => {
    if (phase !== 'saving' || !write) return
    let active = true
    adminApiClient.put<Saved>(path, write).then(saved => {
      if (!active) return
      const nextId = crypto.randomUUID()
      setState(s => {
        if (s.strokes === write.strokes) return { ...saved, phase: 'ready', write: null }
        // Later completed strokes are already on screen. Send that snapshot against the new version.
        return { ...s, version: saved.version, write: { strokes: s.strokes, version: saved.version, requestId: nextId } }
      })
    }).catch(error => {
      if (active) setState(s => ({ ...s, phase: error instanceof ApiError && error.status === 409 ? 'conflict' : 'saveFailed' }))
    })
    return () => { active = false }
  }, [path, phase, write])

  function change(strokes: Stroke[]) {
    const requestId = crypto.randomUUID()
    setState(s => s.write ? { ...s, strokes } : {
      ...s, strokes, phase: 'saving', write: { strokes, version: s.version, requestId },
    })
  }
  return { ...state, change, reload: () => setState(s => ({ ...s, phase: 'loading' })),
    retry: () => setState(s => ({ ...s, phase: 'saving' })) }
}

const InkStroke = memo(function InkStroke({ stroke }: { stroke: Stroke }) {
  const { points, erase } = stroke
  const ink = erase ? 'white' : 'currentColor'
  if (points.length === 1) return <circle cx={points[0].x} cy={points[0].y} r={erase ? 10 : 2} fill={ink} />
  return <polyline fill="none" stroke={ink} strokeWidth={erase ? 20 : 4} strokeLinecap="round" strokeLinejoin="round"
    points={points.map(p => `${p.x},${p.y}`).join(' ')} />
})

function position(event: PointerEvent<SVGSVGElement>): Point {
  const rect = event.currentTarget.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(width, Math.round((event.clientX - rect.left) * width / rect.width))),
    y: Math.max(0, Math.min(height, Math.round((event.clientY - rect.top) * height / rect.height))),
  }
}

type Signature = ReturnType<typeof useSignature>
function SignaturePad({ kind, title, signature, onDrawing }: {
  kind: Kind; title: string; signature: Signature; onDrawing: (drawing: boolean) => void
}) {
  const { t } = useReceptionLanguage()
  const { strokes, phase } = signature
  const [draft, setDraft] = useState<Stroke | null>(null)
  const pointer = useRef<{ id: number; stroke: Stroke } | null>(null)
  const count = useMemo(() => strokes.reduce((n, stroke) => n + stroke.points.length, 0), [strokes])
  const full = strokes.length >= maxStrokes || count + (draft?.points.length ?? 0) >= maxPoints
  const editable = phase === 'ready' || phase === 'saving' || phase === 'saveFailed'
  const agreement = kind === 'design'
    ? t('我确认所有设计已通过，不再更改，定金无法退款', 'I approve all designs, agree to no further changes, and understand that the deposit is non-refundable.')
    : t('已确认全尺寸数量无误并领取', 'I confirm that the quantities for all sizes are correct and that I have collected the order.')
  const descriptionId = useId()

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!editable || full || pointer.current || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const stroke = { points: [position(event)], erase: false }
    pointer.current = { id: event.pointerId, stroke }
    setDraft(stroke)
    onDrawing(true)
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const drawing = pointer.current
    if (!drawing || drawing.id !== event.pointerId || count + drawing.stroke.points.length >= maxPoints) return
    const p = position(event)
    const previous = drawing.stroke.points[drawing.stroke.points.length - 1]
    if (previous.x === p.x && previous.y === p.y) return
    drawing.stroke = { erase: false, points: [...drawing.stroke.points, p] }
    setDraft(drawing.stroke)
  }
  function end(event: PointerEvent<SVGSVGElement>) {
    const drawing = pointer.current
    if (!drawing || drawing.id !== event.pointerId) return
    if (event.type === 'pointerup') move(event)
    pointer.current = null
    setDraft(null)
    signature.change([...strokes, drawing.stroke])
    onDrawing(false)
  }

  return <section className="rc-signature-pad" aria-label={title}>
    <p id={descriptionId}>{agreement}</p>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={title}
      aria-describedby={descriptionId} data-editable={editable && !full}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      {strokes.map((stroke, index) => <InkStroke stroke={stroke} key={index} />)}
      {draft && <InkStroke stroke={draft} />}
    </svg>
    <div className="rc-signature-actions">
      {editable && <button type="button" disabled={!!draft || !strokes.length}
        onClick={() => signature.change(strokes.slice(0, -1))}>{t('撤销一笔', 'Undo stroke')}</button>}
      {phase === 'loadFailed' && <button type="button" onClick={signature.reload}>{t('重试加载', 'Retry loading')}</button>}
      {phase === 'saveFailed' && <button type="button" onClick={signature.retry}>{t('重试保存', 'Retry saving')}</button>}
      {phase === 'conflict' && <button type="button" disabled={!!draft} onClick={signature.reload}>
        {t('放弃本机笔迹并加载已保存签名', 'Discard local ink and load the saved signature')}</button>}
      {phase === 'loading' && <span role="status">{t('正在加载签名…', 'Loading signature…')}</span>}
      {phase === 'saving' && <span role="status">{t('正在保存…', 'Saving…')}</span>}
      {phase === 'ready' && strokes.length > 0 && <span role="status">{t('签名已保存', 'Signature saved')}</span>}
    </div>
    {phase === 'loadFailed' && <p role="alert">{t('签名加载失败，请重试。', 'Could not load the signature. Please retry.')}</p>}
    {phase === 'saveFailed' && <p role="alert">{t('签名保存失败，本机笔迹已保留。', 'Could not save the signature. Your ink is still on screen.')}</p>}
    {phase === 'conflict' && <p role="alert">{t('其他人已更改此签名，本机笔迹尚未保存。', 'Someone else changed this signature. Your local ink is unsaved.')}</p>}
    {full && <p role="status">{t('已达到签名容量上限，可撤销后继续。', 'Signature capacity reached. Undo a stroke to continue.')}</p>}
  </section>
}

export function SheetSignatures({ sheetId, onPendingChange }: { sheetId: string; onPendingChange?: (pending: boolean) => void }) {
  const { t } = useReceptionLanguage()
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<Kind | null>(null)
  const [opened, setOpened] = useState({ design: false, pickup: false })
  const path = `/api/admin/reception-sheets/${encodeURIComponent(sheetId)}/signatures/`
  const design = useSignature(path + 'design', opened.design)
  const pickup = useSignature(path + 'pickup', opened.pickup)
  const signatures = { design, pickup }
  const [drawing, setDrawing] = useState(false)
  const pending = drawing || !!design.write || !!pickup.write
  const notifyPending = useRef(onPendingChange)
  useEffect(() => {
    notifyPending.current = onPendingChange
    onPendingChange?.(pending)
  }, [onPendingChange, pending])
  useEffect(() => () => notifyPending.current?.(false), [])
  const labels = { design: t('设计确认签名', 'Design approval signature'), pickup: t('领取确认签名', 'Pickup confirmation signature') }
  const failed = (kind: Kind) => ['loadFailed', 'saveFailed', 'conflict'].includes(signatures[kind].phase)
  const panelId = useId()
  return <div className="rc-signatures">
    <button type="button" disabled={drawing} aria-expanded={expanded} aria-controls={panelId}
      onClick={() => {
        setSelected(null)
        setExpanded(value => !value)
      }}>{t('签字确认（选填）', 'Signature confirmations (optional)')}</button>
    {!expanded && (failed('design') || failed('pickup')) && <span role="alert">{t('请展开查看签名问题。', 'Open to review a signature issue.')}</span>}
    <div hidden={!expanded} id={panelId} className="rc-signatures-panel">
      <div className="rc-signature-kinds">
        {(['design', 'pickup'] as const).map(kind => <button type="button" key={kind} disabled={drawing}
          aria-pressed={selected === kind} onClick={() => {
            setOpened(current => ({ ...current, [kind]: true }))
            setSelected(kind)
          }}>{labels[kind]}{failed(kind) && kind !== selected && <small> ({t('需处理', 'needs attention')})</small>}</button>)}
      </div>
      {selected && <SignaturePad key={selected} kind={selected} title={labels[selected]}
        signature={signatures[selected]} onDrawing={setDrawing} />}
    </div>
  </div>
}
