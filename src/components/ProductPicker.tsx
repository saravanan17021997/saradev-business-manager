import { ChevronDown, Search } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clsx } from '@/components/ui'
import { qty } from '@/lib/format'
import type { ProductView } from '@/lib/types'
import { ProductThumb } from '@/pages/ProductsPage'

/** Searchable product dropdown (by name, SKU or colour) showing photo and stock. */
export function ProductPicker({
  products,
  value,
  onChange,
  placeholder = 'Search product…',
}: {
  products: ProductView[]
  value: string
  onChange: (p: ProductView) => void
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null)
  const selected = products.find((p) => p.id === value)

  // The list is drawn in a portal on top of everything, so cards, scroll areas
  // and pop-up windows can never hide or cut it off.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const up = window.innerHeight - r.bottom < 340 && r.top > window.innerHeight - r.bottom
      setPos({ left: r.left, top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 280), up })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase()
    return products
      .filter((p) => !p.is_archived)
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || (p.color ?? '').toLowerCase().includes(s))
      .slice(0, 50)
  }, [products, q])

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm hover:border-slate-300 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10">
        {selected ? (
          <>
            <ProductThumb url={selected.primary_image_url} className="h-6 w-6 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{selected.name}</span>
            <span className="text-xs text-slate-400">{selected.sku}</span>
          </>
        ) : (
          <span className="flex-1 text-slate-400">{placeholder}</span>
        )}
        <ChevronDown className="h-4 w-4 text-slate-400" />
      </button>
      {open && pos && createPortal(
        <div ref={panelRef} style={{ left: pos.left, top: pos.top, width: pos.width, transform: pos.up ? 'translateY(-100%)' : undefined }}
          className="fixed z-[70] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="relative border-b border-slate-100">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type name, SKU or colour"
              className="h-10 w-full pl-9 pr-3 text-sm focus:outline-none" />
          </div>
          <div className="max-h-72 overflow-y-auto">
            {matches.length === 0 && <div className="px-3 py-4 text-center text-sm text-slate-400">No products found</div>}
            {matches.map((p) => (
              <button type="button" key={p.id}
                onClick={() => { onChange(p); setOpen(false); setQ('') }}
                className={clsx('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50', p.id === value && 'bg-brand-50')}>
                <ProductThumb url={p.primary_image_url} className="h-8 w-8 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{p.name}</span>
                  <span className="block text-xs text-slate-400">{p.sku}{p.color ? ` · ${p.color}` : ''}</span>
                </span>
                <span className={clsx('text-xs font-semibold', p.available_qty <= 0 ? 'text-rose-500' : 'text-slate-500')}>
                  {qty(p.available_qty)} in stock
                </span>
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
