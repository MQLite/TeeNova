'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { deleteSheet, type SavedSheet } from './sheets'
import { adminApiClient } from '@/lib/admin-client'
import { ApiError } from '@/lib/api-client'
import type { Artwork } from './ArtworkPreview'
import { receptionMessage, useReceptionLanguage } from './ReceptionLanguage'
import './desk-notice.css'

export function DeleteSheetButton({ sheet, dirty, disabled, onDeleted, signaturePending }: {
  sheet: SavedSheet; dirty: boolean; disabled: boolean; onDeleted: () => void; signaturePending?: boolean
}) {
  const {t} = useReceptionLanguage()
  return <ConfirmDelete label={t('删除工单', 'Delete work order')} heading={t('确认删除这张工单？', 'Delete this work order?')} disabled={disabled} onDeleted={onDeleted}
    detail={t('删除后，已关联的设计稿将自动退回「待关联设计稿」，可以重新关联。', 'Linked files will return to Unlinked artwork and can be linked to another order.')}
    remove={() => deleteSheet(sheet.id, sheet.version)}>
    <p><strong>{sheet.customer || t('未填写姓名', 'Name missing')}</strong> · #{sheet.id.slice(0, 8)}</p>
    {signaturePending && <p>{t('签名尚未保存完毕。', 'The signature has not finished saving.')}</p>}
    {dirty && <p>{t('当前未保存的修改会丢失。', 'Unsaved changes will be lost.')}</p>}
  </ConfirmDelete>
}

export function DeleteArtworkButton({ name, source, path, onDeleted, onConflict, disabled }: {
  name: string; source?: Artwork['source']; path: string; onDeleted: () => void; onConflict?: () => void; disabled?: boolean
}) {
  const {t} = useReceptionLanguage()
  return <ConfirmDelete label={t('删除设计稿', 'Delete artwork')} heading={t('确认删除这份设计稿？', 'Delete this artwork?')} disabled={disabled}
    detail={source === 'history' ? t('只删除此副本，其他工单的设计稿会保留。', 'Only this copy will be removed. Artwork on other orders will be kept.') :
      source === 'upload' ? t('这份设计稿将从网站移除。', 'This artwork will be removed from the site.') : t('这份设计稿将从网站移除。Gmail 原邮件和附件会保留。', 'This artwork will be removed from the site. The original Gmail message and attachments will be kept.')}
    remove={() => adminApiClient.delete<void>(path)} onConflict={onConflict} onDeleted={onDeleted}>
    <p><strong>{name}</strong></p>
  </ConfirmDelete>
}

function ConfirmDelete({ label, heading, disabled, onDeleted, onConflict, detail, remove, children }: {
  label: string; heading: string; disabled?: boolean; onDeleted: () => void; detail: string;
  remove: () => Promise<void>; onConflict?: () => void; children: ReactNode
}) {
  const {t, language} = useReceptionLanguage()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function confirmDelete() {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await remove()
      dialog.current?.close()
      onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败，请稍后重试。')
      if (e instanceof ApiError && e.status === 409) onConflict?.()
    } finally { pending.current = false; setSaving(false) }
  }
  return <>
    <button type="button" className="rc-delete" disabled={disabled} onClick={() => {
      setError('')
      dialog.current?.showModal()
    }}>{label}</button>
    <dialog ref={dialog} role="alertdialog" aria-labelledby={id} aria-describedby={id + '-detail'}
      className="rc-delete-dialog" onCancel={e => { if (pending.current) e.preventDefault() }}>
      <h2 id={id}>{heading}</h2>
      {children}
      <p id={id + '-detail'}>{detail}</p>
      {error && <p role="alert" className="rc-error">{receptionMessage(error, language)}</p>}
      <div className="rc-actions rc-end">
        <button type="button" autoFocus disabled={saving} onClick={() => dialog.current?.close()}>{t('取消', 'Cancel')}</button>
        <button type="button" className="rc-delete-confirm" disabled={saving} onClick={() => void confirmDelete()}>
          {saving ? t('正在删除…', 'Deleting…') : t('确认删除', 'Confirm deletion')}</button>
      </div>
    </dialog>
  </>
}
