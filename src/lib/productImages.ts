import { supabase } from './supabase'
import { deleteProductImageFile, uploadProductImage } from './storage'
import type { ProductImage } from './types'

async function syncPrimaryUrl(productId: string) {
  const { data } = await supabase
    .from('product_images')
    .select('id, url, is_primary, sort_order')
    .eq('product_id', productId)
    .order('sort_order')
    .order('created_at')
  const imgs = (data ?? []) as Pick<ProductImage, 'id' | 'url' | 'is_primary' | 'sort_order'>[]
  let primary = imgs.find((i) => i.is_primary)
  if (!primary && imgs.length > 0) {
    primary = imgs[0]
    await supabase.from('product_images').update({ is_primary: true }).eq('id', primary.id)
  }
  await supabase.from('products').update({ primary_image_url: primary?.url ?? null }).eq('id', productId)
}

/** Upload new photos for a product. The first photo becomes the main one if none exists. */
export async function addProductImages(productId: string, files: File[]) {
  if (files.length === 0) return
  const { count } = await supabase
    .from('product_images')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', productId)
  let order = count ?? 0
  for (const file of files) {
    const { path, url } = await uploadProductImage(productId, file)
    const { error } = await supabase
      .from('product_images')
      .insert({ product_id: productId, storage_path: path, url, sort_order: order++, is_primary: false })
    if (error) {
      await deleteProductImageFile(path).catch(() => undefined)
      throw new Error(error.message)
    }
  }
  await syncPrimaryUrl(productId)
}

export async function setPrimaryImage(img: ProductImage) {
  // clear old primary first (unique index allows only one)
  const { error: e1 } = await supabase
    .from('product_images')
    .update({ is_primary: false })
    .eq('product_id', img.product_id)
    .eq('is_primary', true)
  if (e1) throw new Error(e1.message)
  const { error: e2 } = await supabase.from('product_images').update({ is_primary: true }).eq('id', img.id)
  if (e2) throw new Error(e2.message)
  await syncPrimaryUrl(img.product_id)
}

/** Remove the database row first, then the file (so the app never shows a broken photo). */
export async function removeProductImage(img: ProductImage) {
  const { error } = await supabase.from('product_images').delete().eq('id', img.id)
  if (error) throw new Error(error.message)
  await deleteProductImageFile(img.storage_path).catch(() => undefined)
  await syncPrimaryUrl(img.product_id)
}

/** Replace one photo with a new file, keeping its position and main-photo status. */
export async function replaceProductImage(img: ProductImage, file: File) {
  const { path, url } = await uploadProductImage(img.product_id, file)
  const { error } = await supabase.from('product_images').update({ storage_path: path, url }).eq('id', img.id)
  if (error) {
    await deleteProductImageFile(path).catch(() => undefined)
    throw new Error(error.message)
  }
  await deleteProductImageFile(img.storage_path).catch(() => undefined)
  await syncPrimaryUrl(img.product_id)
}
