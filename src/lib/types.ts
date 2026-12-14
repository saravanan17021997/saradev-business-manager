export type Role = 'owner' | 'staff'
export type Channel = 'meesho' | 'flipkart' | 'offline'
export type OrderStatus = 'pending' | 'shipped' | 'delivered' | 'cancelled' | 'returned' | 'rto'
export type PaymentStatus = 'pending' | 'partial' | 'received' | 'refunded'
export type PurchasePaymentStatus = 'unpaid' | 'partial' | 'paid'
export type StockStatus = 'ok' | 'low' | 'out'
export type ExpenseCategory =
  | 'packing_material'
  | 'transport'
  | 'delivery'
  | 'advertising'
  | 'marketplace_charges'
  | 'other'
export type MovementType =
  | 'opening'
  | 'purchase'
  | 'purchase_reversal'
  | 'sale'
  | 'sale_reversal'
  | 'damage'
  | 'adjustment'

export interface Member {
  user_id: string
  email: string | null
  full_name: string | null
  role: Role
  created_at: string
}

export interface BusinessSettings {
  id: number
  business_name: string
  nlc_includes_purchase_price: boolean
  nlc_includes_inward_charges: boolean
  nlc_includes_packing: boolean
  default_meesho_expense: number
  default_flipkart_expense: number
  default_offline_expense: number
  default_min_stock_alert: number
}

export interface Category {
  id: string
  name: string
  is_archived: boolean
}

export interface Supplier {
  id: string
  name: string
  phone: string | null
  email: string | null
  address: string | null
  city: string | null
  gstin: string | null
  notes: string | null
  is_archived: boolean
}

export interface Product {
  id: string
  sku: string
  name: string
  category_id: string | null
  supplier_id: string | null
  description: string | null
  color: string | null
  size: string | null
  hsn_code: string | null
  gst_rate_pct: number | null
  purchase_date: string | null
  purchase_price: number
  nlc_per_piece: number | null
  initial_qty: number
  additional_purchase_expenses: number
  packing_cost_per_piece: number // online (Meesho / Flipkart)
  offline_packing_cost_per_piece: number
  mrp: number | null
  offline_price: number | null
  meesho_price: number | null
  flipkart_price: number | null
  target_margin_pct: number | null
  meesho_expense_per_unit: number
  flipkart_expense_per_unit: number
  offline_expense_per_unit: number
  min_stock_alert: number
  purchased_qty: number
  sold_qty: number
  damaged_qty: number
  adjusted_qty: number
  available_qty: number
  primary_image_url: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
}

/** Row of the v_products view (product + calculations done in the database). */
export interface ProductView extends Product {
  category_name: string | null
  supplier_name: string | null
  unit_cost: number | null // online unit cost
  unit_cost_offline: number | null
  total_offline_packing_cost: number
  total_purchase_cost: number
  total_nlc: number | null
  total_packing_cost: number
  stock_value_at_cost: number | null
  est_profit_offline: number | null
  est_profit_meesho: number | null
  est_profit_flipkart: number | null
  margin_offline_pct: number | null
  margin_meesho_pct: number | null
  margin_flipkart_pct: number | null
  primary_channel: Channel | null
  primary_price: number | null
  est_profit_per_piece: number | null
  est_margin_pct: number | null
  est_total_profit: number | null
  stock_status: StockStatus
}

export interface ProductImage {
  id: string
  product_id: string
  storage_path: string
  url: string
  sort_order: number
  is_primary: boolean
}

export interface PurchaseView {
  id: string
  purchase_no: string
  supplier_id: string | null
  supplier_name: string | null
  purchase_date: string
  invoice_number: string | null
  payment_status: PurchasePaymentStatus
  amount_paid: number
  additional_charges: number
  expected_total_amount: number | null
  expected_line_count: number | null
  expected_total_qty: number | null
  invoice_image_path: string | null
  notes: string | null
  status: 'active' | 'reversed'
  reversed_at: string | null
  reversal_reason: string | null
  line_count: number
  total_qty: number
  items_total: number
  grand_total: number
  balance_due: number
  created_at: string
}

export interface PurchaseItemView {
  id: string
  purchase_id: string
  product_id: string
  product_name: string
  product_sku: string
  quantity: number
  purchase_rate: number
  nlc_per_piece: number | null
  line_total: number
  purchase_no: string
  purchase_date: string
  invoice_number: string | null
  purchase_status: 'active' | 'reversed'
  supplier_name: string | null
  created_at: string
}

export interface SaleView {
  id: string
  sale_no: string
  order_date: string
  order_id: string | null
  channel: Channel
  customer_name: string | null
  discount: number
  shipping_expense: number
  marketplace_charges: number
  other_expenses: number
  payment_status: PaymentStatus
  order_status: OrderStatus
  restocked: boolean | null
  stock_override: boolean
  override_reason: string | null
  notes: string | null
  status_note: string | null
  line_count: number
  total_qty: number
  gross_revenue: number
  cost_of_goods: number
  is_void: boolean
  net_revenue: number
  effective_cost: number
  gross_profit: number
  selling_expenses: number
  net_profit: number
  profit_state: 'realized' | 'expected' | 'loss'
  created_at: string
}

export interface SaleItemView {
  id: string
  sale_id: string
  product_id: string
  product_name: string
  product_sku: string
  category_id: string | null
  quantity: number
  unit_price: number
  unit_cost_snapshot: number
  line_revenue: number
  line_cost: number
  sale_no: string
  order_date: string
  order_id: string | null
  channel: Channel
  order_status: OrderStatus
  restocked: boolean | null
  is_void: boolean
}

export interface ExpenseView {
  id: string
  expense_date: string
  category: ExpenseCategory
  description: string | null
  amount: number
  product_id: string | null
  product_name: string | null
  receipt_path: string | null
  is_archived: boolean
  archived_reason: string | null
  created_at: string
}

export interface StockMovementView {
  id: string
  product_id: string
  product_name: string
  product_sku: string
  movement_type: MovementType
  quantity: number
  reference_type: string | null
  reference_id: string | null
  note: string | null
  created_at: string
}
