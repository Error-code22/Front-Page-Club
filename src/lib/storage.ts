/**
 * Product image uploads to Supabase Storage.
 * Images are stored in the public `product-images` bucket so they can be
 * referenced by a public URL and cached by the browser/service worker.
 */
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';

const BUCKET = 'product-images';

export interface UploadResult {
  path: string;
  publicUrl: string;
}

/** Upload a product image. Returns the storage path and public URL. */
export async function uploadProductImage(
  productId: string,
  file: File,
): Promise<UploadResult> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${productId}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: '3600',
    contentType: file.type,
    upsert: false,
  });
  if (error) throw friendlyError(error);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return { path, publicUrl: data.publicUrl };
}

/** Delete a product image from storage. */
export async function deleteProductImage(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) throw friendlyError(error);
}

/** Build a public URL for a stored image path. */
export function productImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}
