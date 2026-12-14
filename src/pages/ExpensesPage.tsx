import { Archive, FileText, Pencil, Plus, Receipt } from 'lucide-react'
import { useMemo, useState } from 'react'
import { FileField } from '@/components/FileField'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, MoneyInput, PageHeader, Select, Spinner, StatCard, TableWrap, Td, Textarea, Th } from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { useAction, useExpenses, useProducts } from '@/lib/api'
import { num } from '@/lib/calc'
import { EXPENSE_LABEL, date, money, todayISO } from '@/lib/format'
import { openDocument, uploadDocument } from '@/lib/storage'
import { supabase } from '@/lib/supabase'
import type { ExpenseCategory, ExpenseView } from '@/lib/types'

const EMPTY = { expense_date: todayISO(), category: 'packing_material' as ExpenseCategory, description: '', amount: '', product_id: '' }

export default function ExpensesPage() {
  const toast = useToast()
  const { data: expenses = [], isLoading } = useExpenses()
  const { data: products = [] } = useProducts()
  const [cat, setCat] = useState('')
  const [month, setMonth] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<ExpenseView | 'new' | null>(null)
  const [f, setF] = useState(EMPTY)
  const [receipt, setReceipt] = useState<File | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<ExpenseView | null>(null)
  const [archiveReason, setArchiveReason] = useState('')

  const list = useMemo(
    () => expenses.filter((e) => e.is_archived === showArchived && (!cat || e.category === cat) && (!month || e.expense_date.startsWith(month))),
    [expenses, cat, month, showArchived],
  )
  const active = expenses.filter((e) => !e.is_archived)
  const thisMonth = todayISO().slice(0, 7)

  const open = (e: ExpenseView | 'new') => {
    setEditing(e)
    setReceipt(null)
    setF(e === 'new' ? { ...EMPTY, expense_date: todayISO() } : {
      expense_date: e.expense_date, category: e.category, description: e.description ?? '', amount: String(e.amount), product_id: e.product_id ?? '',
    })
  }

  const save = useAction(async () => {
    const amount = num(f.amount)
    if (amount === null || amount <= 0) throw new Error('Enter an amount more than 0')
    const receipt_path = receipt ? await uploadDocument('receipts', receipt) : undefined
    const row = {
      expense_date: f.expense_date, category: f.category, description: f.description.trim() || null, amount,
      product_id: f.product_id || null, ...(receipt_path ? { receipt_path } : {}),
    }
    const { error } = editing === 'new'
      ? await supabase.from('expenses').insert(row)
      : await supabase.from('expenses').update(row).eq('id', (editing as ExpenseView).id)
    if (error) throw error
  })

  const archive = useAction(async () => {
    const { error } = await supabase.from('expenses').update({ is_archived: true, archived_reason: archiveReason.trim() || null }).eq('id', archiveTarget!.id)
    if (error) throw error
  })

  // simple duplicate warning: same amount, category and date already exists
  const possibleDuplicate = editing === 'new' && active.some((e) => e.expense_date === f.expense_date && e.category === f.category && e.amount === num(f.amount))

  return (
    <div>
      <PageHeader title="Expenses" subtitle="General business costs — packing material, transport, ads and more"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => open('new')}>Add expense</Button>} />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="This month" value={money(active.filter((e) => e.expense_date.startsWith(thisMonth)).reduce((a, e) => a + e.amount, 0), { whole: true })} />
        <StatCard label="All time" value={money(active.reduce((a, e) => a + e.amount, 0), { whole: true })} />
        <StatCard label="Entries" value={active.length} />
      </div>

      <Alert className="mb-4">Shipping, marketplace charges and discounts for a specific order belong on that <b>sale</b>. Only add them here if they are not already on a sale — otherwise they are counted twice.</Alert>

      <Card className="mb-4 p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[200px_180px_auto]">
          <Select value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All categories</option>
            {Object.entries(EXPENSE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          <div><Button variant={showArchived ? 'subtle' : 'ghost'} icon={<Archive className="h-4 w-4" />} onClick={() => setShowArchived((v) => !v)}>{showArchived ? 'Showing archived' : 'Show archived'}</Button></div>
        </div>
      </Card>

      <Card>
        {isLoading ? <Spinner /> : list.length === 0 ? (
          <EmptyState icon={<Receipt className="h-6 w-6" />} title="No expenses" text="Add packing material, transport and other business costs here." />
        ) : (
          <TableWrap>
            <thead className="bg-slate-50/80"><tr><Th>Date</Th><Th>Category</Th><Th>Description</Th><Th>Product</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((e) => (
                <tr key={e.id}>
                  <Td>{date(e.expense_date)}</Td>
                  <Td><Badge>{EXPENSE_LABEL[e.category]}</Badge></Td>
                  <Td className="max-w-[280px] truncate">{e.description ?? '—'}{e.is_archived && e.archived_reason ? <span className="text-slate-400"> · archived: {e.archived_reason}</span> : null}</Td>
                  <Td className="text-slate-500">{e.product_name ?? '—'}</Td>
                  <Td className="text-right font-semibold">{money(e.amount)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      {e.receipt_path && <Button size="sm" variant="ghost" icon={<FileText className="h-4 w-4" />} onClick={() => openDocument(e.receipt_path!).catch((x) => toast.error(x.message))} aria-label="View receipt" />}
                      {!e.is_archived && <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => open(e)} aria-label="Edit" />}
                      {!e.is_archived && <Button size="sm" variant="ghost" icon={<Archive className="h-4 w-4" />} onClick={() => { setArchiveTarget(e); setArchiveReason('') }} aria-label="Archive" />}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add expense' : 'Edit expense'}
        footer={<>
          <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
          <Button loading={save.isPending} onClick={async () => {
            try { await save.mutateAsync(undefined); toast.success('Expense saved'); setEditing(null) } catch (e) { toast.error((e as Error).message) }
          }}>Save</Button>
        </>}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Date"><Input type="date" value={f.expense_date} onChange={(e) => setF((p) => ({ ...p, expense_date: e.target.value }))} /></Field>
          <Field label="Category">
            <Select value={f.category} onChange={(e) => setF((p) => ({ ...p, category: e.target.value as ExpenseCategory }))}>
              {Object.entries(EXPENSE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Amount" required><MoneyInput value={f.amount} onChange={(e) => setF((p) => ({ ...p, amount: e.target.value }))} /></Field>
          <Field label="Related product (optional)">
            <Select value={f.product_id} onChange={(e) => setF((p) => ({ ...p, product_id: e.target.value }))}>
              <option value="">None</option>
              {products.filter((p) => !p.is_archived || p.id === f.product_id).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
            </Select>
          </Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))} /></Field>
          <Field label="Receipt (optional)" className="sm:col-span-2"><FileField file={receipt} onChange={setReceipt} label="Attach receipt photo or PDF" /></Field>
          {(f.category === 'delivery' || f.category === 'marketplace_charges') && (
            <Alert tone="warn" className="sm:col-span-2">If this charge belongs to one order, enter it on that sale instead, so it is not counted twice.</Alert>
          )}
          {possibleDuplicate && <Alert tone="warn" className="sm:col-span-2">An expense with the same date, category and amount already exists. Make sure this is not a duplicate.</Alert>}
        </div>
      </Modal>

      <Modal open={archiveTarget !== null} onClose={() => setArchiveTarget(null)} title="Archive expense"
        footer={<>
          <Button variant="secondary" onClick={() => setArchiveTarget(null)}>Cancel</Button>
          <Button variant="danger" loading={archive.isPending} onClick={async () => {
            try { await archive.mutateAsync(undefined); toast.success('Expense archived'); setArchiveTarget(null) } catch (e) { toast.error((e as Error).message) }
          }}>Archive</Button>
        </>}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Archived expenses are removed from totals but kept for your records (nothing is deleted).</p>
          <Field label="Reason (optional)"><Input value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} placeholder="e.g. entered twice" /></Field>
        </div>
      </Modal>
    </div>
  )
}
