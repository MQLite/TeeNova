import { useCallback, useEffect, useRef, useState } from 'react'
import { fallbackMaterialLimits, fetchMaterialLimits, materialValidation, newMaterialItems, restoreMaterialItems,
  type MaterialItem, type MaterialStatus, type MaterialsJob, type SavedMaterials } from '@/features/reception/materials'

export function useReceptionMaterials(editing: boolean) {
  const [active, setActive] = useState(false)
  const [items, setItems] = useState<MaterialItem[]>([])
  const [description, setDescription] = useState('')
  const [saved, setSaved] = useState<SavedMaterials | null>()
  const [limits, setLimits] = useState(fallbackMaterialLimits)
  const [edited, setEdited] = useState(false)
  const [statuses, setStatuses] = useState<Record<string, MaterialStatus>>({})
  const [selectionErrors, setSelectionErrors] = useState<string[]>([])
  const batch = useRef<MaterialsJob>()
  // Editable originals are stored with the sheet. Their snapshots belong only to the recognition request.
  const combined = useRef<MaterialsJob>()

  useEffect(() => {
    if (!editing) return
    const controller = new AbortController()
    fetchMaterialLimits(controller.signal).then(value => {
      if (!controller.signal.aborted && value.maxFiles > 0) setLimits(value)
    }).catch(() => {})
    return () => controller.abort()
  }, [editing])

  const openSource = useCallback((source?: SavedMaterials | null) => {
    batch.current = undefined
    combined.current = undefined
    setSaved(source)
    setActive(!!source)
    setItems(restoreMaterialItems(source))
    setDescription(source?.description ?? '')
    setEdited(false)
    setStatuses({})
    setSelectionErrors([])
  }, [])

  function changed() {
    batch.current = undefined
    combined.current = undefined
    setStatuses({})
    setEdited(true)
  }

  function add(files: File[], method: MaterialItem['method']) {
    const result = newMaterialItems(files, items, limits, description, method)
    setSelectionErrors(result.errors)
    if (!result.items.length) return false
    changed()
    setItems([...items, ...result.items])
    return true
  }

  function remove(key: string) {
    changed()
    setSelectionErrors([])
    setItems(items.filter(item => item.key !== key))
  }

  function setNote(value: string) {
    changed()
    setDescription(value)
  }

  function getJob() {
    return batch.current ??= { key: crypto.randomUUID(), items, description, source: edited ? undefined : saved ?? undefined }
  }

  function withOriginals(files: File[]) {
    const additional = newMaterialItems(files, items, limits, description)
    if (additional.errors.length) throw new Error(additional.errors.join('\n'))
    const all = [...items, ...additional.items]
    const error = materialValidation(all, description, limits)
    if (error) throw new Error(error)
    return combined.current = { key: crypto.randomUUID(), items: all, description }
  }

  function report(job: MaterialsJob, signal?: AbortSignal) {
    return (key: string, status: MaterialStatus) => {
      if ((batch.current === job || combined.current === job) && !signal?.aborted)
        setStatuses(current => ({ ...current, [key]: status }))
    }
  }

  function acknowledge(source?: SavedMaterials | null) {
    setSaved(source)
    setEdited(false)
  }

  function documentId(item: MaterialItem) {
    return combined.current?.uploaded?.get(item.key)?.id ?? batch.current?.uploaded?.get(item.key)?.id ?? item.saved?.id
  }

  return { active, setActive, items, description, limits, edited, statuses, selectionErrors, add, remove, setNote,
    validation: materialValidation(items, description, limits), openSource, getJob, report, acknowledge, documentId,
    combined, withOriginals, invalidateOriginals: () => { combined.current = undefined; setStatuses({}) } }
}
