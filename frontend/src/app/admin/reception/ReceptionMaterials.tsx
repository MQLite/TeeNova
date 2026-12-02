import { useReceptionLanguage, receptionMessage } from './ReceptionLanguage'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type RefObject } from 'react'
import { materialAccept, openMaterialBlob, type MaterialItem, type MaterialReference, type MaterialStatus, type RecognitionSourceNote } from '@/features/reception/materials'
import { fieldLabel, type ReceptionTranslate } from '@/features/reception/language'
import { recognitionLabels, type RecognitionField } from '@/features/reception/mergeRecognition'
import { ReceptionPreview } from './ReceptionPdfs'
import type { useReceptionMaterials } from './useReceptionMaterials'

type Materials = ReturnType<typeof useReceptionMaterials>
export type MaterialPreviewTarget = { item?: MaterialItem; page?: number | null; line?: number | null; pageCount?: number | null }

export function useMaterialTabs() {
  const [tab, setTab] = useState<'sources' | 'order'>('order')
  const scroll = useRef({ sources: 0, order: 0 })
  function select(next: typeof tab) {
    if (next === tab) return
    scroll.current[tab] = window.scrollY
    setTab(next)
    requestAnimationFrame(() => window.scrollTo(0, scroll.current[next]))
  }
  const reset = useCallback(() => {
    setTab('order')
    scroll.current = { sources: 0, order: 0 }
  }, [])
  return { tab, select, reset }
}

export function MaterialTabs({ tabs }: { tabs: ReturnType<typeof useMaterialTabs> }) {
  const { t } = useReceptionLanguage()
  return <div className="rc-material-tabs" role="group" aria-label={t('切换原件与工单', 'Switch between originals and worksheet')}>
    <button type="button" aria-pressed={tabs.tab === 'sources'} onClick={() => tabs.select('sources')}>{t('原件', 'Originals')}</button>
    <button type="button" aria-pressed={tabs.tab === 'order'} onClick={() => tabs.select('order')}>{t('工单', 'Worksheet')}</button>
  </div>
}

export function ReceptionMaterialsEditor({ value, disabled, onAdd, onRemove, onNote, onPreview, onRetry }: {
  value: Materials; disabled: boolean; onAdd: (files: File[], method: MaterialItem['method']) => void
  onRemove: (key: string) => void; onNote: (value: string) => void; onPreview: (target: MaterialPreviewTarget) => void
  onRetry: () => void
}) {
  const { t, language } = useReceptionLanguage()
  const picker = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const album = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  function select(event: ChangeEvent<HTMLInputElement>, method: MaterialItem['method']) {
    const input = event.currentTarget
    if (input.files?.length) onAdd(Array.from(input.files), method)
    input.value = ''
  }
  return <section aria-label={t('从文件生成工作单', 'Create worksheet from files')} className="rc-material-editor">
    <div className="rc-material-drop" data-dragging={dragOver} onDragOver={event => {
      event.preventDefault()
      if (!disabled) setDragOver(true)
    }} onDragLeave={() => setDragOver(false)} onDrop={event => {
      event.preventDefault()
      setDragOver(false)
      if (!disabled) onAdd(Array.from(event.dataTransfer.files), 'Upload')
    }}>
      <input hidden type="file" aria-label={t('选择接待材料文件', 'Select source files')} ref={picker} accept={materialAccept} multiple onChange={event => select(event, 'Upload')}/>
      <input hidden type="file" aria-label={t('拍摄并添加接待材料', 'Take a source photo')} ref={camera} accept="image/*" capture="environment" onChange={event => select(event, 'Camera')}/>
      <input hidden type="file" aria-label={t('从相册添加接待材料', 'Add source photos from gallery')} ref={album} accept="image/jpeg,.jfif,image/png,image/webp" multiple onChange={event => select(event, 'Upload')}/>
      <div className="rc-actions">
        <button type="button" disabled={disabled} onClick={() => picker.current?.click()}>{t('添加文件', 'Add files')}</button>
        <button type="button" disabled={disabled} onClick={() => album.current?.click()}>{t('从相册添加', 'Add from gallery')}</button>
        <button type="button" disabled={disabled} onClick={() => camera.current?.click()}>{t('拍照追加', 'Add photo')}</button>
      </div>
      <p>{t('可拖入 PDF、JPG、JFIF、PNG、WebP、UTF-8 TXT 或 CSV。每批', 'Drop PDF, JPG, JFIF, PNG, WebP, UTF-8 TXT or CSV files here. Up to')} {value.limits.maxFiles} {t('份材料，PDF 每份最多', ' files per batch and')} {value.limits.maxPdfPages} {t('页。', ' pages per PDF.')}</p>
    </div>
    {!!value.selectionErrors.length && <ul className="rc-error" role="alert">{value.selectionErrors.map((error, i) => <li key={i}>{receptionMessage(error, language)}</li>)}</ul>}
    <MaterialSources value={value} onPreview={onPreview} onRemove={onRemove} onRetry={onRetry} disabled={disabled}/>
    <label>{t('补充描述（选填）', 'Additional details (optional)')}<textarea rows={3} value={value.description} disabled={disabled}
      placeholder={t('数量见尺码表，印花位置见照片。M 码从 8 件改为 10 件。', 'See the size chart for quantities and photos for print positions. Change size M from 8 to 10 pieces.')} onChange={event => onNote(event.target.value)}/></label>
    {value.validation && <p className="rc-error" role="alert">{receptionMessage(value.validation, language)}</p>}
  </section>
}

