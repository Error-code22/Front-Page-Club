/** Error helpers: timeouts, classification and friendly messages. */
import type { UserRole } from '@/types/db';

export type AppErrorCode =
  | 'VALIDATION'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNKNOWN';

export class AppError extends Error {
  readonly code: AppErrorCode;
  constructor(message: string, code: AppErrorCode = 'UNKNOWN') {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

export const TIMEOUT_ERROR_MESSAGE = 'The request timed out. Check your internet and try again.';
export const NETWORK_ERROR_MESSAGE =
  "Can't reach the server. Check your internet connection and try again.";
export const DEFAULT_TIMEOUT_MS = 15_000;

/** Reject if `promise` doesn't settle within `ms` (default 15 s). */
export function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number = DEFAULT_TIMEOUT_MS,
  message: string = TIMEOUT_ERROR_MESSAGE,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AppError(message, 'TIMEOUT')), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

/** Best-effort human-readable message from any thrown value / PostgREST error. */
export function errorMessage(error: unknown): string {
  if (error === null || error === undefined) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string') return msg;
  }
  return String(error);
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : '';
  }
  return '';
}

function statusOf(error: unknown): number | null {
  if (typeof error === 'object' && error !== null) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') return status;
    const statusCode = (error as { statusCode?: unknown }).statusCode;
    if (typeof statusCode === 'number') return statusCode;
  }
  return null;
}

const NETWORK_PATTERNS = [
  'failed to fetch',
  'fetch failed',
  'networkerror',
  'network request failed',
  'load failed',
  'err_internet_disconnected',
  'err_network',
  'econnrefused',
  'econnreset',
  'enotfound',
  'etimedout',
  'socket',
  'offline',
  "can't reach the server",
];

/** True for network failures and other clearly transient transport problems. */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof AppError) {
    return error.code === 'TIMEOUT' || error.code === 'OFFLINE';
  }
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (typeof TypeError !== 'undefined' && error instanceof TypeError) {
    const msg = error.message.toLowerCase();
    if (msg.includes('fetch') || msg.includes('network') || msg.includes('load')) return true;
  }
  const msg = errorMessage(error).toLowerCase();
  if (!msg) return false;
  return NETWORK_PATTERNS.some((p) => msg.includes(p));
}

function isAuthExpired(error: unknown): boolean {
  const msg = errorMessage(error).toLowerCase();
  const code = errorCode(error);
  return (
    code === 'PGRST301' ||
    code === 'PGRST303' ||
    code === '401' ||
    statusOf(error) === 401 ||
    msg.includes('jwt expired') ||
    msg.includes('invalid jwt') ||
    msg.includes('refresh token')
  );
}

/**
 * Retryable = network failure / timeout / HTTP 5xx / 408 / 429 / 401 after a
 * failed refresh. Everything else (validated business errors, HTTP 4xx,
 * Postgres `raise exception` P0001) is permanent.
 */
export function isRetryableError(error: unknown): boolean {
  if (isNetworkError(error) || isAuthExpired(error)) return true;
  const status = statusOf(error);
  if (status !== null && (status >= 500 || status === 408 || status === 429)) return true;
  const code = errorCode(error);
  // Postgres class 08 = connection exception, 53 = insufficient resources, 57 = operator intervention
  if (code.startsWith('08') || code.startsWith('53') || code.startsWith('57')) return true;
  const msg = errorMessage(error).toLowerCase();
  if (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway') ||
    msg.includes('gateway timeout') ||
    msg.includes('internal server error') ||
    msg.includes('too many requests')
  ) {
    return true;
  }
  return false;
}

interface FriendlyRule {
  test: RegExp;
  message: string | ((raw: string) => string);
}

const FRIENDLY_RULES: FriendlyRule[] = [
  { test: /invalid login credentials/i, message: 'Wrong email or password.' },
  {
    test: /email not confirmed/i,
    message: 'This email is not confirmed yet. Ask the owner to confirm it in Supabase.',
  },
  {
    test: /user already registered|already been registered|email exists/i,
    message: 'That email already has an account.',
  },
  {
    test: /password should be at least/i,
    message: 'Password must be at least 8 characters.',
  },
  {
    test: /payments \(|must equal the sale total/i,
    message:
      'Payments do not add up to the server price. The price may have changed — check this sale in Sync Issues.',
  },
  {
    test: /unknown product/i,
    message: 'One of the products in this sale no longer exists on the server.',
  },
  {
    test: /cannot demote or deactivate the last active owner/i,
    message: 'You cannot remove the last active owner. Make someone else an owner first.',
  },
  {
    test: /only managers or owners|only an owner can|only managers or owners can/i,
    message: 'Only a manager or owner can do that.',
  },
  {
    test: /only the cashier who opened the shift/i,
    message: 'Only the cashier who opened this shift (or a manager) can close it.',
  },
  {
    test: /not authoris|not authoriz|permission denied|row-level security/i,
    message: 'You do not have permission to do that.',
  },
  {
    test: /sale is already voided/i,
    message: 'This sale has already been voided.',
  },
  {
    test: /a reason is required/i,
    message: 'Please enter a reason (at least 3 characters).',
  },
  {
    test: /duplicate key.*products.*barcode|products_barcode_key/i,
    message: 'Another product already uses that barcode.',
  },
  {
    test: /duplicate key.*products.*sku|products_sku_key/i,
    message: 'Another product already uses that SKU.',
  },
  {
    test: /duplicate key.*categories|categories_name_key/i,
    message: 'A category with that name already exists.',
  },
  {
    test: /duplicate key/i,
    message: 'That record already exists.',
  },
  {
    test: /invalid quantity|invalid payment amount|amount must be positive/i,
    message: 'Please check the quantities and amounts — something is not valid.',
  },
  {
    test: /sale needs at least one item/i,
    message: 'Add at least one item to the sale.',
  },
  {
    test: /jwt expired|refresh token|invalid jwt|not authenticated/i,
    message: 'Your session has expired. Please log in again.',
  },
  {
    test: /jwt|pgrst301/i,
    message: 'Your session has expired. Please log in again.',
  },
];

/**
 * Map a raw error (Postgres / Supabase / network / AppError) to a short,
 * friendly message. Managers/owners additionally see the useful part of
 * unknown server errors; cashiers get a generic message.
 */
export function friendlyError(error: unknown, role?: UserRole | null): string {
  if (error instanceof AppError) return error.message;
  const raw = errorMessage(error).trim();

  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE;

  for (const rule of FRIENDLY_RULES) {
    if (rule.test.test(raw)) {
      return typeof rule.message === 'function' ? rule.message(raw) : rule.message;
    }
  }

  const isManager = role === 'owner' || role === 'manager';
  if (isManager && raw) return raw;
  return 'Something went wrong. Please try again.';
}

/** Short password validation used by auth screens & staff creation (>= 8 chars). */
export function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  return null;
}
