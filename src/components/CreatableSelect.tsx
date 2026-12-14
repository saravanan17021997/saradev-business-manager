import { Check, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Button, Input, Select } from '@/components/ui'
import { useToast } from '@/components/ui/toast'

/** A dropdown with an "+ Add new…" option that creates the item inline. */
export function CreatableSelect({
  value,
  onChange,
  options,
  placeholder,
  createLabel,
  onCreate,
}: {
  value: string
  onChange: (id: string) => void
  options: { id: string; name: string; is_archived?: boolean }[]
  placeholder: string
  createLabel: string
  onCreate: (name: string) => Promise<string>
}) {
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  if (adding) {
    const save = async () => {
      if (!name.trim()) return
      setBusy(true)
      try {
        const id = await onCreate(name.trim())
        onChange(id)
        setAdding(false)
        setName('')
      } catch (e) {
        toast.error((e as Error).message)
      } finally {
        setBusy(false)
      }
    }
    return (
      <div className="flex gap-2">
        <Input autoFocus value={name} placeholder={createLabel} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }} />
        <Button type="button" size="md" loading={busy} onClick={save} icon={<Check className="h-4 w-4" />} aria-label="Save" />
        <Button type="button" variant="ghost" onClick={() => setAdding(false)} icon={<X className="h-4 w-4" />} aria-label="Cancel" />
      </div>
    )
  }

  const visible = options.filter((o) => !o.is_archived || o.id === value)
  return (
    <div className="flex gap-2">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {visible.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </Select>
      <Button type="button" variant="secondary" onClick={() => setAdding(true)} icon={<Plus className="h-4 w-4" />} title={createLabel} />
    </div>
  )
}
