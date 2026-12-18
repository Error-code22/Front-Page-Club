/** Clipboard fallback for sharing receipts on browsers without Web Share. */
export async function navigatorShareText(text: string): Promise<void> {
  if (typeof navigator.clipboard === 'undefined' || !navigator.clipboard.writeText) {
    throw new Error('Clipboard not available.');
  }
  await navigator.clipboard.writeText(text);
}
