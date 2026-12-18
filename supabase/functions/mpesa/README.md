# M-Pesa (Safaricom Daraja STK Push) — DESIGN STUB ONLY

**Status: not implemented. This folder intentionally contains no code.**
In v1 the cashier types the M-Pesa confirmation code by hand in the payment sheet
(empty code = payment recorded `pending`; a typed code = `confirmed`).

This document records the intended design so a future phase can add it without
changing the schema or the client sale flow.

## What already exists in the database

`public.payments` (see `supabase/schema.sql`) already carries the columns needed:

- `status` — `payment_status` enum: `pending`, `confirmed`, `failed`, `refunded`
- `method` — includes `mpesa`
- `amount` — amount applied to the sale (KES `numeric(12,2)`)
- `reference` — the M-Pesa receipt code shown on receipts
- `mpesa_phone` — phone used for the STK prompt
- `mpesa_checkout_request_id` — Daraja `CheckoutRequestID` for the STK request
- `mpesa_receipt` — Daraja receipt (`MpesaReceiptNumber` from the callback)

`create_sale` already accepts `payments[].method = 'mpesa'` with optional
`reference` / `mpesa_phone`; with no `reference` the payment is stored as
`pending`. `get_receipt` and the sales screens read `payments.status`, so a
`pending` M-Pesa payment already shows as pending today.

## Future environment variables (Edge Function secrets)

| Name | Use |
|---|---|
| `MPESA_CONSUMER_KEY` | Daraja app consumer key |
| `MPESA_CONSUMER_SECRET` | Daraja app consumer secret |
| `MPESA_SHORTCODE` | Paybill / Till (BusinessShortCode) |
| `MPESA_PASSKEY` | Lipa na M-Pesa online passkey |
| `MPESA_CALLBACK_URL` | Public HTTPS URL of the callback function |
| `MPESA_ENV` | `sandbox` or `production` (selects base URL) |

Base URLs: sandbox `https://sandbox.safaricom.co.ke`, production
`https://api.safaricom.co.ke`. Never log keys, passkey, tokens or phone numbers.

## Flow to build later

1. **OAuth token** — `GET {base}/oauth/v1/generate?grant_type=client_credentials`
   with `Authorization: Basic base64(consumerKey:consumerSecret)`. Cache the token
   until shortly before `expires_in`.
2. **STK Push request** — `POST {base}/mpesa/stkpush/v1/processrequest` with
   `Authorization: Bearer <token>`, JSON body:
   - `BusinessShortCode`: `MPESA_SHORTCODE`
   - `Password`: `base64(ShortCode + Passkey + Timestamp)`
   - `Timestamp`: `YYYYMMDDHHmmss` (Africa/Nairobi)
   - `TransactionType`: `CustomerPayBillOnline`
   - `Amount`: whole KES shillings (integer; payments store 2-decimal amounts)
   - `PartyA`: customer phone normalised to `+2547XXXXXXXX` / `+2541XXXXXXXX`
     (reuse the normalisation logic from `notify-owners/phone.ts`)
   - `PartyB`: `MPESA_SHORTCODE`
   - `PhoneNumber`: same normalised phone as `PartyA`
   - `CallBackURL`: `MPESA_CALLBACK_URL`
   - `AccountReference`: sale id or local receipt ref (short, no PII)
   - `TransactionDesc`: short description, e.g. `Front Page Club sale`
   Response carries `CheckoutRequestID` and `MerchantRequestID`; save
   `CheckoutRequestID` into `payments.mpesa_checkout_request_id` and the phone
   into `payments.mpesa_phone`, leaving `payments.status = 'pending'`.
3. **Callback endpoint** (a public Edge Function, deployed `--no-verify-jwt`) —
   receives Daraja's `Body.stkCallback`:
   `{ MerchantRequestID, CheckoutRequestID, ResultCode, ResultDesc, CallbackMetadata }`.
   `CallbackMetadata.Item[]` holds `Amount`, `MpesaReceiptNumber`, `PhoneNumber`,
   `TransactionDate`.
   - Look up the `payments` row by `mpesa_checkout_request_id` (service role).
   - Daraja callbacks are not signed, so verify by matching the stored
     `CheckoutRequestID`, checking the shortcode/amount against the payment
     (`CallbackMetadata.Amount` must equal `payments.amount`), and ideally
     confirming with Daraja `POST {base}/mpesa/stkpushquery/v1/query`
     (`BusinessShortCode`, `Password`, `Timestamp`, `CheckoutRequestID`) before
     trusting it.
   - `ResultCode = 0` → `status = 'confirmed'`, `mpesa_receipt = MpesaReceiptNumber`,
     `reference = MpesaReceiptNumber` (receipts show the code).
   - Any other `ResultCode` → `status = 'failed'` (no receipt).
   - Update idempotently: `update payments set ... where mpesa_checkout_request_id = $1 and status = 'pending'`
     so duplicate or late callbacks are no-ops. Unknown checkout ids: respond
     `200` with a generic body and log only the outcome (no phone/receipts).
4. **UI flow** — cashier picks M-Pesa in the payment sheet → enters/confirms the
   phone → app calls the STK function → payment shows `pending` → the sale sits
   on a waiting screen that polls the payment row (or listens via Realtime) →
   when `status = 'confirmed'` the receipt shows the M-Pesa code; when `failed`
   the cashier can retry or pick another method. Do not print "paid" until
   `confirmed`.
5. **Idempotency with `create_sale`** — `create_sale` is safe to retry with the
   same sale UUID, but the STK endpoint is not idempotent. Key STK initiation on
   a single `payments.id` (already created as `pending` by `create_sale` or a
   small pre-payment row): if the payment already has
   `mpesa_checkout_request_id`, never send a second prompt — return the existing
   pending state. The callback's `where status = 'pending'` guard gives
   at-most-once confirmation. Offline selling stays unchanged: a sale queued
   offline records M-Pesa as pending/manual and STK is online-only.
6. **Suggested functions (not created yet)** — `initiate-mpesa-stk` (owner/
   manager/cashier, verifies JWT) and `mpesa-callback` (public, secret-less,
   validated against the DB). No file or code exists yet; this README is the
   only artifact.
