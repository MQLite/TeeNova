import { expect, it } from 'vitest'
import { pastedPrices, updatePrices } from './pastedPrices'
import { blankWorksheet } from './worksheet'

it('reads each rates without a heading and keeps the customer group with its price', () => {
  const line = '$25 each adults, $20 each kids'
  const unitPrices = '$25 each adults\n$20 each kids'
  expect(pastedPrices(line)).toEqual({ unitPrices })
  expect(pastedPrices('Black tees\n' + line + ', Total Price $230, Deposit $50')).toEqual({
    unitPrices, totalPrice: 230, deposit: 50,
  })
  expect(pastedPrices('Unit Price: ' + line)).toEqual({ unitPrices })
  expect(pastedPrices('$25 each adults and kids, Total Price $250 and Deposit $50')).toEqual({
    unitPrices: '$25 each adults and kids', totalPrice: 250, deposit: 50,
  })
  expect(pastedPrices('Deposit $0\nAdults NZ$25.50 EACH\nKids $20 ea')).toEqual({
    unitPrices: 'Adults NZ$25.50 EACH\nKids $20 ea', deposit: 0,
  })
  expect(pastedPrices('Adult sizes M, L\nKids 10\nPaid $50, balance $180')).toEqual({})
})

it('reads bilingual labels, conditional rates, thousands, decimals and explicit zero', () => {
  expect(pastedPrices('单价：成人 $25/件\nUnit Price: Kids $15 each\n总金额 NZD 1,200.50，定金＝0')).toEqual({
    unitPrices: '成人 $25/件\nKids $15 each', totalPrice: 1200.5, deposit: 0,
  })
  expect(pastedPrices('unit price $20, TOTAL PRICE $200, Deposit NZ$50')).toEqual({
    unitPrices: '$20', totalPrice: 200, deposit: 50,
  })
})

it('does not infer amounts from quantities, payments, percentages, foreign currency or conflicting totals', () => {
  expect(pastedPrices('Total 12 shirts\nPaid $50 Cash\nPhone 021123456')).toEqual({})
  expect(pastedPrices('Total Price: $100\nTotal Price: $120\nDeposit 50%')).toEqual({ totalPrice: null, deposit: null })
  expect(pastedPrices('总价 USD 100\n订金 12.345')).toEqual({ totalPrice: null, deposit: null })
})

it('removes withdrawn prices while retaining unrelated worksheet edits', () => {
  const sheet = { ...blankWorksheet, deposit: 35, totalPrice: 130 }
  expect(updatePrices(sheet, {}, 'Sheet', { totalPrice: 130, deposit: 20 })).toMatchObject({ totalPrice: null, deposit: 35 })
})

it('keeps multiple rates together without absorbing unrelated lines or payment notes', () => {
  expect(pastedPrices('Adult Unit Price $25\nKids Unit Price $15\n0212345678')).toEqual({
    unitPrices: 'Adult $25\nKids $15',
  })
  expect(pastedPrices('Unit Prices:\nAdult $25/ea\nKids $15/ea\nPhone 021123456\nTotal Price: $400\nDeposit: $100, paid cash'))
    .toEqual({ unitPrices: 'Adult $25/ea\nKids $15/ea', totalPrice: 400, deposit: 100 })
  expect(pastedPrices('Unit Price\tTotal Price\tDeposit\n$20\t$100\t$0')).toEqual({
    unitPrices: '$20', totalPrice: 100, deposit: 0,
  })
})
