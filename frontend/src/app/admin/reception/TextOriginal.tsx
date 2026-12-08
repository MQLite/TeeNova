import { useReceptionLanguage } from './ReceptionLanguage'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { sourceContentUrl } from '@/api/ai-order-imports'
import { MAX_RECEPTION_TEXT_LENGTH, type CaptureRequest, type PhotoSource } from '@/features/reception/recognize'

function useStoredText(source?: PhotoSource | null) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ source: PhotoSource; attempt: number; text?: string }>()
  useEffect(() => {
    if (!source) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    async function load(reference: PhotoSource) {
      try {
        const url = sourceContentUrl(reference.importId, reference.documentId)
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error()
        const text = await response.text()
        if (!controller.signal.aborted) setResult({ source: reference, attempt, text })
      } catch {
        if (!controller.signal.aborted) setResult({ source: reference, attempt })
      }
    }
    void load(source)
    return () => controller.abort()
  }, [source, attempt])
  const current = result && result.source === source && result.attempt === attempt ? result : undefined
  return {
    text: current?.text, loading: !!source && !current, failed: !!current && current.text === undefined,
    retry: () => setAttempt(n => n + 1),
  }
}

export function useTextOriginal() {
  const [source, setSource] = useState<PhotoSource | null>()
  const [draft, setDraft] = useState<string>()
  const job = useRef<CaptureRequest>()
  const stored = useStoredText(draft === undefined ? source : undefined)
  const text = draft ?? stored.text ?? ''
  const oversized = text.length > MAX_RECEPTION_TEXT_LENGTH
  const valid = !oversized && !!text.trim()
  const openSource = useCallback((reference?: PhotoSource | null) => {
    job.current = undefined
    setDraft(undefined)
    // Every reopen checks current retention even when it points to the same document.
    setSource(reference && { ...reference })
  }, [])
  function edit(value: string) {
    job.current = undefined
    setDraft(value)
  }
  function capture() {
    return job.current ??= { key: crypto.randomUUID(), text, source: draft === undefined ? source ?? undefined : undefined }
  }
  return {
    ...stored, text, source, oversized, valid, edited: draft !== undefined,
    hasOriginal: !!source || !!draft, openSource, edit, capture,
  }
}

type TextView = ReturnType<typeof useStoredText>

function TextLoadStatus({ value }: { value: TextView }) {
  const { t } = useReceptionLanguage()
  if (value.loading) return <p role="status">{t('正在读取文字原稿…', 'Loading original text…')}</p>
  if (value.failed) return <div><p role="status">{t('文字原稿暂时无法读取。', 'Original text is temporarily unavailable.')}</p>
    <button type="button" onClick={value.retry}>{t('重新读取原文', 'Reload original text')}</button></div>
  return null
}

export function TextEditor({ value, disabled, onChange }: {
  value: ReturnType<typeof useTextOriginal>; disabled: boolean; onChange: (text: string) => void
}) {
  const { t } = useReceptionLanguage()
  if (value.loading || value.failed) return <>
    <TextLoadStatus value={value}/>
    {value.failed && <button disabled={disabled} onClick={() => onChange('')}>{t('粘贴替换原文', 'Paste replacement text')}</button>}
  </>
  return <div className="rc-text-editor">
    <label>{t('客户需求原文', 'Original customer request')}<textarea rows={9} value={value.text} disabled={disabled}
      aria-invalid={value.oversized} aria-describedby="rc-text-prices rc-text-limit"
      placeholder={t('粘贴聊天记录、邮件或尺码表', 'Paste chat messages, an email or a size chart')} onChange={e => onChange(e.target.value)}/></label>
    <p id="rc-text-prices">{t('金额可直接写在原文中，缺少的项目可省略。生成后可在工作单中核对和修改。',
      'Include any known prices in the text. You can review and edit them on the work order.')}</p>
    <small>{t('例如「$25 each adults, $20 each kids」。总价和订金可另写在原文中，如「总价 $230，订金 $50」。',
      'Example — $25 each adults, $20 each kids. You can also include Total Price $230 and Deposit $50.')}</small>
    <p id="rc-text-limit" className={value.oversized ? 'rc-error' : undefined}>
      {value.oversized && t('原文超过上限，请缩短后再提交。', 'Text exceeds the limit. Shorten it before submitting.')}{value.text.length} / {MAX_RECEPTION_TEXT_LENGTH}
    </p>
  </div>
}

export function OriginalText({ value }: { value: TextView }) {
  const { t } = useReceptionLanguage()
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  return <section className="rc-paper rc-text-original" aria-label={t('文字原稿', 'Original text')}>
    <h2 className="rc-paperhead">{t('文字原稿', 'Original text')}</h2>
    <button aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? t('收起文字原稿', 'Hide original text') : t('展开文字原稿', 'Show original text')}</button>
    <div id={id} className={expanded ? undefined : 'rc-text-folded'}>
      {value.loading || value.failed ? <TextLoadStatus value={value}/> : <pre tabIndex={0}>{value.text}</pre>}
    </div>
  </section>
}

export function StoredOriginalText({ source }: { source: PhotoSource }) {
  const value = useStoredText(source)
  return <OriginalText value={value}/>
}
