'use client';

// A booking, waitlist place or cancellation that Sanad (the assistant) prepared. Nothing has
// happened until the person presses the button here, which calls the same attendee endpoint
// as the event page - so every rule (seats, start time, check-in) is enforced by the API.
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { bookEvent, cancelBooking, joinWaitlist } from '@/app/[locale]/(attendee)/_lib/attendee-api';
import type { ChatAction } from '@/lib/chatbot';
import { useApiError } from '@/lib/useApiError';
import Button from './Button';
import { CalendarIcon, CheckIcon, PinIcon } from './Icons';

// Error codes of the three endpoints. Their texts live under "Errors" in messages/*.json.
const ACTION_CODES = [
  'ALREADY_BOOKED',
  'EVENT_FULL',
  'BOOKING_CLOSED',
  'EVENT_NOT_FOUND',
  'BOOKING_NOT_FOUND',
  'ALREADY_CANCELLED',
  'CANCELLATION_CLOSED',
  'ALREADY_CHECKED_IN',
  'EVENT_NOT_FULL',
  'ALREADY_WAITLISTED',
];

const run = (action: ChatAction) => {
  if (action.type === 'BOOK') return bookEvent(action.eventId);
  if (action.type === 'WAITLIST') return joinWaitlist(action.eventId);
  return cancelBooking(action.bookingId ?? '');
};

export default function ChatActionCard({
  action,
  onResult,
}: {
  action: ChatAction;
  /** Remember the outcome, so the card still shows it after a reload. */
  onResult: (result: NonNullable<ChatAction['result']>) => void;
}) {
  const t = useTranslations('Assistant.action');
  const tErrors = useTranslations('Errors');
  const sharedError = useApiError();
  const format = useFormatter();
  const [busy, setBusy] = useState(false);

  const kind = action.type.toLowerCase() as 'book' | 'waitlist' | 'cancel';
  const result = action.result;
  const when = format.dateTime(new Date(action.startsAt), {
    timeZone: 'Asia/Riyadh',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  });

  async function confirm() {
    setBusy(true);
    const res = await run(action);
    setBusy(false);
    onResult(res.ok ? { ok: true } : { ok: false, code: res.code });
  }

  return (
    <div className="flex w-full max-w-[85%] flex-col gap-2.5 self-start rounded-lg border border-border bg-surface p-3 text-start shadow-[var(--shadow-card)]">
      <span className="text-xs font-medium text-text-muted">{t(`${kind}.label`)}</span>
      <p dir="auto" className="text-sm font-bold text-text [overflow-wrap:anywhere]">
        {action.title}
      </p>
      <ul className="flex flex-col gap-1 text-xs text-text-muted">
        <li className="flex items-center gap-1.5">
          <CalendarIcon className="size-3.5" />
          <span>{when}</span>
        </li>
        {action.venue ? (
          <li className="flex items-center gap-1.5">
            <PinIcon className="size-3.5" />
            <span dir="auto">{action.venue}</span>
          </li>
        ) : null}
      </ul>

      {result?.ok ? (
        <div role="status" className="flex flex-col gap-2">
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <CheckIcon className="size-4" />
            {t(`${kind}.done`)}
          </p>
          {action.type !== 'CANCEL' ? (
            <Button
              href={action.type === 'BOOK' ? '/bookings' : `/events/${action.eventId}`}
              variant="secondary"
              size="sm"
            >
              {t(`${kind}.open`)}
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {result && !result.ok ? (
            <p role="alert" className="text-sm text-danger">
              {ACTION_CODES.includes(result.code) ? tErrors(result.code) : sharedError(result.code)}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={action.type === 'CANCEL' ? 'danger' : 'primary'}
            loading={busy}
            onClick={confirm}
          >
            {result ? t('retry') : t(`${kind}.confirm`)}
          </Button>
        </>
      )}
    </div>
  );
}
