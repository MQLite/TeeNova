'use client'
import { useReceptionLanguage } from './ReceptionLanguage'
import { useState } from 'react'
import { adminApiClient } from '@/lib/admin-client'
import { ApiError } from '@/lib/api-client'
import { ArtworkPreview } from './ArtworkPreview'
import { ArtworkUpload } from './ArtworkUpload'
import { DeleteArtworkButton } from './DeleteSheetButton'
import { pendingArtworkDetails, pendingArtworkPath as endpoint, useArtworkList, type PendingArtwork } from './useArtworkList'

type Match = { id: string; customer: string; phoneEnd: string; pickupDate: string | null }

export function PendingGmailArtwork({ onOpen = id => window.location.assign('/admin/reception?sheet=' + encodeURIComponent(id)) }: { onOpen?: (id: string) => void }) {
  const { t } = useReceptionLanguage()
  const list = useArtworkList<PendingArtwork>(endpoint)
  const [selected, setSelected] = useState<PendingArtwork>()
  const [mode, setMode] = useState<'create' | 'link'>('create')
  const [text, setText] = useState('')
  const [matches, setMatches] = useState<Match[]>([])
  const [chosen, setChosen] = useState<Match>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function perform(fn: () => Promise<void>) {
    setBusy(true); setMessage('')
    try { await fn() } catch (e) {
      setMessage(e instanceof Error ? e.message : t('操作失败，请重试。', 'Action failed. Try again.'))
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        setSelected(undefined)
        list.refresh()
      }
    }
    finally { setBusy(false) }
  }
  function load() {
    setSelected(undefined)
    setMessage('')
    list.refresh()
  }
  function choose(item: PendingArtwork, next: typeof mode) {
    setSelected(item); setMode(next); setText(item.newCustomer || ''); setMatches([]); setChosen(undefined); setMessage('')
  }
  function search() {
    void perform(async () => {
      const result = await adminApiClient.get<{ items: Match[]; more: boolean }>(endpoint + '/sheets', { search: text.trim() })
      setMatches(result.items); setChosen(undefined)
      if (!result.items.length) setMessage(t('没有匹配的工单。', 'No matching worksheets.'))
      else if (result.more) setMessage(t('显示前十张匹配工单，可输入更多字符缩小范围。', 'Showing the first ten matches. Enter more characters to narrow the results.'))
    })
  }
  function save() {
    if (!selected || (mode === 'link' && !chosen)) return
    void perform(async () => {
      const suffix = mode === 'create' ? '/create' : '/link/' + chosen!.id
      const result = await adminApiClient.post<{sheetId: string}>(endpoint + '/' + selected.id + suffix,
        mode === 'create' ? {customer: text.trim()} : undefined)
      list.remove(selected.id)
      setSelected(undefined); onOpen(result.sheetId)
    })
  }
  return <section aria-label={t('待关联设计稿', 'Unlinked artwork')}>
    <fieldset disabled={busy || list.loading}>
      <h1 className="text-2xl font-semibold">{t('待关联设计稿', 'Unlinked artwork')}</h1>
      <ArtworkUpload path={endpoint} onChanged={list.refresh}>
        <button type="button" onClick={load}>{t('刷新待关联列表', 'Refresh unlinked artwork')}</button>
      </ArtworkUpload>
      {list.failed && <p role="alert">{t('读取失败，请刷新待关联列表。', 'Could not load artwork. Refresh the list to retry.')}</p>}
      {!list.loading && !list.failed && !list.items.length && <p>{t('暂无待关联设计稿。', 'No unlinked artwork.')}</p>}
      <div className="art-grid">{!list.failed && list.items.map(item => <article key={item.id} className="art-card">
        <ArtworkPreview file={item} base={'/api/proxy' + endpoint} />
        {item.subject && <p>{item.subject}</p>}<small>{pendingArtworkDetails(item, t)}</small>
        <div className="rc-actions"><button onClick={() => choose(item,'create')}>{item.newCustomer ? t('继续开单', 'Continue worksheet') : t('用此稿开新单', 'Create worksheet from artwork')}</button>
          {!item.newCustomer && <><button onClick={() => choose(item,'link')}>{t('关联已有工单', 'Link to existing worksheet')}</button>
            <DeleteArtworkButton name={item.name} source={item.source} path={endpoint + '/' + item.id} onConflict={load} onDeleted={() => {
              list.remove(item.id)
              if (selected?.id === item.id) setSelected(undefined)
            }} /></>}</div>
      {selected?.id === item.id && <div className="space-y-2 border-t py-3">
        <h3>{mode === 'create' ? t('用此稿开新单', 'Create worksheet from artwork') : t('关联已有工单', 'Link to existing worksheet')} · {selected.name}</h3>
        <label>{mode === 'create' ? t('新工单客户姓名', 'New worksheet customer name') : t('查找工单号、姓名或电话', 'Search worksheet number, name or phone')}
          <input value={text} maxLength={160} readOnly={mode === 'create' && !!selected.newCustomer}
            onChange={e => { setText(e.target.value); setMatches([]); setChosen(undefined) }}/></label>
        {mode === 'link' && <><button disabled={text.trim().length < 2} onClick={search}>{t('查找工单', 'Find worksheet')}</button>
          {matches.map(row => <button key={row.id} aria-pressed={chosen?.id === row.id} onClick={() => setChosen(row)}>
            {row.customer || t('未填写姓名', 'Name unspecified')} · #{row.id.slice(0,8)} · {row.pickupDate || t('取货日期待定', 'Pickup date pending')} {row.phoneEnd && t('· 电话尾号 ', ' · Phone ending in ') + row.phoneEnd}</button>)}
          {chosen && <p>{t('已选工单：', 'Selected worksheet: ')}{chosen.customer} · #{chosen.id.slice(0,8)}</p>}</>}
        <div className="rc-actions"><button onClick={save} disabled={mode === 'create' ? !text.trim() : !chosen}>
          {mode === 'create' ? t('创建工单并关联', 'Create worksheet and link') : t('确认关联', 'Confirm link')}</button>
          <button onClick={() => {setSelected(undefined); setMessage('')}}>{t('取消', 'Cancel')}</button></div>
      </div>}
      </article>)}</div>
    </fieldset>
    {(busy || list.loading) && <p role="status">{t('正在处理…', 'Processing…')}</p>}{message && <p role="status">{message}</p>}
  </section>
}
