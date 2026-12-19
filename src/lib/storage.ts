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

/**
 * Extract the storage object path from a public bucket URL.
 * Returns null for non-bucket URLs (e.g. `/products/foo.jpg` seed paths).
 */
export function productImageStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  const path = url.slice(index + marker.length).split('?')[0];
  if (!path) return null;
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
