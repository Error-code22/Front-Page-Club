import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  IconButton,
  Badge,
  SkeletonRows,
  EmptyState,
  SearchBox,
  NumberPad,
  ConfirmDialog,
  Sheet,
  Modal,
  OfflineBadge,
  PageHeader,
  ToastProvider,
  useToast,
} from '@/components';

export function UiPage(): JSX.Element {
  const [value, setValue] = useState('');
  const [openSheet, setOpenSheet] = useState(false);
  const [openModal, setOpenModal] = useState(false);
  const [openConfirm, setOpenConfirm] = useState(false);
  const { show, error } = useToast();

  return (
    <ToastProvider>
      <div className="min-h-screen bg-bg text-fg p-4 sm:p-6 space-y-6">
        <PageHeader title="UI Kit" subtitle="Design system preview (dev only)" backTo="/" />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Buttons</h3>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary">Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="danger" onClick={() => error('Danger clicked')}>
                Danger
              </Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="success">Success</Button>
              <Button variant="primary" size="sm" loading>
                Sm loading
              </Button>
              <Button variant="primary" size="lg">
                Large
              </Button>
              <Button variant="primary" disabled>
                Disabled
              </Button>
            </div>
          </section>

          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Icon buttons</h3>
            <div className="flex gap-2">
              <IconButton label="Close" variant="ghost" size="sm" icon="✕" />
              <IconButton label="Add" variant="primary" size="md" icon="+" />
              <IconButton label="Delete" variant="danger" size="lg" disabled icon="🗑" />
            </div>
          </section>

          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Badges</h3>
            <div className="flex flex-wrap gap-2">
              <Badge color="gray">ok</Badge>
              <Badge color="green">In stock</Badge>
              <Badge color="amber">Low</Badge>
              <Badge color="red">Out</Badge>
              <Badge color="brand">Brand</Badge>
              <Badge color="blue" size="md">
                Info
              </Badge>
            </div>
          </section>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Search box</h3>
            <SearchBox value={value} onChange={setValue} placeholder="Search products…" autoFocus />
            <p className="text-xs text-muted">Value: {value}</p>
          </section>
          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Number pad</h3>
            <div className="flex flex-col items-center gap-4">
              <span className="text-4xl font-bold text-fg num">{value || '0'}</span>
              <NumberPad value={value} onChange={setValue} />
            </div>
          </section>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Button onClick={() => setOpenSheet(true)} fullWidth>
            Open Sheet
          </Button>
          <Button variant="ghost" onClick={() => setOpenModal(true)} fullWidth>
            Open Modal
          </Button>
          <Button variant="danger" onClick={() => setOpenConfirm(true)} fullWidth>
            Open Confirm
          </Button>

          <Sheet open={openSheet} onClose={() => setOpenSheet(false)} title="Bottom sheet">
            <p className="text-muted">Sheet content body.</p>
            <div className="mt-4 flex gap-2">
              <Button variant="secondary" onClick={() => setOpenSheet(false)}>
                Close
              </Button>
            </div>
          </Sheet>
          <Modal open={openModal} onClose={() => setOpenModal(false)} title="Centered modal">
            <p className="text-muted">Modal content body.</p>
          </Modal>
          <ConfirmDialog
            open={openConfirm}
            onClose={() => setOpenConfirm(false)}
            onConfirm={() => show('Confirmed!', 'success')}
            title="Delete item"
            description="This cannot be undone."
            requireTypedText="DELETE"
            destructive
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Skeletons</h3>
            <SkeletonRows count={3} />
          </section>
          <section className="bg-surface rounded-2xl p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-fg">Empty state</h3>
            <EmptyState
              icon="📭"
              title="No sales yet"
              description="Start selling from the POS screen."
            />
          </section>
        </div>

        <div className="space-y-2">
          <OfflineBadge className="w-fit" />
          <Link
            to="/"
            className="min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold"
          >
            Back to Sell
          </Link>
        </div>
      </div>
    </ToastProvider>
  );
}
