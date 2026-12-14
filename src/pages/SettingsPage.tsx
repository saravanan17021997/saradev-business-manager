import { Archive, ArchiveRestore, Check, Pencil, Plus, ShieldCheck, Trash2, Truck, UserPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Modal, MoneyInput, PageHeader, Select, Spinner, TableWrap, Td, Textarea, Th, Toggle } from '@/components/ui'
import { useToast } from '@/components/ui/toast'
import { addMember, createCategory, createSupplier, removeMember, setMemberRole, useAction, useCategories, useMembers, useSettings, useSuppliers } from '@/lib/api'
import { num } from '@/lib/calc'
import { date } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import type { Role, Supplier } from '@/lib/types'

export default function SettingsPage() {
  const { isOwner } = useAuth()
  return (
    <div>
      <PageHeader title="Settings" subtitle="How costs are calculated, categories, suppliers and user access" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <CostSettings />
        <Categories />
        <Suppliers />
        {isOwner && <UsersCard />}
      </div>
    </div>
  )
}

function CostSettings() {
  const toast = useToast()
  const { isOwner } = useAuth()
  const { data: s, isLoading } = useSettings()
  const [f, setF] = useState<Record<string, string | boolean>>({})
  useEffect(() => {
    if (s) setF({
      business_name: s.business_name,
      nlc_includes_purchase_price: s.nlc_includes_purchase_price,
      nlc_includes_inward_charges: s.nlc_includes_inward_charges,
      nlc_includes_packing: s.nlc_includes_packing,
      default_meesho_expense: String(s.default_meesho_expense),
      default_flipkart_expense: String(s.default_flipkart_expense),
      default_offline_expense: String(s.default_offline_expense),
      default_min_stock_alert: String(s.default_min_stock_alert),
    })
  }, [s])
  const save = useAction(async () => {
    const n = (k: string) => {
      const v = num(f[k] as string)
      if (v === null || v < 0) throw new Error('Defaults must be 0 or more')
      return v
    }
    const { error } = await supabase.from('business_settings').update({
      business_name: String(f.business_name || 'SaraDev Enterprises'),
      nlc_includes_purchase_price: !!f.nlc_includes_purchase_price,
      nlc_includes_inward_charges: !!f.nlc_includes_inward_charges,
      nlc_includes_packing: !!f.nlc_includes_packing,
      default_meesho_expense: n('default_meesho_expense'),
      default_flipkart_expense: n('default_flipkart_expense'),
      default_offline_expense: n('default_offline_expense'),
      default_min_stock_alert: Math.round(n('default_min_stock_alert')),
    }).eq('id', 1)
    if (error) throw error
  })
  if (isLoading) return <Card><Spinner /></Card>
  return (
    <Card className="xl:col-span-2">
      <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-600" />What your NLC includes</span>}
        subtitle="Prevents double counting. Unit cost = NLC + only the items your NLC does NOT already include."
        action={isOwner && <Button size="sm" loading={save.isPending} onClick={async () => {
          try { await save.mutateAsync(undefined); toast.success('Settings saved') } catch (e) { toast.error((e as Error).message) }
        }}>Save</Button>} />
      <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-2">
        <div className="space-y-1">
          <Toggle disabled={!isOwner} checked={!!f.nlc_includes_purchase_price} onChange={(v) => setF((p) => ({ ...p, nlc_includes_purchase_price: v }))}
            label="NLC already includes the purchase price" description="Normally ON. Turn off only if your NLC is just the extra landing cost." />
          <Toggle disabled={!isOwner} checked={!!f.nlc_includes_inward_charges} onChange={(v) => setF((p) => ({ ...p, nlc_includes_inward_charges: v }))}
            label="NLC already includes transport / inward charges" description="If OFF, the product's 'additional purchase expenses' are spread per piece and added." />
          <Toggle disabled={!isOwner} checked={!!f.nlc_includes_packing} onChange={(v) => setF((p) => ({ ...p, nlc_includes_packing: v }))}
            label="NLC already includes packing" description="Normally OFF — packing per piece is then added to get unit cost." />
          <Alert className="mt-3">Marketplace fees, shipping, discounts, ads and returns are never part of NLC. They are entered per sale (actual) and per product as a selling-expense estimate.</Alert>
          {!isOwner && <p className="text-xs text-slate-400">Only the owner can change these settings.</p>}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Business name" className="sm:col-span-2"><Input disabled={!isOwner} value={String(f.business_name ?? '')} onChange={(e) => setF((p) => ({ ...p, business_name: e.target.value }))} /></Field>
          <Field label="Default Meesho selling expense / pc" hint="Shipping + fees estimate for new products"><MoneyInput disabled={!isOwner} value={String(f.default_meesho_expense ?? '')} onChange={(e) => setF((p) => ({ ...p, default_meesho_expense: e.target.value }))} /></Field>
          <Field label="Default Flipkart selling expense / pc"><MoneyInput disabled={!isOwner} value={String(f.default_flipkart_expense ?? '')} onChange={(e) => setF((p) => ({ ...p, default_flipkart_expense: e.target.value }))} /></Field>
          <Field label="Default offline selling expense / pc"><MoneyInput disabled={!isOwner} value={String(f.default_offline_expense ?? '')} onChange={(e) => setF((p) => ({ ...p, default_offline_expense: e.target.value }))} /></Field>
          <Field label="Default low-stock alert (pcs)"><Input disabled={!isOwner} type="number" min="0" step="1" value={String(f.default_min_stock_alert ?? '')} onChange={(e) => setF((p) => ({ ...p, default_min_stock_alert: e.target.value }))} /></Field>
        </div>
      </div>
    </Card>
  )
}

