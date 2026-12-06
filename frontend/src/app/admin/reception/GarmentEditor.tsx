import { useReceptionLanguage } from './ReceptionLanguage'
import { useState } from 'react'
import { countsSeparately, missingSheetHeadings, totalPieces, type GarmentGroup, type PrintLayout, type SizeRow } from '@/features/reception/worksheet'
import { garmentSections } from '@/features/reception/garmentSummary'
import { defaultDoubleSidedPrintSize, garmentKind, garmentOnlyLabel, garments, type EstimateCatalogue } from '@/features/reception/estimate'
import { CombinedGarmentTable, printRequirements } from './GarmentTables'

const emptyRow = (): SizeRow => ({ colour: '', size: '', quantity: null })
const showPrintOptions = false

export function GarmentEditor({layout, catalogue, onChange}: {
  layout?: PrintLayout | null; catalogue?: EstimateCatalogue; onChange: (value: PrintLayout) => void
}) {
  const { t } = useReceptionLanguage()
  const draft = layout ?? {title: t('接待工作单', 'Reception worksheet'), groups: []}
  const [editing, setEditing] = useState(false)
  const sections = garmentSections(layout, t)
  const needsHeadings = missingSheetHeadings(layout).length > 0
  function changeDraft(value: PrintLayout) {
    // Adding or reclassifying a group must not replace the editor while someone is typing.
    setEditing(true)
    onChange(value)
  }
  const count = draft.groups.reduce((n, g) => n + g.rows.length, 0)
  function update(i: number, change: Partial<GarmentGroup>) {
    changeDraft({...draft, groups: draft.groups.map((g, j) => j === i ? {...g, ...change} : g)})
  }
  function rowChange(i: number, j: number, change: Partial<SizeRow>) {
    update(i, {rows: draft.groups[i].rows.map((r, k) => k === j ? {...r, ...change} : r)})
  }
  function removeGroup(i: number) {
    const name = draft.groups[i].heading.trim() || t(`第 ${i + 1} 组`, `Group ${i + 1}`)
    if (!window.confirm(t(`删除整个「${name}」分组？本组尺码、制作要求和估价设置都将删除。`, `Delete the entire “${name}” group, including its sizes, production notes and pricing settings?`))) return
    changeDraft({...draft, groups: draft.groups.filter((_, j) => j !== i)})
  }
  function selectGarmentOnly(i: number) {
    const group = draft.groups[i]
    if (group.prints?.length && !window.confirm(t(`清除「${group.heading}」已有的印花规格？本组估价将仅含衣价，印花费需另计。`, `Clear the print specifications for “${group.heading}”? Its estimate will include garments only. Printing must be quoted separately.`))) return
    update(i, {prints: []})
  }
  if (sections && !needsHeadings && !editing) return <>
    <div className="rc-garment-view-actions"><h2>{draft.title}</h2>
      <button type="button" onClick={() => setEditing(true)}>{t('编辑服装明细', 'Edit garments')}</button></div>
    <CombinedGarmentTable sections={sections} catalogue={catalogue}/>
  </>
  return <div className="rc-editor">
    {sections && needsHeadings && <CombinedGarmentTable sections={sections} catalogue={catalogue}/>}
    {sections && !needsHeadings && <div className="rc-garment-view-actions">
      <button type="button" onClick={() => setEditing(false)}>{t('查看合并清单', 'View combined list')}</button></div>}
    {layout && <label>{t('工作单标题', 'Worksheet title')}<input required aria-invalid={!draft.title.trim()} value={draft.title} maxLength={160} onChange={e => changeDraft({...draft, title: e.target.value})}/></label>}
    {draft.groups.map((g, i) => <section key={i} aria-label={g.heading || t('服装明细', 'Garment details')}>
      <div className="rc-fields rc-group-fields">
        <label>{t('服装分组', 'Garment group')}<input required aria-invalid={!g.heading.trim()} value={g.heading} maxLength={200} onChange={e => update(i, {heading: e.target.value})}/></label>
        <label>{t('估价商品', 'Product for estimate')}<select value={garmentKind(g)} onChange={e => update(i, {pricingKind:e.target.value as GarmentGroup['pricingKind']})}>
          {Object.entries(garments).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
          <option value="unlinked">{t('单独报价（含 Banner）', 'Quote separately (including banners)')}</option>
        </select></label>
        <label>{t('打印表格', 'Table format')}<select value={g.presentation} onChange={e => update(i, {presentation: e.target.value as GarmentGroup['presentation']})}>
          <option value="matrix">{t('颜色 × 尺码', 'Colour × size')}</option><option value="rows">{t('逐行明细', 'Itemised rows')}</option></select></label>
      </div>
      {garmentKind(g) !== 'unlinked' && <div>
        {showPrintOptions && (g.prints ?? []).map((spec,j) => <div className="rc-tools" key={j}>
          {(['area','size'] as const).map(key => <label key={key}>{key === 'area' ? t('印花位置', 'Print position') : t('印花大小', 'Print size')}
            <select value={spec[key]} onChange={e => update(i,{prints:g.prints!.map((p,k) => k === j ? {...p,[key]:e.target.value} : p)})}>
              <option value="">{key === 'size' && defaultDoubleSidedPrintSize(g, spec.area)
                ? t(`按 ${defaultDoubleSidedPrintSize(g, spec.area)} 估价（未注明）`, `Estimate as ${defaultDoubleSidedPrintSize(g, spec.area)} (unspecified)`) : t('请选择', 'Select an option')}</option>
              {(key === 'area' ? catalogue?.areas : catalogue?.sizes)?.map(o => <option key={o.id} value={o.code}>{o.name}</option>)}
            </select>
          </label>)}
          <button onClick={() => update(i,{prints:g.prints!.filter((_,k) => j !== k)})}>{t('移除印花', 'Remove print')}</button>
        </div>)}
        {showPrintOptions && <button disabled={(g.prints?.length ?? 0) >= 12} onClick={() => update(i,{prints:[...(g.prints ?? []),{area:'',size:''}]})}>{t('添加印花', 'Add print')}</button>}
      </div>}
      <table className="rc-size-editor"><thead><tr><th>{t('衣服颜色', 'Garment colour')}</th><th>{t('尺码', 'Size')}</th><th>{t('数量', 'Quantity')}</th><th>Comments</th><th aria-label={t('操作', 'Actions')}/></tr></thead>
        <tbody>{g.rows.map((r, j) => <tr key={j}>
          <td><input aria-label={t(`第${j+1}行衣服颜色`, `Row ${j+1} garment colour`)} value={r.colour} maxLength={100} placeholder={t('未注明', 'Unspecified')} onChange={e => rowChange(i,j,{colour:e.target.value})}/></td>
          <td><input aria-label={t(`第${j+1}行尺码`, `Row ${j+1} size`)} value={r.size} maxLength={100} placeholder={t('未注明', 'Unspecified')} onChange={e => rowChange(i,j,{size:e.target.value})}/></td>
          <td><input aria-label={t(`第${j+1}行数量`, `Row ${j+1} quantity`)} type="text" inputMode="numeric" pattern="[0-9]*" maxLength={6}
            value={r.quantity ?? ''} placeholder={t('待核', 'To confirm')} onChange={e => {
              const value = e.target.value
              if (/^\d{0,6}$/.test(value)) rowChange(i,j,{quantity:value === '' ? null : Number(value)})
            }}/></td>
          <td className="rc-edit-comments"><textarea aria-label={t(`第${j+1}行备注`, `Row ${j+1} comments`)} rows={2} maxLength={4000}
            value={r.comments ?? ''} onChange={e => rowChange(i,j,{comments:e.target.value || null})}/></td>
          <td><button type="button" aria-label={t(`删除第${j+1}行`, `Delete row ${j+1}`)} onClick={() =>
            update(i, {rows: g.rows.length === 1 ? [emptyRow()] : g.rows.filter((_, k) => k !== j)})}>×</button></td>
        </tr>)}</tbody></table>
      <div className="rc-actions rc-group-actions"><button disabled={g.rows.length >= 300 || count >= 500} onClick={() => update(i, {rows:[...g.rows, emptyRow()]})}>{t('添加尺码', 'Add size')}</button>
        <strong>{t('合计', 'Total')}　{totalPieces(g.rows) ?? t('待核', 'To confirm')}{!countsSeparately(g) && totalPieces(g.rows) !== null && t(' 件', ' pcs')}</strong>
        <label className="rc-touch"><input type="checkbox" checked={countsSeparately(g)}
          onChange={e => update(i, {separateQuantity: e.target.checked})}/>{t('数量单独统计', 'Count separately')}</label>
        {garmentKind(g) !== 'unlinked' && (g.prints?.length === 0 ? <small>{t(garmentOnlyLabel, 'Garment only (printing excluded)')}</small> :
          <button type="button" onClick={() => selectGarmentOnly(i)}>{t('选择', 'Select ')}{t(garmentOnlyLabel, 'Garment only (printing excluded)')}</button>)}
        <button type="button" onClick={() => removeGroup(i)}>{t('删除整个分组', 'Delete group')}</button>
      </div>
      {!!g.prints?.length && <p className="rc-print-requirements">{t('印花', 'Print')}　{printRequirements(g, catalogue, t)}</p>}
      <label>{t('本组制作要求', 'Group production notes')}<textarea rows={1} maxLength={4000} value={g.notes} onChange={e => update(i, {notes:e.target.value})}/></label>
    </section>)}
    <button disabled={draft.groups.length >= 40 || count >= 500} onClick={() => changeDraft({...draft, groups:[...draft.groups,
      {heading:t('服装明细', 'Garment details'), presentation:'matrix', notes:'', rows:[emptyRow()]}]})}>{t('添加服装分组', 'Add garment group')}</button>
  </div>
}
