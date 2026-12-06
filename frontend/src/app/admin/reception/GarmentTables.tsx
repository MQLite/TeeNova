import { chineseText, type ReceptionTranslate } from '@/features/reception/language'
import { useReceptionLanguage } from './ReceptionLanguage'
import { Fragment, useId } from 'react'
import { garments, garmentOnlyLabel, type EstimateCatalogue } from '@/features/reception/estimate'
import { alignAudienceMatrices, garmentSections, garmentSizeMatrix, type GarmentSection, type SizeMatrix } from '@/features/reception/garmentSummary'
import { matrixColumns, totalPieces, type GarmentGroup, type PrintLayout, type SizeRow } from '@/features/reception/worksheet'

export function printRequirements(group: GarmentGroup, catalogue?: EstimateCatalogue, t = chineseText) {
  return group.prints?.map(spec => {
    const area = catalogue?.areas.find(item => item.code === spec.area)?.name ?? (spec.area || t('位置待核', 'Position to confirm'))
    const size = catalogue?.sizes.find(item => item.code === spec.size)?.name ?? (spec.size || t('大小待核', 'Size to confirm'))
    return t(`${area}（${size}）`, `${area} (${size})`)
  }).join(t('、', ', '))
}

const count = (rows: SizeRow[], t: ReceptionTranslate) => totalPieces(rows) ?? t('待核', 'To confirm')
const groupCount = (groups: GarmentGroup[], t: ReceptionTranslate) => groups.some(group => !group.rows.length)
  ? t('待核', 'To confirm') : count(groups.flatMap(group => group.rows), t)

const audienceNames = { 成人: 'Adults', 童装: 'Kids', 其他: 'Other', 单独统计: 'Counted separately' }

const hasComments = (group: GarmentGroup) => group.rows.some(row => row.comments?.trim())

function SizeComments({text}: {text?: string | null}) {
  return <>{text?.split(', ').map((entry, i, entries) =>
    <Fragment key={i}><span>{entry}{i < entries.length - 1 && ','}</span>{i < entries.length - 1 && ' '}</Fragment>)}</>
}

function MatrixRows({section, matrix, width, comments}: {section: GarmentSection; matrix: SizeMatrix; width: number; comments: boolean}) {
  const { t } = useReceptionLanguage()
  const id = useId()
  const columns = matrix.designs.flatMap(({index, label, colours}) => colours.map(colour => ({...colour, index, label})))
  // Sections may have different numbers of designs. Keep the total in the same physical column.
  const span = (start: number, length = 1) => Math.floor((start + length) * width / columns.length) -
    Math.floor(start * width / columns.length)
  return <tbody>
    <tr className="rc-garment-audience"><th id={id} scope="rowgroup" colSpan={width + 2 + Number(comments)}>{t(section.label, audienceNames[section.label])}</th></tr>
    <tr className="rc-garment-design"><th scope="col" rowSpan={2}>{t('尺码', 'Size')}</th>
      {matrix.designs.map(({label, index, colours}) => <th key={index} id={`${id}-g${index}`}
        colSpan={span(columns.findIndex(column => column.index === index), colours.length)}>{label}</th>)}
      <th scope="col" rowSpan={2}>{t('合计', 'Total')}</th>
      {comments && <th scope="col" rowSpan={2}>Comments</th>}</tr>
    <tr className="rc-garment-colour">{columns.map(({colour}, i) =>
      <th key={i} id={`${id}-c${i}`} scope="col" colSpan={span(i)}>{colour || t('未注明衣色', 'Colour unspecified')}</th>)}</tr>
    {matrix.sizes.map((size, rowIndex) => {
      const rows = columns.flatMap(column => column.cells.get(size) ?? [])
      const rowId = `${id}-s${rowIndex}`
      return <tr key={size}><th id={rowId} scope="row">{size}</th>
        {columns.map(({cells, index}, i) => {
          const row = cells.get(size)
          return <td key={i} colSpan={span(i)} headers={`${id} ${rowId} ${id}-g${index} ${id}-c${i}`}>
            {row ? row.quantity ?? t('待核', 'To confirm') : '—'}</td>
        })}<td>{count(rows, t)}</td>
        {comments && <td className="rc-size-comments">{columns.map(({cells, label, colour}, i) => {
          const text = cells.get(size)?.comments?.trim()
          if (!text) return null
          const scope = [matrix.designs.length > 1 && label, colour || t('未注明衣色', 'Colour unspecified')].filter(Boolean).join(' / ')
          return <div key={i}>{columns.length > 1 && <strong>{scope} · </strong>}<SizeComments text={text}/></div>
        })}</td>}</tr>
    })}
    <tr className="rc-garment-subtotal"><th scope="row">{t(section.label, audienceNames[section.label])}{t('小计', ' subtotal')}</th>
      {columns.map(({cells}, i) => <td key={i} colSpan={span(i)}>{cells.size ? count([...cells.values()], t) : '—'}</td>)}
      <td>{groupCount(section.groups.map(({group}) => group), t)}</td>{comments && <td/>}</tr>
  </tbody>
}

