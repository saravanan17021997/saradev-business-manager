import { Plus, Search, Truck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Spinner, StatCard, TableWrap, Td, Th, clsx } from '@/components/ui'
import { usePurchases } from '@/lib/api'
import { date, money, qty } from '@/lib/format'
import type { PurchaseView } from '@/lib/types'

export function PaymentBadge({ s }: { s: PurchaseView['payment_status'] }) {
  return <Badge tone={s === 'paid' ? 'green' : s === 'partial' ? 'amber' : 'red'}>{s === 'paid' ? 'Paid' : s === 'partial' ? 'Partly paid' : 'Unpaid'}</Badge>
}

export default function PurchasesPage() {
  const navigate = useNavigate()
  const { data: purchases = [], isLoading } = usePurchases()
  const [search, setSearch] = useState('')
  const [payment, setPayment] = useState('')

  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    return purchases.filter(
      (p) =>
        (!q || p.purchase_no.toLowerCase().includes(q) || (p.invoice_number ?? '').toLowerCase().includes(q) || (p.supplier_name ?? '').toLowerCase().includes(q)) &&
        (!payment || p.payment_status === payment),
    )
  }, [purchases, search, payment])

  const active = purchases.filter((p) => p.status === 'active')
  const total = active.reduce((a, p) => a + p.grand_total, 0)
  const due = active.reduce((a, p) => a + Math.max(p.balance_due, 0), 0)

  return (
    <div>
      <PageHeader title="Purchases" subtitle="Supplier bills and the stock they added"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate('/purchases/new')}>New purchase</Button>} />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Purchase bills" value={qty(active.length)} />
        <StatCard label="Total purchased" value={money(total, { whole: true })} />
        <StatCard label="Pieces received" value={qty(active.reduce((a, p) => a + p.total_qty, 0))} />
        <StatCard label="Balance due to suppliers" value={money(due, { whole: true })} tone={due > 0 ? 'amber' : 'green'} />
      </div>

      <Card className="mb-4 p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search bill no, invoice no or supplier" />
          </div>
          <Select value={payment} onChange={(e) => setPayment(e.target.value)}>
            <option value="">All payments</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Partly paid</option>
            <option value="paid">Paid</option>
          </Select>
        </div>
      </Card>

      <Card>
        {isLoading ? <Spinner /> : list.length === 0 ? (
          <EmptyState icon={<Truck className="h-6 w-6" />} title="No purchases yet"
            text="Create a purchase bill for stock you bought. You can create the bill first (with the supplier estimate total) and add products one by one."
            action={<Button onClick={() => navigate('/purchases/new')}>New purchase</Button>} />
        ) : (
          <TableWrap>
            <thead className="bg-slate-50/80">
              <tr><Th>Bill</Th><Th>Date</Th><Th>Supplier</Th><Th>Invoice</Th><Th className="text-right">Lines</Th><Th className="text-right">Pieces</Th><Th className="text-right">Total</Th><Th className="text-right">Balance</Th><Th>Payment</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((p) => (
                <tr key={p.id} onClick={() => navigate(`/purchases/${p.id}`)} className={clsx('cursor-pointer hover:bg-brand-50/30', p.status === 'reversed' && 'opacity-50')}>
                  <Td className="font-semibold text-slate-900">{p.purchase_no}{p.status === 'reversed' && <Badge tone="red" className="ml-2">Reversed</Badge>}</Td>
                  <Td>{date(p.purchase_date)}</Td>
                  <Td>{p.supplier_name ?? '—'}</Td>
                  <Td className="text-slate-500">{p.invoice_number ?? '—'}</Td>
                  <Td className="text-right">{p.line_count}{p.expected_line_count ? <span className="text-slate-400"> / {p.expected_line_count}</span> : null}</Td>
                  <Td className="text-right">{qty(p.total_qty)}{p.expected_total_qty ? <span className="text-slate-400"> / {p.expected_total_qty}</span> : null}</Td>
                  <Td className="text-right font-semibold">{money(p.grand_total)}</Td>
                  <Td className="text-right">{money(p.balance_due)}</Td>
                  <Td><PaymentBadge s={p.payment_status} /></Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  )
}
