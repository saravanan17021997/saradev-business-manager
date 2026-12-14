import type { Channel, ExpenseCategory, MovementType, OrderStatus, PaymentStatus } from './types'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const int = new Intl.NumberFormat('en-IN')

export const money = (n: number | null | undefined, opts?: { whole?: boolean }) =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : (opts?.whole ? inr0 : inr).format(n)

export const qty = (n: number | null | undefined) => (n === null || n === undefined ? '—' : int.format(n))

export const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n.toFixed(1)}%`)

export const date = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export const todayISO = () => {
  const d = new Date()
  const off = d.getTimezoneOffset()
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10)
}

export const monthKey = (d: string) => d.slice(0, 7)
export const monthLabel = (key: string) =>
  new Date(key + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })

export const CHANNEL_LABEL: Record<Channel, string> = { meesho: 'Meesho', flipkart: 'Flipkart', offline: 'Offline' }

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Pending', shipped: 'Shipped', delivered: 'Delivered',
  cancelled: 'Cancelled', returned: 'Returned', rto: 'RTO',
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Pending', partial: 'Partial', received: 'Received', refunded: 'Refunded',
}

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  packing_material: 'Packing material', transport: 'Transport', delivery: 'Delivery',
  advertising: 'Advertising', marketplace_charges: 'Marketplace charges', other: 'Other',
}

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  opening: 'Opening stock', purchase: 'Purchase', purchase_reversal: 'Purchase reversed',
  sale: 'Sale', sale_reversal: 'Sale cancelled/returned', damage: 'Damaged', adjustment: 'Adjustment',
}