function DetailRows({section, comments}: {section: GarmentSection; comments: boolean}) {
  const { t } = useReceptionLanguage()
  return <tbody>
    <tr className="rc-garment-audience"><th scope="rowgroup" colSpan={comments ? 5 : 4}>{t(section.label, audienceNames[section.label])}</th></tr>
    <tr className="rc-garment-design">{[t('款式 / 图案', 'Style / design'), t('衣服颜色', 'Garment colour'), t('尺码', 'Size'), t('数量', 'Quantity')].map(label => <th scope="col" key={label}>{label}</th>)}{comments && <th scope="col">Comments</th>}</tr>
    {section.groups.map(({group, index, label}) => <Fragment key={index}>
      {group.rows.length ? group.rows.map((row, i) => <tr key={i}>
        <th scope="row">{label}</th><td>{row.colour || t('未注明', 'Unspecified')}</td>
        <td>{row.size || t('未注明', 'Unspecified')}</td><td>{row.quantity ?? t('待核', 'To confirm')}</td>
        {comments && <td className="rc-size-comments"><SizeComments text={row.comments}/></td>}
      </tr>) : <tr><th scope="row">{label}</th><td colSpan={comments ? 4 : 3}>{t('尺码和数量待核', 'Sizes and quantities to confirm')}</td></tr>}
    </Fragment>)}
    <tr className="rc-garment-subtotal"><th scope="row" colSpan={3}>{t(section.label, audienceNames[section.label])}{t('小计', ' subtotal')}</th>
      <td>{groupCount(section.groups.map(({group}) => group), t)}</td>{comments && <td/>}</tr>
  </tbody>
}

export function CombinedGarmentTable({sections, catalogue}: {sections: GarmentSection[]; catalogue?: EstimateCatalogue}) {
  const { t } = useReceptionLanguage()
  const separate = sections.find(section => section.label === '单独统计')
  const garments = sections.filter(section => section !== separate)
  return <>
    {garments.length > 0 && <GarmentQuantityTable sections={garments} mixedProducts={!!separate} catalogue={catalogue}/>}
    {separate?.groups.map(({group, index, label}) => <section key={index} className="rc-tables">
      <table><caption>{label}</caption>
        <thead><tr><th scope="col">{t('颜色', 'Colour')}</th><th scope="col">{t('规格', 'Specification')}</th><th scope="col">{t('数量', 'Quantity')}</th>{hasComments(group) && <th scope="col">Comments</th>}</tr></thead>
        <tbody>{group.rows.map((row, i) => <tr key={i}>
          <td>{row.colour || '—'}</td><td>{row.size || '—'}</td><td>{row.quantity ?? t('待核', 'To confirm')}</td>
          {hasComments(group) && <td className="rc-size-comments"><SizeComments text={row.comments}/></td>}
        </tr>)}<tr className="rc-total"><th scope="row" colSpan={2}>{t('小计', ' subtotal')}</th><td>{count(group.rows, t)}</td>{hasComments(group) && <td/>}</tr></tbody>
      </table>
      {!!group.prints?.length && <p>{t('印花', 'Print')}　{printRequirements(group, catalogue, t)}</p>}
      {group.notes && <p className="rc-group-note">{group.notes}</p>}
    </section>)}
  </>
}

