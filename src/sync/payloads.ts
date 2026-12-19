/**
 * Zod schemas for everything that crosses the sync boundary:
 * outbox payloads (validated right before sending), RPC results and pulled
 * database rows. Corrupt outbox payloads must fail validation instead of
 * crashing the engine, so every check returns a result object.
 */
import { z } from 'zod';
import type {
  AddCustomerPayload,
  CloseShiftPayload,
  OpenShiftPayload,
  OutboxItem,
  OutboxType,
  RecordTabPaymentPayload,
} from '@/types/domain';
import type { CreateSalePayload, JsonValue } from '@/types/db';

/** Number that may arrive as a JSON number or a numeric string (PostgREST numerics). */
const numeric = z
  .union([z.number(), z.string()])
  .transform((value) => Number(value))
  .refine((value) => Number.isFinite(value), { message: 'Expected a number' });

/** Boolean that may arrive as `true` / `"true"` / `1`. */
const boolish = z
  .union([z.boolean(), z.string(), z.number()])
  .transform((value) => value === true || value === 'true' || value === 1)
  .optional()
  .default(false);

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(jsonValueSchema),
  ]),
);

// ---------- OUTBOX PAYLOADS -------------------------------------------
export const createSalePayloadSchema = z.object({
  id: z.string().min(1),
  device_id: z.string().min(1),
  local_ref: z.string().min(1),
  sold_at: z.string().min(1),
  customer_id: z.string().min(1).nullable(),
  shift_id: z.string().min(1).nullable(),
  notes: z.string().nullable(),
  discount: z.number().min(0),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1),
        quantity: z.number().int().min(1).max(999),
      }),
    )
    .min(1),
  payments: z
    .array(
      z.object({
        method: z.enum(['cash', 'mpesa', 'card', 'tab']),
        amount: z.number().positive(),
        tendered: z.number().min(0).optional(),
        reference: z.string().min(1).optional(),
        mpesa_phone: z.string().min(1).optional(),
      }),
    )
    .min(1),
});

export const openShiftSchema = z.object({
  id: z.string().min(1),
  opening_float_cents: z.number().int().min(0),
  opened_at: z.string().min(1),
});

export const closeShiftSchema = z.object({
  shift_id: z.string().min(1),
  counted_cash_cents: z.number().int().min(0),
  notes: z.string().nullable(),
});

export const addCustomerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  phone: z.string().nullable(),
  created_at: z.string().min(1),
});

export const recordTabPaymentSchema = z.object({
  // optional so items queued before this field existed still validate
  id: z.string().min(1).optional(),
  customer_id: z.string().min(1),
  amount_cents: z.number().int().positive(),
  method: z.enum(['cash', 'mpesa', 'card']),
  reference: z.string().nullable(),
  created_at: z.string().min(1),
});

// ---------- RPC RESULTS -----------------------------------------------
export const createSaleResultSchema = z.object({
  id: z.string().min(1),
  receipt_no: numeric,
  total: numeric,
  status: z.string().min(1),
  duplicate: boolish,
});

export const openShiftResultSchema = z.object({
  id: z.string().min(1),
  duplicate: boolish,
});

export const closeShiftResultSchema = z.object({
  id: z.string().min(1),
  expected_cash: numeric,
  counted_cash: numeric,
  variance: numeric,
});

export const recordTabPaymentResultSchema = z.object({
  id: z.string().min(1),
});

// ---------- PULLED ROWS -----------------------------------------------
export const productRowSchema = z
  .object({
    id: z.string().min(1),
    category_id: z.string().nullable(),
    name: z.string(),
    sku: z.string().nullable(),
    barcode: z.string().nullable(),
    unit: z.string(),
    price: z.number(),
    track_stock: z.boolean(),
    low_stock_threshold: z.number(),
    is_active: z.boolean(),
    image_url: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .passthrough();

export const stockLevelRowSchema = z
  .object({
    product_id: z.string().min(1),
    quantity: z.number(),
    updated_at: z.string(),
  })
  .passthrough();

export const categoryRowSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    sort_order: z.number(),
    created_at: z.string(),
  })
  .passthrough();

export const customerRowSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    phone: z.string().nullable(),
    notes: z.string().nullable(),
    is_active: z.boolean(),
    created_at: z.string(),
  })
  .passthrough();

export const settingRowSchema = z
  .object({
    key: z.string().min(1),
    value: jsonValueSchema,
    updated_at: z.string().optional(),
  })
  .passthrough();

// ---------- PARSING HELPERS -------------------------------------------
export type ValidatedOutboxPayload =
  | { type: 'create_sale'; payload: CreateSalePayload }
  | { type: 'open_shift'; payload: OpenShiftPayload }
  | { type: 'close_shift'; payload: CloseShiftPayload }
  | { type: 'add_customer'; payload: AddCustomerPayload }
  | { type: 'record_tab_payment'; payload: RecordTabPaymentPayload };

export type PayloadParseResult =
  | { ok: true; value: ValidatedOutboxPayload }
  | { ok: false; message: string };

function invalid(error: z.ZodError): PayloadParseResult {
  const issue = error.issues[0];
  if (!issue) return { ok: false, message: 'Invalid payload' };
  const path = issue.path.join('.');
  return { ok: false, message: path ? `${path}: ${issue.message}` : issue.message };
}

/** Validate an outbox item payload for its type. Never throws. */
export function parseOutboxPayload(item: Pick<OutboxItem, 'type' | 'payload'>): PayloadParseResult {
  switch (item.type) {
    case 'create_sale': {
      const parsed = createSalePayloadSchema.safeParse(item.payload);
      return parsed.success
        ? { ok: true, value: { type: 'create_sale', payload: parsed.data } }
        : invalid(parsed.error);
    }
    case 'open_shift': {
      const parsed = openShiftSchema.safeParse(item.payload);
      return parsed.success
        ? { ok: true, value: { type: 'open_shift', payload: parsed.data } }
        : invalid(parsed.error);
    }
    case 'close_shift': {
      const parsed = closeShiftSchema.safeParse(item.payload);
      return parsed.success
        ? { ok: true, value: { type: 'close_shift', payload: parsed.data } }
        : invalid(parsed.error);
    }
    case 'add_customer': {
      const parsed = addCustomerSchema.safeParse(item.payload);
      return parsed.success
        ? { ok: true, value: { type: 'add_customer', payload: parsed.data } }
        : invalid(parsed.error);
    }
    case 'record_tab_payment': {
      const parsed = recordTabPaymentSchema.safeParse(item.payload);
      return parsed.success
        ? { ok: true, value: { type: 'record_tab_payment', payload: parsed.data } }
        : invalid(parsed.error);
    }
    default: {
      const unknownType: OutboxType = item.type;
      return { ok: false, message: `Unknown outbox type: ${String(unknownType)}` };
    }
  }
}
