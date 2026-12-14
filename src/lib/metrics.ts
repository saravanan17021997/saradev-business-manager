/**
 * Dashboard & report figures, worked out ONLY from real saved data.
 * Pure functions so they can be unit-tested (metrics.test.ts).
 */
import { round2 } from './calc'
import { monthKey } from './format'
import type { ExpenseView, ProductView, PurchaseView, SaleItemView, SaleView, StockMovementView } from './types'

export interface DashboardMetrics {
  totalProducts: number
  totalPurchasedQty: number
  availableStock: number
  purchaseInvestment: number
  investmentBreakdown: { bills: number; openingStock: number; productExtras: number }
  totalSales: number
  totalGeneralExpenses: number
  totalSellingExpenses: number
  estimatedPotentialProfit: number
  productsMissingNlc: number
  realizedOrderProfit: number
  realizedNetProfit: number
  expectedProfit: number
  stockValueAtCost: number
  lowStock: ProductView[]
}

export function dashboardMetrics(
  products: ProductView[],
  sales: SaleView[],
  purchases: PurchaseView[],
  expenses: ExpenseView[],
  openingMovements: StockMovementView[],
): DashboardMetrics {
  const active = products.filter((p) => !p.is_archived)
  const byId = new Map(products.map((p) => [p.id, p]))
  const bills = purchases.filter((p) => p.status === 'active').reduce((a, p) => a + p.grand_total, 0)
  const openingStock = openingMovements
    .filter((m) => m.movement_type === 'opening')
    .reduce((a, m) => a + m.quantity * (byId.get(m.product_id)?.purchase_price ?? 0), 0)
  const productExtras = products.reduce((a, p) => a + (p.additional_purchase_expenses ?? 0), 0)
  const generalExpenses = expenses.filter((e) => !e.is_archived).reduce((a, e) => a + e.amount, 0)
  const realizedOrderProfit = sales.filter((s) => s.profit_state !== 'expected').reduce((a, s) => a + s.net_profit, 0)

  return {
    totalProducts: active.length,
    totalPurchasedQty: products.reduce((a, p) => a + p.purchased_qty, 0),
    availableStock: active.reduce((a, p) => a + Math.max(p.available_qty, 0), 0),
    purchaseInvestment: round2(bills + openingStock + productExtras),
    investmentBreakdown: { bills: round2(bills), openingStock: round2(openingStock), productExtras: round2(productExtras) },
    totalSales: round2(sales.filter((s) => !s.is_void).reduce((a, s) => a + s.net_revenue, 0)),
    totalGeneralExpenses: round2(generalExpenses),
    totalSellingExpenses: round2(sales.reduce((a, s) => a + s.selling_expenses, 0)),
    estimatedPotentialProfit: round2(active.reduce((a, p) => a + (p.est_total_profit ?? 0), 0)),
    productsMissingNlc: active.filter((p) => p.nlc_per_piece === null).length,
    realizedOrderProfit: round2(realizedOrderProfit),
    realizedNetProfit: round2(realizedOrderProfit - generalExpenses),
    expectedProfit: round2(sales.filter((s) => s.profit_state === 'expected').reduce((a, s) => a + s.net_profit, 0)),
    stockValueAtCost: round2(active.reduce((a, p) => a + (p.stock_value_at_cost ?? 0), 0)),
    lowStock: active
      .filter((p) => p.stock_status !== 'ok')
      .sort((a, b) => a.available_qty - b.available_qty),
  }
}

export interface MonthRow {
  month: string
  orders: number
  revenue: number
  costOfGoods: number
  sellingExpenses: number
  orderProfit: number // realized + losses (delivered / cancelled / returned / RTO)
  expectedProfit: number // pending + shipped
  generalExpenses: number
  netProfit: number // orderProfit - generalExpenses
}

/** Month-by-month profit. Months with no activity are filled with zeros. */
export function monthlyProfit(sales: SaleView[], expenses: ExpenseView[], months = 12, today = new Date()): MonthRow[] {
  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1)
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const rows = new Map<string, MonthRow>(
    keys.map((k) => [k, { month: k, orders: 0, revenue: 0, costOfGoods: 0, sellingExpenses: 0, orderProfit: 0, expectedProfit: 0, generalExpenses: 0, netProfit: 0 }]),
  )
  for (const s of sales) {
    const r = rows.get(monthKey(s.order_date))
    if (!r) continue
    r.orders += 1
    r.revenue += s.net_revenue
    r.costOfGoods += s.effective_cost
    r.sellingExpenses += s.selling_expenses
    if (s.profit_state === 'expected') r.expectedProfit += s.net_profit
    else r.orderProfit += s.net_profit
  }
  for (const e of expenses) {
    if (e.is_archived) continue
    const r = rows.get(monthKey(e.expense_date))
    if (r) r.generalExpenses += e.amount
  }
  return keys.map((k) => {
    const r = rows.get(k)!
    return {
      ...r,
      revenue: round2(r.revenue),
      costOfGoods: round2(r.costOfGoods),
      sellingExpenses: round2(r.sellingExpenses),
      orderProfit: round2(r.orderProfit),
      expectedProfit: round2(r.expectedProfit),
      generalExpenses: round2(r.generalExpenses),
      netProfit: round2(r.orderProfit - r.generalExpenses),
    }
  })
}

export interface ProductSalesRow {
  product_id: string
  name: string
  sku: string
  qty: number
  revenue: number
  cost: number
  grossProfit: number
}

/** Per-product sales from non-cancelled orders (gross, before order-level shipping/fees). */
export function productSales(items: SaleItemView[]): ProductSalesRow[] {
  const m = new Map<string, ProductSalesRow>()
  for (const i of items) {
    if (i.is_void) continue
    const r = m.get(i.product_id) ?? { product_id: i.product_id, name: i.product_name, sku: i.product_sku, qty: 0, revenue: 0, cost: 0, grossProfit: 0 }
    r.qty += i.quantity
    r.revenue += i.line_revenue
    r.cost += i.line_cost
    m.set(i.product_id, r)
  }
  return [...m.values()]
    .map((r) => ({ ...r, revenue: round2(r.revenue), cost: round2(r.cost), grossProfit: round2(r.revenue - r.cost) }))
    .sort((a, b) => b.qty - a.qty)
}

export interface CategoryRow {
  category: string
  products: number
  available: number
  stockValue: number
}

export function categoryInventory(products: ProductView[]): CategoryRow[] {
  const m = new Map<string, CategoryRow>()
  for (const p of products) {
    if (p.is_archived) continue
    const k = p.category_name ?? 'Uncategorised'
    const r = m.get(k) ?? { category: k, products: 0, available: 0, stockValue: 0 }
    r.products += 1
    r.available += Math.max(p.available_qty, 0)
    r.stockValue += p.stock_value_at_cost ?? 0
    m.set(k, r)
  }
  return [...m.values()].map((r) => ({ ...r, stockValue: round2(r.stockValue) })).sort((a, b) => b.available - a.available)
}
