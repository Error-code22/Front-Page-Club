/**
 * Settings page — role-adaptive sections.
 * - Club (owner, online): club name, receipt footer, default low-stock
 *   threshold, require-open-shift, auto-lock minutes → `settings` table +
 *   Dexie write.
 * - Device (all roles, offline OK): device id, paper width, sound, theme,
 *   sync now, export unsynced sales, link to /sync, PWA install info.
 * - About (all roles): app version, build time, environment check.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Cloud,
  Download,
  Info,
  Link as LinkIcon,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Wifi,
} from 'lucide-react';
import { Badge, Button, Modal, PageHeader, useToast } from '@/components';
import { useAuth } from '@/auth';
import { setDevicePreference } from '@/lib/preferences';
import type { DevicePreferences } from '@/types/domain';
import { env } from '@/lib/env';
import { friendlyError, withTimeout } from '@/lib/errors';
import { sanitizeDeviceId, isValidDeviceId } from '@/lib/ids';
import { supabase } from '@/lib/supabase';
import { SETTING_KEYS, writeSettingLocal } from '@/db/settings';
import type { SettingKey } from '@/db/settings';
import { useSettings, useDevicePreferences } from '@/db/hooks';
import { syncNow, exportUnsyncedSales } from '@/sync';
import type { JsonValue } from '@/types/db';
import { validateSettings, settingsToForm, type SettingsFormValues } from './settingsValidation';

const SETTINGS_TIMEOUT_MS = 15_000;

function offlineMessage(): string {
  return "You're offline — settings changes need an internet connection.";
}

export function SettingsPage(): JSX.Element {
  const { isOwner, role } = useAuth();
  const { show } = useToast();
  const settings = useSettings();
  const { receiptPaperWidth, soundEnabled, theme } = useDevicePreferences();
  const [activeSection, setActiveSection] = useState<'club' | 'device' | 'about'>('club');
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [clubError, setClubError] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmDeviceIdOpen, setConfirmDeviceIdOpen] = useState(false);
  const [pendingDeviceId, setPendingDeviceId] = useState('');

  const canEditClub = isOwner;

  const handleSaveClub = async (values: SettingsFormValues) => {
    if (!navigator.onLine) {
      setClubError(offlineMessage());
      return;
    }
    setClubError(null);
    const rowsToWrite: Array<{ key: string; value: JsonValue }> = [];
    if (values.clubName !== undefined)
      rowsToWrite.push({ key: SETTING_KEYS.clubName, value: values.clubName });
    if (values.receiptFooter !== undefined)
      rowsToWrite.push({ key: SETTING_KEYS.receiptFooter, value: values.receiptFooter });
    if (values.defaultLowStockThreshold !== undefined) {
      rowsToWrite.push({
        key: SETTING_KEYS.defaultLowStockThreshold,
        value: values.defaultLowStockThreshold,
      });
    }
    if (values.requireOpenShift !== undefined) {
      rowsToWrite.push({ key: SETTING_KEYS.requireOpenShift, value: values.requireOpenShift });
    }
    if (values.autoLockMinutes !== undefined) {
      rowsToWrite.push({ key: SETTING_KEYS.autoLockMinutes, value: values.autoLockMinutes });
    }

    setSaving((prev) => ({ ...prev, club: true }));
    try {
      const payload = Object.fromEntries(rowsToWrite.map((r) => [r.key, r.value]));
      const { error: err } = await withTimeout(
        supabase.from('settings').upsert(payload),
        SETTINGS_TIMEOUT_MS,
      );
      if (err) {
        setClubError(friendlyError(err, role));
        setSaving((prev) => {
          const next = { ...prev };
          delete next.club;
          return next;
        });
        return;
      }
      for (const row of rowsToWrite) {
        await writeSettingLocal(row.key as SettingKey, row.value);
      }
      show('Settings saved.', 'success');
    } catch (thrown) {
      setClubError(friendlyError(thrown, role));
    } finally {
      setSaving((prev) => {
        const next = { ...prev };
        delete next.club;
        return next;
      });
    }
  };

  const handleDevicePreference = async (
    key: 'receiptPaperWidth' | 'soundEnabled' | 'theme',
    value: unknown,
  ) => {
    try {
      await setDevicePreference(key, value as DevicePreferences[typeof key]);
      show('Device setting saved.', 'success');
    } catch (thrown) {
      setDeviceError(friendlyError(thrown, role));
    }
  };

  const handleSyncNow = async () => {
    if (!navigator.onLine) {
      show("You're offline — sync needs an internet connection.", 'warning');
      return;
    }
    setSyncing(true);
    try {
      const result = await syncNow();
      if (result.ok) {
        show('Sync complete.', 'success');
      } else {
        show(result.error ?? 'Sync finished with errors.', 'warning');
      }
    } catch (thrown) {
      show(friendlyError(thrown, role), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleExportUnsynced = async () => {
    setExporting(true);
    try {
      const count = await exportUnsyncedSales();
      show(
        count === 0
          ? 'Nothing unsynced to export.'
          : `Exported ${count} unsynced sale${count === 1 ? '' : 's'}.`,
        'success',
      );
    } catch (thrown) {
      show(friendlyError(thrown, role), 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleDeviceIdChange = (next: string) => {
    const cleaned = sanitizeDeviceId(next);
    if (!isValidDeviceId(cleaned)) {
      setDeviceError('Use letters, numbers and hyphens (e.g. TAB-7K2F).');
      return;
    }
    setPendingDeviceId(cleaned);
    setConfirmDeviceIdOpen(true);
  };

  const confirmDeviceId = async () => {
    if (!pendingDeviceId) return;
    setConfirmDeviceIdOpen(false);
    try {
      // device_id is a Dexie meta key, not a Supabase settings row.
      const { META, setMeta } = await import('@/db/meta');
      await setMeta(META.deviceId, pendingDeviceId);
      show('Device ID updated.', 'success');
      setPendingDeviceId('');
    } catch (thrown) {
      setDeviceError(friendlyError(thrown, role));
    }
  };

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Settings" subtitle="Club, device and about" />
      {!canEditClub && (
        <div className="mt-4 rounded-xl border border-amber/20 bg-amber/10 p-3 text-amber text-sm">
          <p className="font-semibold">Club settings are owner-only.</p>
          <p className="mt-1 text-xs">You can still view device and about settings.</p>
        </div>
      )}

      <div className="mt-6 flex gap-2 flex-wrap">
        <SectionButton
          key="club"
          active={activeSection === 'club'}
          label="Club"
          hint="Owner settings"
          onClick={() => setActiveSection('club')}
          disabled={!canEditClub}
          icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
        />
        <SectionButton
          key="device"
          active={activeSection === 'device'}
          label="Device"
          hint="This device"
          onClick={() => setActiveSection('device')}
          icon={<Smartphone className="h-4 w-4" aria-hidden="true" />}
        />
        <SectionButton
          key="about"
          active={activeSection === 'about'}
          label="About"
          hint="App & environment"
          onClick={() => setActiveSection('about')}
          icon={<Info className="h-4 w-4" aria-hidden="true" />}
        />
      </div>

      {activeSection === 'club' && (
        <ClubSection
          key="club-section"
          disabled={!canEditClub}
          settings={settings}
          saving={saving.club}
          error={clubError}
          onSave={handleSaveClub}
          onErrorChange={setClubError}
        />
      )}
      {activeSection === 'device' && (
        <DeviceSection
          key="device-section"
          paperWidth={receiptPaperWidth}
          soundEnabled={soundEnabled}
          theme={theme}
          saving={saving}
          error={deviceError}
          syncing={syncing}
          exporting={exporting}
          onPreferenceChange={handleDevicePreference}
          onSyncNow={handleSyncNow}
          onExportUnsynced={handleExportUnsynced}
          onDeviceIdChange={handleDeviceIdChange}
        />
      )}
      {activeSection === 'about' && <AboutSection key="about-section" />}

      <Modal
        open={confirmDeviceIdOpen}
        onClose={() => setConfirmDeviceIdOpen(false)}
        title="Change device ID"
        size="sm"
      >
        <p className="text-sm text-muted mb-4">
          Renaming the device ID changes local receipt references (e.g. TAB-7K2F-000123). Existing
          unsynced sales keep their old reference.
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setConfirmDeviceIdOpen(false)}>
            Cancel
          </Button>
          <Button onClick={confirmDeviceId} disabled={!pendingDeviceId}>
            Rename
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function SectionButton({
  active,
  label,
  hint,
  onClick,
  disabled,
  icon,
}: {
  active: boolean;
  label: string;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
  icon: JSX.Element;
}): JSX.Element {
  return (
    <Button
      variant={active ? 'primary' : 'ghost'}
      size="sm"
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-start gap-1 px-3 py-2 text-left"
    >
      <div className="flex items-center gap-2">
        {icon}
        <span className={`font-semibold ${active ? 'text-brand' : 'text-fg'}`}>{label}</span>
      </div>
      <span className="text-[11px] text-muted">{hint}</span>
    </Button>
  );
}

/** ---------- Club section (owner) ---------- */

