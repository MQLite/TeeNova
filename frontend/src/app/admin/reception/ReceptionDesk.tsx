'use client'
import { ReceptionFrame, ReceptionLanguageProvider, receptionMessage, useReceptionLanguage } from './ReceptionLanguage'
import { SheetSignatures } from './SheetSignatures'
import { PendingNotice } from './PendingNotice'
import { DeleteSheetButton } from './DeleteSheetButton'
import { GmailArtwork } from './GmailArtwork'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { appendRecognizedPayments, blankWorksheet, hasSheetContent, maxWorksheetPayments, missingSheetHeadings, todayInAuckland, type Worksheet } from '@/features/reception/worksheet'
import { ensureCaptureSource, recognizeCapture, type CaptureRequest } from '@/features/reception/recognize'
import { prepareReceptionPhoto } from '@/features/reception/photo'
import { firstRecognitionPrices, pastedPrices, restorePrices, reviewPrices, updatePrices } from '@/features/reception/pastedPrices'
import { ensureMaterialSources, recognizeMaterials, type MaterialItem, type RecognitionSourceNote } from '@/features/reception/materials'
import { sourceContentUrl } from '@/api/ai-order-imports'
import { useReceptionEstimate } from '@/features/reception/useReceptionEstimate'
import { receptionPricingInputs } from '@/features/reception/estimate'
import { InkPad, type Stroke } from './InkPad'
import { GarmentEditor } from './GarmentEditor'
import { ReceptionPdfs, ReceptionPreview } from './ReceptionPdfs'
import { MaterialNotes, MaterialPreview, MaterialSources, MaterialTabs, ReceptionMaterialsEditor, useMaterialTabs, type MaterialPreviewTarget } from './ReceptionMaterials'
import { useReceptionMaterials } from './useReceptionMaterials'
import { ReceptionQueue } from './ReceptionQueue'
import { WorksheetValue } from './RecognitionReview'
import { OriginalText, StoredOriginalText, TextEditor, useTextOriginal } from './TextOriginal'
import { advanceSheet, fetchSheet, generateSheetPdf, saveSheet, stages, type SavedSheet, type SheetPdf, type Stage } from './sheets'
import { displayAmount, displayPayment, SheetAmounts, UnitPricesInput } from './SheetAmounts'
import { ApiError } from '@/lib/api-client'
import { formatNzDate } from '@/lib/datetime'
import './reception.css'

type SaveRequest = { attempt: number; print: boolean; afterStroke: boolean }

export function ReceptionDesk({ initialSheet }: { initialSheet?: string } = {}) {
  return <ReceptionLanguageProvider><DeskContent initialSheet={initialSheet}/></ReceptionLanguageProvider>
}

const englishStages: Record<Stage, string> = {Preparing: 'In production', Ready: 'Ready for pickup', Collected: 'Collected'}

