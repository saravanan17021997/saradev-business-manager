import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAll } from './fetchAll'
import { friendlyError, supabase, unwrap } from './supabase'
import type {
  BusinessSettings,
  Category,
  ExpenseView,
  ProductImage,
  ProductView,
  PurchaseItemView,
  PurchaseView,
  Member,
  Role,
  SaleItemView,
  SaleView,
  StockMovementView,
  Supplier,
} from './types'

// ------------------------------------------------------------------ reads
export const useSettings = () =>
  useQuery({
    queryKey: ['settings'],
    queryFn: async () =>
      unwrap(await supabase.from('business_settings').select('*').eq('id', 1).single()) as BusinessSettings,
  })

export const useCategories = () =>
  useQuery({
    queryKey: ['categories'],
    queryFn: async () => unwrap(await supabase.from('categories').select('*').order('name')) as Category[],
  })

export const useSuppliers = () =>
  useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => unwrap(await supabase.from('suppliers').select('*').order('name')) as Supplier[],
  })

export const useProducts = () =>
  useQuery({
    queryKey: ['products'],
    queryFn: () => fetchAll<ProductView>('v_products', (q) => q.order('created_at', { ascending: false }).order('id')),
  })

export const useProduct = (id: string | undefined) =>
  useQuery({
    queryKey: ['products', id],
    enabled: !!id,
    queryFn: async () => unwrap(await supabase.from('v_products').select('*').eq('id', id!).single()) as ProductView,
  })

export const useProductImages = (productId: string | undefined) =>
  useQuery({
    queryKey: ['product_images', productId],
    enabled: !!productId,
    queryFn: async () =>
      unwrap(
        await supabase.from('product_images').select('*').eq('product_id', productId!).order('sort_order').order('created_at'),
      ) as ProductImage[],
  })

export const usePurchases = () =>
  useQuery({
    queryKey: ['purchases'],
    queryFn: () =>
      fetchAll<PurchaseView>('v_purchases', (q) =>
        q.order('purchase_date', { ascending: false }).order('created_at', { ascending: false }).order('id'),
      ),
  })

export const usePurchase = (id: string | undefined) =>
  useQuery({
    queryKey: ['purchases', id],
    enabled: !!id,
    queryFn: async () => unwrap(await supabase.from('v_purchases').select('*').eq('id', id!).single()) as PurchaseView,
  })

export const usePurchaseItems = (filter?: { purchaseId?: string; productId?: string }) =>
  useQuery({
    queryKey: ['purchase_items', filter ?? {}],
    queryFn: () =>
      fetchAll<PurchaseItemView>('v_purchase_items', (q) => {
        let x = q.order('created_at', { ascending: true }).order('id')
        if (filter?.purchaseId) x = x.eq('purchase_id', filter.purchaseId)
        if (filter?.productId) x = x.eq('product_id', filter.productId)
        return x
      }),
  })

export const useSales = () =>
  useQuery({
    queryKey: ['sales'],
    queryFn: () =>
      fetchAll<SaleView>('v_sales', (q) =>
        q.order('order_date', { ascending: false }).order('created_at', { ascending: false }).order('id'),
      ),
  })

export const useSaleItems = (filter?: { saleId?: string; productId?: string }) =>
  useQuery({
    queryKey: ['sale_items', filter ?? {}],
    queryFn: () =>
      fetchAll<SaleItemView>('v_sale_items', (q) => {
        let x = q.order('order_date', { ascending: false }).order('id')
        if (filter?.saleId) x = x.eq('sale_id', filter.saleId)
        if (filter?.productId) x = x.eq('product_id', filter.productId)
        return x
      }),
  })

export const useExpenses = () =>
  useQuery({
    queryKey: ['expenses'],
    queryFn: () =>
      fetchAll<ExpenseView>('v_expenses', (q) =>
        q.order('expense_date', { ascending: false }).order('created_at', { ascending: false }).order('id'),
      ),
  })

export const useStockMovements = (filter?: { productId?: string; type?: string }) =>
  useQuery({
    queryKey: ['stock_movements', filter ?? {}],
    queryFn: () =>
      fetchAll<StockMovementView>('v_stock_movements', (q) => {
        let x = q.order('created_at', { ascending: false }).order('id')
        if (filter?.productId) x = x.eq('product_id', filter.productId)
        if (filter?.type) x = x.eq('movement_type', filter.type)
        return x
      }),
  })

export const useMembers = (enabled: boolean) =>
  useQuery({
    queryKey: ['members'],
    enabled,
    queryFn: async () => unwrap(await supabase.from('members').select('*').order('created_at')) as Member[],
  })

// ------------------------------------------------------------------ writes
/** Wraps a mutation: refreshes every list afterwards so all numbers stay in sync. */
export function useAction<TVars, TResult = unknown>(fn: (v: TVars) => Promise<TResult>) {
  const qc = useQueryClient()
  return useMutation<TResult, Error, TVars>({
    mutationFn: async (v) => {
      try {
        return await fn(v)
      } catch (e) {
        throw new Error(friendlyError(e))
      }
    },
    onSuccess: () => qc.invalidateQueries(),
  })
}

export async function rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(friendlyError(error))
  return data as T
}

export const setMemberRole = (userId: string, role: Role) => rpc('set_member_role', { p_user_id: userId, p_role: role })
export const addMember = (email: string, role: Role) => rpc('add_member', { p_email: email, p_role: role })
export const removeMember = (userId: string) => rpc('remove_member', { p_user_id: userId })

export async function createCategory(name: string): Promise<string> {
  const { data, error } = await supabase.from('categories').insert({ name }).select('id').single()
  if (error) throw new Error(friendlyError(error))
  return (data as { id: string }).id
}

export async function createSupplier(fields: Partial<Supplier> & { name: string }): Promise<string> {
  const { data, error } = await supabase.from('suppliers').insert(fields).select('id').single()
  if (error) throw new Error(friendlyError(error))
  return (data as { id: string }).id
}
