'use client';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { cn } from '../cn';
import { Button } from '../primitives/button';

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Native dialog: the browser supplies the focus trap, Escape, inert background and focus return. */
function Overlay({ open, onClose, title, description, children, footer, className }: OverlayProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- clicking the backdrop; Escape is native
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn('fixed max-h-[100dvh] bg-surface p-0 text-ink shadow-overlay', className)}
    >
      {open && (
        <div className="flex h-full max-h-[inherit] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 id={`${id}-title`} className="text-xl font-semibold">
                {title}
              </h2>
              {description && (
                <p id={`${id}-desc`} className="mt-1 text-ink-2">
                  {description}
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={onClose}
              icon={<X aria-hidden className="size-5" />}
            />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && (
            <footer className="flex flex-wrap justify-end gap-3 border-t border-line px-5 py-4">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}

export function Modal({
  size = 'md',
  className,
  ...props
}: OverlayProps & { size?: 'sm' | 'md' | 'lg' }) {
  const width = {
    sm: 'w-[min(28rem,calc(100vw-2rem))]',
    md: 'w-[min(38rem,calc(100vw-2rem))]',
    lg: 'w-[min(56rem,calc(100vw-2rem))]',
  }[size];
  return (
    <Overlay
      {...props}
      className={cn('m-auto max-h-[calc(100dvh-2rem)] rounded-card', width, className)}
    />
  );
}

/** A panel from the right edge. Full width on small screens. */
export function Sheet({ className, ...props }: OverlayProps) {
  return (
    <Overlay
      {...props}
      className={cn('my-0 mr-0 ml-auto h-dvh w-[min(34rem,100vw)] max-w-none', className)}
    />
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
  loading,
  danger = true,
  children,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  loading?: boolean;
  danger?: boolean;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Go back
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={loading ?? false}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p>{message}</p>
      {children}
    </Modal>
  );
}
