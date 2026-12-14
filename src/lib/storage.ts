import { supabase } from './supabase'

export const PRODUCT_BUCKET = 'saradev-product-images'
export const DOC_BUCKET = 'saradev-documents'

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const DOC_TYPES = [...IMAGE_TYPES, 'application/pdf']
export const MAX_INPUT_BYTES = 15 * 1024 * 1024 // phone photos before compression
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 // bucket limit

const PHONE_PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif)$/i

/** Accepts normal photos plus phone camera formats (HEIC etc.) — they are converted before upload. */
export function validateImage(file: File): string | null {
  const looksLikePhoto = file.type.startsWith('image/') || (!file.type && PHONE_PHOTO_EXT.test(file.name))
  if (!looksLikePhoto) return `${file.name}: please choose a photo (JPG, PNG, WEBP or a phone camera photo)`
  if (file.size > MAX_INPUT_BYTES) return `${file.name}: photo is larger than 15 MB`
  return null
}

export function validateDocument(file: File): string | null {
  if (!DOC_TYPES.includes(file.type)) return `${file.name}: only JPG, PNG, WEBP or PDF files are allowed`
  if (file.size > MAX_UPLOAD_BYTES && file.type === 'application/pdf') return `${file.name}: PDF is larger than 5 MB`
  if (file.size > MAX_INPUT_BYTES) return `${file.name}: file is larger than 15 MB`
  return null
}

/** Shrink a phone photo to max 1600px and convert to WEBP (keeps uploads small and fast). */
export async function compressImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) {
    if (IMAGE_TYPES.includes(file.type)) return file
    throw new Error(`${file.name}: this photo format can't be opened on this device. Please choose a JPG or PNG photo.`)
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return file
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  let blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality))
  if (!blob || blob.type !== 'image/webp') {
    blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality)) // older iPhones
  }
  if (!blob) {
    if (IMAGE_TYPES.includes(file.type)) return file
    throw new Error(`${file.name}: could not convert this photo. Please choose a JPG or PNG photo.`)
  }
  // keep the original only if it is already an allowed type and smaller
  return IMAGE_TYPES.includes(file.type) && file.size <= blob.size ? file : blob
}

const uid = () => crypto.randomUUID()

/** Upload a product photo; returns storage path + public URL. */
export async function uploadProductImage(productId: string, file: File) {
  const blob = await compressImage(file)
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is still larger than 5 MB after compression`)
  if (!IMAGE_TYPES.includes(blob.type)) throw new Error(`${file.name}: please choose a JPG or PNG photo`)
  const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
  const path = `${productId}/${uid()}.${ext}`
  const { error } = await supabase.storage
    .from(PRODUCT_BUCKET)
    .upload(path, blob, { contentType: blob.type || file.type, cacheControl: '31536000', upsert: false })
  if (error) throw new Error(error.message)
  const { data } = supabase.storage.from(PRODUCT_BUCKET).getPublicUrl(path)
  return { path, url: data.publicUrl }
}

export async function deleteProductImageFile(path: string) {
  const { error } = await supabase.storage.from(PRODUCT_BUCKET).remove([path])
  if (error) throw new Error(error.message)
}

/** Upload an invoice or receipt to the private documents bucket. */
export async function uploadDocument(folder: 'invoices' | 'receipts', file: File) {
  const body: Blob = IMAGE_TYPES.includes(file.type) ? await compressImage(file, 2200, 0.85) : file
  if (body.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is larger than 5 MB`)
  const ext = file.type === 'application/pdf' ? 'pdf' : body.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${folder}/${uid()}.${ext}`
  const { error } = await supabase.storage.from(DOC_BUCKET).upload(path, body, { contentType: body.type || file.type })
  if (error) throw new Error(error.message)
  return path
}

/** Short-lived private link to view an invoice/receipt. */
export async function openDocument(path: string) {
  const { data, error } = await supabase.storage.from(DOC_BUCKET).createSignedUrl(path, 60 * 10)
  if (error) throw new Error(error.message)
  window.open(data.signedUrl, '_blank', 'noopener')
}
