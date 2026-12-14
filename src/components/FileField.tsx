import { FileText, Upload, X } from 'lucide-react'
import { useRef } from 'react'
import { useToast } from '@/components/ui/toast'
import { validateDocument } from '@/lib/storage'

/** Pick one invoice/receipt (image or PDF). Uploaded by the parent on save. */
export function FileField({ file, onChange, label = 'Attach photo or PDF' }: { file: File | null; onChange: (f: File | null) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const toast = useToast()
  return (
    <div>
      {file ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
          <FileText className="h-4 w-4 text-brand-600" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <button type="button" onClick={() => onChange(null)} className="text-slate-400 hover:text-slate-600" aria-label="Remove file"><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <button type="button" onClick={() => ref.current?.click()}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-sm font-semibold text-slate-500 hover:border-brand-400 hover:text-brand-600">
          <Upload className="h-4 w-4" /> {label}
        </button>
      )}
      <input ref={ref} type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const err = validateDocument(f)
          if (err) return toast.error(err)
          onChange(f)
        }} />
    </div>
  )
}
