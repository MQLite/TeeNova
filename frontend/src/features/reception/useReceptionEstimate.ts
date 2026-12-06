import { chineseText, type ReceptionTranslate } from './language'
import { useEffect, useState } from 'react'
import { formatPaymentAmount } from '@/lib/money'
import { defaultDoubleSidedPrintSize, garmentKind, hasSeparateBanner, loadEstimateCatalogue, quoteEstimate, type EstimateCatalogue } from './estimate'
import type { PrintLayout } from './worksheet'

type EstimateResult = {groups: PrintLayout['groups']; status: 'quoted' | 'failed'; text: string}

export function useReceptionEstimate(layout: PrintLayout | null | undefined, instructions: string, t = chineseText) {
  const groups = layout?.groups
  const linked = groups?.some(g => garmentKind(g) !== 'unlinked') ?? false
  const [attempt, setAttempt] = useState(0)
  const [catalogue, setCatalogue] = useState<EstimateCatalogue>()
  const [catalogueError, setCatalogueError] = useState(false)
  const [result, setResult] = useState<EstimateResult>()
  useEffect(() => {
    setCatalogue(undefined)
    setCatalogueError(false)
    if (!linked) return
    const request = new AbortController()
    loadEstimateCatalogue(request.signal).then(value => {
      if (!request.signal.aborted) setCatalogue(value)
    }).catch(() => { if (!request.signal.aborted) setCatalogueError(true) })
    return () => request.abort()
  }, [linked, attempt])
  useEffect(() => {
    setResult(undefined)
    if (!groups || !catalogue || !linked) return
    const request = new AbortController()
    const timer = window.setTimeout(async () => {
      let next: EstimateResult
      try {
        const amount = await quoteEstimate(groups, catalogue, request.signal, t)
        next = {groups, status: 'quoted', text: formatPaymentAmount(amount)}
      } catch (e) {
        next = {groups, status: 'failed', text: e instanceof Error ? e.message : t('暂时无法估价。', 'Estimate temporarily unavailable.')}
      }
      if (!request.signal.aborted) setResult(next)
    }, 350)
    return () => { clearTimeout(timer); request.abort() }
  }, [groups, catalogue, linked, t])
  const hasBanner = hasSeparateBanner(layout, instructions)
  const excluded = hasBanner || layout?.groups.some(g => garmentKind(g) === 'unlinked')
  const currentResult = result?.groups === groups ? result : undefined
  const linkedGroups = layout?.groups.filter(g => garmentKind(g) !== 'unlinked') ?? []
  const garmentOnlyGroups = linkedGroups.filter(g => g.prints?.length === 0)
  const defaults = new Set(linkedGroups.flatMap(g => g.prints?.filter(p => !p.size.trim())
    .map(p => defaultDoubleSidedPrintSize(g, p.area)) ?? []))
  function formatEstimate(label: ReceptionTranslate) {
    const text = !linked ? (excluded ? label('单独报价', 'Quote separately') : label('待录入服装', 'Awaiting garment details'))
      : catalogueError ? label('无法读取系统价目，请刷新估价。', 'Could not load the price list. Refresh the estimate.')
      : currentResult?.text ?? label('正在估价…', 'Estimating…')
    const garmentOnlyNote = garmentOnlyGroups.length === 0 ? '' : garmentOnlyGroups.length === linkedGroups.length
      ? label('仅计衣价，不含印花费', 'Garments only, printing excluded')
      : garmentOnlyGroups.map(g => label(`「${g.heading}」不含印花费`, `Printing excluded for “${g.heading}”`)).join(label('、', ', '))
    const notes = [garmentOnlyNote, defaults.has('A3') && label('成人双面未注明大小按 A3 估价', 'Adult double-sided prints default to A3'),
      defaults.has('A4') && label('童装双面未注明大小按 A4 估价', 'Kids’ double-sided prints default to A4'),
      linked && excluded && label('其余单独报价', 'Other items quoted separately')].filter(Boolean).join(label('，', ', '))
    return notes ? label(`${text}（${notes}）`, `${text} (${notes})`) : text
  }
  const printText = !linked ? formatEstimate(chineseText)
    : catalogueError || currentResult?.status === 'failed' ? '待核价'
    : currentResult ? formatEstimate(chineseText) : '待估价'
  return {catalogue, text: formatEstimate(t), printText,
    retry: linked ? () => setAttempt(n => n+1) : undefined}
}
