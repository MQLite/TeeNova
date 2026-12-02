import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { GarmentEditor } from './GarmentEditor'
import { ReceptionLanguageProvider, ReceptionLanguageSwitch } from './ReceptionLanguage'

it('switches garment controls while preserving the customer’s design description', () => {
  render(<ReceptionLanguageProvider><ReceptionLanguageSwitch/><GarmentEditor
    layout={{title: '客户的标题', groups: []}} onChange={() => {}}/></ReceptionLanguageProvider>)
  expect(screen.getByLabelText('工作单标题')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', {name: /English/}))
  expect((screen.getByLabelText('Worksheet title') as HTMLInputElement).value).toBe('客户的标题')
})
