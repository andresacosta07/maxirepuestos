import type { ReactNode } from 'react';
import { Dialog } from './Dialog';

interface Props {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  /** Text of the button that backs out (default "No, volver"). */
  cancelLabel?: string;
  /** Colour of the confirm button: green for receiving, red (default) for cancelling. */
  tone?: 'ok' | 'danger';
  pending?: boolean;
  disabled?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

/** Asks "are you sure?" before an action that changes the stock or closes an order. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = 'No, volver',
  tone = 'danger',
  pending,
  disabled,
  error,
  onConfirm,
  onClose,
}: Props) {
  const footer = (
    <>
      <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>
        {cancelLabel}
      </button>
      <button type="button" className={tone === 'ok' ? 'btn btn-ok' : 'btn btn-primary'} onClick={onConfirm} disabled={pending || disabled} data-autofocus>
        {pending ? 'Guardando…' : confirmLabel}
      </button>
    </>
  );
  return (
    <Dialog title={title} onClose={onClose} footer={footer}>
      <div className="space-y-4 text-sm">
        {children}
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
