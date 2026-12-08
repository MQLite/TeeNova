import { useEffect, useState } from 'react'
import { adminApiClient } from '@/lib/admin-client'
import { ArtworkPreview, sheetArtworkPath, type Artwork } from './ArtworkPreview'
import { useReceptionLanguage } from './ReceptionLanguage'

type Order = { id: string; customer: string; phoneEnd: string; pickupDate: string | null; artwork: Artwork[] }
type Page = { items: Order[]; more: boolean }

export function HistoryArtwork({ path, onChanged }: { path: string; onChanged: () => void }) {
  const { t } = useReceptionLanguage()
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const [page, setPage] = useState<Page | null>()
  const [busy, setBusy] = useState(false)
  const [linked, setLinked] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const request = new AbortController()
    setPage(undefined)
    const timer = setTimeout(() => {
      adminApiClient.get<Page>(path + '/history', { search: search.trim() || undefined, offset }, { signal: request.signal })
        .then(result => { if (!request.signal.aborted) setPage(result) })
        .catch(() => { if (!request.signal.aborted) setPage(null) })
    }, 200)
    return () => { clearTimeout(timer); request.abort() }
  }, [path, search, offset, retry])

  async function reuse(order: Order, file: Artwork) {
    setBusy(true)
    setLinked('')
    setFailed(false)
    try {
      await adminApiClient.post(path + '/reuse/' + order.id + '/' + file.id)
      setLinked(file.name)
      onChanged()
    } catch {
      setFailed(true)
      setRetry(n => n + 1)
      onChanged()
    } finally { setBusy(false) }
  }

  return <section className="my-3">
    <label>{t('搜索历史工单', 'Search past orders')}
      <input type="search" maxLength={160} value={search} placeholder={t('客户姓名、电话或工单号', 'Customer name, phone or order number')}
        onChange={e => { setSearch(e.target.value); setOffset(0) }}/></label>
    <small>{t('关联后会保存独立副本，原工单保持不变。', 'Linking saves a separate copy and keeps the original order unchanged.')}</small>
    {linked && <p role="status">{linked}{t(' 已关联到本工单。', ' linked to this order.')}</p>}
    {failed && <p role="alert">{t('未能确认关联，请核对本工单的设计稿后重试。', 'Check the artwork on this order and try again.')}</p>}
    {page === null ? <p role="alert">{t('历史工单读取失败。', 'Could not load past orders.')}
      <button type="button" onClick={() => setRetry(n => n + 1)}>{t('重试', 'Retry')}</button></p> :
      !page ? <p role="status">{t('正在读取…', 'Loading…')}</p> :
      !page.items.length ? <p>{t('没有匹配的历史设计稿。', 'No matching artwork.')}</p> :
      page.items.map(order => <div key={order.id} className="art-card">
        <strong>{order.customer} · #{order.id.slice(0, 8)}</strong>
        <small>{order.phoneEnd && '…' + order.phoneEnd} {order.pickupDate}</small>
        {order.artwork.map(file => <div className="art-strip" key={file.id}>
          <ArtworkPreview file={file} base={sheetArtworkPath(order.id)} compact/>
          <span>{file.name}</span>
          <button type="button" disabled={busy} aria-label={file.name + t(' 关联到本工单', ' · Link to this order')}
            onClick={() => void reuse(order, file)}>{t('关联到本工单', 'Link to this order')}</button>
        </div>)}
      </div>)}
    {(offset > 0 || page?.more) && <div className="rc-actions">
      <button type="button" disabled={!offset} onClick={() => setOffset(offset - 10)}>{t('上一页', 'Previous page')}</button>
      <button type="button" disabled={!page?.more} onClick={() => setOffset(offset + 10)}>{t('下一页', 'Next page')}</button>
    </div>}
  </section>
}
