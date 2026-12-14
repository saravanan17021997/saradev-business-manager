import { ArrowLeft, FileText, PackagePlus, Pencil, Plus, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { PurchaseItemsEditor, linesPayload, newPurchaseLine, validateLines, type PurchaseLine } from '@/components/PurchaseItemsEditor'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  MoneyInput,
  Select,
  Spinner,
  TableWrap,
  Td,
  Textarea,
  Th,
  clsx,
} from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { rpc, useAction, useProducts, usePurchase, usePurchaseItems } from '@/lib/api'
import { num } from '@/lib/calc'
import { date, money, qty } from '@/lib/format'
import { openDocument } from '@/lib/storage'
import { supabase } from '@/lib/supabase'
import { PaymentBadge } from './PurchasesPage'

function Progress({ label, done, target, format }: { label: string; done: number; target: number | null; format: (n: number) => string }) {
  if (!target) return null
  const ratio = Math.min(done / target, 1)
  const exact = Math.abs(done - target) < 0.005
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="font-semibold text-slate-600">{label}</span>
        <span className={clsx('font-bold', exact ? 'text-emerald-600' : done > target ? 'text-rose-600' : 'text-slate-700')}>
          {format(done)} / {format(target)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={clsx('h-full rounded-full', exact ? 'bg-emerald-500' : done > target ? 'bg-rose-500' : 'bg-brand-500')} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  )
}

