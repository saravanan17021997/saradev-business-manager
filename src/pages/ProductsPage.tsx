import { Archive, ImageOff, LayoutGrid, List, Package, PackagePlus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  ProfitText,
  Select,
  Spinner,
  TableWrap,
  Td,
  Th,
  clsx,
} from '@/components/ui'
import { useCategories, useProducts } from '@/lib/api'
import { CHANNEL_LABEL, money, pct, qty } from '@/lib/format'
import type { ProductView, StockStatus } from '@/lib/types'

type SortKey = 'newest' | 'name' | 'purchase_cost' | 'selling_price' | 'profit' | 'stock'

export function StockBadge({ p }: { p: Pick<ProductView, 'stock_status' | 'available_qty'> }) {
  const tone = p.stock_status === 'out' ? 'red' : p.stock_status === 'low' ? 'amber' : 'green'
  const label = p.stock_status === 'out' ? 'Out of stock' : p.stock_status === 'low' ? 'Low stock' : 'In stock'
  return <Badge tone={tone}>{label} · {qty(p.available_qty)}</Badge>
}

export function ProductThumb({ url, className }: { url: string | null; className?: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={clsx('rounded-xl object-cover', className)} />
  ) : (
    <div className={clsx('flex items-center justify-center rounded-xl bg-slate-100 text-slate-300', className)}>
      <ImageOff className="h-5 w-5" />
    </div>
  )
}