interface ClubSectionProps {
  disabled: boolean;
  settings: ReturnType<typeof useSettings>;
  saving: boolean;
  error: string | null;
  onSave: (values: SettingsFormValues) => void;
  onErrorChange: (msg: string | null) => void;
}

function ClubSection({
  disabled,
  settings,
  saving,
  error,
  onSave,
  onErrorChange,
}: ClubSectionProps): JSX.Element {
  const { show } = useToast();
  const [dirty, setDirty] = useState(false);

  const [formValues, setFormValues] = useState<SettingsFormValues>(settingsToForm(settings));

  useEffect(() => {
    setFormValues(settingsToForm(settings));
    setDirty(false);
  }, [settings]);

  const handleChange = (field: keyof SettingsFormValues, value: unknown) => {
    setFormValues((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
    onErrorChange(null);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateSettings(formValues);
    if (!validation.ok) {
      onErrorChange(validation.error);
      show(validation.error, 'error');
      return;
    }
    onSave(formValues);
    setDirty(false);
  };

  if (disabled) {
    return (
      <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldAlert className="h-5 w-5 text-amber" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-fg">Club settings (owner only)</h3>
        </div>
        <p className="text-sm text-muted">
          You're not the owner, so club settings are read-only. Ask the owner to update the club
          name, receipt footer, low-stock threshold, require-open-shift or auto-lock minutes.
        </p>
      </section>
    );
  }

  return (
    <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex items-center gap-2 mb-4">
        <ShieldAlert className="h-5 w-5 text-brand" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-fg">Club settings</h3>
      </div>
      <p className="text-sm text-muted mb-5">
        These apply to the whole club and are saved online. Changes take effect on all devices.
      </p>
      <form onSubmit={handleSubmit} noValidate className="space-y-4 sm:space-y-5">
        <div className="space-y-2">
          <label htmlFor="club-club-name" className="text-sm font-medium text-fg">
            Club name
          </label>
          <input
            id="club-club-name"
            value={formValues.clubName}
            onChange={(e) => handleChange('clubName', e.target.value)}
            disabled={saving}
            className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-60"
            placeholder="Front Page Club"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="club-receipt-footer" className="text-sm font-medium text-fg">
            Receipt footer
          </label>
          <input
            id="club-receipt-footer"
            value={formValues.receiptFooter}
            onChange={(e) => handleChange('receiptFooter', e.target.value)}
            disabled={saving}
            className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-60"
            placeholder="Thank you, come again!"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="club-low-stock" className="text-sm font-medium text-fg">
            Default low-stock threshold
          </label>
          <input
            id="club-low-stock"
            type="number"
            inputMode="numeric"
            value={String(formValues.defaultLowStockThreshold ?? '')}
            onChange={(e) =>
              handleChange(
                'defaultLowStockThreshold',
                e.target.value === '' ? undefined : Number(e.target.value),
              )
            }
            disabled={saving}
            className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg focus:border-brand focus:outline-none disabled:opacity-60"
            placeholder="5"
          />
          <p className="text-[11px] text-muted">
            Products at or below this level show as "low stock".
          </p>
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={formValues.requireOpenShift === true}
              onChange={(e) => handleChange('requireOpenShift', e.target.checked)}
              disabled={saving}
              className="rounded border-border bg-surface-2 text-brand focus:ring-brand"
            />
            <span className="text-sm text-fg">Require open shift before selling</span>
          </label>
          <p className="text-[11px] text-muted">
            When on, the till won't open a sale until a shift is opened.
          </p>
        </div>
        <div className="space-y-2">
          <label htmlFor="club-auto-lock" className="text-sm font-medium text-fg">
            Auto-lock minutes
          </label>
          <input
            id="club-auto-lock"
            type="number"
            inputMode="numeric"
            value={String(formValues.autoLockMinutes ?? '')}
            onChange={(e) =>
              handleChange(
                'autoLockMinutes',
                e.target.value === '' ? undefined : Number(e.target.value),
              )
            }
            disabled={saving}
            className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg focus:border-brand focus:outline-none disabled:opacity-60"
            placeholder="0"
          />
          <p className="text-[11px] text-muted">
            0 = off. After N idle minutes the till re-prompts for the password.
          </p>
        </div>
        {error && (
          <div className="rounded-lg border border-danger/20 bg-danger/10 p-3 text-danger text-sm">
            {error}
          </div>
        )}
        <div className="pt-3 flex gap-2">
          <Button
            type="submit"
            disabled={saving || !dirty}
            loading={saving}
            leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
          >
            Save club settings
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setFormValues(settingsToForm(settings));
              setDirty(false);
              onErrorChange(null);
            }}
            disabled={saving || !dirty}
          >
            Discard
          </Button>
        </div>
      </form>
    </section>
  );
}