function Categories() {
  const toast = useToast()
  const { data: cats = [], refetch } = useCategories()
  const [name, setName] = useState('')
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null)
  const add = useAction(() => createCategory(name.trim()))
  const rename = useAction(async () => {
    const { error } = await supabase.from('categories').update({ name: edit!.name.trim() }).eq('id', edit!.id)
    if (error) throw error
  })
  const toggle = async (id: string, v: boolean) => {
    const { error } = await supabase.from('categories').update({ is_archived: v }).eq('id', id)
    if (error) toast.error(error.message)
    else refetch()
  }
  return (
    <Card>
      <CardHeader title="Categories" subtitle="Archive instead of delete — products keep their category" />
      <div className="p-5">
        <form className="mb-4 flex gap-2" onSubmit={async (e) => {
          e.preventDefault()
          if (!name.trim()) return
          try { await add.mutateAsync(undefined); setName(''); toast.success('Category added') } catch (x) { toast.error((x as Error).message) }
        }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Artificial Jewellery" />
          <Button type="submit" loading={add.isPending} icon={<Plus className="h-4 w-4" />}>Add</Button>
        </form>
        <div className="divide-y divide-slate-100">
          {cats.length === 0 && <p className="py-4 text-center text-sm text-slate-400">No categories yet</p>}
          {cats.map((c) => (
            <div key={c.id} className="flex items-center gap-2 py-2">
              {edit?.id === c.id ? (
                <>
                  <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
                  <Button size="sm" loading={rename.isPending} icon={<Check className="h-4 w-4" />} onClick={async () => {
                    try { await rename.mutateAsync(undefined); setEdit(null) } catch (x) { toast.error((x as Error).message) }
                  }} />
                </>
              ) : (
                <>
                  <span className={`flex-1 text-sm font-medium ${c.is_archived ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{c.name}</span>
                  <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit({ id: c.id, name: c.name })} aria-label="Rename" />
                  <Button size="sm" variant="ghost" icon={c.is_archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} onClick={() => toggle(c.id, !c.is_archived)} aria-label="Archive" />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}

function Suppliers() {
  const toast = useToast()
  const { data: suppliers = [] } = useSuppliers()
  const [editing, setEditing] = useState<Partial<Supplier> | null>(null)
  const save = useAction(async () => {
    const s = editing!
    if (!s.name?.trim()) throw new Error('Supplier name is required')
    const row = { name: s.name.trim(), phone: s.phone || null, email: s.email || null, city: s.city || null, address: s.address || null, gstin: s.gstin || null, notes: s.notes || null }
    if (s.id) {
      const { error } = await supabase.from('suppliers').update(row).eq('id', s.id)
      if (error) throw error
    } else await createSupplier(row)
  })
  const toggle = useAction(async (s: Supplier) => {
    const { error } = await supabase.from('suppliers').update({ is_archived: !s.is_archived }).eq('id', s.id)
    if (error) throw error
  })
  const fieldSet = (k: keyof Supplier) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEditing((p) => ({ ...p, [k]: e.target.value }))
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Truck className="h-4 w-4 text-brand-600" />Suppliers</span>}
        action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({})}>Add</Button>} />
      <div className="divide-y divide-slate-100 px-5 py-2">
        {suppliers.length === 0 && <p className="py-4 text-center text-sm text-slate-400">No suppliers yet</p>}
        {suppliers.map((s) => (
          <div key={s.id} className="flex items-center gap-2 py-2.5">
            <div className="min-w-0 flex-1">
              <div className={`truncate text-sm font-semibold ${s.is_archived ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{s.name}</div>
              <div className="truncate text-xs text-slate-400">{[s.city, s.phone, s.gstin].filter(Boolean).join(' · ') || 'No details'}</div>
            </div>
            <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(s)} aria-label="Edit" />
            <Button size="sm" variant="ghost" icon={s.is_archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              onClick={() => toggle.mutateAsync(s).catch((e) => toast.error(e.message))} aria-label="Archive" />
          </div>
        ))}
      </div>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing?.id ? 'Edit supplier' : 'Add supplier'}
        footer={<>
          <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
          <Button loading={save.isPending} onClick={async () => { try { await save.mutateAsync(undefined); toast.success('Supplier saved'); setEditing(null) } catch (e) { toast.error((e as Error).message) } }}>Save</Button>
        </>}>
        {editing && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Name" required className="sm:col-span-2"><Input value={editing.name ?? ''} onChange={fieldSet('name')} /></Field>
            <Field label="Phone"><Input value={editing.phone ?? ''} onChange={fieldSet('phone')} /></Field>
            <Field label="Email"><Input type="email" value={editing.email ?? ''} onChange={fieldSet('email')} /></Field>
            <Field label="City"><Input value={editing.city ?? ''} onChange={fieldSet('city')} /></Field>
            <Field label="GSTIN"><Input value={editing.gstin ?? ''} onChange={fieldSet('gstin')} /></Field>
            <Field label="Address" className="sm:col-span-2"><Textarea value={editing.address ?? ''} onChange={fieldSet('address')} /></Field>
            <Field label="Notes (MOQ, payment terms…)" className="sm:col-span-2"><Textarea value={editing.notes ?? ''} onChange={fieldSet('notes')} /></Field>
          </div>
        )}
      </Modal>
    </Card>
  )
}

function UsersCard() {
  const toast = useToast()
  const { session } = useAuth()
  const { data: members = [], isLoading } = useMembers(true)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('staff')
  const add = useAction(() => addMember(email.trim(), role))
  const change = useAction((v: { id: string; role: Role }) => setMemberRole(v.id, v.role))
  const remove = useAction((id: string) => removeMember(id))
  return (
    <Card className="xl:col-span-2">
      <CardHeader title={<span className="flex items-center gap-2"><Users className="h-4 w-4 text-brand-600" />Users</span>}
        subtitle="Only people listed here can open SaraDev. Logins from your other apps get no access." />
      <div className="space-y-4 p-5">
        <Alert>To add someone: first create their login in Supabase Studio → Authentication → Users → Add user (tick Auto confirm), then add their email here.</Alert>
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_160px_auto]" onSubmit={async (e) => {
          e.preventDefault()
          if (!email.trim()) return
          try { await add.mutateAsync(undefined); toast.success('Member added'); setEmail('') } catch (x) { toast.error((x as Error).message) }
        }}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="their@email.com" />
          <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="staff">Staff</option>
            <option value="owner">Owner</option>
          </Select>
          <Button type="submit" loading={add.isPending} icon={<UserPlus className="h-4 w-4" />}>Add member</Button>
        </form>
      </div>
      {isLoading ? <Spinner /> : (
        <TableWrap>
          <thead className="bg-slate-50/80"><tr><Th>Email</Th><Th>Added</Th><Th>Access</Th><Th /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((u) => (
              <tr key={u.user_id}>
                <Td className="font-medium">{u.email ?? u.full_name}{u.user_id === session?.user.id && <Badge tone="blue" className="ml-2">You</Badge>}</Td>
                <Td>{date(u.created_at)}</Td>
                <Td>
                  {u.user_id === session?.user.id ? <Badge tone="violet">Owner</Badge> : (
                    <Select className="h-9 w-32" value={u.role} onChange={(e) => change.mutateAsync({ id: u.user_id, role: e.target.value as Role })
                      .then(() => toast.success('Access updated')).catch((x) => toast.error(x.message))}>
                      <option value="staff">Staff</option>
                      <option value="owner">Owner</option>
                    </Select>
                  )}
                </Td>
                <Td className="text-right">
                  {u.user_id !== session?.user.id && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4 text-rose-500" />} aria-label="Remove access"
                      onClick={() => {
                        if (confirm(`Remove ${u.email}'s access to SaraDev? Their past entries are kept.`))
                          remove.mutateAsync(u.user_id).then(() => toast.success('Access removed')).catch((x) => toast.error(x.message))
                      }} />
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </Card>
  )
}
