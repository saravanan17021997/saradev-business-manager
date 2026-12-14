import { Plus, Search, ShoppingBag } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  ProfitText,
  Select,
  Spinner,
  StatCard,
  TableWrap,
  Td,
  Textarea,
  Th,
  Toggle,
  clsx,
  type BadgeTone,
} from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { rpc, useAction, useSaleItems, useSales } from '@/lib/api'
import { CHANNEL_LABEL, ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL, date, money, qty } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import type { Channel, OrderStatus, PaymentStatus, SaleView } from '@/lib/types'

export const statusTone = (s: OrderStatus): BadgeTone =>
  s === 'delivered' ? 'green' : s === 'shipped' ? 'blue' : s === 'pending' ? 'amber' : 'red'
export const channelTone = (c: Channel): BadgeTone => (c === 'meesho' ? 'pink' : c === 'flipkart' ? 'blue' : 'slate')

export default function SalesPage() {
  const navigate = useNavigate()
  const { data: sales = [], isLoading } = useSales()
  const [search, setSearch] = useState('')
  const [channel, setChannel] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState<SaleView | null>(null)

  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    return sales.filter(
      (s) =>
        (!q || s.sale_no.toLowerCase().includes(q) || (s.order_id ?? '').toLowerCase().includes(q) || (s.customer_name ?? '').toLowerCase().includes(q)) &&
        (!channel || s.channel === channel) &&
        (!status || s.order_status === status) &&
        (!from || s.order_date >= from) &&
        (!to || s.order_date <= to),
    )
  }, [sales, search, channel, status, from, to])

  const sum = (rows: SaleView[], f: (s: SaleView) => number) => rows.reduce((a, s) => a + f(s), 0)
  const realized = list.filter((s) => s.profit_state !== 'expected')
  const expected = list.filter((s) => s.profit_state === 'expected')

  return (
    <div>
      <PageHeader title="Sales" subtitle="Every order entered manually — Meesho, Flipkart and offline"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate('/sales/new')}>New sale</Button>} />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Orders (filtered)" value={qty(list.length)} hint={`${qty(sum(list, (s) => (s.is_void ? 0 : s.total_qty)))} pieces sold`} />
        <StatCard label="Net sales" value={money(sum(list, (s) => s.net_revenue), { whole: true })} />
        <StatCard label="Realized profit" value={<ProfitText value={sum(realized, (s) => s.net_profit)}>{money(sum(realized, (s) => s.net_profit), { whole: true })}</ProfitText>} hint="Delivered orders minus returns/RTO losses" tone="green" />
        <StatCard label="Expected profit" value={money(sum(expected, (s) => s.net_profit), { whole: true })} hint="Pending & shipped orders" tone="amber" />
      </div>

      <Card className="mb-4 p-3">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_150px_150px_150px_150px]">
          <div className="relative col-span-2 md:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search sale no, order ID, customer" />
          </div>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">All channels</option><option value="meesho">Meesho</option><option value="flipkart">Flipkart</option><option value="offline">Offline</option>
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} title="From date" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} title="To date" />
        </div>
      </Card>

      <Card>
        {isLoading ? <Spinner /> : list.length === 0 ? (
          <EmptyState icon={<ShoppingBag className="h-6 w-6" />} title={sales.length === 0 ? 'No sales yet' : 'No sales match'}
            text={sales.length === 0 ? 'Record your first order. Stock and profit update automatically.' : undefined}
            action={sales.length === 0 && <Button onClick={() => navigate('/sales/new')}>New sale</Button>} />
        ) : (
          <TableWrap>
            <thead className="bg-slate-50/80">
              <tr><Th>Sale</Th><Th>Date</Th><Th>Channel</Th><Th className="text-right">Pcs</Th><Th className="text-right">Net sales</Th><Th className="text-right">Cost</Th><Th className="text-right">Expenses</Th><Th className="text-right">Net profit</Th><Th>Status</Th><Th>Payment</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((s) => (
                <tr key={s.id} onClick={() => setSelected(s)} className={clsx('cursor-pointer hover:bg-brand-50/30', s.is_void && 'bg-rose-50/30')}>
                  <Td><div className="font-semibold text-slate-900">{s.sale_no}</div><div className="text-xs text-slate-400">{s.order_id ?? s.customer_name ?? ''}</div></Td>
                  <Td>{date(s.order_date)}</Td>
                  <Td><Badge tone={channelTone(s.channel)}>{CHANNEL_LABEL[s.channel]}</Badge></Td>
                  <Td className="text-right">{qty(s.total_qty)}</Td>
                  <Td className="text-right">{money(s.net_revenue)}</Td>
                  <Td className="text-right">{money(s.effective_cost)}</Td>
                  <Td className="text-right">{money(s.selling_expenses)}</Td>
                  <Td className="text-right"><ProfitText value={s.net_profit}>{money(s.net_profit)}</ProfitText>{s.profit_state === 'expected' && <div className="text-[10px] text-slate-400">expected</div>}</Td>
                  <Td><Badge tone={statusTone(s.order_status)}>{ORDER_STATUS_LABEL[s.order_status]}</Badge></Td>
                  <Td className="text-slate-500">{PAYMENT_STATUS_LABEL[s.payment_status]}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      {selected && <SaleModal sale={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function SaleModal({ sale, onClose }: { sale: SaleView; onClose: () => void }) {
  const toast = useToast()
  const { data: items = [] } = useSaleItems({ saleId: sale.id })
  const [status, setStatus] = useState<OrderStatus>(sale.order_status)
  const [payment, setPayment] = useState<PaymentStatus>(sale.payment_status)
  const [restock, setRestock] = useState(true)
  const [note, setNote] = useState('')
  const voiding = ['cancelled', 'returned', 'rto'].includes(status) && !sale.is_void

  const save = useAction(async () => {
    if (status !== sale.order_status) {
      await rpc('update_sale_status', { p_sale_id: sale.id, p_status: status, p_restock: restock, p_note: note || null })
    }
    if (payment !== sale.payment_status) {
      const { error } = await supabase.from('sales').update({ payment_status: payment }).eq('id', sale.id)
      if (error) throw error
    }
  })

  return (
    <Modal open onClose={onClose} title={`${sale.sale_no} · ${CHANNEL_LABEL[sale.channel]}`} size="lg"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button loading={save.isPending} disabled={status === sale.order_status && payment === sale.payment_status}
          onClick={async () => {
            if (voiding && !confirm(`Mark this order as ${ORDER_STATUS_LABEL[status]}? This cannot be undone.`)) return
            try { await save.mutateAsync(undefined); toast.success('Order updated'); onClose() } catch (e) { toast.error((e as Error).message) }
          }}>Save changes</Button>
      </>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Info l="Date" v={date(sale.order_date)} /><Info l="Order ID" v={sale.order_id ?? '—'} />
          <Info l="Customer" v={sale.customer_name ?? '—'} /><Info l="Status" v={ORDER_STATUS_LABEL[sale.order_status]} />
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-100">
          <TableWrap>
            <thead className="bg-slate-50"><tr><Th>Product</Th><Th className="text-right">Qty</Th><Th className="text-right">Price</Th><Th className="text-right">Cost/pc</Th><Th className="text-right">Total</Th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((i) => (
                <tr key={i.id}><Td>{i.product_name}<div className="text-xs text-slate-400">{i.product_sku}</div></Td><Td className="text-right">{i.quantity}</Td><Td className="text-right">{money(i.unit_price)}</Td><Td className="text-right">{money(i.unit_cost_snapshot)}</Td><Td className="text-right">{money(i.line_revenue)}</Td></tr>
              ))}
            </tbody>
          </TableWrap>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-xl bg-slate-50 p-3 text-sm">
          <span className="text-slate-500">Net revenue</span><span className="text-right font-semibold">{money(sale.net_revenue)}</span>
          <span className="text-slate-500">Product cost</span><span className="text-right">{money(sale.effective_cost)}</span>
          <span className="text-slate-500">Discount</span><span className="text-right">{money(sale.discount)}</span>
          <span className="text-slate-500">Shipping / marketplace / other</span><span className="text-right">{money(sale.shipping_expense)} / {money(sale.marketplace_charges)} / {money(sale.other_expenses)}</span>
          <span className="font-bold">Net profit</span><span className="text-right"><ProfitText value={sale.net_profit}>{money(sale.net_profit)}</ProfitText></span>
        </div>
        {sale.stock_override && <Alert tone="warn">Sold with owner stock override: {sale.override_reason}</Alert>}
        {sale.notes && <p className="text-sm text-slate-600">{sale.notes}</p>}
        {sale.status_note && <p className="text-sm text-slate-500">Status note: {sale.status_note}</p>}

        {sale.is_void ? (
          <Alert tone="error">This order is {ORDER_STATUS_LABEL[sale.order_status].toLowerCase()}{sale.restocked === false ? ' (items moved to damaged stock)' : ' (items returned to stock)'}. It cannot be re-opened — record a new sale if needed.</Alert>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Order status">
              <select className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)}>
                {Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Payment status">
              <select className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={payment} onChange={(e) => setPayment(e.target.value as PaymentStatus)}>
                {Object.entries(PAYMENT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            {voiding && (
              <div className="space-y-3 sm:col-span-2">
                <Toggle checked={restock} onChange={setRestock} label="Items came back in good condition"
                  description={restock ? 'Pieces go back to available stock.' : 'Pieces are moved to damaged stock (counted as a loss).'} />
                <Field label="Note"><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. customer refused delivery" /></Field>
                <Alert tone="warn">Shipping and charges already entered on this order stay as a loss. Revenue becomes 0.</Alert>
              </div>
            )}
          </div>
        )}
        {sale.is_void && (
          <Field label="Payment status">
            <select className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={payment} onChange={(e) => setPayment(e.target.value as PaymentStatus)}>
              {Object.entries(PAYMENT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        )}
      </div>
    </Modal>
  )
}

function Info({ l, v }: { l: string; v: string }) {
  return <div className="rounded-xl bg-slate-50 px-3 py-2"><div className="text-[11px] text-slate-400">{l}</div><div className="truncate font-semibold text-slate-700">{v}</div></div>
}