/** ---------- Device section (all roles) ---------- */

interface DeviceSectionProps {
  paperWidth: string;
  soundEnabled: boolean;
  theme: 'dark' | 'light';
  saving: Record<string, boolean>;
  error: string | null;
  syncing: boolean;
  exporting: boolean;
  onPreferenceChange: (key: 'receiptPaperWidth' | 'soundEnabled' | 'theme', value: unknown) => void;
  onSyncNow: () => void;
  onExportUnsynced: () => void;
  onDeviceIdChange: (next: string) => void;
}

function DeviceSection({
  paperWidth,
  soundEnabled,
  theme,
  saving,
  error,
  syncing,
  exporting,
  onPreferenceChange,
  onSyncNow,
  onExportUnsynced,
  onDeviceIdChange,
}: DeviceSectionProps): JSX.Element {
  const [deviceId, setDeviceId] = useState('');

  return (
    <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex items-center gap-2 mb-4">
        <Smartphone className="h-5 w-5 text-brand" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-fg">Device settings</h3>
      </div>
      <p className="text-sm text-muted mb-5">
        Settings stored on this device only. Other staff devices keep their own.
      </p>

      <div className="space-y-5">
        <div className="space-y-2">
          <label htmlFor="device-id" className="text-sm font-medium text-fg">
            Device ID
          </label>
          <div className="flex gap-2">
            <input
              id="device-id"
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="TAB-7K2F"
              className="flex-1 min-h-tap rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none"
            />
            <Button
              onClick={() => onDeviceIdChange(deviceId)}
              disabled={!deviceId || saving.deviceId}
              size="sm"
              loading={saving.deviceId}
            >
              Rename
            </Button>
          </div>
          <p className="text-[11px] text-muted">
            Appears on offline receipts (e.g. TAB-7K2F-000123).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <PrefRow
            label="Receipt paper width"
            value={paperWidth === '80' ? '80 mm' : '58 mm'}
            options={[
              { value: '58', label: '58 mm' },
              { value: '80', label: '80 mm' },
            ]}
            selected={paperWidth}
            onChange={(v: string | boolean) => onPreferenceChange('receiptPaperWidth', v)}
            saving={saving.receiptPaperWidth}
          />
          <PrefRow
            label="Sound"
            value={soundEnabled ? 'On' : 'Off'}
            options={[
              { value: true, label: 'On' },
              { value: false, label: 'Off' },
            ]}
            selected={soundEnabled}
            onChange={(v: string | boolean) => onPreferenceChange('soundEnabled', v)}
            saving={saving.soundEnabled}
          />
          <PrefRow
            label="Theme"
            value={theme === 'light' ? 'Light' : 'Dark'}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
            selected={theme}
            onChange={(v: string | boolean) => onPreferenceChange('theme', v)}
            saving={saving.theme}
          />
        </div>

        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4" aria-hidden="true" />
              <span className="text-sm font-semibold text-fg">Sync</span>
            </div>
            <Badge color="gray" size="sm">
              {navigator.onLine ? 'Online' : 'Offline'}
            </Badge>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button
              onClick={onSyncNow}
              disabled={syncing || !navigator.onLine}
              loading={syncing}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              fullWidth
            >
              {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
            <Button
              onClick={onExportUnsynced}
              disabled={exporting}
              loading={exporting}
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export unsynced sales
            </Button>
            <Link
              to="/sync"
              className="min-h-tap inline-flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-3"
            >
              <Wifi className="h-4 w-4" aria-hidden="true" /> Sync issues
            </Link>
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Pushes queued sales/shifts/customers to the server when you're online.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-danger/20 bg-danger/10 p-3 text-danger text-sm">
            {error}
          </div>
        )}
      </div>
    </section>
  );
}

