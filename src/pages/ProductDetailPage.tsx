import { AlertOctagon, Archive, ArchiveRestore, ArrowLeft, Pencil, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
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
  ProfitText,
  Spinner,
  TableWrap,
  Td,
  Th,
  Textarea,
  clsx,
} from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { rpc, useAction, useProduct, useProductImages, usePurchaseItems, useSaleItems, useStockMovements } from '@/lib/api'
import { CHANNEL_LABEL, MOVEMENT_LABEL, ORDER_STATUS_LABEL, date, money, pct, qty } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import { ProductThumb, StockBadge } from './ProductsPage'

export default function ProductDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { isOwner } = useAuth()
  const { data: p, isLoading } = useProduct(id)
  const { data: images = [] } = useProductImages(id)
  const { data: movements = [] } = useStockMovements({ productId: id })
  const { data: purchaseItems = [] } = usePurchaseItems({ productId: id })
  const { data: saleItems = [] } = useSaleItems({ productId: id })
  const [activeImg, setActiveImg] = useState<string | null>(null)
  const [tab, setTab] = useState<'stock' | 'purchases' | 'sales'>('stock')
  const [modal, setModal] = useState<'damage' | 'adjust' | null>(null)
  const [mQty, setMQty] = useState('')
  const [mNote, setMNote] = useState('')

  const damage = useAction((v: { qty: number; note: string }) => rpc('record_damage', { p_product_id: id, p_qty: v.qty, p_note: v.note || null }))
  const adjust = useAction((v: { qty: number; note: string }) => rpc('adjust_stock', { p_product_id: id, p_delta: v.qty, p_note: v.note }))
  const archive = useAction(async (v: boolean) => {
    const { error } = await supabase.from('products').update({ is_archived: v }).eq('id', id!)
    if (error) throw error
  })

  if (isLoading || !p) return <Spinner />

  const shown = activeImg ?? p.primary_image_url
  const channels = [
    { label: 'Offline', price: p.offline_price, cost: p.unit_cost_offline, exp: p.offline_expense_per_unit, profit: p.est_profit_offline, margin: p.margin_offline_pct },
    { label: 'Meesho', price: p.meesho_price, cost: p.unit_cost, exp: p.meesho_expense_per_unit, profit: p.est_profit_meesho, margin: p.margin_meesho_pct },
    { label: 'Flipkart', price: p.flipkart_price, cost: p.unit_cost, exp: p.flipkart_expense_per_unit, profit: p.est_profit_flipkart, margin: p.margin_flipkart_pct },
  ]
  const activeSales = saleItems.filter((s) => !s.is_void)
  const realizedRevenue = activeSales.reduce((a, s) => a + s.line_revenue, 0)
  const realizedCost = activeSales.reduce((a, s) => a + s.line_cost, 0)

  const submitModal = async () => {
    const n = Number(mQty)
    if (!Number.isInteger(n) || n === 0 || (modal === 'damage' && n < 0)) return toast.error('Enter a whole number of pieces')
    try {
      if (modal === 'damage') await damage.mutateAsync({ qty: n, note: mNote })
      else await adjust.mutateAsync({ qty: n, note: mNote })
      toast.success(modal === 'damage' ? 'Damaged stock recorded' : 'Stock adjusted')
      setModal(null); setMQty(''); setMNote('')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link to="/products" className="rounded-xl p-2 text-slate-500 hover:bg-white"><ArrowLeft className="h-5 w-5" /></Link>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-extrabold tracking-tight text-slate-900">{p.name}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span>{p.sku}</span>
              {p.category_name && <Badge>{p.category_name}</Badge>}
              <StockBadge p={p} />
              {p.is_archived && <Badge tone="slate">Archived</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<AlertOctagon className="h-4 w-4" />} onClick={() => setModal('damage')}>Record damage</Button>
          {isOwner && <Button variant="secondary" icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setModal('adjust')}>Adjust stock</Button>}
          <Button variant="secondary" icon={p.is_archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            loading={archive.isPending}
            onClick={async () => {
              if (!p.is_archived && !confirm('Archive this product? It will be hidden from lists and cannot be sold, but all history is kept.')) return
              await archive.mutateAsync(!p.is_archived).catch((e) => toast.error(e.message))
            }}>
            {p.is_archived ? 'Restore' : 'Archive'}
          </Button>
          <Button icon={<Pencil className="h-4 w-4" />} onClick={() => navigate(`/products/${p.id}/edit`)}>Edit</Button>
        </div>
      </div>

      {p.nlc_per_piece === null && (
        <Alert tone="warn" className="mb-4">NLC is not entered for this product, so unit cost and profit can't be calculated and it can't be sold yet. <Link className="font-semibold underline" to={`/products/${p.id}/edit`}>Enter NLC</Link></Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        <Card className="p-4">
          <ProductThumb url={shown} className="aspect-square w-full" />
          {images.length === 0 && (
            <Button variant="subtle" className="mt-3 w-full" onClick={() => navigate(`/products/${p.id}/edit`)}>Add photos</Button>
          )}
          {images.length > 1 && (
            <div className="mt-3 grid grid-cols-5 gap-2">
              {images.map((img) => (
                <button key={img.id} onClick={() => setActiveImg(img.url)}
                  className={clsx('overflow-hidden rounded-lg border-2', shown === img.url ? 'border-brand-500' : 'border-transparent')}>
                  <img src={img.url} alt="" className="aspect-square w-full object-cover" />
                </button>
              ))}
            </div>
          )}
          {p.description && <p className="mt-4 whitespace-pre-line text-sm text-slate-600">{p.description}</p>}
          <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {[
              ['Colour', p.color], ['Size', p.size], ['Supplier', p.supplier_name], ['Purchase date', date(p.purchase_date)],
              ['HSN', p.hsn_code], ['GST rate', p.gst_rate_pct === null ? null : `${p.gst_rate_pct}%`],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-xs text-slate-400">{k}</dt>
                <dd className="font-medium text-slate-700">{v || '—'}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Fig label="Purchased" value={qty(p.purchased_qty)} />
            <Fig label="Sold" value={qty(p.sold_qty)} />
            <Fig label="Damaged" value={qty(p.damaged_qty)} />
            <Fig label="Available" value={qty(p.available_qty)} strong />
          </div>

          <Card>
            <CardHeader title="Cost per piece" subtitle="Unit cost = NLC + packing for that channel (+ anything else your NLC does not include, see Settings)" />
            <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
              <Fig label="Purchase price" value={money(p.purchase_price)} />
              <Fig label="NLC" value={p.nlc_per_piece === null ? 'Not entered' : money(p.nlc_per_piece)} />
              <Fig label="MRP" value={money(p.mrp)} />
              <Fig label="Stock value at cost" value={money(p.stock_value_at_cost)} />
              <Fig label="Online packing" value={money(p.packing_cost_per_piece)} />
              <Fig label="Online unit cost" value={money(p.unit_cost)} strong />
              <Fig label="Offline packing" value={money(p.offline_packing_cost_per_piece)} />
              <Fig label="Offline unit cost" value={money(p.unit_cost_offline)} strong />
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-slate-100 p-5 sm:grid-cols-4">
              <Fig label="Total purchase cost" value={money(p.total_purchase_cost)} />
              <Fig label="Total NLC" value={money(p.total_nlc)} />
              <Fig label="Total online packing" value={money(p.total_packing_cost)} />
              <Fig label="Total offline packing" value={money(p.total_offline_packing_cost)} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Estimated profit by channel" subtitle={`Based on ${qty(Math.max(p.available_qty, 0))} pieces available — an estimate, not earned yet`} />
            <TableWrap>
              <thead className="bg-slate-50/80"><tr><Th>Channel</Th><Th className="text-right">Price</Th><Th className="text-right">Unit cost</Th><Th className="text-right">Selling exp.</Th><Th className="text-right">Profit / pc</Th><Th className="text-right">Margin</Th><Th className="text-right">On available stock</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {channels.map((c) => (
                  <tr key={c.label}>
                    <Td className="font-semibold">{c.label}</Td>
                    <Td className="text-right">{money(c.price)}</Td>
                    <Td className="text-right">{money(c.cost)}</Td>
                    <Td className="text-right">{money(c.exp)}</Td>
                    <Td className="text-right"><ProfitText value={c.profit}>{money(c.profit)}</ProfitText></Td>
                    <Td className="text-right">{pct(c.margin)}</Td>
                    <Td className="text-right"><ProfitText value={c.profit}>{c.profit === null ? '—' : money(c.profit * Math.max(p.available_qty, 0))}</ProfitText></Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <div className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
              Actual from recorded sales: revenue <b>{money(realizedRevenue)}</b>, cost of goods <b>{money(realizedCost)}</b>,
              gross profit <ProfitText value={realizedRevenue - realizedCost}>{money(realizedRevenue - realizedCost)}</ProfitText>
              <span className="text-slate-400"> (before order-level shipping/fees)</span>
            </div>
          </Card>

          <Card>
            <div className="flex gap-1 border-b border-slate-100 px-3 pt-3">
              {([['stock', 'Stock history'], ['purchases', 'Purchase history'], ['sales', 'Sales history']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)}
                  className={clsx('rounded-t-lg px-3 py-2 text-sm font-semibold', tab === k ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500 hover:text-slate-800')}>
                  {l}
                </button>
              ))}
            </div>
            {tab === 'stock' && (movements.length === 0 ? <EmptyState title="No stock movements yet" /> : (
              <TableWrap>
                <thead className="bg-slate-50/80"><tr><Th>Date</Th><Th>Type</Th><Th className="text-right">Qty</Th><Th>Note</Th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <Td>{date(m.created_at)}</Td>
                      <Td>{MOVEMENT_LABEL[m.movement_type]}</Td>
                      <Td className={clsx('text-right font-semibold', m.quantity > 0 ? 'text-emerald-600' : 'text-rose-600')}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</Td>
                      <Td className="text-slate-500">{m.note ?? ''}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ))}
            {tab === 'purchases' && (purchaseItems.length === 0 ? <EmptyState title="Not linked to any purchase bill" text="Opening stock entered with the product is shown in Stock history." /> : (
              <TableWrap>
                <thead className="bg-slate-50/80"><tr><Th>Date</Th><Th>Bill</Th><Th>Supplier</Th><Th className="text-right">Qty</Th><Th className="text-right">Rate</Th><Th className="text-right">NLC</Th><Th className="text-right">Total</Th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {purchaseItems.map((i) => (
                    <tr key={i.id} className={clsx(i.purchase_status === 'reversed' && 'opacity-50 line-through')}>
                      <Td>{date(i.purchase_date)}</Td>
                      <Td><Link className="font-semibold text-brand-600 hover:underline" to={`/purchases/${i.purchase_id}`}>{i.purchase_no}</Link></Td>
                      <Td>{i.supplier_name ?? '—'}</Td>
                      <Td className="text-right">{qty(i.quantity)}</Td>
                      <Td className="text-right">{money(i.purchase_rate)}</Td>
                      <Td className="text-right">{money(i.nlc_per_piece)}</Td>
                      <Td className="text-right">{money(i.line_total)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ))}
            {tab === 'sales' && (saleItems.length === 0 ? <EmptyState title="No sales yet" /> : (
              <TableWrap>
                <thead className="bg-slate-50/80"><tr><Th>Date</Th><Th>Sale</Th><Th>Channel</Th><Th>Status</Th><Th className="text-right">Qty</Th><Th className="text-right">Price</Th><Th className="text-right">Cost</Th><Th className="text-right">Gross profit</Th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {saleItems.map((s) => (
                    <tr key={s.id} className={clsx(s.is_void && 'opacity-60')}>
                      <Td>{date(s.order_date)}</Td>
                      <Td className="font-semibold">{s.sale_no}{s.order_id ? <span className="text-slate-400"> · {s.order_id}</span> : null}</Td>
                      <Td>{CHANNEL_LABEL[s.channel]}</Td>
                      <Td><Badge tone={s.is_void ? 'red' : s.order_status === 'delivered' ? 'green' : 'amber'}>{ORDER_STATUS_LABEL[s.order_status]}</Badge></Td>
                      <Td className="text-right">{qty(s.quantity)}</Td>
                      <Td className="text-right">{money(s.unit_price)}</Td>
                      <Td className="text-right">{money(s.unit_cost_snapshot)}</Td>
                      <Td className="text-right">{s.is_void ? '—' : <ProfitText value={s.line_revenue - s.line_cost}>{money(s.line_revenue - s.line_cost)}</ProfitText>}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ))}
          </Card>
        </div>
      </div>

      <Modal open={modal !== null} onClose={() => setModal(null)} title={modal === 'damage' ? 'Record damaged pieces' : 'Adjust stock after a physical count'}
        footer={<>
          <Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button>
          <Button onClick={submitModal} loading={damage.isPending || adjust.isPending}>Save</Button>
        </>}>
        <div className="space-y-4">
          <Alert>{modal === 'damage'
            ? <>Moves pieces from available stock ({qty(p.available_qty)}) to damaged. Use this for broken or unsellable items.</>
            : <>Use + to add pieces you found, − to remove missing pieces. Current available: <b>{qty(p.available_qty)}</b>. A reason is required and kept in history.</>}
          </Alert>
          <Field label={modal === 'damage' ? 'Damaged pieces' : 'Change (+ or −)'}>
            <Input type="number" inputMode="numeric" step="1" value={mQty} onChange={(e) => setMQty(e.target.value)} autoFocus />
          </Field>
          <Field label={modal === 'damage' ? 'Note (optional)' : 'Reason'} required={modal === 'adjust'}>
            <Textarea value={mNote} onChange={(e) => setMNote(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  )
}

function Fig({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <Card className="px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className={clsx('mt-0.5 truncate', strong ? 'text-lg font-extrabold text-slate-900' : 'text-base font-bold text-slate-700')}>{value}</div>
    </Card>
  )
}
