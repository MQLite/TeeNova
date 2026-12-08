'use client'

import { useReceptionLanguage } from './ReceptionLanguage'
import { useEffect, useRef, useState } from 'react'
import './artwork.css'

export type Artwork = { id: string; name: string; mime: string; source?: 'gmail' | 'upload' | 'history' }
export const sheetArtworkPath = (id: string) => '/api/proxy/api/gmail-reception/sheets/' + id + '/attachments'

export function ArtworkPreview({ file, base, compact = false }: { file: Artwork; base: string; compact?: boolean }) {
  const { t } = useReceptionLanguage()
  const url = base + '/' + file.id
  const isPdf = file.mime === 'application/pdf'
  const [open, setOpen] = useState(false)
  const [missingThumb, setMissingThumb] = useState(false)
  const [missingPreview, setMissingPreview] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!open || !dialog.current) return
    const element = dialog.current
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    return () => { if (element.open) element.close?.() }
  }, [open])

  return <>
    <button type="button" className={'art-tile' + (compact ? ' art-compact' : '')} aria-label={t('预览 ', 'Preview ') + file.name}
      title={file.name} onClick={() => { setMissingPreview(false); setOpen(true) }}>
      {missingThumb ? <span>{compact ? t('预览', 'Preview') : t('缩略图不可用', 'Thumbnail unavailable')}</span> : <img loading="lazy" src={isPdf || compact ? url + '/thumbnail' : url}
        alt={file.name + t(' 缩略图', ' thumbnail')} onError={() => setMissingThumb(true)} />}
      {!compact && <span className="art-name">{file.name}</span>}
    </button>
    {open && <dialog ref={dialog} className="art-dialog" aria-label={file.name + t(' 预览', ' preview')}
      onCancel={() => setOpen(false)} onClose={() => setOpen(false)}>
      <div className="art-bar"><strong>{file.name}</strong><button autoFocus type="button" onClick={() => setOpen(false)}>{t('关闭预览', 'Close preview')}</button></div>
      <div className="art-paper">{missingPreview ? <p role="status">{t('无法生成预览，请打开原文件查看。', 'Preview unavailable. Open the original file to view it.')}</p> :
        <img src={isPdf ? url + '/preview' : url} alt={file.name + t(' 预览图', ' preview')} onError={() => setMissingPreview(true)} />}</div>
      <div className="art-bar">{isPdf && <span>{t('PDF · 第 1 页', 'PDF · Page 1')}</span>}
        <a href={url} target="_blank" rel="noreferrer">{t('打开原文件', 'Open original')}</a></div>
    </dialog>}
  </>
}
