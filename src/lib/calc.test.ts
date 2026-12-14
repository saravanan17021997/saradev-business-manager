import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NLC_SETTINGS,
  channelEstimate,
  num,
  priceForTargetMargin,
  purchaseTotals,
  saleTotals,
  unitCost,
  unitCostBreakdown,
} from './calc'

// The same examples are checked in the database tests
// (supabase/tests/01_stock_and_security_tests.sql) so the
// browser preview and the saved figures always agree.

describe('unit cost from manual NLC', () => {
  const earrings = { nlc: 32, purchasePrice: 30, additionalTotal: 0, initialQty: 10, packing: 8 }

  it('default: NLC + packing', () => {
    expect(unitCost(earrings, DEFAULT_NLC_SETTINGS)).toBe(40)
  })

  it('does not add packing twice when NLC already includes it', () => {
    expect(unitCost(earrings, { ...DEFAULT_NLC_SETTINGS, nlc_includes_packing: true })).toBe(32)
  })

  it('adds purchase price only if NLC excludes it', () => {
    expect(unitCost(earrings, { ...DEFAULT_NLC_SETTINGS, nlc_includes_purchase_price: false })).toBe(70)
  })

  it('spreads additional purchase expenses per piece only if NLC excludes them', () => {
    const b = unitCostBreakdown(
      { ...earrings, additionalTotal: 50 },
      { ...DEFAULT_NLC_SETTINGS, nlc_includes_inward_charges: false },
    )
    expect(b?.addedInwardPerPiece).toBe(5)
    expect(b?.unitCost).toBe(45)
  })

  it('never invents NLC', () => {
    expect(unitCost({ ...earrings, nlc: null }, DEFAULT_NLC_SETTINGS)).toBeNull()
  })
})

describe('channel estimates', () => {
  it('Meesho: 149 - 40 - 70 = 39, margin 26.2%', () => {
    const e = channelEstimate(149, 40, 70)
    expect(e?.profit).toBe(39)
    expect(e?.marginPct).toBe(26.2)
  })
  it('offline: 120 - 40 = 80', () => {
    expect(channelEstimate(120, 40, 0)?.profit).toBe(80)
  })
  it('no price or no cost -> null', () => {
    expect(channelEstimate(null, 40, 0)).toBeNull()
    expect(channelEstimate(149, null, 70)).toBeNull()
  })
  it('price for a 30% target margin', () => {
    expect(priceForTargetMargin(40, 70, 30)).toBe(157.14)
  })
})

describe('purchase totals', () => {
  it('multiplies by quantity', () => {
    expect(purchaseTotals(10, 30, 32, 8)).toEqual({ totalPurchaseCost: 300, totalNlc: 320, totalPacking: 80 })
  })
  it('keeps total NLC empty when NLC is not entered', () => {
    expect(purchaseTotals(10, 30, null, 8).totalNlc).toBeNull()
  })
})

describe('sale totals', () => {
  it('Meesho order: 2 x 149, cost 40, shipping 140 -> net 78', () => {
    const t = saleTotals([{ quantity: 2, unitPrice: 149, unitCost: 40 }], {
      discount: 0, shipping: 140, marketplace: 0, other: 0,
    })
    expect(t.netRevenue).toBe(298)
    expect(t.costOfGoods).toBe(80)
    expect(t.netProfit).toBe(78)
  })
  it('offline order with discount: 3 x 120 - 10 - 120 cost = 230', () => {
    const t = saleTotals([{ quantity: 3, unitPrice: 120, unitCost: 40 }], {
      discount: 10, shipping: 0, marketplace: 0, other: 0,
    })
    expect(t.netProfit).toBe(230)
  })
  it('profit unknown if any line has no cost', () => {
    const t = saleTotals([{ quantity: 1, unitPrice: 100, unitCost: null }], {
      discount: 0, shipping: 0, marketplace: 0, other: 0,
    })
    expect(t.netProfit).toBeNull()
  })
})

describe('num()', () => {
  it('parses form values', () => {
    expect(num('')).toBeNull()
    expect(num(' 12.5 ')).toBe(12.5)
    expect(num('abc')).toBeNull()
    expect(num(0)).toBe(0)
  })
})
