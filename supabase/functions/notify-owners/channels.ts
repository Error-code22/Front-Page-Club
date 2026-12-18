// Delivery channels for low-stock notifications: Web Push, email (Resend) and
// SMS (Africa's Talking). Every channel is optional: when its environment
// variables are missing it is skipped silently. Failures are logged with a
// channel name, an alert id and an HTTP status — never secrets or PII.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
// @ts-ignore npm:web-push ships no type declarations
import webpush from 'npm:web-push@3.6.7';
import { normaliseKenyanPhone } from './phone.ts';

export interface Recipient {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
}

export interface PushContent {
  title: string;
  body: string;
  url: string;
  tag: string;
}

interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
}

const RESEND_URL = 'https://api.resend.com/emails';
const AFRICASTALKING_URL = 'https://api.africastalking.com/version1/messaging';

function envOrNull(name: string): string | null {
  const value = Deno.env.get(name);
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function statusCodeOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) return null;
  const candidate = (error as { statusCode?: unknown }).statusCode;
  return typeof candidate === 'number' ? candidate : null;
}

/** Web Push to every subscription of the given users. Removes dead (404/410) rows. */
export async function sendPush(
  admin: SupabaseClient,
  alertId: string,
  content: PushContent,
  recipientIds: readonly string[],
): Promise<void> {
  const publicKey = envOrNull('VAPID_PUBLIC_KEY');
  const privateKey = envOrNull('VAPID_PRIVATE_KEY');
  const subject = envOrNull('VAPID_SUBJECT');
  if (!publicKey || !privateKey || !subject || recipientIds.length === 0) return;

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch {
    console.error('[notify-owners] push is not configured correctly', { alertId });
    return;
  }

  const { data, error } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth_key')
    .in('user_id', recipientIds);

  if (error) {
    console.error('[notify-owners] push subscription query failed', {
      alertId,
      status: error.code ?? 'unknown',
    });
    return;
  }

  const subscriptions = (data ?? []) as PushSubscriptionRow[];
  const payload = JSON.stringify({
    title: content.title,
    body: content.body,
    url: content.url,
    tag: content.tag,
  });

  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
        },
        payload,
      );
    } catch (err) {
      const status = statusCodeOf(err);
      if (status === 404 || status === 410) {
        const { error: deleteError } = await admin
          .from('push_subscriptions')
          .delete()
          .eq('id', subscription.id);
        if (deleteError) {
          console.error('[notify-owners] push cleanup failed', { alertId, status });
        }
      } else {
        console.error('[notify-owners] push send failed', {
          alertId,
          status: status ?? 'unknown',
        });
      }
    }
  }
}

/** One Resend email per recipient (keeps recipients from seeing each other). */
export async function sendEmail(
  alertId: string,
  recipients: readonly Recipient[],
  message: string,
): Promise<void> {
  const apiKey = envOrNull('RESEND_API_KEY');
  const from = envOrNull('NOTIFY_FROM_EMAIL');
  if (!apiKey || !from) return;

  const appUrl = envOrNull('APP_URL');
  const subject = `Front Page Club — ${message}`;
  const text = appUrl ? `${message}\n\nOpen the dashboard: ${appUrl}` : message;

  for (const recipient of recipients) {
    const email = (recipient.email ?? '').trim();
    if (!email) continue;

    try {
      const response = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [email], subject, text }),
      });
      if (!response.ok) {
        console.error('[notify-owners] email send failed', { alertId, status: response.status });
      }
      await response.text();
    } catch {
      console.error('[notify-owners] email request failed', { alertId });
    }
  }
}

/** One Africa's Talking SMS per recipient with a normalisable Kenyan number. */
export async function sendSms(
  alertId: string,
  recipients: readonly Recipient[],
  message: string,
): Promise<void> {
  const username = envOrNull('AT_USERNAME');
  const apiKey = envOrNull('AT_API_KEY');
  if (!username || !apiKey) return;

  const senderId = envOrNull('AT_SENDER_ID');
  const numbers = new Set<string>();
  for (const recipient of recipients) {
    const normalised = normaliseKenyanPhone(recipient.phone ?? '');
    if (normalised) numbers.add(normalised);
  }

  for (const phone of numbers) {
    const form = new URLSearchParams({ username, to: phone, message });
    if (senderId) form.set('from', senderId);

    try {
      const response = await fetch(AFRICASTALKING_URL, {
        method: 'POST',
        headers: {
          apiKey,
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      if (!response.ok) {
        console.error('[notify-owners] sms send failed', { alertId, status: response.status });
      }
      await response.text();
    } catch {
      console.error('[notify-owners] sms request failed', { alertId });
    }
  }
}