function PrefRow({
  label,
  value,
  options,
  selected,
  onChange,
  saving,
}: {
  label: string;
  value: string;
  options: Array<{ value: string | boolean; label: string }>;
  selected: string | boolean;
  onChange: (v: string | boolean) => void;
  saving: boolean;
}): JSX.Element {
  return (
    <div className="space-y-2">
      <span className="block text-xs text-muted">{label}</span>
      <div className="flex gap-1">
        {options.map((opt) => (
          <Button
            key={String(opt.value)}
            variant={selected === opt.value ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => onChange(opt.value)}
            disabled={saving}
          >
            {opt.label}
          </Button>
        ))}
      </div>
      <span className="text-[11px] text-muted">{value}</span>
    </div>
  );
}

/** ---------- About section (all roles) ---------- */

function AboutSection(): JSX.Element {
  return (
    <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex items-center gap-2 mb-4">
        <Info className="h-5 w-5 text-brand" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-fg">About</h3>
      </div>
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-border bg-surface-2 p-4">
            <span className="text-[11px] text-muted block">App</span>
            <div className="text-lg font-bold text-fg">{env.appName}</div>
            <p className="mt-1 text-xs text-muted">
              Front Page Club — offline-first point of sale.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-4">
            <span className="text-[11px] text-muted block">Version</span>
            <div className="text-lg font-bold text-fg">{env.appVersion}</div>
            <p className="mt-1 text-xs text-muted">
              {env.buildTime ? `Built ${env.buildTime}` : 'Build time not available'}
            </p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <span className="text-[11px] text-muted block">Environment</span>
          <div className="text-sm text-fg mb-2">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${env.isSupabaseConfigured ? 'bg-success' : 'bg-danger'}`}
              />
              Supabase configured
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${env.hasVapidKey ? 'bg-success' : 'bg-danger'}`}
              />
              VAPID key (push notifications)
            </div>
          </div>
          {!env.isSupabaseConfigured && (
            <p className="text-xs text-danger">
              Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to connect to your club database.
            </p>
          )}
          {!env.hasVapidKey && (
            <p className="text-xs text-muted">
              Set VITE_VAPID_PUBLIC_KEY to enable push notifications for low-stock alerts.
            </p>
          )}
        </div>
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <span className="text-[11px] text-muted block">How it works</span>
          <p className="text-sm text-muted">
            Front Page Club is offline-first: sales, shifts, customers and tab payments are saved on
            this device and sync to the server when you're back online. Your till never stops
            because the internet is down.
          </p>
        </div>
        <div className="pt-3">
          <Link
            to="/audit"
            className="min-h-tap inline-flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-3"
          >
            <LinkIcon className="h-4 w-4" aria-hidden="true" /> View audit log
          </Link>
        </div>
      </div>
    </section>
  );
}
