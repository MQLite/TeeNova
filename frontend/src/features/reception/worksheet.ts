import { chineseText } from './language'
export interface SizeRow { colour: string; size: string; quantity: number | null; comments?: string | null }
export interface GarmentGroup {
  separateQuantity?: boolean | null
  pricingKind?: 'tee' | 'hoodie' | 'kidsTee' | 'kidsHoodie' | 'unlinked' | null
  prints?: {area: string; size: string}[] | null
  heading: string
  presentation: 'rows' | 'matrix'
  rows: SizeRow[]
  notes: string
}
export function countsSeparately(group: GarmentGroup) {
  // Older worksheets identify the product before the optional "| design" suffix.
  const product = group.heading.split(/[|｜]/, 1)[0]
  return group.separateQuantity ?? /(?<![a-z0-9])(?:badges?|business[\s-]*cards?|banners?|stickers?|labels?|signage)(?![a-z0-9])|徽章|胸章|胸牌|名片|横幅|横额|旗帜|贴纸|标签|标牌/i.test(product)
}

export interface PrintLayout { title: string; groups: GarmentGroup[]; unitPrices?: string | null }
export const paymentMethods = ['EFTPOS', 'Cash', 'Transfer'] as const
export const maxWorksheetPayments = 40
export interface WorksheetPayment { amount: number | null; method: typeof paymentMethods[number] | '' }

export function appendRecognizedPayments(current: readonly WorksheetPayment[], recognized: readonly WorksheetPayment[]) {
  const payments = [...current]
  for (const payment of recognized) {
    if (!payments.some(existing => existing.amount === payment.amount && existing.method === payment.method)) {
      payments.push(payment)
    }
  }
  return payments
}

export interface Worksheet {
  customer: string
  phone: string
  pickupDate: string
  instructions: string
  layout?: PrintLayout | null
  totalPrice?: number | null
  deposit?: number | null
  payments?: WorksheetPayment[]
}
export const blankWorksheet: Worksheet = { customer: '', phone: '', pickupDate: '', instructions: '' }
export const todayInAuckland = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

export function hasSheetContent(sheet: Worksheet) {
  return Boolean(sheet.customer.trim() || sheet.phone.trim() || sheet.pickupDate ||
    sheet.instructions.trim() || sheet.layout?.groups.length || sheet.layout?.unitPrices?.trim() ||
    sheet.totalPrice != null || sheet.deposit != null ||
    sheet.payments?.length)
}
export function missingSheetHeadings(layout?: PrintLayout | null, t = chineseText): string[] {
  if (!layout) return []
  const missing = layout.title.trim() ? [] : [t('工作单标题', 'worksheet title')]
  layout.groups.forEach((group, index) => {
    if (!group.heading.trim()) missing.push(t(`第 ${index + 1} 个服装分组的名称`, `name of garment group ${index + 1}`))
  })
  return missing
}

export function totalPieces(rows: SizeRow[]) {
  if (!rows.length || rows.some(row => row.quantity === null)) return null
  return rows.reduce((sum, row) => sum + (row.quantity ?? 0), 0)
}

// Preserve reply order. Fall back to one row per entry if pivoting would lose data or overflow A4.
export function matrixColumns(group: GarmentGroup) {
  if (group.presentation !== 'matrix') return null
  const sizes = [...new Set(group.rows.map(row => row.size))]
  const pairs = new Set(group.rows.map(row => JSON.stringify([row.colour, row.size])))
  return sizes.length <= 6 && sizes.every(s => s.trim()) && pairs.size === group.rows.length ? sizes : null
}
