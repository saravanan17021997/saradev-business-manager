/**
 * All money maths used for LIVE previews in forms.
 * The database (migration 003/004) does the same maths for saved data;
 * src/lib/calc.test.ts keeps both in agreement with the same examples.
 *
 * NLC is always entered by you. These functions never invent it:
 * if NLC is missing they return null and the UI says "NLC not entered".
 */

export interface NlcSettings {
  nlc_includes_purchase_price: boolean
  nlc_includes_inward_charges: boolean
  nlc_includes_packing: boolean
}

export const DEFAULT_NLC_SETTINGS: NlcSettings = {
  nlc_includes_purchase_price: true,
  nlc_includes_inward_charges: true,
  nlc_includes_packing: false,
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10

/** Turn a form value ("", "12.5", 12.5, null) into a number or null. */
export function num(v: unknown): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = String(v).trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export interface UnitCostInput {
  nlc: number | null
  purchasePrice: number | null
  additionalTotal: number | null
  initialQty: number | null
  packing: number | null
}

export interface UnitCostBreakdown {
  nlc: number
  addedPurchasePrice: number
  addedInwardPerPiece: number
  addedPacking: number
  unitCost: number
}

/** Internal unit cost = NLC + anything the NLC does NOT already include. */
export function unitCostBreakdown(i: UnitCostInput, s: NlcSettings): UnitCostBreakdown | null {
  if (i.nlc === null) return null
  const addedPurchasePrice = s.nlc_includes_purchase_price ? 0 : i.purchasePrice ?? 0
  const qty = i.initialQty ?? 0
  const addedInwardPerPiece = s.nlc_includes_inward_charges ? 0 : qty > 0 ? (i.additionalTotal ?? 0) / qty : 0
  const addedPacking = s.nlc_includes_packing ? 0 : i.packing ?? 0
  return {
    nlc: i.nlc,
    addedPurchasePrice,
    addedInwardPerPiece: round2(addedInwardPerPiece),
    addedPacking,
    unitCost: round2(i.nlc + addedPurchasePrice + addedInwardPerPiece + addedPacking),
  }
}

export function unitCost(i: UnitCostInput, s: NlcSettings): number | null {
  return unitCostBreakdown(i, s)?.unitCost ?? null
}

export interface ChannelEstimate {
  price: number
  unitCost: number
  sellingExpense: number
  profit: number
  marginPct: number | null
}

/** Estimated profit per piece for one channel = price - unit cost - your selling-expense estimate. */
export function channelEstimate(
  price: number | null,
  cost: number | null,
  sellingExpense: number | null,
): ChannelEstimate | null {
  if (price === null || cost === null) return null
  const exp = sellingExpense ?? 0
  const profit = round2(price - cost - exp)
  return {
    price,
    unitCost: cost,
    sellingExpense: exp,
    profit,
    marginPct: price > 0 ? round1((profit / price) * 100) : null,
  }
}

/** Price you must charge to hit a target margin after cost and selling expense. */
export function priceForTargetMargin(cost: number | null, sellingExpense: number | null, targetPct: number | null) {
  if (cost === null || targetPct === null || targetPct >= 100) return null
  return round2((cost + (sellingExpense ?? 0)) / (1 - targetPct / 100))
}

export interface PurchaseTotals {
  totalPurchaseCost: number
  totalNlc: number | null
  totalPacking: number
}

export function purchaseTotals(qty: number | null, price: number | null, nlc: number | null, packing: number | null): PurchaseTotals {
  const q = qty ?? 0
  return {
    totalPurchaseCost: round2(q * (price ?? 0)),
    totalNlc: nlc === null ? null : round2(q * nlc),
    totalPacking: round2(q * (packing ?? 0)),
  }
}

export interface SaleLineInput {
  quantity: number
  unitPrice: number
  unitCost: number | null
}

export interface SaleHeaderMoney {
  discount: number
  shipping: number
  marketplace: number
  other: number
}

export interface SaleTotals {
  grossRevenue: number
  netRevenue: number
  costOfGoods: number | null
  grossProfit: number | null
  sellingExpenses: number
  netProfit: number | null
  marginPct: number | null
}

/** Live preview of a sale before it is saved (same rules as v_sales for an active order). */
export function saleTotals(lines: SaleLineInput[], h: SaleHeaderMoney): SaleTotals {
  const grossRevenue = round2(lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0))
  const netRevenue = round2(grossRevenue - h.discount)
  const missingCost = lines.some((l) => l.unitCost === null)
  const costOfGoods = missingCost ? null : round2(lines.reduce((s, l) => s + l.quantity * (l.unitCost ?? 0), 0))
  const sellingExpenses = round2(h.shipping + h.marketplace + h.other)
  const grossProfit = costOfGoods === null ? null : round2(netRevenue - costOfGoods)
  const netProfit = grossProfit === null ? null : round2(grossProfit - sellingExpenses)
  return {
    grossRevenue,
    netRevenue,
    costOfGoods,
    grossProfit,
    sellingExpenses,
    netProfit,
    marginPct: netProfit !== null && netRevenue > 0 ? round1((netProfit / netRevenue) * 100) : null,
  }
}