export function MaterialSources({ value, onPreview, onRemove, onRetry, disabled = false }: {
  value: Materials; onPreview: (target: MaterialPreviewTarget) => void; onRemove?: (key: string) => void
  onRetry?: () => void; disabled?: boolean
}) {
  const { t } = useReceptionLanguage()
  if (!value.items.length && (!value.description.trim() || onRemove)) return null
  const editing = !!onRemove
  return <section className="rc-file-sources" aria-label={t('接待材料', 'Source materials')}>
    <h2>{t(`接待材料（${value.items.length}）`, `Source materials (${value.items.length})`)}</h2>
    <ul>{value.items.map(item => <MaterialRow key={item.key} item={item} status={value.statuses[item.key]}
      disabled={disabled} onPreview={onPreview} onRemove={onRemove} onRetry={onRetry}/>)}</ul>
    {!editing && value.description.trim() && <div className="rc-material-note"><h3>{t('补充描述', 'Additional details')}</h3><p>{value.description}</p></div>}
  </section>
}

function MaterialRow({ item, status, disabled, onPreview, onRemove, onRetry }: {
  item: MaterialItem; status?: MaterialStatus; disabled: boolean; onPreview: (target: MaterialPreviewTarget) => void
  onRemove?: (key: string) => void; onRetry?: () => void
}) {
  const { t, language } = useReceptionLanguage()
  const metadata = status?.state === 'ready' ? status.file : item.saved
  const format = item.name.split('.').at(-1)?.toUpperCase()
  const statusText = metadata?.expired ? t('原件已到期', 'Original expired') : status?.state === 'failed' ? t('上传失败', 'Upload failed') :
    status?.state === 'uploading' ? t(`上传中 ${status.percent}%`, `Uploading ${status.percent}%`) : metadata ? (item.saved ? t('已保存', 'Saved') : t('就绪', 'Ready')) : t('待上传', 'Pending upload')
  return <li>
    <div className="rc-file-caption"><strong>{item.name}</strong>
      <small>{format}{metadata?.pageCount ? t(` · ${metadata.pageCount} 页`, ` · ${metadata.pageCount} pages`) : ''} · <span>{statusText}</span></small>
      {status?.state === 'failed' && <p className="rc-file-error">{receptionMessage(status.message, language)}</p>}
    </div>
    <div className="rc-file-actions">
      {!metadata?.expired && <button type="button" aria-label={t(`预览 ${item.name}`, `Preview ${item.name}`)} onClick={() => onPreview({ item, pageCount: metadata?.pageCount })}>{t('预览', 'Preview')}</button>}
      {onRetry && status?.state === 'failed' && <button type="button" disabled={disabled}
        aria-label={t(`重试上传 ${item.name}`, `Retry uploading ${item.name}`)} onClick={onRetry}>{t('重试上传', 'Retry upload')}</button>}
      {onRemove && <button type="button" disabled={disabled} aria-label={t(`移除 ${item.name}`, `Remove ${item.name}`)} onClick={() => onRemove(item.key)}>{t('移除', 'Remove')}</button>}
    </div>
  </li>
}

const noteLabels = {
  evidence: ['来源', 'Source'], correction: ['明确更正', 'Correction'], conflict: ['材料冲突', 'Conflicting sources'],
  uncertain: ['待核对', 'To review'], multipleCustomers: ['可能包含不同客户', 'May include different customers'],
  possibleDuplicate: ['可能重复', 'Possible duplicate'],
} satisfies Record<RecognitionSourceNote['kind'], [string, string]>

