/**
 * Pure validation helpers for owner settings.
 * Uses zod (already a project dependency) so settings are validated before
 * they are written to Supabase / Dexie.
 */
import { z } from 'zod';
import type { AppSettings } from '@/types/domain';

export const settingsSchema = z.object({
  clubName: z.string().min(1, 'Club name is required.').max(120, 'Club name is too long.'),
  receiptFooter: z.string().max(200, 'Receipt footer is too long.'),
  defaultLowStockThreshold: z
    .preprocess(
      (value) => {
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
      },
      z.number().int().nonnegative('Threshold must be zero or more.'),
    )
    .optional(),
  requireOpenShift: z.boolean().optional(),
  autoLockMinutes: z
    .preprocess(
      (value) => {
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
      },
      z.number().int().nonnegative('Auto-lock minutes must be zero or more.'),
    )
    .optional(),
});

export type SettingsFormValues = z.infer<typeof settingsSchema>;

/** Validate a partial settings patch. Returns `{ ok, values }` or `{ ok, error }`. */
export function validateSettings(patch: Partial<AppSettings>): {
  ok: true;
  values: SettingsFormValues;
} | { ok: false; error: string } {
  const result = settingsSchema.safeParse(patch);
  if (!result.success) {
    const first = result.error.issues[0];
    return { ok: false, error: first ? first.message : 'Invalid settings.' };
  }
  return { ok: true, values: result.data };
}

/** Coerce an AppSettings object into the form shape the schema expects. */
export function settingsToForm(settings: AppSettings): SettingsFormValues {
  return {
    clubName: settings.clubName,
    receiptFooter: settings.receiptFooter,
    defaultLowStockThreshold: settings.defaultLowStockThreshold,
    requireOpenShift: settings.requireOpenShift,
    autoLockMinutes: settings.autoLockMinutes,
  };
}
