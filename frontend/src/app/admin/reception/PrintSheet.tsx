'use client'

import { useReceptionLanguage } from './ReceptionLanguage'
import { createPortal } from 'react-dom'
import type { Worksheet } from '@/features/reception/worksheet'
import { GarmentTables } from './GarmentTables'
import { displayAmount, displayPayment } from './SheetAmounts'

export function PrintSheet({ sheet, received, id, estimate }: { sheet: Worksheet; received: string; id?: string; estimate: string }) {
  const { t, language } = useReceptionLanguage()
  return createPortal(<article className="reception-print" lang={language === 'en' ? 'en-NZ' : 'zh-CN'}>
    <header><p>OtahuhuPrintingShop</p><h1>{sheet.layout?.title || t('接待工作单', 'Reception worksheet')}</h1>
      <p>{id && t('工作单 ', 'Worksheet ') + id + ' · '}{t('门店自取', 'In-store pickup')}</p></header>
    <dl>{[[t('接单日期', 'Received on'), received], [t('预计可取日期', 'Expected pickup date'), sheet.pickupDate || t('待定', 'To be confirmed')],
      [t('客户', 'Customer'), sheet.customer || '—'], [t('联系电话', 'Phone'), sheet.phone || '—'],
      [t('关联服装预计费用', 'Estimated garment cost'), estimate], [t('总价', 'Total price'), displayAmount(sheet.totalPrice, t)], [t('订金', 'Deposit'), displayAmount(sheet.deposit, t)],
      ...(sheet.payments?.length ? [[t('实际已付款', 'Payments received'), sheet.payments.map(p => displayPayment(p, t)).join(t('、', ', '))]] : [])].map(([key, value]) =>
        <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    {sheet.layout?.unitPrices?.trim() && <><h2>{t('单价明细', 'Unit prices')}</h2>
      <div style={{whiteSpace: 'pre-wrap'}}>{sheet.layout.unitPrices}</div></>}
    <GarmentTables layout={sheet.layout}/>
    {sheet.instructions && <><h2>{t('制作说明', 'Production notes')}</h2><div className="print-instructions">{sheet.instructions}</div></>}
  </article>, document.body)
}
