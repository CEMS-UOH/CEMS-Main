'use client';

// "Message attendees": a notification to everyone holding a seat at one of the organizer's
// events (a hall change, what to bring, a reminder). POST /api/organizer/events/:id/message.
// A native <dialog>: focus stays inside, Esc and the backdrop close it.
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import Button from '@/components/Button';
import FormMessage from '@/components/FormMessage';
import { TextAreaField } from '@/components/FormField';
import { CloseIcon, SendIcon } from '@/components/Icons';
import type { OrganizerEvent } from '../../_dashboard/lib/types';
import { useDashboardError } from '../../_dashboard/lib/useDashboardError';
import { MESSAGE_MAX, messageAttendees } from '../_lib/organizer-api';

type Props = {
  event: Pick<OrganizerEvent, 'id' | 'title' | 'seatsTaken'> | null;
  onClose: () => void;
  /** After a send: how many people it reached. */
  onSent: (sent: number) => void;
};

export default function MessageDialog({ event, onClose, onSent }: Props) {
  const t = useTranslations('Organizer.message');
  const errorMessage = useDashboardError();
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (event && !dialog.open) {
      setText('');
      setError(null);
      dialog.showModal();
    }
    if (!event && dialog.open) dialog.close();
  }, [event]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!event) return;
    const message = text.trim();
    if (!message) {
      setError(t('empty'));
      return;
    }
    setSending(true);
    const result = await messageAttendees(event.id, message);
    setSending(false);
    if (!result.ok) {
      setError(errorMessage(result.code));
      return;
    }
    onSent(result.data.sent);
    ref.current?.close();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="message-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) e.currentTarget.close();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-border bg-surface p-0 text-text shadow-[var(--shadow-card-hover)] backdrop:bg-scrim/60 backdrop:backdrop-blur-[2px] open:animate-sheet-in open:backdrop:animate-fade-in"
    >
      {event ? (
        <form onSubmit={send} className="flex flex-col gap-4 p-5 text-start">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id="message-title" className="type-h3">
                {t('title')}
              </h2>
              <p className="text-sm text-text-muted [overflow-wrap:anywhere]">
                {t('to', { count: event.seatsTaken, title: event.title })}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<CloseIcon className="size-5" />}
              onClick={() => ref.current?.close()}
              aria-label={t('close')}
              disabled={sending}
            />
          </div>

          {error ? <FormMessage kind="error">{error}</FormMessage> : null}

          <TextAreaField
            id="organizer-message"
            label={t('label')}
            value={text}
            onChange={setText}
            maxLength={MESSAGE_MAX}
            rows={5}
            hint={t('hint', { used: text.length, max: MESSAGE_MAX })}
            disabled={sending}
            required
          />

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => ref.current?.close()} disabled={sending}>
              {t('cancel')}
            </Button>
            <Button type="submit" icon={<SendIcon />} loading={sending}>
              {sending ? t('sending') : t('send')}
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