export default function ProductsPage() {
  const navigate = useNavigate()
  const { data: products = [], isLoading } = useProducts()
  const { data: categories = [] } = useCategories()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [stock, setStock] = useState<'' | StockStatus>('')
  const [sort, setSort] = useState<SortKey>('newest')
  const [view, setView] = useState<'cards' | 'table'>(() => (localStorageGet('sd_products_view') as 'cards' | 'table') ?? 'cards')
  const [showArchived, setShowArchived] = useState(false)

  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    const rows = products.filter(
      (p) =>
        p.is_archived === showArchived &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.color ?? '').toLowerCase().includes(q)) &&
        (!category || p.category_id === category) &&
        (!stock || p.stock_status === stock),
    )
    const by = (fn: (p: ProductView) => number | null) => (a: ProductView, b: ProductView) => (fn(b) ?? -Infinity) - (fn(a) ?? -Infinity)
    switch (sort) {
      case 'name': return rows.sort((a, b) => a.name.localeCompare(b.name))
      case 'purchase_cost': return rows.sort(by((p) => p.purchase_price))
      case 'selling_price': return rows.sort(by((p) => p.primary_price))
      case 'profit': return rows.sort(by((p) => p.est_profit_per_piece))
      case 'stock': return rows.sort((a, b) => a.available_qty - b.available_qty)
      default: return rows
    }
  }, [products, search, category, stock, sort, showArchived])

  const setViewSaved = (v: 'cards' | 'table') => {
    setView(v)
    localStorageSet('sd_products_view', v)
  }

  return (
    <div>
      <PageHeader
        title="My Products"
        subtitle={`${products.filter((p) => !p.is_archived).length} active products`}
        actions={<Button onClick={() => navigate('/products/new')} icon={<PackagePlus className="h-4 w-4" />}>Add product</Button>}
      />

      <Card className="mb-4 p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_180px_160px_180px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, SKU or colour" className="pl-9" />
          </div>
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={stock} onChange={(e) => setStock(e.target.value as StockStatus | '')}>
            <option value="">All stock</option>
            <option value="ok">In stock</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="newest">Newest first</option>
            <option value="name">Name A–Z</option>
            <option value="purchase_cost">Purchase cost (high→low)</option>
            <option value="selling_price">Selling price (high→low)</option>
            <option value="profit">Profit / piece (high→low)</option>
            <option value="stock">Stock (low→high)</option>
          </Select>
          <div className="flex gap-1">
            <Button variant={view === 'cards' ? 'subtle' : 'ghost'} onClick={() => setViewSaved('cards')} icon={<LayoutGrid className="h-4 w-4" />} aria-label="Card view" />
            <Button variant={view === 'table' ? 'subtle' : 'ghost'} onClick={() => setViewSaved('table')} icon={<List className="h-4 w-4" />} aria-label="Table view" />
            <Button variant={showArchived ? 'subtle' : 'ghost'} onClick={() => setShowArchived((v) => !v)} icon={<Archive className="h-4 w-4" />}
              title={showArchived ? 'Showing archived' : 'Show archived'} aria-label="Toggle archived" />
          </div>
        </div>
      </Card>

      {isLoading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState icon={<Package className="h-6 w-6" />}
            title={products.length === 0 ? 'No products yet' : showArchived ? 'No archived products' : 'No products match'}
            text={products.length === 0 ? 'Add your first product with its photo, quantity, NLC and prices.' : 'Try a different search or filter.'}
            action={products.length === 0 && <Button onClick={() => navigate('/products/new')}>Add first product</Button>} />
        </Card>
      ) : view === 'cards' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <Link key={p.id} to={`/products/${p.id}`}>
              <Card className="h-full p-4 transition hover:-translate-y-0.5 hover:shadow-glass">
                <div className="flex gap-3">
                  <ProductThumb url={p.primary_image_url} className="h-20 w-20 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-400">{p.sku}{p.category_name ? ` · ${p.category_name}` : ''}</div>
                    <div className="mt-2"><StockBadge p={p} /></div>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <Mini label="Unit cost" value={p.unit_cost === null ? 'No NLC' : money(p.unit_cost)} warn={p.unit_cost === null} />
                  <Mini label={p.primary_channel ? CHANNEL_LABEL[p.primary_channel] : 'Price'} value={money(p.primary_price)} />
                  <Mini label="Profit / pc" value={<ProfitText value={p.est_profit_per_piece}>{money(p.est_profit_per_piece)}</ProfitText>} />
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                  <span>Bought {qty(p.purchased_qty)} · Sold {qty(p.sold_qty)}</span>
                  <span>Margin {pct(p.est_margin_pct)}</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <TableWrap>
            <thead className="bg-slate-50/80">
              <tr>
                <Th>Product</Th><Th>SKU</Th><Th className="text-right">Bought</Th><Th className="text-right">Sold</Th>
                <Th className="text-right">Available</Th><Th className="text-right">Purchase</Th><Th className="text-right">NLC</Th>
                <Th className="text-right">Packing (online / offline)</Th><Th className="text-right">Unit cost (online)</Th><Th className="text-right">MRP</Th>
                <Th className="text-right">Selling</Th><Th className="text-right">Profit/pc</Th><Th className="text-right">Margin</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((p) => (
                <tr key={p.id} className="cursor-pointer hover:bg-brand-50/30" onClick={() => navigate(`/products/${p.id}`)}>
                  <Td>
                    <div className="flex items-center gap-2">
                      <ProductThumb url={p.primary_image_url} className="h-9 w-9" />
                      <div className="max-w-[220px] truncate font-semibold text-slate-900">{p.name}</div>
                    </div>
                  </Td>
                  <Td className="text-slate-500">{p.sku}</Td>
                  <Td className="text-right">{qty(p.purchased_qty)}</Td>
                  <Td className="text-right">{qty(p.sold_qty)}</Td>
                  <Td className="text-right"><StockBadge p={p} /></Td>
                  <Td className="text-right">{money(p.purchase_price)}</Td>
                  <Td className="text-right">{p.nlc_per_piece === null ? <Badge tone="amber">missing</Badge> : money(p.nlc_per_piece)}</Td>
                  <Td className="text-right">{money(p.packing_cost_per_piece)} / {money(p.offline_packing_cost_per_piece)}</Td>
                  <Td className="text-right font-semibold">{money(p.unit_cost)}</Td>
                  <Td className="text-right">{money(p.mrp)}</Td>
                  <Td className="text-right">{money(p.primary_price)}</Td>
                  <Td className="text-right"><ProfitText value={p.est_profit_per_piece}>{money(p.est_profit_per_piece)}</ProfitText></Td>
                  <Td className="text-right">{pct(p.est_margin_pct)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      )}
    </div>
  )
}

function Mini({ label, value, warn }: { label: string; value: React.ReactNode; warn?: boolean }) {
  return (
    <div className={clsx('rounded-xl px-2 py-2', warn ? 'bg-amber-50' : 'bg-slate-50')}>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className={clsx('mt-0.5 truncate text-sm font-bold', warn ? 'text-amber-700' : 'text-slate-800')}>{value}</div>
    </div>
  )
}

function localStorageGet(k: string) {
  try { return localStorage.getItem(k) } catch { return null }
}
function localStorageSet(k: string, v: string) {
  try { localStorage.setItem(k, v) } catch { /* storage unavailable */ }
}
