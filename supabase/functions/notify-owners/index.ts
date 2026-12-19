// notify-owners — sends low-stock alerts to active owners/managers.
//
// Called either by a Supabase Database Webhook on INSERT into public.alerts
// (header x-webhook-secret must equal WEBHOOK_SECRET) or manually with
// { "mode": "sweep" } to process every alert where processed_at is null.
//
// Idempotent: an alert that already has processed_at is skipped. processed_at
// is set ONLY when at least one channel delivered, when no channel is
// configured, or when no recipient is reachable on any configured channel
// (nothing to do). If the recipient query fails or every attempted delivery
// fails, processed_at stays NULL so a later sweep retries.
// In sweep mode, alerts older than 24h are marked processed without sending to
// stop infinite retries.
//
// Commit with:
//   git add supabase/functions/notify-owners && git commit -m "Updating edge function"
//   supabase functions deploy notify-owners

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { handleOptions, jsonResponse } from '../_shared/cors.ts';
import { createAdminClient } from '../_shared/supabase.ts';
import {
  channelConfig,
  hasAnyChannelConfigured,
  sendEmail,
  sendPush,
  sendSms,
  type ChannelResult,
  type Recipient,
} from './channels.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SWEEP_LIMIT = 100;
const SWEEP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface AlertRow {
  id: string;
  alert_type: 'low_stock' | 'out_of_stock';
  product_id: string;
  quantity_at_time: number;
  threshold_at_time: number;
  processed_at: string | null;
}

interface ProductRow {
  name: string | null;
  unit: string | null;
}

