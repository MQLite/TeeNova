import { redirect } from 'next/navigation'
import { getAdminRole } from '@/lib/auth'
import { PendingGmailArtwork } from '../PendingGmailArtwork'
import { ReceptionFrame, ReceptionLanguageProvider } from '../ReceptionLanguage'
import '../reception.css'

export const metadata = { title: { absolute: '待关联设计稿 · 接待工作台' } }

export default async function PendingPage() {
  if (await getAdminRole() !== 'Admin') redirect('/admin')
  return <ReceptionLanguageProvider><ReceptionFrame backToQueue>
    <div className="rc-body"><PendingGmailArtwork /></div>
  </ReceptionFrame></ReceptionLanguageProvider>
}
