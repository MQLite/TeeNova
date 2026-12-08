'use client'

import { useReceptionLanguage } from './ReceptionLanguage'
import { useState } from 'react'
import { adminApiClient } from '@/lib/admin-client'
import { ApiError } from '@/lib/api-client'
import { ArtworkPreview, sheetArtworkPath, type Artwork } from './ArtworkPreview'
import { ArtworkUpload } from './ArtworkUpload'
import { HistoryArtwork } from './HistoryArtwork'
import { DeleteArtworkButton } from './DeleteSheetButton'
import { pendingArtworkDetails, pendingArtworkPath, useArtworkList, type PendingArtwork } from './useArtworkList'

export function GmailArtwork({ sheetId }: { sheetId: string }) {
  const { t } = useReceptionLanguage()
  const path = '/api/gmail-reception/sheets/' + sheetId + '/attachments'
  const files = useArtworkList<Artwork>(path)
  const [choosing, setChoosing] = useState(false)
  const [history, setHistory] = useState(false)
  const [linking, setLinking] = useState(false)
  return <section aria-label={t('工单设计稿', 'Worksheet artwork')}>
    <ArtworkUpload path={path} onChanged={files.refresh}>
      <button type="button" disabled={linking} aria-expanded={choosing} onClick={() => setChoosing(open => !open)}>
        {choosing ? t('收起待关联设计稿', 'Hide unlinked artwork') : t('从待关联设计稿中选择', 'Choose from unlinked artwork')}</button>
      <button type="button" aria-expanded={history} onClick={() => setHistory(open => !open)}>
        {history ? t('收起历史工单', 'Hide past orders') : t('从历史工单选择设计稿', 'Choose artwork from past orders')}</button>
    </ArtworkUpload>
    {choosing && <PendingPicker sheetId={sheetId} onChanged={files.refresh} linking={linking} setLinking={setLinking}/>}
    {history && <HistoryArtwork path={path} onChanged={files.refresh}/>}
    {files.failed ? <p role="alert">{t('工单设计稿读取失败。', 'Could not load worksheet artwork.')}<button type="button" onClick={files.refresh}>{t('重试读取', 'Retry')}</button></p> :
    <div className="art-strip">{files.items.map(file =>
    <div key={file.id}><ArtworkPreview file={file} base={sheetArtworkPath(sheetId)} />
      <small className="block">{file.source === 'history' ? t('历史工单副本', 'Copy from past order') :
        file.source === 'upload' ? t('本地上传', 'Local upload') : t('Gmail 附件', 'Gmail attachment')}</small>
      <DeleteArtworkButton name={file.name} source={file.source} path={path + '/' + file.id}
        onConflict={files.refresh} onDeleted={() => files.remove(file.id)} /></div>
    )}</div>}</section>
}

function PendingPicker({ sheetId, onChanged, linking, setLinking }: {
  sheetId: string; onChanged: () => void; linking: boolean; setLinking: (busy: boolean) => void
}) {
  const { t } = useReceptionLanguage()
  const pending = useArtworkList<PendingArtwork>(pendingArtworkPath)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const available = pending.items.filter(item => !item.newCustomer)
  async function link(item: PendingArtwork) {
    setLinking(true)
    setError('')
    setStatus('')
    try {
      await adminApiClient.post(pendingArtworkPath + '/' + item.id + '/link/' + sheetId)
      setStatus(item.name + t(' 已关联到本工单。', ' linked to this worksheet.'))
      pending.refresh()
      onChanged()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('关联未能确认，请重试。', 'Could not confirm the link. Try again.'))
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        pending.refresh()
        onChanged()
      }
    } finally { setLinking(false) }
  }
  return <section aria-label={t('选择待关联设计稿', 'Choose unlinked artwork')} className="my-3">
    <h3>{t('选择待关联设计稿', 'Choose unlinked artwork')}</h3>
    {pending.failed ? <p role="alert">{t('读取待关联列表失败。', 'Could not load unlinked artwork.')}<button type="button" onClick={pending.refresh}>{t('重试读取', 'Retry')}</button></p> :
      pending.loading ? <p role="status">{t('正在读取…', 'Loading…')}</p> :
      !available.length ? <p>{t('暂无可关联的设计稿。', 'No artwork available to link.')}</p> :
      <ul>{available.map(item => <li key={item.id}>
        <div><ArtworkPreview file={item} base={'/api/proxy' + pendingArtworkPath} compact/>
          <span className="break-all">{item.name}
            {item.subject && <small className="block">{item.subject}</small>}
            <small className="block">{pendingArtworkDetails(item, t)}</small></span></div>
        <button type="button" disabled={linking} aria-label={item.name + t(' 关联到本工单', ' · Link to this worksheet')}
          onClick={() => void link(item)}>{t('关联到本工单', 'Link to this worksheet')}</button>
      </li>)}</ul>}
    {error && <p role="alert" className="rc-error">{error}</p>}
    {status && <p role="status">{status}</p>}
  </section>
}
