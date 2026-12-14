import {
  AlertTriangle,
  Boxes,
  IndianRupee,
  Package,
  PackagePlus,
  PiggyBank,
  Receipt,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react'
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useAuth } from '@/auth/AuthProvider'
import { Alert, Badge, Button, Card, CardHeader, EmptyState, ProfitText, Spinner, StatCard } from '@/components/ui'
import { useExpenses, useProducts, usePurchases, useSaleItems, useSales, useStockMovements } from '@/lib/api'
import { CHANNEL_LABEL, ORDER_STATUS_LABEL, date, money, monthLabel, qty } from '@/lib/format'
import { categoryInventory, dashboardMetrics, monthlyProfit, productSales } from '@/lib/metrics'
import { ProductThumb } from './ProductsPage'
import { channelTone, statusTone } from './SalesPage'

const axisMoney = (v: number) => (Math.abs(v) >= 1000 ? `₹${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `₹${v}`)

export default function DashboardPage() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const products = useProducts()
  const sales = useSales()
  const purchases = usePurchases()
  const expenses = useExpenses()
  const opening = useStockMovements({ type: 'opening' })
  const saleItems = useSaleItems()

  const loading = [products, sales, purchases, expenses, opening, saleItems].some((q) => q.isLoading)
  const error = [products, sales, purchases, expenses, opening, saleItems].find((q) => q.error)?.error

  const data = useMemo(() => {
    if (loading) return null
    const p = products.data ?? []
    const s = sales.data ?? []
    return {
      m: dashboardMetrics(p, s, purchases.data ?? [], expenses.data ?? [], opening.data ?? []),
      months: monthlyProfit(s, expenses.data ?? [], 6).map((r) => ({ ...r, label: monthLabel(r.month) })),
      categories: categoryInventory(p),
      best: productSales(saleItems.data ?? []).slice(0, 5),
      productById: new Map(p.map((x) => [x.id, x])),
    }
  }, [loading, products.data, sales.data, purchases.data, expenses.data, opening.data, saleItems.data])

  if (error) return <Alert tone="error">Could not load the dashboard: {(error as Error).message}</Alert>
  if (!data) return <Spinner label="Calculating your figures…" />
  const { m, months, categories, best, productById } = data
  const recentPurchases = (purchases.data ?? []).slice(0, 5)
  const recentSales = (sales.data ?? []).slice(0, 5)
  const hasData = (products.data ?? []).length > 0
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{greeting}{profile?.full_name ? `, ${profile.full_name.split(' ')[0].split('@')[0]}` : ''}</h1>
          <p className="mt-1 text-sm text-slate-500">SaraDev Enterprises — all figures from your saved records</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<Truck className="h-4 w-4" />} onClick={() => navigate('/purchases/new')}>Purchase</Button>
          <Button variant="secondary" icon={<ShoppingBag className="h-4 w-4" />} onClick={() => navigate('/sales/new')}>Sale</Button>
          <Button icon={<PackagePlus className="h-4 w-4" />} onClick={() => navigate('/products/new')}>Add product</Button>
        </div>
      </div>

      {!hasData && (
        <Card>
          <EmptyState icon={<Sparkles className="h-6 w-6" />} title="Welcome! Let's add your first stock"
            text="Tip: create a purchase bill with your supplier estimate totals (amount, line items, pieces), then add each product to it with its photo, NLC and prices. The bill shows how many lines and pieces you have entered."
            action={<div className="flex gap-2"><Button variant="secondary" onClick={() => navigate('/purchases/new')}>Create purchase bill</Button><Button onClick={() => navigate('/products/new')}>Add product</Button></div>} />
        </Card>
      )}

      {m.productsMissingNlc > 0 && (
        <Alert tone="warn">{m.productsMissingNlc} product{m.productsMissingNlc > 1 ? 's have' : ' has'} no NLC yet — {m.productsMissingNlc > 1 ? 'they are' : 'it is'} left out of estimated profit and cannot be sold. <Link to="/products" className="font-semibold underline">Review products</Link></Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total products" value={qty(m.totalProducts)} icon={<Package className="h-5 w-5" />} hint={`${qty(m.totalPurchasedQty)} pieces purchased`} />
        <StatCard label="Available stock" value={`${qty(m.availableStock)} pcs`} icon={<Boxes className="h-5 w-5" />} tone="violet" hint={`Worth ${money(m.stockValueAtCost, { whole: true })} at cost`} />
        <StatCard label="Purchase investment" value={money(m.purchaseInvestment, { whole: true })} icon={<Wallet className="h-5 w-5" />} tone="slate"
          hint={`Bills ${money(m.investmentBreakdown.bills, { whole: true })} · opening ${money(m.investmentBreakdown.openingStock, { whole: true })}${m.investmentBreakdown.productExtras ? ` · extras ${money(m.investmentBreakdown.productExtras, { whole: true })}` : ''}`} />
        <StatCard label="Total sales" value={money(m.totalSales, { whole: true })} icon={<IndianRupee className="h-5 w-5" />} tone="blue" hint="Net of discounts, excl. cancelled/returned" />
        <StatCard label="Total expenses" value={money(m.totalGeneralExpenses + m.totalSellingExpenses, { whole: true })} icon={<Receipt className="h-5 w-5" />} tone="amber"
          hint={`General ${money(m.totalGeneralExpenses, { whole: true })} · on orders ${money(m.totalSellingExpenses, { whole: true })}`} />
        <StatCard label="Estimated potential profit" value={money(m.estimatedPotentialProfit, { whole: true })} icon={<TrendingUp className="h-5 w-5" />} tone="violet" hint="If all available stock sells at your prices" />
        <StatCard label="Actual realized profit" icon={<PiggyBank className="h-5 w-5" />} tone="green"
          value={<ProfitText value={m.realizedNetProfit}>{money(m.realizedNetProfit, { whole: true })}</ProfitText>}
          hint={`Orders ${money(m.realizedOrderProfit, { whole: true })} − general expenses`} />
        <StatCard label="Expected profit" value={money(m.expectedProfit, { whole: true })} icon={<ShoppingBag className="h-5 w-5" />} tone="amber" hint="Pending & shipped orders (not earned yet)" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Monthly sales & profit" subtitle="Last 6 months · profit = delivered orders minus returns/RTO and general expenses" />
          <div className="h-72 p-3">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={months} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={axisMoney} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip formatter={(v: unknown) => money(Number(v))} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Sales" fill="#93b4fd" radius={[6, 6, 0, 0]} maxBarSize={36} />
                <Line dataKey="netProfit" name="Net profit" stroke="#059669" strokeWidth={2.5} dot={{ r: 3 }} type="monotone" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-500" />Low stock</span>} subtitle="At or below each product's alert level" />
          {m.lowStock.length === 0 ? <EmptyState title="All good" text="No products are low on stock." /> : (
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {m.lowStock.slice(0, 12).map((p) => (
                <Link key={p.id} to={`/products/${p.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                  <ProductThumb url={p.primary_image_url} className="h-9 w-9 shrink-0" />
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-slate-800">{p.name}</div><div className="text-xs text-slate-400">Alert at {p.min_stock_alert}</div></div>
                  <Badge tone={p.stock_status === 'out' ? 'red' : 'amber'}>{qty(p.available_qty)} left</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Best-selling products" subtitle="By pieces sold" />
          {best.length === 0 ? <EmptyState title="No sales yet" /> : (
            <div className="divide-y divide-slate-100">
              {best.map((b, i) => (
                <Link key={b.product_id} to={`/products/${b.product_id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                  <span className="w-4 text-xs font-bold text-slate-400">{i + 1}</span>
                  <ProductThumb url={productById.get(b.product_id)?.primary_image_url ?? null} className="h-9 w-9 shrink-0" />
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-slate-800">{b.name}</div><div className="text-xs text-slate-400">{money(b.revenue)} sales</div></div>
                  <div className="text-right"><div className="text-sm font-bold">{qty(b.qty)} pcs</div><div className="text-xs"><ProfitText value={b.grossProfit}>{money(b.grossProfit)}</ProfitText></div></div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Category-wise inventory" subtitle="Available pieces by category" />
          {categories.length === 0 ? <EmptyState title="No products yet" /> : (
            <div className="h-64 p-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categories} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="category" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} width={130} />
                  <Tooltip formatter={(v: unknown, n: unknown) => (n === 'Stock value' ? money(Number(v)) : `${v} pcs`)} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                  <Bar dataKey="available" name="Available" fill="#3b6cf6" radius={[0, 6, 6, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Recent sales" action={<Link to="/sales" className="text-xs font-semibold text-brand-600 hover:underline">View all</Link>} />
          {recentSales.length === 0 ? <EmptyState title="No sales yet" /> : (
            <div className="divide-y divide-slate-100">
              {recentSales.map((s) => (
                <div key={s.id} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">{s.sale_no} <Badge tone={channelTone(s.channel)}>{CHANNEL_LABEL[s.channel]}</Badge></div>
                    <div className="text-xs text-slate-400">{date(s.order_date)} · {qty(s.total_qty)} pcs</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold">{money(s.net_revenue)}</div>
                    <Badge tone={statusTone(s.order_status)}>{ORDER_STATUS_LABEL[s.order_status]}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="Recent purchases" action={<Link to="/purchases" className="text-xs font-semibold text-brand-600 hover:underline">View all</Link>} />
          {recentPurchases.length === 0 ? <EmptyState title="No purchases yet" /> : (
            <div className="divide-y divide-slate-100">
              {recentPurchases.map((p) => (
                <Link key={p.id} to={`/purchases/${p.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-800">{p.purchase_no} {p.status === 'reversed' && <Badge tone="red">Reversed</Badge>}</div>
                    <div className="text-xs text-slate-400">{date(p.purchase_date)} · {p.supplier_name ?? 'No supplier'} · {qty(p.total_qty)} pcs</div>
                  </div>
                  <div className="text-sm font-bold">{money(p.grand_total)}</div>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
