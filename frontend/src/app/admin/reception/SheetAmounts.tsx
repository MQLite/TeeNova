'use client'

import { chineseText } from '@/features/reception/language'
import { useReceptionLanguage } from './ReceptionLanguage'
import { useState } from 'react'
import { formatPaymentAmount } from '@/lib/money'
import { maxWorksheetPayments, paymentMethods, type PrintLayout, type Worksheet, type WorksheetPayment } from '@/features/reception/worksheet'

export const displayAmount = (value?: number | null, t = chineseText) => value == null ? t('未填写', 'Not entered') : formatPaymentAmount(value)
export const displayPayment = (p: WorksheetPayment, t = chineseText) => `${p.method || t('方式待核', 'Method to confirm')} · ${displayAmount(p.amount, t)}`

function AmountInput({label, value, change}: {label: string; value?: number | null; change: (n: number | null) => void}) {
  const { t } = useReceptionLanguage()
  const [typing, setTyping] = useState<string | null>(null)
  return <label>{t(`${label}（NZD）`, `${label} (NZD)`)}<input inputMode="decimal" value={typing ?? value?.toFixed(2) ?? ''}
    placeholder={t('未填写', 'Not entered')} onBlur={() => setTyping(null)} onChange={e => {
      const text = e.target.value
      if (!/^\d{0,8}(?:\.\d{0,2})?$/.test(text)) return
      setTyping(text)
      change(text === '' || text === '.' ? null : Number(text))
    }}/></label>
}

export function UnitPricesInput({layout, disabled, onChange}: {
  layout: Worksheet['layout']; disabled: boolean; onChange: (layout: PrintLayout) => void
}) {
  const { t } = useReceptionLanguage()
  return <label className="rc-unit-prices">{t('单价明细', 'Unit prices')}
    <textarea disabled={disabled} rows={Math.min(10, Math.max(2, layout?.unitPrices?.split('\n').length ?? 0))}
      maxLength={4000} value={layout?.unitPrices ?? ''}
      placeholder={t('未填写，可按商品和条件逐行补录单价', 'No unit prices entered. Add one rate per line.')}
      onChange={e => onChange({
        ...(layout ?? { title: t('接待工作单', 'Reception worksheet'), groups: [] }),
        unitPrices: e.target.value || null,
      })}/>
  </label>
}

export function SheetAmounts({sheet, onChange, estimate, hidePrices}: {sheet: Worksheet; hidePrices?: boolean;
  onChange: <K extends 'totalPrice' | 'deposit' | 'payments'>(field: K, value: Worksheet[K]) => void;
  estimate: {text: string; retry?: () => void}}) {
  const { t } = useReceptionLanguage()
  const payments = sheet.payments ?? []
  function revise(index: number, patch: Partial<WorksheetPayment>) {
    onChange('payments', payments.map((payment, i) => i === index ? { ...payment, ...patch } : payment))
  }
  return <div className="rc-fields">
    {hidePrices && (sheet.layout?.unitPrices || sheet.totalPrice != null || sheet.deposit != null) &&
      <div className="whitespace-pre-line break-words">
        <strong>{t('当前工单金额（NZD）', 'Current work order prices (NZD)')}</strong>
        {sheet.layout?.unitPrices && <div>{t('单价', 'Unit price')} · {sheet.layout.unitPrices}</div>}
        {sheet.totalPrice != null && <div>{t('总价', 'Total price')} · {displayAmount(sheet.totalPrice, t)}</div>}
        {sheet.deposit != null && <div>{t('订金', 'Deposit')} · {displayAmount(sheet.deposit, t)}</div>}
      </div>}
    <div>{t('关联服装预计费用（NZD）', 'Estimated garment cost (NZD)')}<div aria-live="polite">{estimate.text}</div>
      {estimate.retry && <button type="button" onClick={estimate.retry}>{t('刷新估价', 'Refresh estimate')}</button>}
    </div>
    {!hidePrices && <>
      <AmountInput label={t('总价', 'Total price')} value={sheet.totalPrice} change={n => onChange('totalPrice', n)}/>
      <AmountInput label={t('订金', 'Deposit')} value={sheet.deposit} change={n => onChange('deposit', n)}/>
    </>}
    <fieldset className="rc-payments"><legend>{t('实际已付款', 'Payments received')}</legend>
      {payments.map((payment, i) => <div className="rc-payment-row" key={i}>
        <AmountInput label={t(`第 ${i + 1} 笔实付金额`, `Payment ${i + 1} amount`)} value={payment.amount} change={amount => revise(i, {amount})}/>
        <label>{t(`第 ${i + 1} 笔付款方式`, `Payment ${i + 1} method`)}<select value={payment.method} onChange={e => revise(i, {method: e.target.value as WorksheetPayment['method']})}>
          <option value="">{t('请选择', 'Select an option')}</option>{paymentMethods.map(method => <option key={method}>{method}</option>)}
        </select></label>
        <button type="button" onClick={() => onChange('payments', payments.filter((_, index) => i !== index))}>{t(`移除第 ${i + 1} 笔付款`, `Remove payment ${i + 1}`)}</button>
      </div>)}
      {payments.length < maxWorksheetPayments && <button type="button" onClick={() => onChange('payments', [...payments, {amount: null, method: ''}])}>{t('添加已付款项', 'Add payment received')}</button>}
    </fieldset>
  </div>
}
