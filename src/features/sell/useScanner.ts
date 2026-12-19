/**
 * USB barcode-scanner helper. Scanners type digits like a keyboard and end
 * with Enter. We buffer digit keys and, on Enter, treat the buffer as a
 * barcode. Identical scans within 150 ms are ignored (debounce).
 */
import { useCallback, useEffect, useRef } from 'react';

export function useScanner(onBarcode: (barcode: string) => void): void {
  const bufferRef = useRef('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRef = useRef<{ barcode: string; time: number } | null>(null);

  const flush = useCallback(() => {
    bufferRef.current = '';
  }, []);

  useEffect(() => {
    function onKeydown(event: KeyboardEvent): void {
      const key = event.key;
      if (key.length === 1 && /[0-9]/.test(key)) {
        bufferRef.current += key;
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(flush, 1500);
        return;
      }
      if (key === 'Enter') {
        const barcode = bufferRef.current;
        bufferRef.current = '';
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        if (!barcode) return;
        const now = Date.now();
        if (
          lastRef.current !== null &&
          lastRef.current.barcode === barcode &&
          now - lastRef.current.time < 150
        )
          return;
        lastRef.current = { barcode, time: now };
        onBarcode(barcode);
      }
    }
    if (typeof window !== 'undefined') window.addEventListener('keydown', onKeydown);
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeydown);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, [onBarcode, flush]);
}
