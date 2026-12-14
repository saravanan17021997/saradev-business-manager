import { Download, FileSpreadsheet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button, Card, EmptyState, Input, PageHeader, ProfitText, Spinner, TableWrap, Td, Th, clsx } from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { useExpenses, useProducts, usePurchaseItems, useSaleItems, useSales } from '@/lib/api'
import { round2 } from '@/lib/calc'
import { exportCsv, exportExcel, type ExportColumn } from '@/lib/exporter'
import { CHANNEL_LABEL, EXPENSE_LABEL, ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL, money, monthLabel, todayISO } from '@/lib/format'
import { monthlyProfit, productSales } from '@/lib/metrics'

type ReportKey = 'purchases' | 'stock' | 'product_profit' | 'sales' | 'meesho' | 'flipkart' | 'offline' | 'expenses' | 'monthly'

const REPORTS: { key: ReportKey; label: string; dated: boolean }[] = [
  { key: 'purchases', label: 'Total purchase report', dated: true },
  { key: 'stock', label: 'Product-wise stock report', dated: false },
  { key: 'product_profit', label: 'Product-wise profit report', dated: true },
  { key: 'sales', label: 'Sales report (all channels)', dated: true },
  { key: 'meesho', label: 'Meesho sales report', dated: true },
  { key: 'flipkart', label: 'Flipkart sales report', dated: true },
  { key: 'offline', label: 'Offline sales report', dated: true },
  { key: 'expenses', label: 'Expense report', dated: true },
  { key: 'monthly', label: 'Monthly profit report', dated: false },
]

type Row = Record<string, string | number | null | undefined>
interface Built { cols: ExportColumn<Row>[]; rows: Row[]; totals?: Row }

const firstOfMonth = () => todayISO().slice(0, 8) + '01'

