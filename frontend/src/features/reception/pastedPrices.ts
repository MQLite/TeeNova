import type { Worksheet, WorksheetPayment } from './worksheet'
import type { RecognitionSourceNote } from './materials'

type Prices = { unitPrices?: string; totalPrice?: number | null; deposit?: number | null }
const labels = /(?<![a-z])(?:unit\s*prices?|total\s*(?:price|amount)|deposit)(?![a-z])|单价(?:明细)?|总价(?:格)?|总金额|订金|定金/gi
const amount = /^(?:NZD\s*)?(?:NZ\s*)?\$?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:NZD|元)?$/i

// A two-row spreadsheet paste can put the labels above their values.
function expandPriceTable(text: string) {
  const rows = text.trim().split(/\r?\n/)
  if (rows.length !== 2) return text
  const headers = rows[0].split('\t')
  const values = rows[1].split('\t')
  if (headers.length < 2 || headers.length !== values.length ||
      !headers.every(header => header.trim().match(labels)?.[0] === header.trim())) return text
  return headers.map((header, i) => header + ': ' + values[i]).join('\n')
}

const eachRate = /(?:NZD\s*\$?|(?:NZ\s*)?\$)\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*\/?\s*(?:each|ea)\b/i
const otherCharge = /^(?:paid|payment|balance|shipping|freight|已付|余额|尾款|运费)/i

function priceLines(text: string) {
  return text.split(/\r?\n|[;。|]/).flatMap(line =>
    eachRate.test(line) ? line.split(/,(?!\d{3}\b)|\s+(?:and|&|\/)\s+(?=[^,]*?(?:\$|NZD))/i) : [line]
  ).map(line => line.replace(/\s+and\s*$/i, '').replace(/[\s,/&.]+$/, '').trim())
}

// An explicit per-item amount is enough to identify a rate without a heading.
// Keep its original wording so the audience or garment stays with the amount.
export function pastedPrices(text: string): Prices {
  const prices: Prices = {}
  const rates = new Set<string>()
  const normalized = expandPriceTable(text.normalize('NFKC'))
  const matches = Array.from(normalized.matchAll(labels))
  const collectEach = (lines: string[]) => {
    for (const line of lines) {
      if (eachRate.test(line) && !otherCharge.test(line)) rates.add(line)
    }
  }
  collectEach(priceLines(normalized.slice(0, matches[0]?.index)))
  matches.forEach((match, i) => {
    const label = match[0]
    const lines = priceLines(normalized.slice(match.index! + label.length, matches[i + 1]?.index)
      .replace(/^\s*(?:\(NZD\))?\s*[:=]?\s*/i, ''))
    const value = lines[0]
    if (!value) return
    if (/^(unit|单价)/i.test(label)) {
      const start = normalized.lastIndexOf('\n', match.index!) + 1
      const prefix = normalized.slice(start, match.index).trim()
      const scope = prefix.length <= 80 && !prefix.match(labels) && !/[:,;|&$]/.test(prefix) ? prefix : ''
      for (const [index, line] of lines.entries()) {
        // Only the first value can be a bare number. Subsequent lines can be
        // phone numbers, quantities or roster identifiers.
        if (!(index === 0 && amount.test(line)) && !/(?:\$|NZD)\s*\d|\d\s*(?:元|\/件|each\b)/i.test(line)) break
        if (otherCharge.test(line)) break
        rates.add(scope ? scope + ' ' + line : line)
      }
      return
    }
    collectEach(lines.slice(1))
    const field = /^(deposit|订金|定金)/i.test(label) ? 'deposit' : 'totalPrice'
    const money = value.replace(/,\s*(?:paid|cash|eftpos|transfer|已付|现金).*$/i, '').trim()
    const digits = amount.exec(money)?.[1]
    if (!digits && !/^[\d.]+\s*%$|[€£¥]|\b(?:USD|AUD|CNY|EUR|GBP)\b|^\$?[\d,.]+$/i.test(money)) return
    const number = digits ? Number(digits.replaceAll(',', '')) : NaN
    const valid = number <= 99999999.99 ? number : null
    prices[field] = field in prices && prices[field] !== valid ? null : valid
  })
  const unitPrices = [...rates].join('\n')
  if (unitPrices && unitPrices.length <= 4000) prices.unitPrices = unitPrices
  return prices
}

export function firstRecognitionPrices(prices: Prices, payments: readonly WorksheetPayment[], total?: number | null): Prices {
  if (!payments.length) return prices
  let cents = 0
  for (const payment of payments) {
    if (payment.amount == null) return prices
    cents += Math.round(payment.amount * 100)
  }
  const paid = cents / 100
  // A null pasted total was explicitly rejected (e.g. conflicting totals or a foreign currency).
  return { totalPrice: total ?? paid, ...prices, deposit: paid }
}

export function reviewPrices(prices: Prices, notes: RecognitionSourceNote[]): Prices {
  const safe = { ...prices }
  for (const note of notes) {
    if (note.kind === 'multipleCustomers') return {}
    if (!['conflict', 'correction', 'uncertain'].includes(note.kind)) continue
    if (/deposit|订金|定金/i.test(note.field)) delete safe.deposit
    if (/total|总价|总金额/i.test(note.field)) delete safe.totalPrice
    if (/unit|单价/i.test(note.field)) delete safe.unitPrices
    if (/^(amounts?|prices?|金额|价格)$/i.test(note.field)) return {}
  }
  return safe
}

// Editing the source only changes fields whose labels changed. Removing a
// label clears its previous automatic value but keeps a later manual edit.
export function updatePrices(sheet: Worksheet, next: Prices, title: string, previous: Prices = {}): Worksheet {
  const result = { ...sheet }
  for (const key of ['totalPrice', 'deposit'] as const) {
    if (next[key] === previous[key]) continue
    if (next[key] !== undefined || sheet[key] === previous[key]) result[key] = next[key] ?? null
  }
  if (next.unitPrices !== previous.unitPrices && (next.unitPrices || sheet.layout?.unitPrices === previous.unitPrices)) {
    result.layout = { ...(sheet.layout ?? { title, groups: [] }), unitPrices: next.unitPrices ?? null }
  }
  return result
}

export function restorePrices(sheet: Worksheet, saved: Pick<Worksheet, 'layout' | 'totalPrice' | 'deposit'>, pasted: Prices) {
  const result = { ...sheet }
  for (const key of ['totalPrice', 'deposit'] as const) {
    if (sheet[key] == null || sheet[key] === pasted[key]) result[key] = saved[key]
  }
  if (sheet.layout && (!sheet.layout.unitPrices || sheet.layout.unitPrices === pasted.unitPrices)) {
    result.layout = { ...sheet.layout, unitPrices: saved.layout?.unitPrices }
  }
  return result
}
