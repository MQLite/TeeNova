'use client'

import { useEffect, useState } from 'react'
import { adminApiClient } from '@/lib/admin-client'
import { useReceptionLanguage } from './ReceptionLanguage'
import './desk-notice.css'

type Notice = { count: number; latest: number }
const dismissedKey = 'teenova.reception.pendingNotice.dismissedThrough'

export function PendingNotice() {
  const {t} = useReceptionLanguage()
  const [notice, setNotice] = useState<Notice>()
  const [dismissed, setDismissed] = useState(0)
  useEffect(() => {
    try { setDismissed(Number(sessionStorage.getItem(dismissedKey)) || 0) } catch { /* Storage is optional. */ }
    const request = new AbortController()
    let loading = false
    async function refresh() {
      if (loading || document.visibilityState === 'hidden') return
      loading = true
      try {
        const updated = await adminApiClient.get<Notice>('/api/gmail-reception/pending/notice', {}, { signal: request.signal })
        if (!request.signal.aborted) setNotice(updated)
      } catch { /* Retry on focus or the next refresh. */ }
      finally { loading = false }
    }
    void refresh()
    const timer = window.setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      request.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  if (!notice?.count || notice.latest <= dismissed) return null
  function dismiss() {
    const latest = notice!.latest
    setDismissed(latest)
    try { sessionStorage.setItem(dismissedKey, String(latest)) } catch { /* Keep the in-page dismissal. */ }
  }
  return <aside className="rc-pending-notice" aria-label={t('待关联设计稿提醒', 'Unlinked artwork notification')}>
    <strong>{t(`有 ${notice.count} 份待关联设计稿`, `${notice.count} ${notice.count === 1 ? 'artwork file needs' : 'artwork files need'} linking`)}</strong>
    <a href="/admin/reception/pending">{t('查看设计稿', 'View artwork')}</a>
    <button type="button" onClick={dismiss} aria-label={t('关闭待关联设计稿提醒', 'Dismiss unlinked artwork notification')}>{t('关闭提示', 'Dismiss')}</button>
  </aside>
}