function GarmentQuantityTable({sections, mixedProducts, catalogue}: {
  sections: GarmentSection[]; mixedProducts: boolean; catalogue?: EstimateCatalogue
}) {
  const { t } = useReceptionLanguage()
  const mixedAudience = sections[0]?.label === '成人' && sections[1]?.label === '童装'
  const matrices = sections.map(section => !mixedAudience && section.groups.some(({group}) => group.presentation === 'rows')
    ? null : garmentSizeMatrix(section))
  const aligned = mixedAudience && matrices[0] && matrices[1] && alignAudienceMatrices(matrices[0], matrices[1])
  if (aligned) [matrices[0], matrices[1]] = aligned
  const useMatrix = matrices.every(matrix => matrix !== null)
  const width = useMatrix ? Math.max(...matrices.map(matrix => matrix.columnCount)) : 2
  const allGroups = sections.flatMap(section => section.groups)
  const comments = allGroups.some(({group}) => hasComments(group))
  const totalsByColour = aligned && sections.length === 2 && aligned[0].designs.flatMap((design, i) =>
    design.colours.map(({cells}, j) => count([...cells.values(), ...aligned[1].designs[i].colours[j].cells.values()], t)))
  return <div className="rc-tables rc-combined-garments">
    <table><caption>{t('服装数量明细（件）', 'Garment quantities (pcs)')}</caption>
      {comments && <colgroup><col span={width + 2}/><col style={{width: '44%'}}/></colgroup>}
      {sections.map((section, index) => useMatrix
        ? <MatrixRows key={section.label} section={section} matrix={matrices[index]!} width={width} comments={comments}/>
        : <DetailRows key={section.label} section={section} comments={comments}/>)}
      <tbody><tr className="rc-total"><th scope="row" colSpan={totalsByColour ? 1 : width + 1}>{mixedProducts ? t('服装合计', 'Garment total') : t('整单合计', 'Order total')}</th>
        {totalsByColour && totalsByColour.map((total, index) => <td key={index}>{total}</td>)}
        <td>{groupCount(allGroups.map(({group}) => group), t)}</td>{comments && <td/>}</tr></tbody>
    </table>
    <dl className="rc-garment-legend">{allGroups.map(({group, index, label}) =>
      <div key={index}><dt>{label}</dt>
        {group.pricingKind && group.pricingKind !== 'unlinked' && <dd>{garments[group.pricingKind]}</dd>}
        {group.prints?.length ? <dd>{t('印花', 'Print')}　{printRequirements(group, catalogue, t)}</dd> :
          group.pricingKind !== 'unlinked' && <dd>{group.prints ? t(garmentOnlyLabel, 'Garment only (printing excluded)') : t('印花规格待核', 'Print specifications to confirm')}</dd>}
        {group.notes && <dd className="rc-group-note">{group.notes}</dd>}
      </div>)}</dl>
  </div>
}

export function GarmentTables({layout}: {layout?: PrintLayout | null}) {
  const { t } = useReceptionLanguage()
  if (!layout?.groups.length) return null
  const sections = garmentSections(layout, t)
  if (sections) return <CombinedGarmentTable sections={sections}/>
  return <div className="rc-tables">{layout.groups.map((group, i) => {
    const columns = matrixColumns(group)
    const colours = [...new Set(group.rows.map(r => r.colour))]
    const showColour = colours.some(c => c.trim())
    const total = totalPieces(group.rows)
    const columnCount = (showColour ? 1 : 0) + (columns ? columns.length + 1 : 2)
    return <section key={i}><table>
      <caption>{group.heading}</caption>
      <thead><tr>{showColour && <th scope="col">{t('衣服颜色', 'Garment colour')}</th>}
        {columns ? columns.map(s => <th key={s} scope="col">{s}</th>) : <th scope="col">{t('尺码', 'Size')}</th>}
        <th scope="col">{columns ? t('小计（件）', 'Subtotal (pcs)') : t('数量（件）', 'Quantity (pcs)')}</th></tr></thead>
      <tbody>{columns ? colours.map(c => {
        const matching = group.rows.filter(r => r.colour === c)
        return <tr key={c}>{showColour && <th scope="row">{c || t('未注明', 'Unspecified')}</th>}
          {columns.map(s => {
            const row = matching.find(r => r.size === s)
            return <td key={s}>{row ? row.quantity ?? t('待核', 'To confirm') : '—'}</td>
          })}<td>{totalPieces(matching) ?? t('待核', 'To confirm')}</td></tr>
      }) : group.rows.map((r, j) => <tr key={j}>
        {showColour && <td>{r.colour || t('未注明', 'Unspecified')}</td>}<td>{r.size || t('未注明', 'Unspecified')}</td><td>{r.quantity ?? t('待核', 'To confirm')}</td></tr>)}
      <tr className="rc-total"><th scope="row" colSpan={columnCount - 1}>{t('合计', 'Total')}</th><td>{total === null ? t('待核', 'To confirm') : total + t(' 件', ' pcs')}</td></tr>
      </tbody></table>
      {group.notes && <p className="rc-group-note">{group.notes}</p>}
    </section>
  })}</div>
}
