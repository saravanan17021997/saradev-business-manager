import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Save } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CreatableSelect } from '@/components/CreatableSelect'
import { FileField } from '@/components/FileField'
import { PurchaseItemsEditor, linesPayload, linesTotal, validateLines, type PurchaseLine } from '@/components/PurchaseItemsEditor'
import { Alert, Button, Card, CardHeader, Field, Input, MoneyInput, Select, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { createSupplier, rpc, useProducts, useSuppliers } from '@/lib/api'
import { num } from '@/lib/calc'
import { money, qty, todayISO } from '@/lib/format'
import { uploadDocument } from '@/lib/storage'

export default function PurchaseFormPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()
  const { data: suppliers = [] } = useSuppliers()
  const { data: products = [] } = useProducts()

  const [h, setH] = useState({
    supplier_id: '', purchase_date: todayISO(), invoice_number: '', payment_status: 'unpaid', amount_paid: '',
    additional_charges: '', expected_total_amount: '', expected_line_count: '', expected_total_qty: '', notes: '',
  })
  const [lines, setLines] = useState<PurchaseLine[]>([])
  const [invoice, setInvoice] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof h) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setH((p) => ({ ...p, [k]: e.target.value }))

  const itemsTotal = linesTotal(lines)
  const grand = itemsTotal + (num(h.additional_charges) ?? 0)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const err = validateLines(lines)
    if (err) return toast.error(err)
    for (const k of ['amount_paid', 'additional_charges', 'expected_total_amount', 'expected_line_count', 'expected_total_qty'] as const) {
      if (h[k] && (num(h[k]) === null || (num(h[k]) ?? 0) < 0)) return toast.error('Amounts and counts must be 0 or more')
    }
    setSaving(true)
    try {
      const invoice_image_path = invoice ? await uploadDocument('invoices', invoice) : null
      const id = await rpc<string>('create_purchase', {
        p_header: { ...h, invoice_image_path },
        p_items: linesPayload(lines),
      })
      await qc.invalidateQueries()
      toast.success('Purchase saved — stock updated')
      navigate(`/purchases/${id}`)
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
          <Link to="/purchases" className="rounded-xl p-2 text-slate-500 hover:bg-white"><ArrowLeft className="h-5 w-5" /></Link>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">New purchase</h1>
            <p className="text-sm text-slate-500">Record a supplier bill. Stock increases when you save.</p>
          </div>
        </div>
        <Button type="submit" loading={saving} icon={<Save className="h-4 w-4" />}>Save purchase</Button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Bill details" />
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <Field label="Supplier">
                <CreatableSelect value={h.supplier_id} onChange={(v) => setH((p) => ({ ...p, supplier_id: v }))} options={suppliers}
                  placeholder="Select supplier" createLabel="New supplier name"
                  onCreate={async (n) => { const id = await createSupplier({ name: n }); await qc.invalidateQueries({ queryKey: ['suppliers'] }); return id }} />
              </Field>
              <Field label="Purchase date"><Input type="date" value={h.purchase_date} onChange={set('purchase_date')} /></Field>
              <Field label="Invoice / estimate number"><Input value={h.invoice_number} onChange={set('invoice_number')} /></Field>
              <Field label="Additional charges (bill level)" hint="Transport, loading etc. on this bill"><MoneyInput value={h.additional_charges} onChange={set('additional_charges')} /></Field>
              <Field label="Payment status">
                <Select value={h.payment_status} onChange={set('payment_status')}>
                  <option value="unpaid">Unpaid</option><option value="partial">Partly paid</option><option value="paid">Paid</option>
                </Select>
              </Field>
              <Field label="Amount paid"><MoneyInput value={h.amount_paid} onChange={set('amount_paid')} /></Field>
              <Field label="Invoice photo / PDF" className="sm:col-span-2"><FileField file={invoice} onChange={setInvoice} /></Field>
              <Field label="Notes" className="sm:col-span-2"><Textarea value={h.notes} onChange={set('notes')} /></Field>
            </div>
          </Card>

          <Card>
            <CardHeader title="Products received" subtitle="Add products that already exist. For new products, save the bill first, then use “Add new product to this bill”." />
            <div className="p-5">
              <PurchaseItemsEditor products={products} lines={lines} onChange={setLines} />
            </div>
          </Card>
        </div>

        <div className="space-y-6 xl:sticky xl:top-6 xl:self-start">
          <Card>
            <CardHeader title="Supplier estimate (optional)" subtitle="Type the totals from the handwritten bill to track your data entry" />
            <div className="space-y-4 p-5">
              <Field label="Bill total amount"><MoneyInput value={h.expected_total_amount} onChange={set('expected_total_amount')} placeholder="6954" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Line items"><Input type="number" min="0" step="1" value={h.expected_line_count} onChange={set('expected_line_count')} placeholder="31" /></Field>
                <Field label="Total pieces"><Input type="number" min="0" step="1" value={h.expected_total_qty} onChange={set('expected_total_qty')} placeholder="122" /></Field>
              </div>
              <Alert>The app will not create any products from these numbers. You add and check each product yourself.</Alert>
            </div>
          </Card>
          <Card className="p-5">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Lines</span><b>{lines.length}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Pieces</span><b>{qty(lines.reduce((a, l) => a + (num(l.quantity) ?? 0), 0))}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Items total</span><b>{money(itemsTotal)}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Additional charges</span><b>{money(num(h.additional_charges) ?? 0)}</b></div>
              <div className="flex justify-between border-t border-slate-100 pt-2 text-base"><span className="font-bold">Bill total</span><b>{money(grand)}</b></div>
            </div>
          </Card>
        </div>
      </div>
    </form>
  )
}
