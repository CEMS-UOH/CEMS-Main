'use client';

// Rejecting an event request asks for the reason - the organizer reads it on their event and
// can fix the request and send it again. The reason is optional but encouraged.
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import Button from '@/components/Button';
import { TextAreaField } from '@/components/FormField';
import { CloseIcon } from '@/components/Icons';
import { REJECT_REASON_MAX } from '../_lib/admin-api';

type Props = {
  /** The event being rejected; null = closed. */
  event: { id: string; title: string } | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
};

export default function RejectDialog({ event, busy, onCancel, onConfirm }: Props) {
  const t = useTranslations('Admin.reject');
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (event && !dialog.open) {
      setReason('');
      dialog.showModal();
    }
    if (!event && dialog.open) dialog.close();
  }, [event]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="reject-title"
      onClose={onCancel}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) e.currentTarget.close();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-border bg-surface p-0 text-text shadow-[var(--shadow-card-hover)] backdrop:bg-scrim/60 backdrop:backdrop-blur-[2px] open:animate-sheet-in open:backdrop:animate-fade-in"
    >
      {event ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onConfirm(reason);
          }}
          className="flex flex-col gap-4 p-5 text-start"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id="reject-title" className="type-h3">
                {t('title')}
              </h2>
              <p dir="auto" className="text-start text-sm text-text-muted [overflow-wrap:anywhere]">
                {event.title}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<CloseIcon className="size-5" />}
              onClick={() => ref.current?.close()}
              aria-label={t('close')}
              disabled={busy}
            />
          </div>
          <TextAreaField
            id="reject-reason"
            label={t('reason')}
            value={reason}
            onChange={setReason}
            maxLength={REJECT_REASON_MAX}
            rows={4}
            hint={t('hint')}
            disabled={busy}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => ref.current?.close()} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="danger" loading={busy}>
              {busy ? t('rejecting') : t('confirm')}
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