function DeskContent({initialSheet}: {initialSheet?: string}) {
  const {language, t} = useReceptionLanguage()
  const openedFromLink = useRef<string>()
  const openAttempt = useRef(0)
  const [openingId, setOpeningId] = useState<string>()
  const [queueMessage, setQueueMessage] = useState<{id: string; stage?: Stage}>()
  const [view, setView] = useState<'write' | 'review' | 'queue'>('queue')
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (view === 'review') reviewHeading.current?.focus()
  }, [view])
  const activeView = useRef(view)
  activeView.current = view
  const [sheet, setSheet] = useState<Worksheet>(blankWorksheet)
  const [received, setReceived] = useState(todayInAuckland)
  const [photo, setPhoto] = useState('')
  const [sourcePhotoUrl, setSourcePhotoUrl] = useState('')
  const [textMode, setTextMode] = useState(false)
  const textOriginal = useTextOriginal()
  const prices = useMemo(() => pastedPrices(textOriginal.text), [textOriginal.text])
  const defaultTitle = t('接待工作单', 'Reception worksheet')
  const { openSource: openTextSource } = textOriginal
  const materials = useReceptionMaterials(view === 'write')
  const { openSource: openMaterialSource } = materials
  const [materialPreview, setMaterialPreview] = useState<MaterialPreviewTarget>()
  const [materialNotes, setMaterialNotes] = useState<RecognitionSourceNote[]>([])
  const materialTabs = useMaterialTabs()
  const { reset: resetMaterialTabs } = materialTabs
  const [captureTools, setCaptureTools] = useState<HTMLDivElement | null>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const [hasInk, setHasInk] = useState(false)
  const [record, setRecord] = useState<SavedSheet>()
  const [initialStrokes, setInitialStrokes] = useState<Stroke[]>([])
  const strokes = useRef<Stroke[]>([])
  const [drawing, setDrawing] = useState(false)
  const saveRequest = useRef<SaveRequest>()
  const [conflict, setConflict] = useState(false)
  const [recovered, setRecovered] = useState<SavedSheet>()
  const [padKey, setPadKey] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState<string | { unreadablePhotos: string[] }>('')
  const [dirty, setDirty] = useState(false)
  const [signaturePending, setSignaturePending] = useState(false)
  const canLeaveSignature = useCallback(() => !signaturePending || window.confirm(t(
    '签名尚未保存完毕，仍要离开吗？', 'The signature has not finished saving. Leave this order?'
  )), [signaturePending, t])
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'failed'>('idle')
  const [pdfPending, setPdfPending] = useState(false)
  const [pdfError, setPdfError] = useState<string>()
  const [generatedPdfs, setGeneratedPdfs] = useState<SheetPdf[]>([])
  const [previewPdf, setPreviewPdf] = useState<SheetPdf>()
  const pdfAttempt = useRef<number>()
  const [recognitionFailed, setRecognitionFailed] = useState(false)
  const hasRecognized = useRef(false)
  const editRevision = useRef(0)
  const recognitionSaveRevision = useRef<number>()
  const canvas = useRef<HTMLCanvasElement>()
  const sheetId = useRef<string>()
  const job = useRef<CaptureRequest>()
  const legacyPhoto = useRef<CaptureRequest>()
  const controller = useRef<AbortController>()
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!dirty && !signaturePending) return
    function preventLoss(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventLoss)
    return () => window.removeEventListener('beforeunload', preventLoss)
  }, [dirty, signaturePending])

  const ready = useCallback((element: HTMLCanvasElement, ink: boolean) => {
    canvas.current = element
    setDrawing(false)
    setHasInk(ink)
    setPhoto(ink ? element.toDataURL('image/png') : '')
  }, [])

  function markDirty() {
    editRevision.current++
    setDirty(true)
  }

  function review() {
    if (canvas.current && hasInk) setPhoto(canvas.current.toDataURL('image/png'))
    else setPhoto('')
    setView('review')
  }
  function selectPhoto(input: HTMLInputElement, method: 'Camera' | 'Upload') {
    const files = Array.from(input.files ?? [])
    input.value = ''
    void appendPhotos(files, method)
  }
  async function appendPhotos(originals: File[], method: 'Camera' | 'Upload') {
    if (!originals.length || (busy && !controller.current)) return
    controller.current?.abort()
    controller.current = undefined
    const attempt = openAttempt.current
    setError('')
    setBusy('正在读取照片…')
    try {
      const files: File[] = []
      const unreadable: string[] = []
      for (const original of originals) {
        try { files.push(await prepareReceptionPhoto(original)) }
        catch { unreadable.push(original.name) }
        if (attempt !== openAttempt.current) return
      }
      materials.setActive(true)
      if (files.length) addMaterials(files, method)
      if (unreadable.length) setError({unreadablePhotos: unreadable})
    } finally { if (attempt === openAttempt.current) setBusy('') }
  }
  function changeCaptureMode(useText: boolean) {
    materials.setActive(false)
    setTextMode(useText)
    setError('')
    setRecognitionFailed(false)
  }
  function editText(value: string) {
    const next = pastedPrices(value)
    setSheet(current => updatePrices(current, next, defaultTitle, prices))
    textOriginal.edit(value)
    materials.invalidateOriginals()
    editMaterials()
  }
  function editMaterials() {
    if (controller.current) {
      controller.current.abort()
      controller.current = undefined
      setBusy('')
    }
    setMaterialNotes([])
    setError('')
    setRecognitionFailed(false)
    markDirty()
  }
  function addMaterials(files: File[], method: MaterialItem['method']) {
    if (materials.add(files, method)) editMaterials()
  }
  async function retryMaterialUpload() {
    if (busy || materials.validation || !materials.items.length) return
    const attempt = openAttempt.current
    const batch = materials.combined.current ?? materials.getJob()
    setError('')
    setRecognitionFailed(false)
    setBusy('正在重新上传材料…')
    try { await ensureMaterialSources(batch, undefined, materials.report(batch)) }
    catch (e) { if (openAttempt.current === attempt) setError(e instanceof Error ? e.message : '材料上传失败。') }
    finally { if (openAttempt.current === attempt) setBusy('') }
  }
  const originalCount = Number(hasInk) + Number(textOriginal.valid) + Number(!!sourcePhotoUrl)
  const hasMaterialInputs = !!materials.items.length || !!materials.description.trim()
  const useBatch = hasMaterialInputs || originalCount > 1
  const invalidTextEdit = textOriginal.edited && !textOriginal.valid &&
    (!!textOriginal.text || !!textOriginal.source || !!record?.sourceText)
  const canRecognize = (originalCount > 0 || materials.items.length > 0) && !drawing &&
    !invalidTextEdit && !textOriginal.oversized && !textOriginal.loading && !textOriginal.failed && !materials.validation &&
    !materials.items.some(item => item.saved?.expired)

  async function recognitionBatch(signal: AbortSignal) {
    if (materials.combined.current) return materials.combined.current
    const files: File[] = []
    if (hasInk) files.push(await snapshotInk(canvas.current))
    if (textOriginal.valid) files.push(new File([textOriginal.text], '客户需求原文.txt', { type: 'text/plain' }))
    if (sourcePhotoUrl) {
      const response = await fetch(sourcePhotoUrl, { signal, cache: 'no-store' })
      if (!response.ok) throw new Error('接待原稿照片读取失败，请重试或移除后重新添加。')
      const blob = await response.blob()
      const name = blob.type === 'image/png' ? '接待原稿.png' : '接待原稿.jpg'
      files.push(new File([blob], name, { type: blob.type }))
    }
    signal.throwIfAborted()
    return materials.withOriginals(files)
  }
  async function recognize(retry = false) {
    if (!canRecognize || busy || controller.current) return
    setError('')
    setRecognitionFailed(false)
    setBusy(useBatch ? '正在准备所选材料…' : textOriginal.valid ? '准备文字原稿…' : '准备手稿…')
    const token = new AbortController()
    controller.current = token
    try {
      const progress = (text: string) => { if (!token.signal.aborted) setBusy(text) }
      let result: Worksheet
      let notes: RecognitionSourceNote[] = []
      if (useBatch) {
        const batch = originalCount ? await recognitionBatch(token.signal) : materials.getJob()
        token.signal.throwIfAborted()
        const { sourceNotes, ...worksheet } = await recognizeMaterials(batch, token.signal, progress, materials.report(batch, token.signal))
        result = worksheet
        notes = sourceNotes ?? []
      } else {
        let capture = textOriginal.valid ? textOriginal.capture() : sourcePhotoUrl ? legacyPhoto.current : retry ? job.current : undefined
        if (!capture) {
          const file = await snapshotInk(canvas.current)
          token.signal.throwIfAborted()
          capture = job.current = { key: crypto.randomUUID(), file }
        }
        result = await recognizeCapture(capture, token.signal, progress)
      }
      if (token.signal.aborted) return
      setMaterialNotes(notes)
      const firstRecognition = !record && !hasRecognized.current
      hasRecognized.current = true
      setSheet(current => {
        const payments = appendRecognizedPayments(current.payments ?? [], result.payments ?? [])
        const amounts = firstRecognition
          ? firstRecognitionPrices(prices, payments, result.totalPrice ?? current.totalPrice)
          : prices
        return {
          ...updatePrices(result, reviewPrices(amounts, notes), defaultTitle),
          pickupDate: result.pickupDate || current.pickupDate,
          payments,
        }
      })
      markDirty()
      if (record) recognitionSaveRevision.current = editRevision.current
      review()
    } catch (e) {
      if (!token.signal.aborted) {
        setError(e instanceof Error ? e.message : '识别失败，可以手动填写。')
        setRecognitionFailed(true)
      }
    }
    finally {
      if (controller.current === token) controller.current = undefined
      if (!token.signal.aborted) setBusy('')
    }
  }
  function manual() {
    controller.current?.abort()
    controller.current = undefined
    setBusy('')
    setError('')
    setRecognitionFailed(false)
    review()
  }
  function requestSave(print = false) {
    if (busy || saveRequest.current || !canSave || (print ? pdfAttempt.current !== undefined : !dirty)) return
    recognitionSaveRevision.current = undefined
    const attempt = openAttempt.current
    if (print && record && !dirty && !drawing) {
      void generatePdf(record, attempt, editRevision.current)
      return
    }
    const request = { attempt, print, afterStroke: drawing }
    saveRequest.current = request
    setSaveState('saving')
    setError('')
    if (print) setPdfError(undefined)
    if (drawing) {
      setBusy('完成当前笔画后保存…')
      return
    }
    void save(request)
  }
  async function save(request: SaveRequest) {
    const revision = editRevision.current
    const handwriting = strokes.current
    const photoCapture = legacyPhoto.current
    const textCapture = textOriginal.edited && textOriginal.valid ? textOriginal.capture() : undefined
    const replaceMaterials = materials.edited
    const materialBatch = replaceMaterials && hasMaterialInputs ? materials.getJob() : undefined
    const frozenQuote = record?.printEstimate
    const keepFrozenQuote = frozenQuote && (estimate.printText === '待估价' || estimate.printText === '待核价') &&
      receptionPricingInputs(sheet.layout, sheet.instructions) === receptionPricingInputs(record.layout, record.instructions)
    const printEstimate = keepFrozenQuote ? frozenQuote : estimate.printText
    const id = sheetId.current ??= crypto.randomUUID()
    setBusy('正在保存…')
    try {
      const source = photoCapture ? await ensureCaptureSource(photoCapture) : undefined
      const sourceText = textCapture ? await ensureCaptureSource(textCapture) : textOriginal.source ?? undefined
      if (request.attempt !== openAttempt.current) return
      const linkedMaterials = materialBatch ? await ensureMaterialSources(materialBatch, undefined, materials.report(materialBatch)) : null
      if (request.attempt !== openAttempt.current) return
      const updated = await saveSheet(id, { ...sheet, printEstimate,
        ...(replaceMaterials && { materials: linkedMaterials, replaceMaterials: true }) }, handwriting, record?.version, source, sourceText)
      if (request.attempt !== openAttempt.current) return
      setRecord(updated)
      setConflict(false)
      setSaveState('idle')
      if (editRevision.current === revision) {
        if (replaceMaterials) materials.acknowledge(updated.materials)
        setDirty(false)
        if (request.print) void generatePdf(updated, request.attempt, revision)
      } else if (request.print) {
        setError('保存期间有新的修改，请再次点击打印以保存最新内容。')
      }
    } catch (e) {
      if (request.attempt !== openAttempt.current) return
      setError(e instanceof Error ? e.message : '保存失败，可以重试。')
      setConflict(e instanceof ApiError && e.status === 409)
      setSaveState('failed')
    } finally {
      if (saveRequest.current === request) saveRequest.current = undefined
      if (request.attempt === openAttempt.current) setBusy('')
    }
  }
  async function generatePdf(saved: SavedSheet, attempt: number, revision: number) {
    if (pdfAttempt.current !== undefined) return
    pdfAttempt.current = attempt
    setPdfPending(true)
    setPdfError(undefined)
    setPreviewPdf(undefined)
    try {
      const pdf = await generateSheetPdf(saved.id, saved.version)
      if (attempt !== openAttempt.current) return
      setGeneratedPdfs(current => [pdf, ...current.filter(file => file.id !== pdf.id)])
      if (!pdf.isCurrent) {
        if (editRevision.current === revision) {
          setConflict(true)
          setError('工单已在另一处更新。此 PDF 已存为旧版，请重新载入工单后打印当前版本。')
        }
        return
      }
      if (editRevision.current === revision && activeView.current === 'review') setPreviewPdf(pdf)
    } catch (e) {
      if (attempt === openAttempt.current) {
        if (e instanceof ApiError && e.status === 409) {
          setConflict(true)
          setError('工单已在另一处更新，请重新载入工单后打印当前版本。')
        } else {
          setPdfError(e instanceof Error ? e.message : '')
        }
      }
    } finally {
      if (pdfAttempt.current === attempt) {
        pdfAttempt.current = undefined
        setPdfPending(false)
      }
    }
  }
  function newSheet() {
    if (!canLeaveSignature()) return
    if (dirty &&
        !window.confirm(t('开始下一张将清空当前未保存的手稿和摘要，是否继续？', 'Starting another order will discard the unsaved notes and summary. Continue?'))) return
    setQueueMessage(undefined)
    resetSheet()
  }
  function resetSheet() {
    hasRecognized.current = false
    recognitionSaveRevision.current = undefined
    openAttempt.current++
    setOpeningId(undefined)
    controller.current?.abort()
    controller.current = undefined
    setRecognitionFailed(false)
    saveRequest.current = undefined
    pdfAttempt.current = undefined
    setSaveState('idle'); setPdfPending(false); setPdfError(undefined); setGeneratedPdfs([]); setPreviewPdf(undefined)
    setRecord(undefined); setSheet(blankWorksheet); setHasInk(false); setDirty(false)
    setSourcePhotoUrl('')
    setTextMode(false); openTextSource()
    openMaterialSource(); setMaterialPreview(undefined); setMaterialNotes([]); resetMaterialTabs()
    strokes.current = []; setInitialStrokes([]); setConflict(false); setRecovered(undefined)
    setPhoto(''); setError(''); setView('write'); setReceived(todayInAuckland())
    canvas.current = undefined; sheetId.current = undefined; job.current = undefined
    legacyPhoto.current = undefined
    setPadKey(k => k + 1)
  }
  async function recoverFirstSave() {
    if (busy || record || !sheetId.current) return
    setBusy('正在找回工单…')
    try {
      const saved = await fetchSheet(sheetId.current)
      setRecovered(saved)
      setError('')
      review()
    } catch (e) { setError(e instanceof Error ? e.message : '找回失败，请重试。') }
    finally { setBusy('') }
  }
  const open = useCallback(async (id: string) => {
    setQueueMessage(undefined)
    if (!canLeaveSignature()) return
    if (dirty && !window.confirm(t('打开已保存版本会替换当前未保存的修改，是否继续？', 'Opening the saved work order will replace your unsaved changes. Continue?'))) return
    recognitionSaveRevision.current = undefined
    const attempt = ++openAttempt.current
    controller.current?.abort()
    controller.current = undefined
    saveRequest.current = undefined
    pdfAttempt.current = undefined
    setSaveState('idle'); setPdfPending(false); setPdfError(undefined); setGeneratedPdfs([]); setPreviewPdf(undefined)
    setRecognitionFailed(false)
    setOpeningId(id)
    setBusy('正在打开工单…')
    setError('')
    try {
      const next = await fetchSheet(id)
      if (openAttempt.current !== attempt) return
      setRecord(next)
      setDrawing(false)
      setRecovered(undefined)
      sheetId.current = next.id
      setSheet({customer: next.customer, phone: next.phone, pickupDate: next.pickupDate ?? '',
        instructions: next.instructions, totalPrice: next.totalPrice, deposit: next.deposit, payments: next.payments, layout: next.layout})
      strokes.current = next.handwriting ?? []
      setHasInk(strokes.current.length > 0)
      setInitialStrokes(strokes.current)
      setPadKey(k => k + 1)
      setReceived(formatNzDate(next.creationTime, {year:'numeric',month:'short',day:'numeric'}))
      setDirty(false); setConflict(false); setView('review')
      job.current = undefined
      setPhoto('')
      setSourcePhotoUrl(next.sourcePhoto ? sourceContentUrl(next.sourcePhoto.importId, next.sourcePhoto.documentId) : '')
      openTextSource(next.sourceText)
      setTextMode(!!next.sourceText)
      openMaterialSource(next.materials)
      setMaterialPreview(undefined); setMaterialNotes([]); resetMaterialTabs()
      legacyPhoto.current = next.sourcePhoto ? { key: crypto.randomUUID(), source: next.sourcePhoto } : undefined
    } catch (e) {
      if (openAttempt.current === attempt) setError(e instanceof Error ? e.message : '打开失败。')
    }
    finally {
      if (openAttempt.current === attempt) { setOpeningId(undefined); setBusy('') }
    }
  }, [dirty, canLeaveSignature, t, openTextSource, openMaterialSource, resetMaterialTabs])
  useEffect(() => {
    if (!initialSheet || openedFromLink.current === initialSheet) return
    openedFromLink.current = initialSheet
    void open(initialSheet)
  }, [initialSheet, open])
  async function changeStage(stage: Stage) {
    if (!record || busy || dirty || conflict || stage === record.stage || !canLeaveSignature()) return
    editRevision.current++
    setBusy('正在更新状态…')
    setError('')
    try {
      setRecord(await advanceSheet(record.id, stage, record.version))
      setQueueMessage({id: record.id.slice(0, 8), stage})
      setView('queue')
    } catch (e) {
      setError(e instanceof Error ? e.message : '状态更新失败。')
      setConflict(e instanceof ApiError && e.status === 409)
    }
    finally { setBusy('') }
  }
  const missing = missingSheetHeadings(sheet.layout, t)
  sheet.payments?.forEach((p, i) => {
    if (p.amount == null || !p.method) missing.push(t(`第 ${i + 1} 笔实际付款的金额和方式`, `amount and method for payment ${i + 1}`))
  })
  const hasContent = hasSheetContent(sheet)
  const replacing = record || (textOriginal.valid
    ? hasSheetContent(updatePrices(sheet, {}, defaultTitle, prices))
    : hasContent)
  const estimate = useReceptionEstimate(sheet.layout, sheet.instructions, t)
  const hasOtherContent = hasContent || !!sourcePhotoUrl || !!record || textOriginal.valid || !!materials.items.length
  const invalidMaterials = materials.edited ? materials.validation : ''
  const tooManyPayments = (sheet.payments?.length ?? 0) > maxWorksheetPayments
  const validForSave = !invalidTextEdit && !invalidMaterials && !tooManyPayments && !missing.length
  const canSave = !recovered && validForSave && (hasOtherContent || hasInk || drawing)
  // Save with the newly rendered worksheet and its quote, using the usual version check.
  useEffect(() => {
    if (recognitionSaveRevision.current === undefined) return
    if (recognitionSaveRevision.current !== editRevision.current || !canSave || !dirty) {
      recognitionSaveRevision.current = undefined
      return
    }
    if (!busy && estimate.printText !== '待估价') requestSave()
  })
  const saveLabel = saveState === 'saving' ? t('保存中', 'Saving') : saveState === 'failed' ? t('保存失败', 'Save failed') :
    dirty ? t('有未保存修改', 'Unsaved changes') : record ? t('已保存', 'Saved') : t('草稿', 'Draft')
  const displayState = (record ? t(stages[record.stage], englishStages[record.stage]) + ' · ' : '') + saveLabel
  const saveTone = saveState !== 'idle' ? saveState : dirty ? 'dirty' : record ? 'saved' : 'draft'
  const recognizing = !!busy && !!controller.current
  const editsLocked = !!busy && saveState !== 'saving'
  function edit<K extends keyof Worksheet>(key: K, value: Worksheet[K]) {
    setSheet(current => ({...current, [key]: value}))
    markDirty()
  }
  function inkChanged(element: HTMLCanvasElement, ink: boolean, lines: Stroke[]) {
    canvas.current = element
    strokes.current = lines
    setDrawing(false)
    setHasInk(ink)
    job.current = undefined
    materials.invalidateOriginals()
    setMaterialNotes([])
    markDirty()
    if (saveRequest.current?.afterStroke) {
      const request = saveRequest.current
      request.afterStroke = false
      if (validForSave && (hasOtherContent || ink)) void save(request)
      else {
        saveRequest.current = undefined
        setSaveState('idle')
        setBusy('')
      }
    }
  }
  const originalImage = <>{sourcePhotoUrl && <OriginalPhoto url={sourcePhotoUrl} compact/>}
    {photo && <OriginalPhoto url={photo} handwriting compact/>}</>
  const original = textOriginal.hasOriginal
    ? <><OriginalText value={textOriginal}/>{originalImage}</> : originalImage
  const materialSources = <MaterialSources value={materials} onPreview={setMaterialPreview}/>
  const noteSources = materials.combined.current ? { ...materials, items: materials.combined.current.items } : materials
  const sourceNotes = <MaterialNotes notes={materialNotes} value={noteSources} onPreview={setMaterialPreview}/>
  const materialSelectionLocked = editsLocked && !recognizing
  return <ReceptionFrame>
    <nav aria-label={t('接待导航', 'Reception navigation')}>{([['queue',t('工单总览', 'Work orders')], ['write',t('接单录入', 'Order entry')], ['review',t('核对工作单', 'Review work order')]] as const).map(([tab,label]) =>
      <button key={tab} disabled={!!busy || !!recovered} aria-current={view === tab ? 'page' : undefined} onClick={() => {
        if (tab !== view && !canLeaveSignature()) return
        setError('')
        if (tab === 'review') review()
        else setView(tab)
      }}>{label}</button>)}
      <a href="/admin/reception/pending">{t('待关联设计稿', 'Unlinked artwork')}</a></nav>
    <div className="rc-body">
      {error && <p className="rc-error" role="alert">{typeof error === 'string' ? receptionMessage(error, language)
        : t('无法读取照片，请重新拍摄或选择文件：', 'Could not read the following photos. Retake them or choose other files: ') + error.unreadablePhotos.join(t('、', ', '))}
        {conflict && !recovered && (record ? <button disabled={!!busy} onClick={() => void open(record.id)}>{t('重新载入工单', 'Reload work order')}</button> :
          sheetId.current && <button disabled={!!busy} onClick={() => void recoverFirstSave()}>{t('找回已保存工单', 'Recover saved work order')}</button>)}
        {view === 'write' && recognitionFailed && <button type="button" disabled={!!busy || !canRecognize} onClick={() => void recognize(true)}>{t('重试识别', 'Retry recognition')}</button>}</p>}
      {recognizing ? <aside className="rc-recognition-progress" aria-label={t('整理工作单进度', 'Work order recognition progress')} role="region">
        <div className="rc-progress-heading"><span className="rc-spinner" aria-hidden="true"/><strong>{t('正在整理工作单', 'Preparing work order')}</strong></div>
        <p role="status">{receptionMessage(busy, language)}</p>
        <button type="button" onClick={manual}>{t('转为手动填写', 'Switch to manual entry')}</button>
      </aside> : busy && <p role="status">{receptionMessage(busy, language)}</p>}
      {recovered && <section className="rc-column" aria-label={t('服务器已保存版本', 'Saved server version')}>
        <h2>{t('服务器已保存版本', 'Saved server version')}</h2>
        <p>{t('请对照下方的本地草稿。保留本地修改后，点击「保存修改」才会更新这张工单。', 'Compare this version with the local draft below. To update the order with your local changes, keep them and then select Save changes.')}</p>
        <dl className="rc-fields">{[
          [t('客户姓名', 'Customer name'), recovered.customer], [t('联系电话', 'Contact phone'), recovered.phone], [t('预计可取日期', 'Expected pickup date'), recovered.pickupDate],
          [t('总价', 'Total price'), displayAmount(recovered.totalPrice, t)], [t('订金', 'Deposit'), displayAmount(recovered.deposit, t)],
          [t('实际已付款', 'Payments received'), recovered.payments?.map(payment => displayPayment(payment, t)).join(t('、', ', '))],
          [t('单价明细', 'Unit prices'), recovered.layout?.unitPrices],
          [t('工作单标题', 'Work order title'), recovered.layout?.title], [t('制作说明', 'Production instructions'), recovered.instructions],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || t('未填写', 'Not entered')}</dd></div>)}</dl>
        {!!recovered.layout?.groups.length && <details><summary>{t('已保存的服装分组', 'Saved garment groups')}</summary>
          <WorksheetValue value={recovered.layout.groups}/></details>}
        {recovered.sourcePhoto && <OriginalPhoto url={sourceContentUrl(recovered.sourcePhoto.importId, recovered.sourcePhoto.documentId)}/>}
        {recovered.sourceText && <StoredOriginalText source={recovered.sourceText}/>}
        {recovered.materials && <div><strong>{t('已保存材料', 'Saved materials')}</strong>
          <ul>{recovered.materials.files.map(file => <li key={file.id}>{file.name}{file.expired ? t(' · 原件已到期', ' · Original expired') : ''}</li>)}</ul>
          {recovered.materials.description && <p>{recovered.materials.description}</p>}
        </div>}
        {!!recovered.handwriting?.length && <details><summary>{t('已保存的手写原稿', 'Saved handwriting')}</summary>
          <InkPad initialStrokes={recovered.handwriting} disabled toolbarHost={null} onReady={ignoreInk} onChange={ignoreInk}/></details>}
        <div className="rc-actions"><button disabled={!!busy} onClick={() => {
          setRecord(recovered); setReceived(formatNzDate(recovered.creationTime, {year:'numeric',month:'short',day:'numeric'}))
          if (!textOriginal.edited && recovered.sourceText) openTextSource(recovered.sourceText)
          if (!materials.edited && recovered.materials) openMaterialSource(recovered.materials)
          setRecovered(undefined); setConflict(false); setError('')
        }}>{t('保留本地修改，继续编辑', 'Keep local changes and continue editing')}</button>
        <button disabled={!!busy} onClick={() => void open(recovered.id)}>{t('采用服务器版本', 'Use server version')}</button></div>
      </section>}
      <section hidden={view !== 'write'}>
        <div className="rc-heading"><div><small>{received}</small><h1>{t('接待手记', 'Reception notes')}</h1></div>
          {view === 'write' && <span className="rc-sheet-state" data-tone={saveTone} aria-live="polite">{displayState}</span>}</div>
        <div className="rc-tools" ref={setCaptureTools}>
          <input ref={cameraInput} hidden type="file" aria-label={t('拍摄接待原稿', 'Take source photo')} accept="image/*" capture="environment" onChange={e => void selectPhoto(e.currentTarget, 'Camera')} />
          <input ref={galleryInput} hidden type="file" aria-label={t('选择接待原稿照片', 'Select source photos')} accept="image/jpeg,.jfif,image/png,image/webp" multiple onChange={e => void selectPhoto(e.currentTarget, 'Upload')} />
          {!materials.active && <>
            <button disabled={!!busy || drawing} onClick={() => cameraInput.current?.click()}>{sourcePhotoUrl || materials.items.length ? t('拍照追加', 'Add photo') : t('拍照', 'Take photo')}</button>
            <button disabled={!!busy || drawing} onClick={() => galleryInput.current?.click()}>{t('从相册选择', 'Choose from gallery')}</button>
          </>}
          <button aria-pressed={textMode && !materials.active} disabled={!!busy || drawing} onClick={() => changeCaptureMode(true)}>{t('粘贴文字', 'Paste text')}</button>
          <button aria-pressed={materials.active} disabled={!!busy || drawing} onClick={() => {
            materials.setActive(true); setError(''); setRecognitionFailed(false)
          }}>{t('从文件生成工作单', 'Create work order from files')}</button>
          {(textMode || materials.active) && <button disabled={!!busy} onClick={() => changeCaptureMode(false)}>{t('返回手写', 'Back to handwriting')}</button>}
        </div>
        {useBatch && <p>{t('本次一起识别：', 'Reading together: ')}{[hasInk && t('手写原稿', 'Handwritten original'), textOriginal.valid && t('客户需求原文', 'Customer source text'), sourcePhotoUrl && t('接待原稿照片', 'Source photo'),
          materials.items.length > 0 && t(`${materials.items.length} 份文件或照片`, `${materials.items.length} attached ${materials.items.length === 1 ? 'file' : 'files'}`), materials.description.trim() && t('补充描述', 'Additional description')].filter(Boolean).join(t('、', ', '))}</p>}
        {materials.active && view === 'write' && <ReceptionMaterialsEditor value={materials} disabled={materialSelectionLocked}
          onAdd={(files, method) => method === 'Camera' ? void appendPhotos(files, method) : addMaterials(files, method)}
          onRemove={key => { materials.remove(key); editMaterials() }}
          onNote={note => { materials.setNote(note); editMaterials() }} onPreview={setMaterialPreview} onRetry={() => void retryMaterialUpload()}/>}
        {!materials.active && textMode && view === 'write' && <TextEditor value={textOriginal} onChange={editText} disabled={editsLocked && !recognizing}/>}
        {!materials.active && textMode && invalidTextEdit && !textOriginal.text.trim() && <p className="rc-error">{t('请填写文字原稿后保存。', 'Enter the source text before saving.')}</p>}
        {!materials.active && textMode && textOriginal.edited && dirty && record?.sourceText && <button disabled={!!busy}
          onClick={() => {
            setSheet(current => restorePrices(current, record, prices))
            openTextSource(record.sourceText)
            materials.invalidateOriginals()
            editMaterials()
          }}>{t('恢复已保存的原文', 'Restore saved source text')}</button>}
        <div hidden={textMode || materials.active}>{sourcePhotoUrl && <><OriginalPhoto url={sourcePhotoUrl}/>
          <button disabled={!!busy} onClick={() => {
            if (!window.confirm(t('移除这张接待原稿照片？', 'Remove this source photo?'))) return
            legacyPhoto.current = undefined; setSourcePhotoUrl(''); materials.invalidateOriginals(); editMaterials()
          }}>{t('移除原稿照片', 'Remove source photo')}</button></>}
          <InkPad key={padKey} toolbarHost={view === 'write' && !textMode && !materials.active ? captureTools : null}
          initialStrokes={initialStrokes} onReady={ready} disabled={editsLocked} onStrokeStart={() => {
            setDrawing(true)
            markDirty()
          }} onChange={inkChanged}/></div>
        {view === 'write' && (!textMode || materials.active) && <UnitPricesInput layout={sheet.layout} disabled={editsLocked} onChange={layout => edit('layout', layout)}/>}
        <fieldset disabled={editsLocked}><SheetAmounts sheet={sheet} onChange={edit} estimate={estimate} hidePrices={textMode && !materials.active}/></fieldset>
        {missing.length > 0 && <p className="rc-error" role="status">{t(`请到「核对工作单」补填${missing.join('、')}后保存。`, `In Review work order, enter the ${missing.join(', ')} before saving.`)}</p>}
        <div className="rc-actions rc-end">
          <button disabled={!!busy || !dirty || !canSave} onClick={() => requestSave()}>{record ? t('保存修改', 'Save changes') : t('保存工单', 'Save work order')}</button>
          {!recognizing && <button disabled={!!busy} onClick={manual}>{t('手动填写', 'Enter manually')}</button>}
          <button className="rc-primary" disabled={!canRecognize || !!busy} onClick={() => void recognize()}>
            {replacing ? t('重新识别并覆盖工单', 'Recognize again and replace work order') : materials.active ? t('生成工作单草稿', 'Generate work order draft') : t('整理成工作单', 'Create work order')}</button></div>
      </section>
      {view === 'review' && <section className="rc-detail">
        <header className="rc-detail-header rc-heading">
          <div className="rc-detail-title"><h1 ref={reviewHeading} tabIndex={-1}>{record ? t('编辑工作单', 'Edit work order') : t('核对工作单', 'Review work order')}</h1>
            <span className="rc-sheet-state" data-tone={saveTone} aria-live="polite">{displayState}</span></div>
          <div className="rc-actions">
            {record && <StageControl key={record.id + record.version} stage={record.stage}
              disabled={!!busy || dirty || conflict} dirty={dirty} onChange={changeStage}/>}
            <button disabled={!!busy || !dirty || !canSave} onClick={() => requestSave()}>{record ? t('保存修改', 'Save changes') : t('保存到取货列表', 'Save to pickup list')}</button>
            <button className="rc-primary" disabled={!!busy || pdfPending || !canSave} onClick={() => requestSave(true)}>{t('打印 / 保存 A4 PDF', 'Print / save A4 PDF')}</button>
          </div>
        </header>
        {pdfPending && <p className="rc-pdf-feedback" aria-live="polite">{t('正在生成 A4 PDF…', 'Generating A4 PDF…')}</p>}
        {pdfError !== undefined && <p className="rc-error" role="alert">{t('工单已保存，PDF 生成失败。', 'The work order was saved, but the PDF could not be generated. ')}{receptionMessage(pdfError, language)}{!dirty && <button type="button"
          disabled={!!busy || pdfPending} onClick={() => requestSave(true)}>{t('重试生成 PDF', 'Retry PDF generation')}</button>}</p>}
        {missing.length > 0 && <p className="rc-error" role="status">{t(`请补填${missing.join('、')}后保存或打印。`, `Enter the ${missing.join(', ')} before saving or printing.`)}</p>}
        {tooManyPayments && <p className="rc-error" role="status">{t(`付款记录最多可保存 ${maxWorksheetPayments} 笔，当前有 ${sheet.payments?.length} 笔。请核对后再保存。`, `There are ${sheet.payments?.length} payments. The limit is ${maxWorksheetPayments}. Review the payments before saving.`)}</p>}
        {invalidTextEdit && <p className="rc-error">{t('请到「接单录入」修改文字原稿后保存。', 'Update the source text in Order entry before saving.')}</p>}
        {invalidMaterials && <p className="rc-error">{receptionMessage(invalidMaterials, language)}</p>}
        <UnitPricesInput layout={sheet.layout} disabled={editsLocked} onChange={layout => edit('layout', layout)}/>
        {!!materials.items.length && <MaterialTabs tabs={materialTabs}/>}
        <div className="rc-review rc-detail-grid" data-material-tab={materials.items.length ? materialTabs.tab : undefined}>
          <div className="rc-detail-aside">
            <div className="rc-source-pane">{materialSources}{original}</div>
            <fieldset disabled={editsLocked} className="rc-contact rc-order-pane"><legend>{t('客户与取货', 'Customer and pickup')}</legend>
              <div className="rc-fields"><label>{t('客户姓名', 'Customer name')}<input value={sheet.customer} maxLength={160} onChange={e => edit('customer', e.target.value)}/></label>
                <label>{t('联系电话', 'Contact phone')}<input type="tel" value={sheet.phone} maxLength={80} onChange={e => edit('phone', e.target.value)}/></label>
                <label>{t('预计可取日期', 'Expected pickup date')}<input type="date" value={sheet.pickupDate} onChange={e => edit('pickupDate', e.target.value)}/></label></div>
              <SheetAmounts sheet={sheet} onChange={edit} estimate={estimate}/>
            </fieldset>
            <div className="rc-detail-tools rc-source-pane">
              <button disabled={!!busy || !!recovered} onClick={() => {
                if (!canLeaveSignature()) return
                if (materials.items.length) materials.setActive(true)
                setPreviewPdf(undefined); setView('write')
              }}>
                {materials.active || materials.items.length ? t('编辑接待材料', 'Edit source materials') : textMode ? t('编辑原文', 'Edit source text') : sourcePhotoUrl ? t('更换原稿', 'Replace original') : t('编辑手稿', 'Edit handwriting')}</button>
            </div>
            {record ? <SheetSignatures key={'signatures-' + record.id} sheetId={record.id} onPendingChange={setSignaturePending}/> :
              <details className="rc-disclosure"><summary>{t('签字确认（选填）', 'Signature confirmations (optional)')}</summary>
                <p>{t('请先保存工单，再添加设计确认或领取确认签名。', 'Save the work order to add a design approval or pickup confirmation signature.')}</p>
              </details>}
            {record && <details className="rc-disclosure"><summary>{t('设计稿', 'Artwork')}</summary>
              <GmailArtwork key={record.id} sheetId={record.id} />
              {record.hasGmailTrialPdf && <p><a href={`/api/proxy/api/admin/reception-sheets/${record.id}/gmail-trial-pdf`}
                target="_blank" rel="noreferrer">{t('打开 Gmail 设计稿 · 左胸（PDF）', 'Open Gmail artwork · left chest (PDF)')}</a></p>}
              {record.hasMessengerTrialArtwork && <figure><figcaption>{t('Messenger 设计稿 · 左胸', 'Messenger artwork · left chest')}</figcaption>
                <a href={`/api/proxy/api/admin/reception-sheets/${record.id}/messenger-trial-artwork`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="rc-original-photo art-transparent" src={`/api/proxy/api/admin/reception-sheets/${record.id}/messenger-trial-artwork`} alt={t('打开左胸测试设计稿', 'Open left-chest sample artwork')}/>
                </a></figure>}
            </details>}
            {record && <ReceptionPdfs key={record.id} sheet={record} dirty={dirty} generated={generatedPdfs}
              preview={previewPdf} onPreview={setPreviewPdf}/>}
          </div>
          <fieldset disabled={editsLocked} className="rc-detail-editor rc-order-pane"><legend className="sr-only">{t('服装与制作', 'Garments and production')}</legend>
            <GarmentEditor layout={sheet.layout} catalogue={estimate.catalogue} onChange={layout => edit('layout', layout)}/>
            <label>{t('制作说明', 'Production instructions')}<textarea rows={1} value={sheet.instructions} maxLength={24000} onChange={e => edit('instructions', e.target.value)} placeholder={t('交付约定或整单备注', 'Delivery arrangements or order notes')}/></label>
            {sourceNotes}
          </fieldset>
        </div>
        <div className="rc-actions rc-end">
          {record && <DeleteSheetButton sheet={record} disabled={!!busy} dirty={dirty} signaturePending={signaturePending}
            onDeleted={() => {
              if (initialSheet === record.id) window.history.replaceState(window.history.state, '', '/admin/reception')
              setQueueMessage({id: record.id.slice(0, 8)})
              resetSheet(); setView('queue')
            }} />}
          <button disabled={!!busy} onClick={newSheet}>{t('开始下一张', 'Start next order')}</button>
        </div>
      </section>}
      {view === 'queue' && queueMessage && <p role="status">{queueMessage.stage
        ? t(`工单 #${queueMessage.id} 已更新为「${stages[queueMessage.stage]}」。`, `Work order #${queueMessage.id} changed to ${englishStages[queueMessage.stage]}.`)
        : t(`已删除工单 #${queueMessage.id}`, `Deleted work order #${queueMessage.id}`)}</p>}
      {view === 'queue' && <PendingNotice />}
      <ReceptionQueue openingId={openingId} onOpen={id => void open(id)} onNew={newSheet} disabled={!!busy} active={view === 'queue'}/>
    </div>
    {materialPreview && <MaterialPreview target={materialPreview} description={materials.description} onClose={() => setMaterialPreview(undefined)}/>}
  </ReceptionFrame>
}

