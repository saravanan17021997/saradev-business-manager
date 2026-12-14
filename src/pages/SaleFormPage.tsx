import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { ProductPicker } from '@/components/ProductPicker'
import { Alert, Button, Card, CardHeader, Field, Input, MoneyInput, ProfitText, Select, Textarea, Toggle, clsx } from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { rpc, useProducts } from '@/lib/api'
import { num, saleTotals } from '@/lib/calc'
import { CHANNEL_LABEL, money, pct, qty, todayISO } from '@/lib/format'
import type { Channel, ProductView } from '@/lib/types'

interface Line { key: string; product_id: string; quantity: string; unit_price: string }
const newLine = (): Line => ({ key: crypto.randomUUID(), product_id: '', quantity: '1', unit_price: '' })

const priceFor = (p: ProductView, c: Channel) =>
  c === 'meesho' ? p.meesho_price : c === 'flipkart' ? p.flipkart_price : p.offline_price
const expenseFor = (p: ProductView, c: Channel) =>
  c === 'meesho' ? p.meesho_expense_per_unit : c === 'flipkart' ? p.flipkart_expense_per_unit : p.offline_expense_per_unit

export default function SaleFormPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()
  const { isOwner } = useAuth()
  const { data: products = [] } = useProducts()

  const [channel, setChannel] = useState<Channel>('meesho')
  const [h, setH] = useState({
    order_date: todayISO(), order_id: '', customer_name: '', discount: '', shipping_expense: '', marketplace_charges: '',
    other_expenses: '', payment_status: 'pending', order_status: 'pending', notes: '',
  })
  const [lines, setLines] = useState<Line[]>([newLine()])
  const [override, setOverride] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof h) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setH((p) => ({ ...p, [k]: e.target.value }))
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  // stock check across all lines (same product may appear twice)
  const stockIssues = useMemo(() => {
    const need = new Map<string, number>()
    for (const l of lines) if (l.product_id) need.set(l.product_id, (need.get(l.product_id) ?? 0) + (num(l.quantity) ?? 0))
    const issues: string[] = []
    for (const [pid, q] of need) {
      const p = byId.get(pid)
      if (p && q > p.available_qty) issues.push(`${p.name}: only ${qty(p.available_qty)} available, you entered ${qty(q)}`)
    }
    return issues
  }, [lines, byId])
  const missingNlc = lines.map((l) => byId.get(l.product_id)).filter((p): p is ProductView => !!p && p.nlc_per_piece === null)

  const totals = saleTotals(
    lines.filter((l) => l.product_id).map((l) => ({
      quantity: num(l.quantity) ?? 0,
      unitPrice: num(l.unit_price) ?? 0,
      unitCost: (channel === 'offline' ? byId.get(l.product_id)?.unit_cost_offline : byId.get(l.product_id)?.unit_cost) ?? null,
    })),
    {
      discount: num(h.discount) ?? 0,
      shipping: num(h.shipping_expense) ?? 0,
      marketplace: num(h.marketplace_charges) ?? 0,
      other: num(h.other_expenses) ?? 0,
    },
  )
  const estimatedExpense = lines.reduce((a, l) => {
    const p = byId.get(l.product_id)
    return a + (p ? expenseFor(p, channel) * (num(l.quantity) ?? 0) : 0)
  }, 0)

  const changeChannel = (c: Channel) => {
    setChannel(c)
    // refresh prices from the product's channel price where user hasn't typed a custom one
    setLines((ls) => ls.map((l) => {
      const p = byId.get(l.product_id)
      if (!p) return l
      const old = priceFor(p, channel)
      if (l.unit_price === '' || num(l.unit_price) === old) return { ...l, unit_price: String(priceFor(p, c) ?? '') }
      return l
    }))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const valid = lines.filter((l) => l.product_id)
    if (valid.length === 0) return toast.error('Add at least one product')
    for (const [i, l] of valid.entries()) {
      const q = num(l.quantity)
      if (q === null || q <= 0 || !Number.isInteger(q)) return toast.error(`Line ${i + 1}: enter whole pieces`)
      if (num(l.unit_price) === null || (num(l.unit_price) ?? 0) < 0) return toast.error(`Line ${i + 1}: enter the selling price`)
    }
    if (missingNlc.length) return toast.error(`Enter NLC for ${missingNlc[0].name} before selling it`)
    if (stockIssues.length && !override) return toast.error('Not enough stock. Reduce the quantity' + (isOwner ? ' or use the owner override.' : '.'))
    if (override && !overrideReason.trim()) return toast.error('Give a reason for the stock override')
    for (const k of ['discount', 'shipping_expense', 'marketplace_charges', 'other_expenses'] as const) {
      if (h[k] && ((num(h[k]) ?? -1) < 0)) return toast.error('Amounts must be 0 or more')
    }
    setSaving(true)
    try {
      await rpc('create_sale', {
        p_header: { ...h, channel },
        p_items: valid.map((l) => ({ product_id: l.product_id, quantity: num(l.quantity), unit_price: num(l.unit_price) })),
        p_override: override && stockIssues.length > 0,
        p_override_reason: override ? overrideReason : null,
      })
      await qc.invalidateQueries()
      toast.success('Sale saved — stock updated')
      navigate('/sales')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link to="/sales" className="rounded-xl p-2 text-slate-500 hover:bg-white"><ArrowLeft className="h-5 w-5" /></Link>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">New sale</h1>
            <p className="text-sm text-slate-500">Stock reduces automatically when you save.</p>
          </div>
        </div>
        <Button type="submit" loading={saving} icon={<Save className="h-4 w-4" />}>Save sale</Button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Order" />
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1">
                {(['meesho', 'flipkart', 'offline'] as Channel[]).map((c) => (
                  <button type="button" key={c} onClick={() => changeChannel(c)}
                    className={clsx('rounded-xl py-2 text-sm font-bold transition', channel === c ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                    {CHANNEL_LABEL[c]}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="Order date"><Input type="date" value={h.order_date} onChange={set('order_date')} /></Field>
                <Field label={channel === 'offline' ? 'Bill number (optional)' : 'Order ID'} hint={channel === 'offline' ? undefined : 'Same order ID cannot be saved twice'}>
                  <Input value={h.order_id} onChange={set('order_id')} />
                </Field>
                <Field label="Customer name (optional)"><Input value={h.customer_name} onChange={set('customer_name')} /></Field>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Products" />
            <div className="space-y-3 p-5">
              {lines.map((l, i) => {
                const p = byId.get(l.product_id)
                return (
                  <div key={l.key} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3">
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-[1fr_90px_140px_auto] md:items-end">
                      <Field label={`Product ${i + 1}`} className="col-span-2 md:col-span-1">
                        <ProductPicker products={products} value={l.product_id}
                          onChange={(np) => update(l.key, { product_id: np.id, unit_price: String(priceFor(np, channel) ?? '') })} />
                      </Field>
                      <Field label="Qty"><Input type="number" inputMode="numeric" min="1" step="1" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} /></Field>
                      <Field label="Price / pc"><MoneyInput value={l.unit_price} onChange={(e) => update(l.key, { unit_price: e.target.value })} /></Field>
                      <div className="col-span-2 flex justify-end md:col-span-1 md:pb-1">
                        <Button type="button" variant="ghost" size="sm" disabled={lines.length === 1}
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} icon={<Trash2 className="h-4 w-4 text-rose-500" />} aria-label="Remove" />
                      </div>
                    </div>
                    {p && (
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>Available <b className={p.available_qty <= 0 ? 'text-rose-600' : 'text-slate-700'}>{qty(p.available_qty)}</b></span>
                        <span>Unit cost ({channel === 'offline' ? 'offline' : 'online'}) <b className="text-slate-700">{p.unit_cost === null ? 'NLC missing' : money(channel === 'offline' ? p.unit_cost_offline : p.unit_cost)}</b></span>
                        {p.mrp !== null && <span>MRP <b className="text-slate-700">{money(p.mrp)}</b></span>}
                      </div>
                    )}
                  </div>
                )
              })}
              <Button type="button" variant="subtle" onClick={() => setLines((ls) => [...ls, newLine()])} icon={<Plus className="h-4 w-4" />}>Add another product</Button>
              {missingNlc.map((p) => <Alert key={p.id} tone="warn">{p.name} has no NLC yet. <Link to={`/products/${p.id}/edit`} className="font-semibold underline">Enter NLC</Link> before selling.</Alert>)}
              {stockIssues.map((s) => <Alert key={s} tone="error">{s}</Alert>)}
              {stockIssues.length > 0 && isOwner && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                  <Toggle checked={override} onChange={setOverride} label="Owner override: allow selling more than stock"
                    description="Use only if the physical stock exists but was not entered yet. Recorded in history." />
                  {override && <Field label="Reason" required className="mt-2"><Input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} /></Field>}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Selling expenses & status" subtitle="Enter what this order actually cost you. Don't enter these again on the Expenses page." />
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <Field label="Discount given"><MoneyInput value={h.discount} onChange={set('discount')} /></Field>
              <Field label="Shipping expense" hint={estimatedExpense > 0 ? `Your product estimate: ${money(estimatedExpense)} (shipping + fees)` : undefined}>
                <MoneyInput value={h.shipping_expense} onChange={set('shipping_expense')} />
              </Field>
              <Field label="Marketplace charges"><MoneyInput value={h.marketplace_charges} onChange={set('marketplace_charges')} /></Field>
              <Field label="Other expenses"><MoneyInput value={h.other_expenses} onChange={set('other_expenses')} /></Field>
              <Field label="Payment status">
                <Select value={h.payment_status} onChange={set('payment_status')}>
                  <option value="pending">Pending</option><option value="partial">Partial</option><option value="received">Received</option>
                </Select>
              </Field>
              <Field label="Order status">
                <Select value={h.order_status} onChange={set('order_status')}>
                  <option value="pending">Pending</option><option value="shipped">Shipped</option><option value="delivered">Delivered</option>
                </Select>
              </Field>
              <Field label="Notes" className="sm:col-span-2"><Textarea value={h.notes} onChange={set('notes')} /></Field>
            </div>
          </Card>
        </div>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <Card>
            <CardHeader title="Profit for this order" subtitle="Becomes “realized” when the order is delivered" />
            <div className="space-y-2 p-5 text-sm">
              <Row l="Sales value" v={money(totals.grossRevenue)} />
              <Row l="− Discount" v={money(num(h.discount) ?? 0)} />
              <Row l="Net revenue" v={money(totals.netRevenue)} b />
              <Row l="− Product cost" v={totals.costOfGoods === null ? 'NLC missing' : money(totals.costOfGoods)} />
              <Row l="Gross profit" v={money(totals.grossProfit)} b />
              <Row l="− Selling expenses" v={money(totals.sellingExpenses)} />
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="font-bold text-slate-800">Net profit</span>
                <span className="text-xl font-extrabold"><ProfitText value={totals.netProfit}>{money(totals.netProfit)}</ProfitText></span>
              </div>
              <div className="text-right text-xs text-slate-500">Margin {pct(totals.marginPct)}</div>
              <p className="pt-2 text-[11px] text-slate-400">Product cost uses each product's unit cost now (NLC + online or offline packing for this channel) and is saved with the sale, so later NLC changes don't rewrite this order.</p>
            </div>
          </Card>
        </div>
      </div>
    </form>
  )
}

function Row({ l, v, b }: { l: string; v: string; b?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={b ? 'font-semibold text-slate-700' : 'text-slate-500'}>{l}</span>
      <span className={b ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}>{v}</span>
    </div>
  )
}