export default function ReportsPage() {
  const toast = useToast()
  const [key, setKey] = useState<ReportKey>('sales')
  const [from, setFrom] = useState(firstOfMonth())
  const [to, setTo] = useState(todayISO())
  const [exporting, setExporting] = useState(false)

  const products = useProducts()
  const sales = useSales()
  const saleItems = useSaleItems()
  const purchaseItems = usePurchaseItems()
  const expenses = useExpenses()
  const loading = [products, sales, saleItems, purchaseItems, expenses].some((q) => q.isLoading)
  const def = REPORTS.find((r) => r.key === key)!
  const inRange = (d: string) => !def.dated || ((!from || d >= from) && (!to || d <= to))

  const built = useMemo<Built | null>(() => {
    if (loading) return null
    const m = (h: string, k: string, width = 14): ExportColumn<Row> => ({ header: h, value: (r) => r[k] as number, type: 'money', width })
    const n = (h: string, k: string, width = 10): ExportColumn<Row> => ({ header: h, value: (r) => r[k] as number, type: 'number', width })
    const t = (h: string, k: string, width = 18): ExportColumn<Row> => ({ header: h, value: (r) => r[k] as string, width })
    const sum = (rows: Row[], k: string) => round2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0))

    switch (key) {
      case 'purchases': {
        const rows: Row[] = (purchaseItems.data ?? []).filter((i) => i.purchase_status === 'active' && inRange(i.purchase_date)).map((i) => ({
          date: i.purchase_date, bill: i.purchase_no, invoice: i.invoice_number, supplier: i.supplier_name, product: i.product_name, sku: i.product_sku,
          qty: i.quantity, rate: i.purchase_rate, nlc: i.nlc_per_piece, total: i.line_total,
        }))
        return { rows, cols: [t('Date', 'date', 12), t('Bill', 'bill', 11), t('Invoice', 'invoice', 12), t('Supplier', 'supplier'), t('Product', 'product', 30), t('SKU', 'sku', 11), n('Qty', 'qty'), m('Rate', 'rate'), m('NLC', 'nlc'), m('Line total', 'total')],
          totals: { product: 'TOTAL (bill-level charges not included)', qty: sum(rows, 'qty'), total: sum(rows, 'total') } }
      }
      case 'stock': {
        const rows: Row[] = (products.data ?? []).filter((p) => !p.is_archived).map((p) => ({
          product: p.name, sku: p.sku, category: p.category_name, purchased: p.purchased_qty, sold: p.sold_qty, damaged: p.damaged_qty,
          available: p.available_qty, alert: p.min_stock_alert, status: p.stock_status === 'out' ? 'Out' : p.stock_status === 'low' ? 'Low' : 'OK',
          unit_cost: p.unit_cost, value: p.stock_value_at_cost,
        }))
        return { rows, cols: [t('Product', 'product', 30), t('SKU', 'sku', 11), t('Category', 'category'), n('Purchased', 'purchased'), n('Sold', 'sold'), n('Damaged', 'damaged'), n('Available', 'available'), n('Alert at', 'alert'), t('Status', 'status', 8), m('Unit cost', 'unit_cost'), m('Stock value', 'value')],
          totals: { product: 'TOTAL', purchased: sum(rows, 'purchased'), sold: sum(rows, 'sold'), damaged: sum(rows, 'damaged'), available: sum(rows, 'available'), value: sum(rows, 'value') } }
      }
      case 'product_profit': {
        const byProduct = new Map((products.data ?? []).map((p) => [p.id, p]))
        const sold = productSales((saleItems.data ?? []).filter((i) => inRange(i.order_date)))
        const rows: Row[] = sold.map((r) => {
          const p = byProduct.get(r.product_id)
          return {
            product: r.name, sku: r.sku, qty: r.qty, revenue: r.revenue, cost: r.cost, gross: r.grossProfit,
            margin: r.revenue > 0 ? round2((r.grossProfit / r.revenue) * 100) : null,
            available: p?.available_qty ?? null, est_remaining: p?.est_total_profit ?? null,
          }
        })
        return { rows, cols: [t('Product', 'product', 30), t('SKU', 'sku', 11), n('Pcs sold', 'qty'), m('Sales', 'revenue'), m('Cost of goods', 'cost'), m('Gross profit', 'gross'), n('Margin %', 'margin'), n('Available', 'available'), m('Est. profit on stock', 'est_remaining', 18)],
          totals: { product: 'TOTAL (before order shipping/fees)', qty: sum(rows, 'qty'), revenue: sum(rows, 'revenue'), cost: sum(rows, 'cost'), gross: sum(rows, 'gross') } }
      }
      case 'sales': case 'meesho': case 'flipkart': case 'offline': {
        const ch = key === 'sales' ? null : key
        const rows: Row[] = (sales.data ?? []).filter((s) => (!ch || s.channel === ch) && inRange(s.order_date)).map((s) => ({
          date: s.order_date, sale: s.sale_no, order_id: s.order_id, channel: CHANNEL_LABEL[s.channel], customer: s.customer_name,
          status: ORDER_STATUS_LABEL[s.order_status], payment: PAYMENT_STATUS_LABEL[s.payment_status], qty: s.total_qty,
          gross: s.gross_revenue, discount: s.discount, net: s.net_revenue, cost: s.effective_cost, shipping: s.shipping_expense,
          fees: s.marketplace_charges, other: s.other_expenses, profit: s.net_profit,
          state: s.profit_state === 'expected' ? 'Expected' : s.profit_state === 'loss' ? 'Loss' : 'Realized',
        }))
        return { rows, cols: [t('Date', 'date', 12), t('Sale', 'sale', 11), t('Order ID', 'order_id'), t('Channel', 'channel', 10), t('Customer', 'customer'), t('Status', 'status', 11), t('Payment', 'payment', 10), n('Pcs', 'qty', 6), m('Gross', 'gross'), m('Discount', 'discount'), m('Net sales', 'net'), m('Product cost', 'cost'), m('Shipping', 'shipping'), m('Marketplace', 'fees'), m('Other', 'other'), m('Net profit', 'profit'), t('Profit type', 'state', 11)],
          totals: { sale: 'TOTAL', qty: sum(rows.filter((r) => r.status !== 'Cancelled' && r.status !== 'Returned' && r.status !== 'RTO'), 'qty'), gross: sum(rows, 'gross'), discount: sum(rows, 'discount'), net: sum(rows, 'net'), cost: sum(rows, 'cost'), shipping: sum(rows, 'shipping'), fees: sum(rows, 'fees'), other: sum(rows, 'other'), profit: sum(rows, 'profit') } }
      }
      case 'expenses': {
        const rows: Row[] = (expenses.data ?? []).filter((e) => !e.is_archived && inRange(e.expense_date)).map((e) => ({
          date: e.expense_date, category: EXPENSE_LABEL[e.category], description: e.description, product: e.product_name, amount: e.amount,
        }))
        return { rows, cols: [t('Date', 'date', 12), t('Category', 'category'), t('Description', 'description', 36), t('Product', 'product', 24), m('Amount', 'amount')],
          totals: { category: 'TOTAL', amount: sum(rows, 'amount') } }
      }
      case 'monthly': {
        const rows: Row[] = monthlyProfit(sales.data ?? [], expenses.data ?? [], 12).map((r) => ({
          month: monthLabel(r.month), orders: r.orders, revenue: r.revenue, cost: r.costOfGoods, selling: r.sellingExpenses,
          order_profit: r.orderProfit, general: r.generalExpenses, net: r.netProfit, expected: r.expectedProfit,
        }))
        return { rows, cols: [t('Month', 'month', 10), n('Orders', 'orders'), m('Net sales', 'revenue'), m('Product cost', 'cost'), m('Order expenses', 'selling', 16), m('Order profit (realized)', 'order_profit', 22), m('General expenses', 'general', 17), m('Net profit', 'net'), m('Expected (pending)', 'expected', 18)],
          totals: { month: 'TOTAL', orders: sum(rows, 'orders'), revenue: sum(rows, 'revenue'), cost: sum(rows, 'cost'), selling: sum(rows, 'selling'), order_profit: sum(rows, 'order_profit'), general: sum(rows, 'general'), net: sum(rows, 'net'), expected: sum(rows, 'expected') } }
      }
    }
  }, [loading, key, from, to, products.data, sales.data, saleItems.data, purchaseItems.data, expenses.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const fileName = `SaraDev ${def.label}${def.dated ? ` ${from || 'start'} to ${to || 'today'}` : ''}`
  const doExport = async (kind: 'csv' | 'xlsx') => {
    if (!built) return
    const rows = built.totals ? [...built.rows, built.totals] : built.rows
    setExporting(true)
    try {
      if (kind === 'csv') exportCsv(fileName, rows, built.cols)
      else await exportExcel(fileName, rows, built.cols, def.label)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const fmt = (c: ExportColumn<Row>, r: Row) => {
    const v = c.value(r)
    if (v === null || v === undefined || v === '') return ''
    if (c.type === 'money') return money(Number(v))
    return String(v)
  }

  return (
    <div>
      <PageHeader title="Reports" subtitle="Pick a report, choose dates, and download as Excel or CSV"
        actions={<>
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} disabled={!built?.rows.length} onClick={() => doExport('csv')}>CSV</Button>
          <Button icon={<FileSpreadsheet className="h-4 w-4" />} loading={exporting} disabled={!built?.rows.length} onClick={() => doExport('xlsx')}>Excel</Button>
        </>} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr]">
        <Card className="h-fit p-2">
          {REPORTS.map((r) => (
            <button key={r.key} onClick={() => setKey(r.key)}
              className={clsx('block w-full rounded-xl px-3 py-2 text-left text-sm font-semibold', key === r.key ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50')}>
              {r.label}
            </button>
          ))}
        </Card>

        <div className="min-w-0 space-y-4">
          {def.dated && (
            <Card className="flex flex-wrap items-end gap-3 p-3">
              <label className="text-xs font-semibold text-slate-500">From<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-44" /></label>
              <label className="text-xs font-semibold text-slate-500">To<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-44" /></label>
              <Button variant="ghost" size="sm" onClick={() => { setFrom(firstOfMonth()); setTo(todayISO()) }}>This month</Button>
              <Button variant="ghost" size="sm" onClick={() => { setFrom(''); setTo('') }}>All time</Button>
            </Card>
          )}
          <Card>
            {!built ? <Spinner /> : built.rows.length === 0 ? <EmptyState title="No records for this report" text="Try another date range." /> : (
              <TableWrap>
                <thead className="bg-slate-50/80"><tr>{built.cols.map((c) => <Th key={c.header} className={c.type ? 'text-right' : ''}>{c.header}</Th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {built.rows.map((r, i) => (
                    <tr key={i}>
                      {built.cols.map((c) => (
                        <Td key={c.header} className={c.type ? 'text-right' : ''}>
                          {c.header.toLowerCase().includes('profit') && c.type === 'money' ? <ProfitText value={Number(c.value(r))}>{fmt(c, r)}</ProfitText> : fmt(c, r)}
                        </Td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {built.totals && (
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                    <tr>{built.cols.map((c) => <Td key={c.header} className={clsx('font-bold', c.type ? 'text-right' : '')}>{fmt(c, built.totals!)}</Td>)}</tr>
                  </tfoot>
                )}
              </TableWrap>
            )}
          </Card>
          <p className="text-xs text-slate-400">Profit figures exclude GST. Cancelled/returned/RTO orders show 0 sales; their shipping and charges appear as a loss. Archived expenses and reversed purchases are left out.</p>
        </div>
      </div>
    </div>
  )
}
