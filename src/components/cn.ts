/** Simple classnames helper (avoids adding clsx as a dependency). */
export function cn(
  ...classes: Array<
    string | undefined | null | boolean | Record<string, boolean> | Array<string | undefined | null>
  >
): string {
  const parts: string[] = [];
  const add = (cls: unknown): void => {
    if (cls === undefined || cls === null) return;
    if (typeof cls === 'string') {
      parts.push(cls);
      return;
    }
    if (typeof cls === 'boolean') return;
    if (Array.isArray(cls)) {
      cls.forEach(add);
      return;
    }
    if (typeof cls === 'object') {
      for (const [k, v] of Object.entries(cls)) if (v === true) parts.push(k);
      return;
    }
  };
  classes.forEach(add);
  return parts.join(' ');
}
