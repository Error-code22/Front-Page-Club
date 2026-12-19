/**
 * Network senders for outbox items. Every call is wrapped in a 15 s timeout
 * and throws the Supabase/PostgREST error object so the engine can classify it.
 */
import { AppError, withTimeout } from '@/lib/errors';
import { fromCents } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import {
  closeShiftResultSchema,
  createSaleResultSchema,
  openShiftResultSchema,
  recordTabPaymentResultSchema,
} from './payloads';
import type { ValidatedOutboxPayload } from './payloads';
import type {
  CloseShiftResult,
  CreateSaleResult,
  OpenShiftResult,
  RecordTabPaymentResult,
  SaleStatus,
} from '@/types/db';

const REQUEST_TIMEOUT_MS = 15_000;

export type SendOutcome =
  | { type: 'create_sale'; result: CreateSaleResult }
  | { type: 'open_shift'; result: OpenShiftResult }
  | { type: 'close_shift'; result: CloseShiftResult }
  | { type: 'add_customer'; result: null }
  | { type: 'record_tab_payment'; result: RecordTabPaymentResult };

function unexpected(name: string): never {
  throw new AppError(`The server sent an unexpected ${name} response.`, 'UNKNOWN');
}

async function sendCreateSale(
  payload: Extract<ValidatedOutboxPayload, { type: 'create_sale' }>['payload'],
): Promise<SendOutcome> {
  const { data, error } = await withTimeout(
    supabase.rpc('create_sale', { p_sale: payload }),
    REQUEST_TIMEOUT_MS,
  );
  if (error) throw error;
  const parsed = createSaleResultSchema.safeParse(data);
  if (!parsed.success) unexpected('create_sale');
  return {
    type: 'create_sale',
    result: {
      id: parsed.data.id,
      receipt_no: parsed.data.receipt_no,
      total: parsed.data.total,
      status: parsed.data.status as SaleStatus,
      duplicate: parsed.data.duplicate,
    },
  };
}

async function sendOpenShift(
  payload: Extract<ValidatedOutboxPayload, { type: 'open_shift' }>['payload'],
): Promise<SendOutcome> {
  const { data, error } = await withTimeout(
    supabase.rpc('open_shift', {
      p_id: payload.id,
      p_opening_float: fromCents(payload.opening_float_cents),
    }),
    REQUEST_TIMEOUT_MS,
  );
  if (error) throw error;
  const parsed = openShiftResultSchema.safeParse(data);
  if (!parsed.success) unexpected('open_shift');
  return {
    type: 'open_shift',
    result: { id: parsed.data.id, duplicate: parsed.data.duplicate },
  };
}

async function sendCloseShift(
  payload: Extract<ValidatedOutboxPayload, { type: 'close_shift' }>['payload'],
): Promise<SendOutcome> {
  const { data, error } = await withTimeout(
    supabase.rpc('close_shift', {
      p_shift_id: payload.shift_id,
      p_counted_cash: fromCents(payload.counted_cash_cents),
      p_notes: payload.notes,
    }),
    REQUEST_TIMEOUT_MS,
  );
  if (error) throw error;
  const parsed = closeShiftResultSchema.safeParse(data);
  if (!parsed.success) unexpected('close_shift');
  return {
    type: 'close_shift',
    result: {
      id: parsed.data.id,
      expected_cash: parsed.data.expected_cash,
      counted_cash: parsed.data.counted_cash,
      variance: parsed.data.variance,
    },
  };
}

async function sendAddCustomer(
  payload: Extract<ValidatedOutboxPayload, { type: 'add_customer' }>['payload'],
): Promise<SendOutcome> {
  const { error } = await withTimeout(
    supabase.from('customers').insert({
      id: payload.id,
      name: payload.name,
      phone: payload.phone,
    }),
    REQUEST_TIMEOUT_MS,
  );
  // 23505 = unique violation: the customer already exists (retry after a
  // response we never saw) → treat as success.
  if (error && error.code !== '23505') throw error;
  return { type: 'add_customer', result: null };
}

async function sendRecordTabPayment(
  payload: Extract<ValidatedOutboxPayload, { type: 'record_tab_payment' }>['payload'],
): Promise<SendOutcome> {
  const { data, error } = await withTimeout(
    supabase.rpc('record_tab_payment', {
      p_customer_id: payload.customer_id,
      p_amount: fromCents(payload.amount_cents),
      p_method: payload.method,
      p_reference: payload.reference,
      p_id: payload.id ?? null,
    }),
    REQUEST_TIMEOUT_MS,
  );
  if (error) throw error;
  const parsed = recordTabPaymentResultSchema.safeParse(data);
  if (!parsed.success) unexpected('record_tab_payment');
  return { type: 'record_tab_payment', result: { id: parsed.data.id } };
}

/** Send one already-validated outbox payload. Throws the raw error on failure. */
export async function sendOutboxItem(value: ValidatedOutboxPayload): Promise<SendOutcome> {
  switch (value.type) {
    case 'create_sale':
      return sendCreateSale(value.payload);
    case 'open_shift':
      return sendOpenShift(value.payload);
    case 'close_shift':
      return sendCloseShift(value.payload);
    case 'add_customer':
      return sendAddCustomer(value.payload);
    case 'record_tab_payment':
      return sendRecordTabPayment(value.payload);
  }
}
