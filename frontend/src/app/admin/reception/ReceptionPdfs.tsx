import { useReceptionLanguage } from './ReceptionLanguage'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatNzDateTime } from '@/lib/datetime'
import { fetchSheetPdfs, sheetPdfUrl, type SavedSheet, type SheetPdf } from './sheets'

export function ReceptionPdfs({ sheet, dirty, generated, preview, onPreview }: {
  sheet: SavedSheet
  dirty: boolean
  generated: SheetPdf[]
  preview?: SheetPdf
  onPreview: (pdf?: SheetPdf) => void
}) {
  const { t } = useReceptionLanguage()
  const [files, setFiles] = useState<SheetPdf[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    fetchSheetPdfs(sheet.id, controller.signal).then(items => {
      if (!Array.isArray(items)) throw new Error('Invalid PDF history response')
      if (!controller.signal.aborted) setFiles(items)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [sheet.id, attempt])

  const byId = new Map((files ?? []).map(file => [file.id, file]))
  for (const file of generated) {
    // Once a saved version is superseded it cannot become current again.
    if (!byId.has(file.id) || !file.isCurrent) byId.set(file.id, file)
  }
  const history = Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const versionLabel = (file: SheetPdf) => file.isCurrent && !dirty && sheet.version === file.version ? t('当前版本', 'Current version') : t('旧版', 'Earlier version')
  return <>
    <details className="rc-disclosure rc-pdf-history">
      <summary>{t('工作单 PDF', 'Worksheet PDF')}{history.length ? `（${history.length}）` : ''}</summary>
      <section aria-label={t('工作单 PDF', 'Worksheet PDF')}>
        {failed ? <p>{t('PDF 记录读取失败。', 'Could not load PDF history.')}<button type="button" onClick={() => setAttempt(n => n + 1)}>{t('重试读取', 'Retry')}</button></p> :
          !history.length && <p>{files ? t('暂无已生成的工作单 PDF。', 'No worksheet PDFs yet.') : t('正在读取 PDF 记录…', 'Loading PDF history…')}</p>}
        {!!history.length && <ul>{history.map(file => <li key={file.id}>
          <span>{versionLabel(file)} · {file.pages} {t('页 ·', ' pages ·')} {formatNzDateTime(file.createdAt)}</span>
          <div><button type="button" onClick={() => onPreview(file)}>{t('预览 PDF', 'Preview PDF')}</button>
            <a href={sheetPdfUrl(sheet.id, file.id, true)} download>{t('下载 PDF', 'Download PDF')}</a></div>
        </li>)}</ul>}
      </section>
    </details>
    {preview && <ReceptionPreview title={t('工作单 PDF 预览', 'Worksheet PDF preview')} onClose={() => onPreview()}>
      <div className="rc-preview-links">
        <span>{versionLabel(byId.get(preview.id) ?? preview)} · {preview.pages} {t('页', ' pages')}</span>
        <a href={sheetPdfUrl(sheet.id, preview.id)} target="_blank" rel="noreferrer">{t('打开 PDF 打印', 'Open PDF to print')}</a>
        <a href={sheetPdfUrl(sheet.id, preview.id, true)} download>{t('下载 PDF', 'Download PDF')}</a>
      </div>
      <PdfPages key={preview.id} url={sheetPdfUrl(sheet.id, preview.id)} pages={preview.pages} />
    </ReceptionPreview>}
  </>
}

function PdfPages({ url, pages }: { url: string; pages: number }) {
  const { t } = useReceptionLanguage()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  function showPage(next: number) {
    setStatus('loading')
    setPage(next)
  }
  return <>
    {pages > 1 && <nav aria-label={t('PDF 翻页', 'PDF navigation')} className="rc-preview-links">
      <button type="button" disabled={page === 1} onClick={() => showPage(page - 1)}>{t('上一页', 'Previous page')}</button>
      <span aria-live="polite">{t(`第 ${page} / ${pages} 页`, `Page ${page} of ${pages}`)}</span>
      <button type="button" disabled={page === pages} onClick={() => showPage(page + 1)}>{t('下一页', 'Next page')}</button>
    </nav>}
    <div key={page} className="rc-pdf-page">
      {status === 'loading' && <p role="status">{t(`正在读取第 ${page} 页…`, `Loading page ${page}…`)}</p>}
      {status === 'failed' ? <p role="alert">{t('本页预览读取失败。', 'Could not load this page.')}<button type="button" onClick={() => setStatus('loading')}>{t('重试预览', 'Retry preview')}</button></p> :
        // The browser must send the admin cookie directly to the private proxy.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${url}/pages/${page}`} alt={t(`工作单 PDF 第 ${page} 页`, `Worksheet PDF page ${page}`)}
          onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} />}
    </div>
  </>
}

export function ReceptionPreview({ title, children, onClose }: {
  title: string
  children: ReactNode
  onClose: () => void
}) {
  const { t } = useReceptionLanguage()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    return () => {
      if (element.open) {
        if (element.close) element.close()
        else element.removeAttribute('open')
      }
    }
  }, [])
  return <dialog ref={dialog} className="rc-preview-dialog" aria-label={title} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <div className="rc-preview-bar"><strong>{title}</strong><button type="button" autoFocus onClick={onClose}>{t('关闭预览', 'Close preview')}</button></div>
    {children}
  </dialog>
}
