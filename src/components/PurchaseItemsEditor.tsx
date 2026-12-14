import { Plus, Trash2 } from 'lucide-react'
import { Button, Field, Input, MoneyInput } from '@/components/ui'
import { num } from '@/lib/calc'
import { money } from '@/lib/format'
import type { ProductView } from '@/lib/types'
import { ProductPicker } from './ProductPicker'

export interface PurchaseLine {
  key: string
  product_id: string
  quantity: string
  purchase_rate: string
  nlc_per_piece: string
}

export const newPurchaseLine = (): PurchaseLine => ({
  key: crypto.randomUUID(),
  product_id: '',
  quantity: '',
  purchase_rate: '',
  nlc_per_piece: '',
})

export function linesTotal(lines: PurchaseLine[]) {
  return lines.reduce((a, l) => a + (num(l.quantity) ?? 0) * (num(l.purchase_rate) ?? 0), 0)
}

export function validateLines(lines: PurchaseLine[]): string | null {
  for (const [i, l] of lines.entries()) {
    if (!l.product_id) return `Line ${i + 1}: choose a product`
    const q = num(l.quantity)
    if (q === null || q <= 0 || !Number.isInteger(q)) return `Line ${i + 1}: enter whole pieces (more than 0)`
    if (num(l.purchase_rate) === null || (num(l.purchase_rate) ?? 0) < 0) return `Line ${i + 1}: enter the purchase rate`
    if (l.nlc_per_piece && (num(l.nlc_per_piece) ?? -1) < 0) return `Line ${i + 1}: NLC must be 0 or more`
  }
  return null
}

export const linesPayload = (lines: PurchaseLine[]) =>
  lines.map((l) => ({
    product_id: l.product_id,
    quantity: num(l.quantity),
    purchase_rate: num(l.purchase_rate),
    nlc_per_piece: num(l.nlc_per_piece),
  }))

/** Lines of existing products received in a purchase bill. */
export function PurchaseItemsEditor({
  products,
  lines,
  onChange,
}: {
  products: ProductView[]
  lines: PurchaseLine[]
  onChange: (l: PurchaseLine[]) => void
}) {
  const update = (key: string, patch: Partial<PurchaseLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  return (
    <div className="space-y-3">
      {lines.map((l, i) => {
        const lineTotal = (num(l.quantity) ?? 0) * (num(l.purchase_rate) ?? 0)
        return (
          <div key={l.key} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-[1fr_100px_130px_130px_auto] md:items-end">
              <Field label={`Product ${i + 1}`} className="col-span-2 md:col-span-1">
                <ProductPicker products={products} value={l.product_id}
                  onChange={(p) => update(l.key, {
                    product_id: p.id,
                    purchase_rate: l.purchase_rate || String(p.purchase_price ?? ''),
                    nlc_per_piece: l.nlc_per_piece || (p.nlc_per_piece === null ? '' : String(p.nlc_per_piece)),
                  })} />
              </Field>
              <Field label="Qty"><Input type="number" inputMode="numeric" min="1" step="1" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} /></Field>
              <Field label="Rate / pc"><MoneyInput value={l.purchase_rate} onChange={(e) => update(l.key, { purchase_rate: e.target.value })} /></Field>
              <Field label="NLC / pc" hint="For this bill"><MoneyInput value={l.nlc_per_piece} onChange={(e) => update(l.key, { nlc_per_piece: e.target.value })} /></Field>
              <div className="col-span-2 flex items-center justify-between gap-2 md:col-span-1 md:flex-col md:items-end md:pb-1">
                <span className="text-sm font-bold text-slate-800">{money(lineTotal)}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange(lines.filter((x) => x.key !== l.key))} icon={<Trash2 className="h-4 w-4 text-rose-500" />} aria-label="Remove line" />
              </div>
            </div>
          </div>
        )
      })}
      <Button type="button" variant="subtle" onClick={() => onChange([...lines, newPurchaseLine()])} icon={<Plus className="h-4 w-4" />}>
        Add existing product
      </Button>
      <p className="text-xs text-slate-400">The NLC on a bill line is kept as purchase history. It does not change the product's NLC — edit the product if your NLC changed.</p>
    </div>
  )
}
