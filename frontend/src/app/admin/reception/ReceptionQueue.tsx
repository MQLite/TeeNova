'use client'

import { useEffect, useState } from 'react'
import { todayInAuckland } from '@/features/reception/worksheet'
import { fetchQueue, type SheetSummary, type Stage } from './sheets'
import { ArtworkPreview, sheetArtworkPath } from './ArtworkPreview'
import { useReceptionLanguage, receptionMessage } from './ReceptionLanguage'
import { displayAmount } from './SheetAmounts'

const headings = {Preparing: ['待完成工单', 'In production'], Ready: ['已做完 · 未取走', 'Ready for pickup'], Collected: ['已取走工单', 'Collected work orders']} as const
const pageSize = 50

function TicketPayment({deposit, totalPrice}: Pick<SheetSummary, 'deposit' | 'totalPrice'>) {
  const {t} = useReceptionLanguage()
  const paid = displayAmount(deposit, t)
  const total = displayAmount(totalPrice, t)
  return <span className="rc-ticket-payment" title={t(`订金 ${paid} / 总金额 ${total}`, `Deposit ${paid} / total ${total}`)}>
    {t('已付款', 'Paid')} {paid} / {total}
  </span>
}

function QueueColumn({stage, date, search, onOpen, openingId, disabled, active}: {
  stage: Stage; date: string; search: string; openingId?: string; onOpen: (id: string) => void; disabled: boolean; active: boolean
}) {
  const {t, language} = useReceptionLanguage()
  const [headingZh, headingEn] = headings[stage]
  const heading = t(headingZh, headingEn)
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const [page, setPage] = useState<{items: SheetSummary[]; hasMore: boolean}>()
  const [error, setError] = useState('')
  useEffect(() => {
    setPage(undefined)
    setError('')
    if (!active) return
    const request = new AbortController()
    fetchQueue(stage, date, search, offset, request.signal).then(result => {
      if (request.signal.aborted) return
      if (offset > 0 && result.items.length === 0) setOffset(offset - pageSize)
      else setPage(result)
    }).catch(e => { if (!request.signal.aborted) setError(e.message) })
    return () => request.abort()
  }, [stage, date, search, offset, retry, active])
  if (!active) return null
  const today = todayInAuckland()
  return <section className={'rc-column rc-' + stage} aria-label={heading}>
    <h3>{heading}</h3>
    {error && <p role="alert">{receptionMessage(error, language)} <button onClick={() => setRetry(r => r + 1)}>{t('重试', 'Retry')}</button></p>}
    {!page && !error && <p role="status">{t('正在读取…', 'Loading…')}</p>}
    {page?.items.length === 0 && <p>{search || date ? t('没有匹配的工单。', 'No matching work orders.') : t('暂无工单。', 'No work orders yet.')}</p>}
    {page?.items.map((sheet, i) => <div key={sheet.id}>
      {(i === 0 || page.items[i-1].pickupDate !== sheet.pickupDate) && <h4 className="rc-date">{sheet.pickupDate || t('可取日期待定', 'Pickup date to be confirmed')}
        {stage === 'Preparing' && sheet.pickupDate && sheet.pickupDate < today && t(' · 逾期', ' · Overdue')}</h4>}
      <div className="rc-ticket-row">
        <button className="rc-ticket" aria-busy={sheet.id === openingId || undefined} title={t(`打开工单 #${sheet.id.slice(0,8)}`, `Open work order #${sheet.id.slice(0,8)}`)}
          disabled={openingId ? sheet.id === openingId : disabled} onClick={() => onOpen(sheet.id)}>
          <strong title={sheet.customer}>{sheet.customer || t('未填写姓名', 'Name missing')}</strong>
          <span className="rc-ticket-phone" title={sheet.phone}>{sheet.phone || t('未留联系方式', 'No contact details')}</span>
          <TicketPayment deposit={sheet.deposit} totalPrice={sheet.totalPrice}/>
          <span className="sr-only">#{sheet.id.slice(0,8)}{sheet.id === openingId && t(' · 正在打开…', ' · Opening…')}</span>
        </button>
        {!!sheet.artwork?.length && <div className="rc-ticket-art" role="group" aria-label={t('关联设计稿', 'Linked artwork')}>{sheet.artwork.map(file =>
          <ArtworkPreview key={file.id} file={file} base={sheetArtworkPath(sheet.id)} compact />
        )}</div>}
      </div></div>)}
    {(offset > 0 || page?.hasMore) && <div className="rc-actions">
      <button disabled={disabled || !offset} onClick={() => setOffset(offset - pageSize)}>{t('上一页', 'Previous page')}</button>
      <button disabled={disabled || !page?.hasMore} onClick={() => setOffset(offset + pageSize)}>{t('下一页', 'Next page')}</button></div>}
  </section>
}

export function ReceptionQueue({onOpen, onNew, disabled, active, openingId}: {
  onOpen: (id: string) => void; onNew: () => void; disabled: boolean; active: boolean; openingId?: string
}) {
  const {t} = useReceptionLanguage()
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [date, setDate] = useState('')
  const [archive, setArchive] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 200)
    return () => clearTimeout(timer)
  }, [text])
  const column = (stage: Stage) => <QueueColumn key={JSON.stringify([stage,date,search])} stage={stage}
    date={date} search={search} onOpen={onOpen} openingId={openingId} disabled={disabled}
    active={active && (stage !== 'Collected' || archive || search !== '')}/>
  return <section hidden={!active}><div className="rc-heading"><h1>{t('工单总览', 'Work orders')}</h1>
    <button className="rc-primary" disabled={disabled} onClick={onNew}>{t('新建接待工单', 'New work order')}</button></div>
    <div className="rc-search"><label>{t('搜索工单', 'Search work orders')}<input type="search" value={text} maxLength={160}
      placeholder={t('客户姓名、电话或工单号', 'Customer name, phone or order number')} onChange={e => setText(e.target.value.replace(/^#/, ''))}/></label>
      <label>{t('可取日期', 'Pickup date')}<input type="date" value={date} onChange={e => setDate(e.target.value)}/></label>
      {(text || date) && <button onClick={() => { setText(''); setDate('') }}>{t('清除筛选', 'Clear filters')}</button>}</div>
    <div className="rc-board">{column('Preparing')}{column('Ready')}</div>
    <details open={search !== '' || archive} onToggle={e => { if (!search) setArchive(e.currentTarget.open) }}>
      <summary>{t('已取走记录', 'Collected orders')}</summary>{column('Collected')}</details>
  </section>
}