type ParsedRequest =
  { kind: 'webhook'; alertId: string } | { kind: 'sweep' } | { kind: 'invalid'; message: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function extractRequest(body: unknown): ParsedRequest {
  const record = asRecord(body);
  if (!record) return { kind: 'invalid', message: 'Invalid JSON body.' };

  if (record.mode === 'sweep') return { kind: 'sweep' };

  if (record.type !== 'INSERT') {
    return { kind: 'invalid', message: 'Unsupported webhook payload.' };
  }
  if (record.table !== 'alerts') {
    return { kind: 'invalid', message: 'Unsupported webhook table.' };
  }

  const alertRecord = asRecord(record.record);
  const alertId = alertRecord && typeof alertRecord.id === 'string' ? alertRecord.id : '';
  if (!UUID_PATTERN.test(alertId)) {
    return { kind: 'invalid', message: 'Invalid alert id.' };
  }

  return { kind: 'webhook', alertId };
}

/** Length-independent-ish comparison so a wrong secret does not leak timing. */
function secretsMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

function buildMessage(alert: AlertRow, productName: string): string {
  if (alert.alert_type === 'out_of_stock') {
    return `OUT OF STOCK: ${productName} — ${alert.quantity_at_time} left`;
  }
  return `LOW STOCK: ${productName} — ${alert.quantity_at_time} left (reorder at ${alert.threshold_at_time})`;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

async function loadRecipients(admin: SupabaseClient): Promise<Recipient[]> {
  const { data, error } = await admin
    .from('profiles')
    .select('id, full_name, email, phone, role, is_active, notify_low_stock')
    .in('role', ['owner', 'manager'])
    .eq('is_active', true)
    .eq('notify_low_stock', true);

  if (error) {
    // Do NOT treat a failed lookup as "no recipients": that would mark the
    // alert processed and silently lose it. Throwing leaves processed_at NULL.
    console.error('[notify-owners] recipient query failed', { status: error.code ?? 'unknown' });
    throw new Error('recipient query failed');
  }
  return (data ?? []) as Recipient[];
}

/** Run a channel safely: a thrown error counts as one failed delivery attempt. */
async function runChannel(sender: () => Promise<ChannelResult>): Promise<ChannelResult> {
  try {
    return await sender();
  } catch (err) {
    console.error('[notify-owners] channel threw', { error: errorName(err) });
    return { configured: true, attempted: 1, delivered: 0, failed: 1 };
  }
}

async function markProcessed(admin: SupabaseClient, alertId: string): Promise<void> {
  const { error } = await admin
    .from('alerts')
    .update({ processed_at: new Date().toISOString() })
    .eq('id', alertId);

  if (error) {
    console.error('[notify-owners] could not mark alert processed', {
      alertId,
      status: error.code ?? 'unknown',
    });
  }
}

/** Returns true when this run marked the alert processed. */
async function processAlert(admin: SupabaseClient, alertId: string): Promise<boolean> {
  try {
    const { data, error } = await admin.from('alerts').select('*').eq('id', alertId).maybeSingle();
    if (error) throw error;

    const alert = data as AlertRow | null;
    if (!alert || alert.processed_at) return false;

    const { data: productData } = await admin
      .from('products')
      .select('name, unit')
      .eq('id', alert.product_id)
      .maybeSingle();
    const product = productData as ProductRow | null;
    const productName =
      product && typeof product.name === 'string' && product.name.trim().length > 0
        ? product.name.trim()
        : 'Unknown product';
    const message = buildMessage(alert, productName);

    const recipients = await loadRecipients(admin);
    const content = {
      title: `Front Page Club — ${
        alert.alert_type === 'out_of_stock' ? 'Out of stock' : 'Low stock'
      }`,
      body: message,
      url: '/alerts',
      tag: `alert-${alert.id}`,
    };

    const anyConfigured = hasAnyChannelConfigured();
    const results: ChannelResult[] = [];

    if (anyConfigured) {
      const config = channelConfig();
      results.push(
        await runChannel(() =>
          sendPush(
            admin,
            alert.id,
            content,
            recipients.map((recipient) => recipient.id),
          ),
        ),
        await runChannel(() => sendEmail(alert.id, recipients, message)),
        await runChannel(() => sendSms(alert.id, recipients, message)),
      );
      const summary = results.reduce(
        (acc, r) => ({
          attempted: acc.attempted + r.attempted,
          delivered: acc.delivered + r.delivered,
          failed: acc.failed + r.failed,
        }),
        { attempted: 0, delivered: 0, failed: 0 },
      );

      // Mark processed ONLY when at least one channel delivered, or when no
      // recipient had any reachable address on a configured channel (nothing
      // to do). Otherwise leave processed_at NULL for a later sweep to retry.
      const nothingToDo = summary.attempted === 0 && summary.failed === 0;
      if (summary.delivered > 0 || nothingToDo) {
        await markProcessed(admin, alert.id);
        return true;
      }

      console.error('[notify-owners] delivery not confirmed; leaving alert for retry', {
        alertId: alert.id,
        configured: config,
        attempted: summary.attempted,
        delivered: summary.delivered,
        failed: summary.failed,
      });
      return false;
    }

    // No delivery channel configured at all (nothing to do).
    await markProcessed(admin, alert.id);
    return true;
  } catch (err) {
    // Sanitised: name only, never a message that could contain row values.
    // Do NOT mark processed: the alert must survive for a later sweep retry.
    console.error('[notify-owners] alert processing failed', {
      alertId,
      error: errorName(err),
    });
    return false;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  const expected = Deno.env.get('WEBHOOK_SECRET') ?? '';
  const provided = req.headers.get('x-webhook-secret') ?? '';
  if (!expected || !secretsMatch(provided, expected)) {
    return jsonResponse({ error: 'Invalid webhook secret.' }, 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const parsed = extractRequest(body);
  if (parsed.kind === 'invalid') return jsonResponse({ error: parsed.message }, 400);

  let admin: SupabaseClient;
  try {
    admin = createAdminClient();
  } catch {
    return jsonResponse({ error: 'Server is not configured.' }, 500);
  }

  let alertIds: string[];
  let expiredIds: string[] = [];
  if (parsed.kind === 'webhook') {
    alertIds = [parsed.alertId];
  } else {
    const { data, error } = await admin
      .from('alerts')
      .select('id, created_at')
      .is('processed_at', null)
      .order('created_at', { ascending: true })
      .limit(SWEEP_LIMIT);

    if (error) {
      console.error('[notify-owners] sweep query failed', { status: error.code ?? 'unknown' });
      return jsonResponse({ error: 'Could not load pending alerts.' }, 500);
    }

    const rows = (data ?? []) as { id: string; created_at: string }[];
    const now = Date.now();
    alertIds = [];
    for (const row of rows) {
      if (!UUID_PATTERN.test(row.id)) continue;
      const createdAt = Date.parse(row.created_at);
      if (Number.isFinite(createdAt) && now - createdAt > SWEEP_MAX_AGE_MS) {
        // Too old to keep retrying: give up without sending.
        expiredIds.push(row.id);
        continue;
      }
      alertIds.push(row.id);
    }
  }

  let processed = 0;
  let expired = 0;
  for (const alertId of expiredIds) {
    await markProcessed(admin, alertId);
    expired += 1;
  }
  for (const alertId of alertIds) {
    try {
      const didProcess = await processAlert(admin, alertId);
      if (didProcess) processed += 1;
    } catch (err) {
      console.error('[notify-owners] alert processing crashed', {
        alertId,
        error: errorName(err),
      });
    }
  }

  return jsonResponse({ ok: true, processed, expired }, 200);
});
