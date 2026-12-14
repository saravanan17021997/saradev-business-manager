import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Calculator, Save } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CreatableSelect } from '@/components/CreatableSelect'
import { ImageManager } from '@/components/ImageManager'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  MoneyInput,
  ProfitText,
  ReadOnlyValue,
  Select,
  Spinner,
  Textarea,
  clsx,
} from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import {
  createCategory,
  createSupplier,
  rpc,
  useCategories,
  useProduct,
  usePurchases,
  useSettings,
  useSuppliers,
} from '@/lib/api'
import {
  DEFAULT_NLC_SETTINGS,
  channelEstimate,
  num,
  priceForTargetMargin,
  purchaseTotals,
  round2,
  unitCostBreakdown,
} from '@/lib/calc'
import { money, pct, qty, todayISO } from '@/lib/format'
import { addProductImages } from '@/lib/productImages'
import { friendlyError, supabase } from '@/lib/supabase'

type FormState = Record<string, string>

const EMPTY: FormState = {
  name: '', sku: '', category_id: '', supplier_id: '', description: '', color: '', size: '',
  hsn_code: '', gst_rate_pct: '', purchase_date: '',
  initial_qty: '', purchase_price: '', nlc_per_piece: '', additional_purchase_expenses: '',
  packing_cost_per_piece: '', offline_packing_cost_per_piece: '',
  mrp: '', offline_price: '', meesho_price: '', flipkart_price: '', target_margin_pct: '',
  offline_expense_per_unit: '', meesho_expense_per_unit: '', flipkart_expense_per_unit: '',
  min_stock_alert: '',
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">{children}</div>
    </Card>
  )
}