const ignoreInk = () => {}

async function snapshotInk(canvas?: HTMLCanvasElement) {
  if (!canvas) throw new Error('无法读取手稿，请重试。')
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'))
  if (!blob) throw new Error('无法读取手稿，请重试。')
  return new File([blob], '手写原稿.png', { type: 'image/png' })
}

function OriginalPhoto({ url, handwriting = false, compact = false }: { url: string; handwriting?: boolean; compact?: boolean }) {
  const {t} = useReceptionLanguage()
  const [failed, setFailed] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const id = useId()
  const src = attempt && url.startsWith('/api/') ? `${url}?retry=${attempt}` : url
  const title = handwriting ? t('手写原稿', 'Handwritten original') : t('接待原稿照片', 'Source photo')
  return <div className={compact ? 'rc-paper rc-original-compact' : 'rc-paper'}>
    <div className="rc-paperhead">{title}</div>
    {compact && <button className="rc-photo-toggle" type="button" aria-controls={id} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? t('收起', 'Collapse ') : t('展开', 'Expand ')}{title}</button>}
    <div id={id} className={compact && !expanded ? 'rc-photo-folded' : undefined}>
      {failed === url ? <div className="rc-photo-error"><p role="status">{t('原图暂时无法读取。', 'The original image is currently unavailable.')}</p>
        <button type="button" onClick={() => { setAttempt(n => n + 1); setFailed('') }}>{t('重试加载', 'Retry loading')}</button></div> :
        <button className="rc-photo-zoom" type="button" aria-label={t(`放大${title}`, `Enlarge ${title}`)} onClick={() => setZoomed(true)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="rc-original-photo" src={src} alt={t(`当前工作单的${title}`, `${title} for this work order`)} onError={() => setFailed(url)} />
        </button>}
    </div>
    {zoomed && <ReceptionPreview title={title} onClose={() => setZoomed(false)}>
      <div className="rc-photo-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={title} />
      </div>
    </ReceptionPreview>}
  </div>
}

function StageControl({stage, disabled, dirty, onChange}: {
  stage: Stage; disabled: boolean; dirty: boolean; onChange: (next: Stage) => void
}) {
  const {t} = useReceptionLanguage()
  const [next, setNext] = useState(stage)
  return <div className="rc-stage-control">
    <label>{t('工单状态', 'Work order status')}<select disabled={disabled} value={next} onChange={e => setNext(e.target.value as Stage)}>
      {Object.entries(stages).map(([value, label]) => <option key={value} value={value}>{t(label, englishStages[value as Stage])}</option>)}
    </select></label>
    {next !== stage && <button type="button" disabled={disabled} onClick={() => onChange(next)}>{t('确认更改状态', 'Confirm status change')}</button>}
    {dirty && <small>{t('请先保存修改，再调整状态。', 'Save your changes before updating the status.')}</small>}
  </div>
}
