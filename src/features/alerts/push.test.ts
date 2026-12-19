import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  isIosSafari,
  isStandalone,
  iOSRequiresInstall,
  permissionLabel,
  subscribeToPush,
  savePushSubscription,
  updateNotifyLowStock,
  urlBase64ToUint8Array,
} from './pushHelpers';

const envMock = vi.hoisted(() => ({
  vapidPublicKey: 'dummy-public-key',
  hasVapidKey: true,
}));
vi.mock('@/lib/env', () => ({ env: envMock }));

const upsertMock = vi.fn().mockResolvedValue({ error: null });
const eqMock = vi.fn().mockResolvedValue({ error: null });
const updateMock = vi.fn().mockReturnValue({ eq: eqMock });
const fromMock = vi.hoisted(() =>
  vi.fn(() => ({ upsert: upsertMock, update: updateMock })),
);
vi.mock('@/lib/supabase', () => ({ supabase: { from: fromMock } }));

const pushManagerMock = vi.hoisted(() => ({
  getSubscription: vi.fn(),
  subscribe: vi.fn(),
}));
const serviceWorkerMock = vi.hoisted(() => ({
  ready: Promise.resolve({ pushManager: pushManagerMock }),
}));

const userAgentBackup = navigator.userAgent;
const standaloneBackup = (navigator as { standalone?: boolean }).standalone;
const matchMediaBackup = window.matchMedia;

function setUserAgent(ua: string | undefined): void {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    writable: true,
    value: ua ?? '',
  });
}

function setStandalone(value: boolean | undefined): void {
  Object.defineProperty(navigator, 'standalone', {
    configurable: true,
    writable: true,
    value,
  });
}

function setMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn(() => ({ matches })),
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  upsertMock.mockResolvedValue({ error: null });
  eqMock.mockResolvedValue({ error: null });
  updateMock.mockReturnValue({ eq: eqMock });
  upsertMock.mockClear();
  eqMock.mockClear();
  updateMock.mockClear();
  fromMock.mockClear();
  pushManagerMock.getSubscription.mockClear();
  pushManagerMock.subscribe.mockClear();
  setUserAgent(undefined);
  setStandalone(undefined);
  setMatchMedia(false);
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: serviceWorkerMock,
  });
});

afterEach(() => {
  setUserAgent(userAgentBackup);
  setStandalone(standaloneBackup);
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: matchMediaBackup,
  });
});

describe('permissionLabel', () => {
  it('labels granted', () => {
    expect(permissionLabel('granted')).toBe('Notifications are on');
  });
  it('labels denied', () => {
    expect(permissionLabel('denied')).toBe('Notifications are blocked');
  });
  it('labels default', () => {
    expect(permissionLabel('default')).toBe('Notifications not enabled yet');
  });
});

describe('urlBase64ToUint8Array', () => {
  it('decodes a URL-safe base64 key', () => {
    const bytes = urlBase64ToUint8Array('AQID');
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
  });
  it('adds missing padding and converts url-safe chars', () => {
    const bytes = urlBase64ToUint8Array('A-Q=');
    expect(Array.from(bytes)).toEqual([3, 228]);
    expect(bytes).toBeInstanceOf(Uint8Array);
  });
});

describe('isIosSafari', () => {
  it('detects iPhone', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    expect(isIosSafari()).toBe(true);
  });
  it('detects iPad', () => {
    setUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)');
    expect(isIosSafari()).toBe(true);
  });
  it('is false on Android', () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 13) Chrome/120.0');
    expect(isIosSafari()).toBe(false);
  });
});

describe('isStandalone', () => {
  it('is true when display-mode standalone matches', () => {
    setMatchMedia(true);
    expect(isStandalone()).toBe(true);
  });
  it('is true when navigator.standalone is true', () => {
    setMatchMedia(false);
    setStandalone(true);
    expect(isStandalone()).toBe(true);
  });
  it('is false otherwise', () => {
    setMatchMedia(false);
    setStandalone(false);
    expect(isStandalone()).toBe(false);
  });
});

describe('iOSRequiresInstall', () => {
  it('is true on iOS not installed', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    setMatchMedia(false);
    setStandalone(false);
    expect(iOSRequiresInstall()).toBe(true);
  });
  it('is false on iOS installed standalone', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    setMatchMedia(true);
    expect(iOSRequiresInstall()).toBe(false);
  });
  it('is false on Android', () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 13) Chrome/120.0');
    expect(iOSRequiresInstall()).toBe(false);
  });
});

describe('subscribeToPush', () => {
  it('subscribes with userVisibleOnly and the converted VAPID key', async () => {
    const expected = new Uint8Array([1, 2, 3]);
    vi.spyOn(pushManagerMock, 'subscribe');
    pushManagerMock.subscribe.mockImplementation((options) => {
      expect(options.userVisibleOnly).toBe(true);
      expect(Array.from(options.applicationServerKey as Uint8Array)).toEqual(
        Array.from(expected),
      );
      return Promise.resolve({} as PushSubscription);
    });
    await subscribeToPush('AQID');
    expect(pushManagerMock.subscribe).toHaveBeenCalledTimes(1);
  });
});

describe('savePushSubscription', () => {
  it('upserts push_subscriptions with the right columns and user agent', async () => {
    const sub = {
      endpoint: 'https://example.com/push/abc',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    } as unknown as PushSubscription;
    setUserAgent('Mozilla/5.0 TestAgent');
    await savePushSubscription(sub, 'user-1');
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(upsertMock).toHaveBeenCalledWith({
      user_id: 'user-1',
      endpoint: 'https://example.com/push/abc',
      p256dh: 'p256dh-key',
      auth_key: 'auth-key',
      user_agent: 'Mozilla/5.0 TestAgent',
    });
  });
});

describe('updateNotifyLowStock', () => {
  it('updates the profiles row with notify_low_stock', async () => {
    await updateNotifyLowStock('user-1', true);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith({ notify_low_stock: true });
    expect(eqMock).toHaveBeenCalledWith('id', 'user-1');
  });
  it('propagates errors', async () => {
    eqMock.mockRejectedValueOnce(new Error('down'));
    await expect(updateNotifyLowStock('user-1', false)).rejects.toThrow('down');
  });
});
