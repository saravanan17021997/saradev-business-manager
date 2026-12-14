import { useQueryClient } from '@tanstack/react-query'
import { Camera, ImagePlus, RefreshCw, Star, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, clsx } from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { useProductImages } from '@/lib/api'
import { removeProductImage, replaceProductImage, setPrimaryImage } from '@/lib/productImages'
import { validateImage } from '@/lib/storage'
import type { ProductImage } from '@/lib/types'

/**
 * Shows saved photos (edit mode) with Make main / Replace / Delete,
 * plus new photos waiting to be uploaded when the form is saved.
 */
export function ImageManager({
  productId,
  pending,
  onPendingChange,
}: {
  productId?: string
  pending: File[]
  onPendingChange: (files: File[]) => void
}) {
  const toast = useToast()
  const qc = useQueryClient()
  const { data: saved = [] } = useProductImages(productId)
  const addRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const [replacing, setReplacing] = useState<ProductImage | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const previews = useMemo(() => pending.map((f) => URL.createObjectURL(f)), [pending])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['product_images', productId] })
    qc.invalidateQueries({ queryKey: ['products'] })
  }

  const onAdd = (list: FileList | null) => {
    if (!list) return
    const ok: File[] = []
    for (const f of Array.from(list)) {
      const err = validateImage(f)
      if (err) toast.error(err)
      else ok.push(f)
    }
    if (saved.length + pending.length + ok.length > 10) {
      toast.error('Maximum 10 photos per product')
      return
    }
    onPendingChange([...pending, ...ok])
  }

  const run = async (id: string, fn: () => Promise<void>, done: string) => {
    setBusyId(id)
    try {
      await fn()
      toast.success(done)
      refresh()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {saved.map((img) => (
          <div key={img.id} className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <img src={img.url} alt="" className={clsx('h-full w-full object-cover', busyId === img.id && 'opacity-40')} />
            {img.is_primary && <Badge tone="blue" className="absolute left-1.5 top-1.5">Main</Badge>}
            <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 bg-gradient-to-t from-slate-900/70 to-transparent p-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
              {!img.is_primary && (
                <button type="button" title="Make main photo" className="rounded-lg bg-white/90 p-1.5 text-slate-700 hover:bg-white"
                  onClick={() => run(img.id, () => setPrimaryImage(img), 'Main photo updated')}>
                  <Star className="h-3.5 w-3.5" />
                </button>
              )}
              <button type="button" title="Replace photo" className="rounded-lg bg-white/90 p-1.5 text-slate-700 hover:bg-white"
                onClick={() => { setReplacing(img); replaceRef.current?.click() }}>
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button type="button" title="Delete photo" className="rounded-lg bg-white/90 p-1.5 text-rose-600 hover:bg-white"
                onClick={() => {
                  if (confirm('Delete this photo?')) run(img.id, () => removeProductImage(img), 'Photo deleted')
                }}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}

        {pending.map((f, i) => (
          <div key={previews[i]} className="relative aspect-square overflow-hidden rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/40">
            <img src={previews[i]} alt={f.name} className="h-full w-full object-cover" />
            <Badge tone="amber" className="absolute left-1.5 top-1.5">Not saved</Badge>
            <button type="button" onClick={() => onPendingChange(pending.filter((_, j) => j !== i))}
              className="absolute right-1.5 top-1.5 rounded-full bg-white/90 p-1 text-slate-600 shadow hover:bg-white" title="Remove">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        <button type="button" onClick={() => addRef.current?.click()}
          className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-white/60 text-slate-500 transition hover:border-brand-400 hover:text-brand-600">
          <ImagePlus className="h-6 w-6" />
          <span className="text-xs font-semibold">Add photos</span>
          <span className="text-[10px] text-slate-400">from gallery</span>
        </button>

        <button type="button" onClick={() => cameraRef.current?.click()}
          className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-white/60 text-slate-500 transition hover:border-brand-400 hover:text-brand-600">
          <Camera className="h-6 w-6" />
          <span className="text-xs font-semibold">Take photo</span>
          <span className="text-[10px] text-slate-400">with camera</span>
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-400">
        JPG, PNG, WEBP or phone camera photos · up to 10 photos · large phone photos are resized automatically. The first photo becomes the main photo.
      </p>

      <input ref={addRef} type="file" accept="image/*" multiple hidden
        onChange={(e) => { onAdd(e.target.files); e.target.value = '' }} />
      {/* capture opens the phone's back camera directly */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { onAdd(e.target.files); e.target.value = '' }} />
      <input ref={replaceRef} type="file" accept="image/*" hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f || !replacing) return
          const err = validateImage(f)
          if (err) return toast.error(err)
          const img = replacing
          setReplacing(null)
          run(img.id, () => replaceProductImage(img, f), 'Photo replaced')
        }} />
      {pending.length > 0 && productId && (
        <div className="mt-2 text-xs font-semibold text-amber-600">New photos upload when you click Save.</div>
      )}
    </div>
  )
}