export function MaterialNotes({ notes, value, onPreview }: { notes: RecognitionSourceNote[]; value: Materials;
  onPreview: (target: MaterialPreviewTarget) => void }) {
  const { t } = useReceptionLanguage()
  if (!notes.length) return null
  const itemsById = new Map(value.items.flatMap(item => {
    const status = value.statuses[item.key]
    const id = value.documentId(item) ?? (status?.state === 'ready' ? status.file.id : undefined)
    return id ? [[id, item] as const] : []
  }))
  function referenceLabel(reference: MaterialReference, item?: MaterialItem) {
    return [item?.name ?? t('补充描述', 'Additional details'), reference.page && t(`第 ${reference.page} 页`, `Page ${reference.page}`), reference.line && t(`第 ${reference.line} 行`, `Line ${reference.line}`)].filter(Boolean).join(' · ')
  }
  return <section className="rc-material-notes" aria-label={t('识别来源与待核对项', 'Sources and items to review')}>
    <h2>{t('识别来源与待核对项', 'Sources and items to review')}</h2>
    <ul>{notes.map((note, i) => <li key={i}>
      <strong>{t(...noteLabels[note.kind])}{note.field && ` · ${note.field in recognitionLabels ? fieldLabel(note.field as RecognitionField, t) : note.field}`}</strong>
      <p>{note.message}</p>
      {note.previousValue && <p>{t('原值', 'Original value')}　{note.previousValue}</p>}
      {note.suggestedValue && <p>{t('建议', 'Suggested value')}　{note.suggestedValue}</p>}
      {note.references.map((reference, j) => {
        const item = itemsById.get(reference.documentId)
        const status = item ? value.statuses[item.key] : undefined
        const pageCount = status?.state === 'ready' ? status.file.pageCount : item?.saved?.pageCount
        return <div key={j}>
          {(item || value.description.trim()) && <button type="button" onClick={() => onPreview({ item, page: reference.page, line: reference.line, pageCount })}>
            {referenceLabel(reference, item)}</button>}
          {reference.quote && <q>{reference.quote}</q>}
        </div>
      })}
    </li>)}</ul>
  </section>
}

function readText(blob: Blob, t: ReceptionTranslate) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error(t('文字原件读取失败。', 'Could not read the original text.')))
    reader.readAsText(blob, 'utf-8')
  })
}

function NumberedMaterialText({ text, line, focusedLine }: { text: string; line?: number | null; focusedLine: RefObject<HTMLElement> }) {
  return <pre className="rc-material-text" tabIndex={0}>{text.split(/\r\n|\n|\r/).map((value, index) =>
    <span key={index} ref={line === index + 1 ? focusedLine : undefined} data-selected={line === index + 1}>
      <span aria-hidden="true">{index + 1}</span>{value}{'\n'}</span>)}</pre>
}

export function MaterialPreview({ target, description, onClose }: {
  target: MaterialPreviewTarget; description: string; onClose: () => void
}) {
  const { t, language } = useReceptionLanguage()
  const { item, line, pageCount } = target
  const [page, setPage] = useState(target.page ?? 1)
  const [prepared, setPrepared] = useState<{ value: string; text: boolean }>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const focusedLine = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!item) return
    const controller = new AbortController()
    let url: string | undefined
    setError('')
    setPrepared(undefined)
    openMaterialBlob(item, controller.signal).then(async blob => {
      const text = item.contentType.startsWith('text/')
      const value = text ? await readText(blob, t) : undefined
      if (controller.signal.aborted) return
      if (value === undefined) url = URL.createObjectURL(blob.slice(0, blob.size, item.contentType))
      setPrepared({ value: value ?? url!, text })
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : t('原件读取失败。', 'Could not load the original.'))
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [item, attempt, t])
  useEffect(() => { focusedLine.current?.scrollIntoView?.({ block: 'center' }) }, [prepared, line, description])
  const title = item?.name ?? t('补充描述', 'Additional details')
  return <ReceptionPreview title={title} onClose={onClose}>
    {!item ? <NumberedMaterialText text={description} line={line} focusedLine={focusedLine}/> : error ? <div className="rc-error" role="alert">{receptionMessage(error, language)}
      <button type="button" onClick={() => setAttempt(n => n + 1)}>{t('重试读取', 'Retry')}</button></div> :
      !prepared ? <p role="status" className="rc-preview-links">{t('正在读取原件…', 'Loading original…')}</p> : prepared.text ?
        <NumberedMaterialText text={prepared.value} line={line} focusedLine={focusedLine}/> :
        item.contentType === 'application/pdf' ? <>
          <iframe key={page} title={title} src={`${prepared.value}#page=${page}`}/>
          <div className="rc-preview-links">
            {!!pageCount && pageCount > 1 && <>
              <button type="button" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>{t('上一页', 'Previous page')}</button>
              <span>{t(`第 ${page} / ${pageCount} 页`, `Page ${page} of ${pageCount}`)}</span>
              <button type="button" disabled={page >= pageCount} onClick={() => setPage(current => current + 1)}>{t('下一页', 'Next page')}</button>
            </>}
            <a href={`${prepared.value}#page=${page}`} target="_blank" rel="noreferrer">{t('在新标签页打开 PDF', 'Open PDF in a new tab')}</a>
          </div>
        </> : <div className="rc-photo-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={prepared.value} alt={title}/>
        </div>}
  </ReceptionPreview>
}
