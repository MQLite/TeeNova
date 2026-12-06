import { useReceptionLanguage } from './ReceptionLanguage'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { emptyRecognitionValue, type RecognitionDifference, type RecognitionField } from '@/features/reception/mergeRecognition'
import { fieldLabel } from '@/features/reception/language'
import { garments } from '@/features/reception/estimate'
import { countsSeparately } from '@/features/reception/worksheet'
import type { QuantityReview } from '@/features/reception/materialQuantityReview'
import { MaterialTabs, useMaterialTabs } from './ReceptionMaterials'
import { displayPayment } from './SheetAmounts'

export function WorksheetValue({ value }: { value: RecognitionDifference['current'] }) {
  const { t } = useReceptionLanguage()
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return <span>{t('留空，待确认', 'Blank, awaiting confirmation')}</span>
  if (!Array.isArray(value)) return <span>{value}</span>
  return <ul>{value.map((group, index) => 'method' in group ? <li key={index}>{displayPayment(group, t)}</li> : <li key={index}>
    <strong>{group.heading}</strong>
    {countsSeparately(group) && <div>{t('数量单独统计', 'Count separately')}</div>}
    <div>{group.presentation === 'matrix' ? t('颜色 × 尺码', 'Colour × size') : t('逐行明细', 'Itemised rows')} · {group.pricingKind === 'unlinked'
      ? t('单独报价', 'Quote separately') : group.pricingKind ? garments[group.pricingKind] : t('按服装描述估价', 'Estimate from garment description')}</div>
    {group.rows.map((row, i) => <div key={i}>{row.colour || t('未注明颜色', 'Colour unspecified')} / {row.size || t('未注明尺码', 'Size unspecified')} / {row.quantity ?? t('待核', 'To confirm')} {t('件', ' pcs')}
      {row.comments && <div className="rc-group-note">{row.comments}</div>}</div>)}
    <div>{group.prints == null ? t('印花待核', 'Print details to confirm') : !group.prints.length ? t('仅计衣价', 'Garment only') :
      group.prints.map(spec => `${spec.area || t('位置待核', 'Position to confirm')}（${spec.size || t('大小待核', 'Size to confirm')}）`).join('、')}</div>
    {group.notes && <div>{group.notes}</div>}
  </li>)}</ul>
}

export function RecognitionReview({ differences, original, compareOriginal = false, materialComparison = false, sourceNotes,
  initiallyAccepted, quantities = [], quantityLocationUnknown = false, onApply, onCancel }: {
  differences: RecognitionDifference[]
  original: ReactNode
  compareOriginal?: boolean
  materialComparison?: boolean
  sourceNotes?: ReactNode
  initiallyAccepted?: ReadonlySet<RecognitionField>
  quantities?: QuantityReview[]
  quantityLocationUnknown?: boolean
  onApply: (accepted: ReadonlySet<RecognitionField>, acceptedQuantities: ReadonlySet<string>) => void
  onCancel: () => void
}) {
  const { t } = useReceptionLanguage()
  const [accepted, setAccepted] = useState(() => new Set(initiallyAccepted))
  const [acceptedQuantities, setAcceptedQuantities] = useState(() => new Set(quantities.filter(choice => choice.initiallyAccepted).map(choice => choice.key)))
  const [showOriginal, setShowOriginal] = useState(false)
  const tabs = useMaterialTabs()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  function select<T extends string>(previous: ReadonlySet<T>, field: T, useIncoming: boolean) {
    const next = new Set(previous)
    if (useIncoming) next.add(field)
    else next.delete(field)
    return next
  }
  return <section className="rc-recognition-review">
    <h1 tabIndex={-1} ref={heading}>{t('核对识别差异', 'Review recognition differences')}</h1>
    <p>{differences.length || quantities.length ? t('请选择要采用的值。请对照原件核对有争议的内容。', 'Select the values to use. Check disputed details against the originals.') : t('请对照原件核对识别结果。', 'Check the recognised details against the originals.')}</p>
    {original && !compareOriginal && <>
      <button type="button" aria-expanded={showOriginal} aria-controls="recognition-original" onClick={() => setShowOriginal(!showOriginal)}>
        {showOriginal ? t('收起原稿', 'Hide original') : t('查看原稿', 'View original')}
      </button>
      <div id="recognition-original" hidden={!showOriginal}>{showOriginal && original}</div>
    </>}
    {materialComparison && <MaterialTabs tabs={tabs}/>}
    <div className={compareOriginal ? 'rc-review' : undefined} data-material-tab={materialComparison ? tabs.tab : undefined}>
    {compareOriginal && <div className="rc-source-pane">{original}</div>}
    <div className="rc-order-pane">{sourceNotes}
      {quantityLocationUnknown && <p className="rc-error">{t('部分争议数量无法定位到唯一尺码。请在工单中对照原件核对并编辑。', 'Some disputed quantities could not be matched to a single size. Check the originals and edit the worksheet.')}</p>}
      {quantities.map(choice => <fieldset key={choice.key}>
        <legend>{[choice.heading, choice.colour, choice.size, choice.occurrence && t(`第 ${choice.occurrence} 笔`, `Entry ${choice.occurrence}`)].filter(Boolean).join(' · ')}</legend>
        {choice.current === null && choice.proposed === null ? <p>{t('数量留空。可在工单中手动填写。', 'Quantity is blank. You can enter it in the worksheet.')}</p> : <div className="rc-review">
          <label className="rc-touch"><input type="radio" name={choice.key} checked={!acceptedQuantities.has(choice.key)}
            onChange={() => setAcceptedQuantities(current => select(current, choice.key, false))}/>
            {choice.current === null ? t('数量留空', 'Leave quantity blank') : t(`保留数量 ${choice.current} 件`, `Keep quantity: ${choice.current} pcs`)}</label>
          <label className="rc-touch"><input type="radio" name={choice.key} checked={acceptedQuantities.has(choice.key)}
            onChange={() => setAcceptedQuantities(current => select(current, choice.key, true))}/>
            {choice.proposed === null ? t('清除数量', 'Clear quantity') : t(`采用识别数量 ${choice.proposed} 件`, `Use recognised quantity: ${choice.proposed} pcs`)}</label>
        </div>}
      </fieldset>)}
      {differences.map(({ field, current, incoming }) => <fieldset key={field}>
      <legend>{fieldLabel(field, t)}</legend>
      <div className="rc-review">{[false, true].map(useIncoming => <div key={String(useIncoming)}>
        <label className="rc-touch"><input name={field} type="radio" aria-describedby={`recognition-${field}-${useIncoming}`} checked={accepted.has(field) === useIncoming}
          onChange={() => setAccepted(previous => select(previous, field, useIncoming))}/>
          {useIncoming ? (materialComparison && emptyRecognitionValue(incoming) ? t('清除现值', 'Clear current value') : t('使用识别值', 'Use recognised value')) : t('保留现值', 'Keep current value')}</label>
        <div id={`recognition-${field}-${useIncoming}`}><WorksheetValue value={useIncoming ? incoming : current}/></div>
      </div>)}</div>
    </fieldset>)}</div></div>
    <div className="rc-actions rc-end"><button onClick={onCancel}>{t('放弃本次结果', 'Discard these results')}</button>
      <button className="rc-primary" onClick={() => onApply(accepted, acceptedQuantities)}>{t('应用核对结果', 'Apply reviewed results')}</button></div>
  </section>
}
