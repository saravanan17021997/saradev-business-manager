import { describe, expect, it } from 'vitest'
import { categoryInventory, dashboardMetrics, monthlyProfit, productSales } from './metrics'
import type { ExpenseView, ProductView, PurchaseView, SaleItemView, SaleView, StockMovementView } from './types'

const product = (o: Partial<ProductView>): ProductView =>
  ({
    id: 'p1', sku: 'SDE-00001', name: 'Earrings', is_archived: false, purchased_qty: 10, available_qty: 8,
    purchase_price: 30, additional_purchase_expenses: 0, nlc_per_piece: 32, est_total_profit: 312,
    stock_value_at_cost: 320, stock_status: 'ok', category_name: 'Jewellery', ...o,
  }) as ProductView

const sale = (o: Partial<SaleView>): SaleView =>
  ({ id: 's', order_date: '2026-12-14', is_void: false, net_revenue: 0, effective_cost: 0, selling_expenses: 0, net_profit: 0, profit_state: 'realized', ...o }) as SaleView

describe('dashboardMetrics', () => {
  const products = [
    product({}),
    product({ id: 'p2', name: 'Chopper', purchased_qty: 5, available_qty: 1, stock_status: 'low', nlc_per_piece: null, est_total_profit: null, stock_value_at_cost: null, category_name: null }),
  ]
  const sales = [
    sale({ net_revenue: 298, net_profit: 78, selling_expenses: 140, profit_state: 'realized' }),
    sale({ net_revenue: 149, net_profit: 39, selling_expenses: 70, profit_state: 'expected' }),
    sale({ is_void: true, net_revenue: 0, net_profit: -70, selling_expenses: 70, profit_state: 'loss' }),
  ]
  const purchases = [
    { status: 'active', grand_total: 200 } as PurchaseView,
    { status: 'reversed', grand_total: 999 } as PurchaseView,
  ]
  const expenses = [
    { amount: 50, is_archived: false, expense_date: '2026-12-01' } as ExpenseView,
    { amount: 500, is_archived: true, expense_date: '2026-12-01' } as ExpenseView,
  ]
  const opening = [{ movement_type: 'opening', product_id: 'p1', quantity: 10 } as StockMovementView]
  const m = dashboardMetrics(products, sales, purchases, expenses, opening)

  it('counts stock and products', () => {
    expect(m.totalProducts).toBe(2)
    expect(m.totalPurchasedQty).toBe(15)
    expect(m.availableStock).toBe(9)
    expect(m.lowStock.map((p) => p.id)).toEqual(['p2'])
    expect(m.productsMissingNlc).toBe(1)
  })
  it('investment = active bills + opening stock at purchase price (reversed bills excluded)', () => {
    expect(m.purchaseInvestment).toBe(200 + 300)
  })
  it('sales exclude cancelled/returned orders', () => {
    expect(m.totalSales).toBe(447)
  })
  it('realized profit = delivered + losses, minus general expenses; expected kept separate', () => {
    expect(m.realizedOrderProfit).toBe(8) // 78 - 70
    expect(m.realizedNetProfit).toBe(-42) // 8 - 50 (archived expense ignored)
    expect(m.expectedProfit).toBe(39)
  })
  it('estimated potential profit only from products with NLC', () => {
    expect(m.estimatedPotentialProfit).toBe(312)
  })
})

describe('monthlyProfit', () => {
  it('fills 12 months and puts figures in the right month', () => {
    const rows = monthlyProfit(
      [sale({ order_date: '2026-12-14', net_revenue: 298, net_profit: 78 }), sale({ order_date: '2026-11-02', net_revenue: 100, net_profit: 20, profit_state: 'expected' })],
      [{ amount: 50, is_archived: false, expense_date: '2026-12-03' } as ExpenseView],
      12,
      new Date(2026, 11, 13),
    )
    expect(rows).toHaveLength(12)
    expect(rows[11]).toMatchObject({ month: '2026-12', revenue: 298, orderProfit: 78, generalExpenses: 50, netProfit: 28 })
    expect(rows[10]).toMatchObject({ month: '2026-11', expectedProfit: 20, orderProfit: 0 })
  })
})

describe('productSales & categoryInventory', () => {
  it('groups sale lines and skips cancelled ones', () => {
    const items = [
      { product_id: 'p1', product_name: 'E', product_sku: 'S1', quantity: 2, line_revenue: 298, line_cost: 80, is_void: false },
      { product_id: 'p1', product_name: 'E', product_sku: 'S1', quantity: 1, line_revenue: 149, line_cost: 40, is_void: true },
    ] as SaleItemView[]
    expect(productSales(items)).toEqual([{ product_id: 'p1', name: 'E', sku: 'S1', qty: 2, revenue: 298, cost: 80, grossProfit: 218 }])
  })
  it('groups stock by category', () => {
    const rows = categoryInventory([product({}), product({ id: 'p3', category_name: null, available_qty: 4, stock_value_at_cost: 100 })])
    expect(rows[0]).toMatchObject({ category: 'Jewellery', available: 8, stockValue: 320 })
    expect(rows[1]).toMatchObject({ category: 'Uncategorised', available: 4 })
  })
})
