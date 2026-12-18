import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button, Modal, useToast } from '@/components';
import { useAuth } from '@/auth';
import { exportUnsyncedSales, useSyncStatus } from '@/sync';

export interface LogoutButtonProps {
  variant?: 'ghost' | 'secondary' | 'danger';
  fullWidth?: boolean;
  className?: string;
}

/**
 * Logout button with a guard: if this device holds sales that have not synced
 * yet, show a dialog that requires explicit acknowledgement and offers an
 * export-first action.
 */
export function LogoutButton({
  variant = 'ghost',
  fullWidth = false,
  className,
}: LogoutButtonProps): JSX.Element {
  const { signOut } = useAuth();
  const { unsyncedSalesCount } = useSyncStatus();
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const doLogout = async (): Promise<void> => {
    setBusy(true);
    try {
      await signOut();
      setOpen(false);
    } finally {
      setBusy(false);
      setAck(false);
    }
  };

  const handleClick = (): void => {
    if (unsyncedSalesCount > 0) {
      setAck(false);
      setOpen(true);
    } else {
      void doLogout();
    }
  };

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    try {
      const count = await exportUnsyncedSales();
      show(
        count > 0 ? `Exported ${count} unsynced sale(s) as JSON.` : 'No unsynced sales to export.',
        'success',
      );
    } catch {
      show('Could not export unsynced sales.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Button
        variant={variant}
        fullWidth={fullWidth}
        className={className}
        onClick={handleClick}
        loading={busy && !open}
        leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
      >
        Log out
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Unsynced sales on this device"
        footer={
          <div className="flex flex-col gap-2">
            <Button variant="secondary" fullWidth onClick={handleExport} loading={exporting}>
              Export unsynced sales first
            </Button>
            <Button
              variant="danger"
              fullWidth
              onClick={() => void doLogout()}
              disabled={!ack || busy}
              loading={busy}
            >
              Log out anyway
            </Button>
            <Button variant="ghost" fullWidth onClick={() => setOpen(false)} disabled={busy}>
              Stay signed in
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted">
          {unsyncedSalesCount} sale{unsyncedSalesCount === 1 ? '' : 's'} made on this device{' '}
          {unsyncedSalesCount === 1 ? "hasn't" : "haven't"} reached the server yet. They stay queued
          on this device until they sync — logging out now may leave them unsynced.
        </p>
        <label className="mt-4 flex items-start gap-2 text-sm text-fg">
          <input
            type="checkbox"
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
            className="mt-1 h-4 w-4 accent-brand"
          />
          <span>I understand these sales may not sync if I log out now.</span>
        </label>
      </Modal>
    </>
  );
}
