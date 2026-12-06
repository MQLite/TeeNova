import { recognitionLabels, type RecognitionField } from './mergeRecognition'

export type ReceptionTranslate = (chinese: string, english: string) => string
export const chineseText: ReceptionTranslate = chinese => chinese

const englishFields: Record<RecognitionField, string> = {
  customer: 'Customer name', phone: 'Phone', pickupDate: 'Expected pickup date',
  instructions: 'Production notes', totalPrice: 'Total price (NZD)', deposit: 'Deposit (NZD)',
  title: 'Worksheet title', groups: 'Garment groups', payments: 'Payments received', unitPrices: 'Unit prices',
}

export function fieldLabel(field: RecognitionField, t: ReceptionTranslate) {
  return t(recognitionLabels[field], englishFields[field])
}