export default function ProductFormPage() {
  const { id } = useParams()
  const isEdit = !!id
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const [uploadError, setUploadError] = useState<string | null>((location.state as { uploadError?: string } | null)?.uploadError ?? null)
  const qc = useQueryClient()

  const { data: product, isLoading } = useProduct(id)
  const { data: settings } = useSettings()
  const { data: categories = [] } = useCategories()
  const { data: suppliers = [] } = useSuppliers()
  const { data: purchases = [] } = usePurchases()

  const [f, setF] = useState<FormState>({ ...EMPTY, purchase_date: todayISO() })
  const [purchaseId, setPurchaseId] = useState(params.get('purchase') ?? '')
  const [pendingImages, setPendingImages] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [defaultsApplied, setDefaultsApplied] = useState(false)

  // load product for editing
  useEffect(() => {
    if (!product) return
    const next: FormState = { ...EMPTY }
    for (const k of Object.keys(EMPTY)) next[k] = s((product as unknown as Record<string, unknown>)[k])
    setF(next)
  }, [product])

  // new product: pre-fill channel expense defaults from settings once
  useEffect(() => {
    if (isEdit || !settings || defaultsApplied) return
    setF((p) => ({
      ...p,
      meesho_expense_per_unit: p.meesho_expense_per_unit || s(settings.default_meesho_expense || ''),
      flipkart_expense_per_unit: p.flipkart_expense_per_unit || s(settings.default_flipkart_expense || ''),
      offline_expense_per_unit: p.offline_expense_per_unit || s(settings.default_offline_expense || ''),
      min_stock_alert: p.min_stock_alert || s(settings.default_min_stock_alert),
    }))
    setDefaultsApplied(true)
  }, [isEdit, settings, defaultsApplied])

  // when linking to a purchase bill, use its supplier and date
  const linkedPurchase = purchases.find((p) => p.id === purchaseId)
  useEffect(() => {
    if (!linkedPurchase || isEdit) return
    setF((p) => ({
      ...p,
      supplier_id: p.supplier_id || linkedPurchase.supplier_id || '',
      purchase_date: linkedPurchase.purchase_date,
    }))
  }, [linkedPurchase, isEdit])

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }))

  // ----------------------------------------------------------- live maths
  const nlcSettings = settings ?? DEFAULT_NLC_SETTINGS
  const qtyForTotals = isEdit ? product?.purchased_qty ?? 0 : num(f.initial_qty) ?? 0
  const qtyForEstimate = isEdit ? Math.max(product?.available_qty ?? 0, 0) : num(f.initial_qty) ?? 0
  const calc = useMemo(() => {
    const nlc = num(f.nlc_per_piece)
    const base = {
      nlc,
      purchasePrice: num(f.purchase_price),
      additionalTotal: num(f.additional_purchase_expenses),
      initialQty: isEdit ? product?.initial_qty ?? 0 : num(f.initial_qty),
    }
    const breakdown = unitCostBreakdown({ ...base, packing: num(f.packing_cost_per_piece) }, nlcSettings)
    const breakdownOffline = unitCostBreakdown({ ...base, packing: num(f.offline_packing_cost_per_piece) }, nlcSettings)
    const cost = breakdown?.unitCost ?? null
    const costOffline = breakdownOffline?.unitCost ?? null
    const totals = purchaseTotals(qtyForTotals, num(f.purchase_price), nlc, num(f.packing_cost_per_piece))
    const totalOfflinePacking = round2(qtyForTotals * (num(f.offline_packing_cost_per_piece) ?? 0))
    const target = num(f.target_margin_pct)
    const channels = (
      [
        ['Offline', 'offline_price', 'offline_expense_per_unit'],
        ['Meesho', 'meesho_price', 'meesho_expense_per_unit'],
        ['Flipkart', 'flipkart_price', 'flipkart_expense_per_unit'],
      ] as const
    ).map(([label, priceKey, expKey]) => {
      const c = label === 'Offline' ? costOffline : cost
      const est = channelEstimate(num(f[priceKey]), c, num(f[expKey]))
      return {
        label,
        price: num(f[priceKey]),
        expense: num(f[expKey]) ?? 0,
        est,
        total: est ? round2(est.profit * qtyForEstimate) : null,
        suggested: priceForTargetMargin(c, num(f[expKey]), target),
      }
    })
    return { nlc, breakdown, breakdownOffline, cost, costOffline, totals, totalOfflinePacking, channels }
  }, [f, nlcSettings, qtyForTotals, qtyForEstimate, isEdit, product?.initial_qty])

  const warnings: string[] = []
  const mrp = num(f.mrp)
  for (const c of calc.channels) {
    if (mrp !== null && c.price !== null && c.price > mrp) warnings.push(`${c.label} price is higher than MRP — you cannot sell above MRP in India.`)
    if (c.est && c.est.profit < 0) warnings.push(`${c.label}: you lose ${money(-c.est.profit)} per piece at this price.`)
  }
  if (nlcSettings.nlc_includes_purchase_price && calc.nlc !== null && num(f.purchase_price) !== null && calc.nlc < (num(f.purchase_price) ?? 0)) {
    warnings.push('NLC is lower than the purchase price, but your settings say NLC includes the purchase price. Please check.')
  }

  // ----------------------------------------------------------- save
  const validate = () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = 'Product name is required'
    const nonNeg = ['initial_qty', 'purchase_price', 'nlc_per_piece', 'additional_purchase_expenses', 'packing_cost_per_piece', 'offline_packing_cost_per_piece',
      'mrp', 'offline_price', 'meesho_price', 'flipkart_price', 'offline_expense_per_unit', 'meesho_expense_per_unit',
      'flipkart_expense_per_unit', 'min_stock_alert', 'gst_rate_pct']
    for (const k of nonNeg) {
      if (f[k].trim() !== '' && (num(f[k]) === null || (num(f[k]) ?? 0) < 0)) e[k] = 'Enter a valid number (0 or more)'
    }
    if (f.initial_qty && !Number.isInteger(num(f.initial_qty))) e.initial_qty = 'Use whole pieces'
    if (f.min_stock_alert && !Number.isInteger(num(f.min_stock_alert))) e.min_stock_alert = 'Use whole pieces'
    if (num(f.gst_rate_pct) !== null && (num(f.gst_rate_pct) ?? 0) > 28) e.gst_rate_pct = 'GST rate cannot be above 28%'
    if (!isEdit && purchaseId && !(num(f.initial_qty) ?? 0)) e.initial_qty = 'Enter quantity received for this purchase'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const payload = () => {
    const p: Record<string, string | number | null> = {}
    for (const k of Object.keys(EMPTY)) {
      if (k === 'initial_qty') continue
      p[k] = f[k].trim() === '' ? null : f[k].trim()
    }
    return p
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) {
      toast.error('Please fix the highlighted fields')
      return
    }
    setSaving(true)
    try {
      let productId = id
      if (isEdit) {
        const p = payload()
        const update: Record<string, unknown> = {}
        const editable = ['sku', 'name', 'category_id', 'supplier_id', 'description', 'color', 'size', 'hsn_code',
          'gst_rate_pct', 'purchase_date', 'purchase_price', 'nlc_per_piece', 'additional_purchase_expenses',
          'packing_cost_per_piece', 'offline_packing_cost_per_piece', 'mrp', 'offline_price', 'meesho_price', 'flipkart_price', 'target_margin_pct',
          'offline_expense_per_unit', 'meesho_expense_per_unit', 'flipkart_expense_per_unit', 'min_stock_alert']
        const zeroIfEmpty = ['purchase_price', 'additional_purchase_expenses', 'packing_cost_per_piece', 'offline_packing_cost_per_piece',
          'offline_expense_per_unit', 'meesho_expense_per_unit', 'flipkart_expense_per_unit', 'min_stock_alert']
        for (const k of editable) update[k] = p[k] === null && zeroIfEmpty.includes(k) ? 0 : p[k]
        if (!update.sku) delete update.sku
        const { error } = await supabase.from('products').update(update).eq('id', id!)
        if (error) throw error
      } else {
        productId = await rpc<string>('create_product', {
          p_product: payload(),
          p_initial_qty: num(f.initial_qty) ?? 0,
          p_purchase_id: purchaseId || null,
        })
      }

      let photoError: string | null = null
      if (pendingImages.length > 0 && productId) {
        try {
          await addProductImages(productId, pendingImages)
          setPendingImages([])
        } catch (err) {
          photoError = `Product saved, but the photo did not upload: ${(err as Error).message}`
        }
      }

      await qc.invalidateQueries()
      if (photoError) {
        // stay on the edit page and keep the message visible
        setUploadError(photoError)
        if (!isEdit) navigate(`/products/${productId}/edit`, { replace: true, state: { uploadError: photoError } })
        return
      }
      toast.success(isEdit ? 'Product updated' : 'Product added')
      if (!isEdit && purchaseId) navigate(`/purchases/${purchaseId}`)
      else navigate(`/products/${productId}`)
    } catch (err) {
      toast.error(friendlyError(err))
    } finally {
      setSaving(false)
    }
  }

  if (isEdit && isLoading) return <Spinner />

  const activePurchases = purchases.filter((p) => p.status === 'active')

  return (
    <form onSubmit={submit}>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link to={isEdit ? `/products/${id}` : '/products'} className="rounded-xl p-2 text-slate-500 hover:bg-white">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{isEdit ? 'Edit product' : 'Add product'}</h1>
            <p className="text-sm text-slate-500">
              {isEdit ? <>SKU <b>{product?.sku}</b> · stock changes come from purchases, sales and damage entries</> : 'Enter one product at a time. Costs and profit are calculated as you type.'}
            </p>
          </div>
        </div>
        <Button type="submit" loading={saving} icon={<Save className="h-4 w-4" />} className="sm:w-auto">
          Save product
        </Button>
      </div>

      {linkedPurchase && !isEdit && (
        <Alert className="mb-4">
          Adding to purchase bill <b>{linkedPurchase.purchase_no}</b>
          {linkedPurchase.supplier_name ? <> from <b>{linkedPurchase.supplier_name}</b></> : null}. The quantity you enter will be recorded in that bill.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Product photos" subtitle="Upload from your computer or phone camera" />
            <div className="p-5">
              {uploadError && (
                <Alert tone="error" className="mb-4">
                  <b>Photo upload failed.</b> {uploadError}
                  <div className="mt-1 text-xs">Add the photo again below and click Save. If it keeps failing, send this message to support.</div>
                </Alert>
              )}
              <ImageManager productId={id} pending={pendingImages} onPendingChange={setPendingImages} />
            </div>
          </Card>

          <Section title="Product information">
            <Field label="Product name" required error={errors.name} className="sm:col-span-2">
              <Input value={f.name} onChange={set('name')} placeholder="e.g. Oxidised Jhumka Earrings – Silver" />
            </Field>
            <Field label="SKU" hint={isEdit ? 'You can change it if needed' : 'Leave empty to generate automatically (SDE-00001…)'}>
              <Input value={f.sku} onChange={set('sku')} placeholder={isEdit ? '' : 'Auto'} />
            </Field>
            <Field label="Category">
              <CreatableSelect value={f.category_id} onChange={(v) => setF((p) => ({ ...p, category_id: v }))}
                options={categories} placeholder="Select category" createLabel="New category name" onCreate={async (n) => {
                  const newId = await createCategory(n); await qc.invalidateQueries({ queryKey: ['categories'] }); return newId
                }} />
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <Textarea value={f.description} onChange={set('description')} placeholder="Material, design, what is included…" />
            </Field>
            <Field label="Colour"><Input value={f.color} onChange={set('color')} /></Field>
            <Field label="Size"><Input value={f.size} onChange={set('size')} placeholder="Free size / 1000 ml / 6 pcs" /></Field>
            <Field label="Supplier">
              <CreatableSelect value={f.supplier_id} onChange={(v) => setF((p) => ({ ...p, supplier_id: v }))}
                options={suppliers} placeholder="Select supplier" createLabel="New supplier name" onCreate={async (n) => {
                  const newId = await createSupplier({ name: n }); await qc.invalidateQueries({ queryKey: ['suppliers'] }); return newId
                }} />
            </Field>
            <Field label="Purchase date"><Input type="date" value={f.purchase_date} onChange={set('purchase_date')} /></Field>
            <Field label="HSN code" hint="From your supplier invoice / GST portal"><Input value={f.hsn_code} onChange={set('hsn_code')} /></Field>
            <Field label="GST rate %" hint="For your records only — not mixed into profit" error={errors.gst_rate_pct}>
              <Input type="number" inputMode="decimal" step="0.01" value={f.gst_rate_pct} onChange={set('gst_rate_pct')} />
            </Field>
          </Section>

          <Section title="Purchase information" subtitle="NLC is always entered by you — the app never calculates it">
            {isEdit ? (
              <ReadOnlyValue label="Total purchased so far" value={`${qty(product?.purchased_qty)} pcs`} strong />
            ) : (
              <Field label="Purchase quantity (pieces received now)" error={errors.initial_qty}>
                <Input type="number" inputMode="numeric" min="0" step="1" value={f.initial_qty} onChange={set('initial_qty')} />
              </Field>
            )}
            {!isEdit && (
              <Field label="Received in purchase bill (optional)" hint="Link to a bill to track your supplier estimate">
                <Select value={purchaseId} onChange={(e) => setPurchaseId(e.target.value)}>
                  <option value="">Not linked (opening stock)</option>
                  {activePurchases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.purchase_no} · {p.supplier_name ?? 'No supplier'} · {p.purchase_date}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Purchase price per piece" error={errors.purchase_price}>
              <MoneyInput value={f.purchase_price} onChange={set('purchase_price')} />
            </Field>
            <ReadOnlyValue label="Total purchase cost" value={money(calc.totals.totalPurchaseCost)} />
            <Field label="NLC per piece (manual)" error={errors.nlc_per_piece}
              hint="Net landing cost you worked out. Needed before you can record sales.">
              <MoneyInput value={f.nlc_per_piece} onChange={set('nlc_per_piece')} className={clsx(!f.nlc_per_piece && 'border-amber-300')} />
            </Field>
            <ReadOnlyValue label="Total NLC" value={calc.totals.totalNlc === null ? 'NLC not entered' : money(calc.totals.totalNlc)} />
            <Field label="Additional purchase expenses (total)" error={errors.additional_purchase_expenses}
              hint="Transport / courier for this lot. Don't also add it on the purchase bill.">
              <MoneyInput value={f.additional_purchase_expenses} onChange={set('additional_purchase_expenses')} />
            </Field>
          </Section>

          <Section title="Packing information" subtitle="Online orders usually need a courier bag, tape and label; offline sales often need little or none">
            <Field label="Online packing cost per piece (Meesho / Flipkart)" error={errors.packing_cost_per_piece}>
              <MoneyInput value={f.packing_cost_per_piece} onChange={set('packing_cost_per_piece')} />
            </Field>
            <ReadOnlyValue label="Total online packing cost" value={money(calc.totals.totalPacking)} />
            <Field label="Offline packing cost per piece (shop / direct)" error={errors.offline_packing_cost_per_piece}>
              <MoneyInput value={f.offline_packing_cost_per_piece} onChange={set('offline_packing_cost_per_piece')} />
            </Field>
            <ReadOnlyValue label="Total offline packing cost" value={money(calc.totalOfflinePacking)} />
          </Section>

          <Section title="Pricing information" subtitle="Selling expense = your estimate per piece of shipping, fees and returns for that channel">
            <Field label="MRP" error={errors.mrp}><MoneyInput value={f.mrp} onChange={set('mrp')} /></Field>
            <Field label="Target profit margin %" hint="Shows the price needed per channel">
              <Input type="number" inputMode="decimal" step="0.1" value={f.target_margin_pct} onChange={set('target_margin_pct')} />
            </Field>
            {(
              [
                ['Offline selling price', 'offline_price', 'Offline selling expense / pc', 'offline_expense_per_unit'],
                ['Meesho selling price', 'meesho_price', 'Meesho selling expense / pc', 'meesho_expense_per_unit'],
                ['Flipkart selling price', 'flipkart_price', 'Flipkart selling expense / pc', 'flipkart_expense_per_unit'],
              ] as const
            ).map(([pl, pk, el, ek]) => (
              <div key={pk} className="contents">
                <Field label={pl} error={errors[pk]}><MoneyInput value={f[pk]} onChange={set(pk)} /></Field>
                <Field label={el} error={errors[ek]}><MoneyInput value={f[ek]} onChange={set(ek)} /></Field>
              </div>
            ))}
          </Section>

          <Section title="Inventory information">
            {isEdit && product ? (
              <>
                <ReadOnlyValue label="Purchased quantity" value={qty(product.purchased_qty)} />
                <ReadOnlyValue label="Sold quantity" value={qty(product.sold_qty)} />
                <ReadOnlyValue label="Damaged quantity" value={qty(product.damaged_qty)} />
                <ReadOnlyValue label="Available quantity" value={qty(product.available_qty)} strong />
              </>
            ) : (
              <ReadOnlyValue label="Available after saving" value={`${qty(num(f.initial_qty) ?? 0)} pcs`} strong />
            )}
            <Field label="Minimum stock alert" hint="Shows as low stock at or below this" error={errors.min_stock_alert}>
              <Input type="number" inputMode="numeric" min="0" step="1" value={f.min_stock_alert} onChange={set('min_stock_alert')} />
            </Field>
          </Section>
        </div>

        {/* live calculator */}
        <div className="xl:sticky xl:top-6 xl:self-start">
          <Card>
            <CardHeader title={<span className="flex items-center gap-2"><Calculator className="h-4 w-4 text-brand-600" /> NLC & profit calculator</span>}
              subtitle="Estimates only — real profit comes from recorded sales" />
            <div className="space-y-4 p-5 text-sm">
              <div>
                <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Internal unit cost</div>
                {calc.breakdown ? (
                  <div className="space-y-1.5">
                    <Row label="NLC per piece" value={money(calc.breakdown.nlc)} />
                    {calc.breakdown.addedPurchasePrice > 0 && <Row label="+ Purchase price (not in NLC)" value={money(calc.breakdown.addedPurchasePrice)} />}
                    {calc.breakdown.addedInwardPerPiece > 0 && <Row label="+ Extra expenses per piece" value={money(calc.breakdown.addedInwardPerPiece)} />}
                    {calc.breakdown.addedPacking > 0 && <Row label="+ Online packing per piece" value={money(calc.breakdown.addedPacking)} />}
                    <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                      <span className="font-bold text-slate-800">Online unit cost</span>
                      <span className="text-lg font-extrabold text-slate-900">{money(calc.breakdown.unitCost)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-600">Offline unit cost <span className="font-normal text-slate-400">(offline packing {money(num(f.offline_packing_cost_per_piece) ?? 0)})</span></span>
                      <span className="font-bold text-slate-800">{money(calc.costOffline)}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Based on Settings: NLC {nlcSettings.nlc_includes_purchase_price ? 'includes' : 'excludes'} purchase price,
                      {nlcSettings.nlc_includes_inward_charges ? ' includes' : ' excludes'} extra expenses,
                      {nlcSettings.nlc_includes_packing ? ' includes' : ' excludes'} packing.
                    </p>
                  </div>
                ) : (
                  <Alert tone="warn">Enter NLC per piece to see unit cost and profit.</Alert>
                )}
              </div>

              <div>
                <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">
                  Estimated profit per channel {qtyForEstimate > 0 && <span className="normal-case">({qty(qtyForEstimate)} pcs)</span>}
                </div>
                <div className="space-y-2">
                  {calc.channels.map((c) => (
                    <div key={c.label} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">{c.label}</span>
                        {c.est ? (
                          <Badge tone={c.est.profit < 0 ? 'red' : 'green'}>{pct(c.est.marginPct)} margin</Badge>
                        ) : (
                          <Badge>{c.price === null ? 'no price' : 'needs NLC'}</Badge>
                        )}
                      </div>
                      {c.est && (
                        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                          <span className="text-slate-500">Price</span><span className="text-right">{money(c.est.price)}</span>
                          <span className="text-slate-500">− Unit cost</span><span className="text-right">{money(c.est.unitCost)}</span>
                          <span className="text-slate-500">− Selling expense</span><span className="text-right">{money(c.est.sellingExpense)}</span>
                          <span className="font-semibold text-slate-700">Profit / piece</span>
                          <span className="text-right"><ProfitText value={c.est.profit}>{money(c.est.profit)}</ProfitText></span>
                          {qtyForEstimate > 0 && (<>
                            <span className="font-semibold text-slate-700">Total ({qty(qtyForEstimate)} pcs)</span>
                            <span className="text-right"><ProfitText value={c.total}>{money(c.total)}</ProfitText></span>
                          </>)}
                        </div>
                      )}
                      {c.suggested !== null && (
                        <div className="mt-2 text-[11px] text-brand-700">Price for {f.target_margin_pct}% margin: <b>{money(c.suggested)}</b></div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="space-y-2">{warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}</div>
              )}
              <p className="text-[11px] leading-relaxed text-slate-400">
                Profit here excludes GST. Marketplace charges, shipping, discounts, ads and returns are kept separate from NLC and entered per sale.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </form>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-slate-500">{label}</span>
      <span className="font-semibold text-slate-800">{value}</span>
    </div>
  )
}
