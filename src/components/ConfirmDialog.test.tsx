import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { ConfirmDialog } from './ConfirmDialog';
import '@testing-library/jest-dom';

function renderDialog(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <ConfirmDialog
      open={overrides.open ?? true}
      onClose={onClose}
      onConfirm={onConfirm}
      title="Delete item"
      description="This cannot be undone."
      {...overrides}
    />,
  );
  return { onConfirm, onClose };
}

describe('ConfirmDialog', () => {
  it('renders title and description', () => {
    renderDialog();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Delete item')).toBeInTheDocument();
    expect(screen.getByText('This cannot be undone.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });

  it('calls onConfirm when confirm clicked', async () => {
    const { onConfirm } = renderDialog();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when cancel clicked', () => {
    const { onClose } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps confirm disabled until typed text matches', () => {
    renderDialog({ requireTypedText: 'DELETE' });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'DEL' } });
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: 'DELETE' } });
    expect(confirm).not.toBeDisabled();
  });

  it('keeps confirm disabled until explicit checkbox ticked', () => {
    renderDialog({ requireExplicit: true });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(confirm).not.toBeDisabled();
  });

  it('does not call confirm when requirements are unmet', async () => {
    const { onConfirm } = renderDialog({ requireTypedText: 'DELETE' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    });
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
