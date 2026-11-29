import { useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { ApiError } from '@/lib/api-client'
import { adminApiClient } from '@/lib/admin-client'

const acceptedTypes = ['image/png', 'application/pdf', 'image/jpeg', 'image/webp']
const accept = [...acceptedTypes, '.png', '.pdf', '.jpg', '.jpeg', '.jfif', '.webp'].join(',')
type Batch = { files: File[]; id: string; originalBytes: number; compressedFiles: string[] }
type UploadResult = { originalBytes: number; storedBytes: number; compressedFiles: string[] }
const mib = 1024 * 1024
const requestLimit = 48 * mib
const imageExtension = /\.(png|jpe?g|jfif|webp)$/i

function batchSize(files: File[]) {
  return files.reduce((total, file) => total + file.size, 0)
}

function displaySize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  return bytes < mib ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / mib).toFixed(1)} MiB`
}

function validate(files: File[]) {
  if (files.length > 10) return '每次最多可上传 10 份设计稿。'
  if (batchSize(files.filter(file => !imageExtension.test(file.name))) > requestLimit)
    return '每批上传最多 48 MiB，请分批上传或缩小 PDF。'
  for (const file of files) {
    if (!file.size) return file.name + ' 是空文件，请重新选择。'
    const genericType = !file.type || file.type === 'application/octet-stream'
    if (!acceptedTypes.includes(file.type) && !(genericType && /\.(png|pdf|jpe?g|jfif|webp)$/i.test(file.name))
      && !(/\.jfif$/i.test(file.name) && ['image/pjpeg', 'image/jfif'].includes(file.type)))
      return file.name + ' 格式不受支持，请选择 PNG、PDF、JPEG 或 WebP。'
  }
  return ''
}

async function fitRequest(batch: Batch): Promise<Batch> {
  let total = batchSize(batch.files)
  const files = [...batch.files]
  const compressedFiles: string[] = []
  const images = files.map((file, index) => ({ file, index }))
    .filter(({ file }) => imageExtension.test(file.name)).sort((a, b) => b.file.size - a.file.size)
  for (const { file, index } of images) {
    const image = await createImageBitmap(file)
    try {
      const scale = Math.min(1, 320 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error()
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const mime = /\.png$/i.test(file.name) ? 'image/png' : /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg'
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.6))
      if (!blob) throw new Error()
      if (blob.size < file.size) {
        // Browsers fall back to PNG if the requested encoder is unavailable.
        const name = blob.type === mime ? file.name : file.name.replace(imageExtension, '.png')
        files[index] = new File([blob], name, { type: blob.type })
        total -= file.size - blob.size
        compressedFiles.push(file.name)
      }
    } finally {
      image.close()
    }
    if (total <= requestLimit) return { ...batch, files, compressedFiles }
  }
  throw new Error()
}

export function ArtworkUpload({ path, onChanged, children }: {
  path: string; onChanged: () => void; children?: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const sending = useRef(false)
  const [batch, setBatch] = useState<Batch>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  async function upload(selected: Batch) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    setStatus(batchSize(selected.files) > 8 * mib
      ? `正在上传 ${selected.files.length} 份设计稿并自动压缩，请稍候…`
      : `正在上传 ${selected.files.length} 份设计稿…`)
    try {
      if (batchSize(selected.files) > requestLimit) {
        try {
          selected = await fitRequest(selected)
          setBatch(selected)
        } catch {
          setBatch(undefined)
          setStatus('')
          setError('未能将本批文件缩至 48 MiB，请检查图片或分批上传。')
          return
        }
      }
      const form = new FormData()
      form.append('uploadId', selected.id)
      selected.files.forEach((file, index) => form.append('file' + index, file))
      const result = await adminApiClient.post<UploadResult>(path + '/upload', form)
      setBatch(undefined)
      let message = `已上传 ${selected.files.length} 份设计稿。`
      const compressed = [...new Set([...selected.compressedFiles, ...(result?.compressedFiles ?? [])])]
      if (compressed.length) {
        message += `已压缩 ${compressed.join('、')}，本批从 ${displaySize(selected.originalBytes)} 减至 ${displaySize(result.storedBytes)}。`
      }
      setStatus(message)
      onChanged()
    } catch (e) {
      setStatus('')
      setError(e instanceof ApiError ? e.message : '上传未能确认，请重试。')
      if (e instanceof ApiError && e.status === 409) {
        setBatch(undefined)
        onChanged()
      } else if (e instanceof ApiError && [400, 413].includes(e.status)) {
        setBatch(undefined)
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  function select(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length || sending.current) return
    const invalid = validate(files)
    if (invalid) {
      setBatch(undefined)
      setStatus('')
      setError(invalid)
      return
    }
    const selected = { files, id: crypto.randomUUID(), originalBytes: batchSize(files), compressedFiles: [] }
    setBatch(selected)
    void upload(selected)
  }
  return <>
    <div className="rc-actions">
      <input hidden type="file" ref={input} multiple accept={accept} aria-label="选择本地设计稿" onChange={select}/>
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>上传本地设计稿</button>
      {children}
    </div>
    <small>PNG、PDF、JPEG、WebP · 每批最多 10 份，合计保存上限 8 MiB。超限图片和 PDF 可保存为缩略版，PDF 保留全部页面。</small>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="rc-error">{error}
      {batch && <button type="button" onClick={() => void upload(batch)}>重试上传</button>}</p>}
  </>
}