export default function PurchaseDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { isOwner } = useAuth()
  const { data: pu, isLoading } = usePurchase(id)
  const { data: items = [] } = usePurchaseItems({ purchaseId: id })
  const { data: products = [] } = useProducts()
  const [adding, setAdding] = useState(false)
  const [lines, setLines] = useState<PurchaseLine[]>([newPurchaseLine()])
  const [editing, setEditing] = useState(false)
  const [reverseOpen, setReverseOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [hdr, setHdr] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!pu) return
    setHdr({
      invoice_number: pu.invoice_number ?? '', payment_status: pu.payment_status, amount_paid: String(pu.amount_paid ?? ''),
      additional_charges: String(pu.additional_charges ?? ''), expected_total_amount: pu.expected_total_amount === null ? '' : String(pu.expected_total_amount),
      expected_line_count: pu.expected_line_count === null ? '' : String(pu.expected_line_count),
      expected_total_qty: pu.expected_total_qty === null ? '' : String(pu.expected_total_qty), notes: pu.notes ?? '',
    })
  }, [pu])

  const addItems = useAction(() => rpc('add_purchase_items', { p_purchase_id: id, p_items: linesPayload(lines) }))
  const reverse = useAction(() => rpc('reverse_purchase', { p_purchase_id: id, p_reason: reason }))
  const saveHeader = useAction(async () => {
    const n = (k: string) => (hdr[k].trim() === '' ? null : num(hdr[k]))
    const { error } = await supabase.from('purchases').update({
      invoice_number: hdr.invoice_number.trim() || null,
      payment_status: hdr.payment_status,
      amount_paid: n('amount_paid') ?? 0,
      additional_charges: n('additional_charges') ?? 0,
      expected_total_amount: n('expected_total_amount'),
      expected_line_count: n('expected_line_count'),
      expected_total_qty: n('expected_total_qty'),
      notes: hdr.notes.trim() || null,
    }).eq('id', id!)
    if (error) throw error
  })

  if (isLoading || !pu) return <Spinner />
  const isActive = pu.status === 'active'

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link to="/purchases" className="rounded-xl p-2 text-slate-500 hover:bg-white"><ArrowLeft className="h-5 w-5" /></Link>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900">
              {pu.purchase_no} {!isActive && <Badge tone="red">Reversed</Badge>}
            </h1>
            <p className="text-sm text-slate-500">{pu.supplier_name ?? 'No supplier'} · {date(pu.purchase_date)}{pu.invoice_number ? ` · Invoice ${pu.invoice_number}` : ''}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {pu.invoice_image_path && (
            <Button variant="secondary" icon={<FileText className="h-4 w-4" />}
              onClick={() => openDocument(pu.invoice_image_path!).catch((e) => toast.error(e.message))}>View invoice</Button>
          )}
          <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit details</Button>
          {isActive && isOwner && <Button variant="secondary" icon={<Undo2 className="h-4 w-4" />} onClick={() => setReverseOpen(true)}>Reverse</Button>}
        </div>
      </div>

      {!isActive && <Alert tone="error" className="mb-4">Reversed on {date(pu.reversed_at)}: {pu.reversal_reason}. Stock from this bill was removed; the record is kept for history.</Alert>}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title={`Products in this bill (${items.length})`}
            action={isActive && (
              <div className="flex gap-2">
                <Button size="sm" variant="subtle" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Existing product</Button>
                <Button size="sm" icon={<PackagePlus className="h-4 w-4" />} onClick={() => navigate(`/products/new?purchase=${pu.id}`)}>New product</Button>
              </div>
            )} />
          {items.length === 0 ? (
            <EmptyState title="No products added yet" text="Use “New product” to add each item from the bill with its photo, NLC and prices." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50/80"><tr><Th>#</Th><Th>Product</Th><Th className="text-right">Qty</Th><Th className="text-right">Rate</Th><Th className="text-right">NLC</Th><Th className="text-right">Line total</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i, n) => (
                  <tr key={i.id}>
                    <Td className="text-slate-400">{n + 1}</Td>
                    <Td><Link to={`/products/${i.product_id}`} className="font-semibold text-slate-900 hover:text-brand-600">{i.product_name}</Link><div className="text-xs text-slate-400">{i.product_sku}</div></Td>
                    <Td className="text-right">{qty(i.quantity)}</Td>
                    <Td className="text-right">{money(i.purchase_rate)}</Td>
                    <Td className="text-right">{i.nlc_per_piece === null ? <Badge tone="amber">missing</Badge> : money(i.nlc_per_piece)}</Td>
                    <Td className="text-right font-semibold">{money(i.line_total)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>

        <div className="space-y-6">
          {(pu.expected_total_amount || pu.expected_line_count || pu.expected_total_qty) && (
            <Card>
              <CardHeader title="Data entry progress" subtitle="Compared with the supplier's bill / estimate" />
              <div className="space-y-4 p-5">
                <Progress label="Line items entered" done={pu.line_count} target={pu.expected_line_count} format={(n) => String(n)} />
                <Progress label="Pieces entered" done={pu.total_qty} target={pu.expected_total_qty} format={(n) => qty(n)} />
                <Progress label="Amount entered" done={pu.items_total} target={pu.expected_total_amount} format={(n) => money(n, { whole: true })} />
                {pu.expected_total_amount !== null && Math.abs(pu.items_total - pu.expected_total_amount) >= 0.01 && pu.line_count === pu.expected_line_count && (
                  <Alert tone="warn">All lines entered but the amount differs by {money(Math.abs(pu.items_total - pu.expected_total_amount))}. Check rates against the bill.</Alert>
                )}
              </div>
            </Card>
          )}
          <Card className="p-5">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Items total</span><b>{money(pu.items_total)}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Additional charges</span><b>{money(pu.additional_charges)}</b></div>
              <div className="flex justify-between border-t border-slate-100 pt-2 text-base"><span className="font-bold">Bill total</span><b>{money(pu.grand_total)}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Paid</span><b>{money(pu.amount_paid)}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Balance due</span><b className={pu.balance_due > 0 ? 'text-amber-600' : ''}>{money(pu.balance_due)}</b></div>
              <div className="pt-1"><PaymentBadge s={pu.payment_status} /></div>
              {pu.notes && <p className="whitespace-pre-line border-t border-slate-100 pt-2 text-slate-600">{pu.notes}</p>}
            </div>
          </Card>
        </div>
      </div>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add existing products to this bill" size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
          <Button loading={addItems.isPending} onClick={async () => {
            const err = validateLines(lines)
            if (err) return toast.error(err)
            if (lines.length === 0) return toast.error('Add at least one product')
            try { await addItems.mutateAsync(undefined); toast.success('Added — stock updated'); setAdding(false); setLines([newPurchaseLine()]) }
            catch (e) { toast.error((e as Error).message) }
          }}>Add to bill</Button>
        </>}>
        <PurchaseItemsEditor products={products} lines={lines} onChange={setLines} />
      </Modal>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit bill details"
        footer={<>
          <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          <Button loading={saveHeader.isPending} onClick={async () => {
            try { await saveHeader.mutateAsync(undefined); toast.success('Bill updated'); setEditing(false) }
            catch (e) { toast.error((e as Error).message) }
          }}>Save</Button>
        </>}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Invoice number"><Input value={hdr.invoice_number ?? ''} onChange={(e) => setHdr((p) => ({ ...p, invoice_number: e.target.value }))} /></Field>
          <Field label="Payment status">
            <Select value={hdr.payment_status} onChange={(e) => setHdr((p) => ({ ...p, payment_status: e.target.value }))}>
              <option value="unpaid">Unpaid</option><option value="partial">Partly paid</option><option value="paid">Paid</option>
            </Select>
          </Field>
          <Field label="Amount paid"><MoneyInput value={hdr.amount_paid ?? ''} onChange={(e) => setHdr((p) => ({ ...p, amount_paid: e.target.value }))} /></Field>
          <Field label="Additional charges"><MoneyInput value={hdr.additional_charges ?? ''} onChange={(e) => setHdr((p) => ({ ...p, additional_charges: e.target.value }))} /></Field>
          <Field label="Estimate total amount"><MoneyInput value={hdr.expected_total_amount ?? ''} onChange={(e) => setHdr((p) => ({ ...p, expected_total_amount: e.target.value }))} /></Field>
          <Field label="Estimate line items"><Input type="number" value={hdr.expected_line_count ?? ''} onChange={(e) => setHdr((p) => ({ ...p, expected_line_count: e.target.value }))} /></Field>
          <Field label="Estimate total pieces"><Input type="number" value={hdr.expected_total_qty ?? ''} onChange={(e) => setHdr((p) => ({ ...p, expected_total_qty: e.target.value }))} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea value={hdr.notes ?? ''} onChange={(e) => setHdr((p) => ({ ...p, notes: e.target.value }))} /></Field>
        </div>
      </Modal>

      <Modal open={reverseOpen} onClose={() => setReverseOpen(false)} title="Reverse this purchase"
        footer={<>
          <Button variant="secondary" onClick={() => setReverseOpen(false)}>Cancel</Button>
          <Button variant="danger" loading={reverse.isPending} onClick={async () => {
            if (!reason.trim()) return toast.error('Please give a reason')
            try { await reverse.mutateAsync(undefined); toast.success('Purchase reversed'); setReverseOpen(false) }
            catch (e) { toast.error((e as Error).message) }
          }}>Reverse purchase</Button>
        </>}>
        <div className="space-y-4">
          <Alert tone="warn">This removes the stock this bill added. It is only allowed if those pieces have not been sold. The bill stays in history marked “Reversed”.</Alert>
          <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      </Modal>
    </div>
  )
}
