'use client';

// One event as the admin sees it: who organizes it, when/where, how many bookings, and the
// actions the API allows - approve/reject only while PENDING (FR-17), delete always (FR-22).
import { useFormatter, useTranslations } from 'next-intl';
import Card from '@/components/Card';
import Button from '@/components/Button';
import { AlertIcon, CheckIcon, PaperclipIcon, TicketIcon } from '@/components/Icons';
import { TEXT_LINK } from '@/components/styles';
import ConfirmAction from '../../_dashboard/ui/ConfirmAction';
import { Meta, MetaList } from '../../_dashboard/ui/Meta';
import { EventStatusBadge } from '../../_dashboard/ui/StatusBadges';
import { DATE_TIME_FORMAT } from '../../_dashboard/lib/campusTime';
import type { AdminEvent } from '../../_dashboard/lib/types';

export type EventAction = 'approve' | 'reject' | 'delete';

type Props = {
  event: AdminEvent;
  /** The action currently running for THIS event, if any. */
  busy: EventAction | null;
  onAction: (event: AdminEvent, action: EventAction) => void;
  /** The overview only moderates; deleting lives on the full events screen. */
  allowDelete?: boolean;
  /** Heading level of the event title, so it nests correctly under the page's own headings. */
  titleAs?: 'h2' | 'h3';
};

export default function AdminEventCard({
  event,
  busy,
  onAction,
  allowDelete = true,
  titleAs: Title = 'h2',
}: Props) {
  const t = useTranslations('Admin.events');
  const tCommon = useTranslations('Dashboard');
  const format = useFormatter();
  const isBusy = busy !== null;

  return (
    <Card className="flex min-w-0 flex-col gap-4 text-start">
      {/* The status chip drops below the title when there is no room for both. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <Title className="type-h3 min-w-0 flex-1 basis-44 text-text [overflow-wrap:anywhere]">
          {event.title}
        </Title>
        <EventStatusBadge status={event.status} />
      </div>

      {event.status === 'REJECTED' && event.rejectionReason ? (
        <div className="flex gap-2 rounded-md bg-danger-light px-3 py-2 text-sm">
          <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
          <span className="text-text [overflow-wrap:anywhere]">{event.rejectionReason}</span>
        </div>
      ) : null}

      <MetaList>
        <Meta label={tCommon('organizer')}>
          {event.organizer.fullName}
          {event.organizer.organization ? (
            <span className="block text-xs text-text-muted">{event.organizer.organization}</span>
          ) : null}
          <span dir="ltr" className="block w-fit text-xs text-text-muted">
            {event.organizer.email}
          </span>
          {/* A self-registered organizer leaves a phone number for exactly this moment. */}
          {event.organizer.phone ? (
            <a
              href={`tel:${event.organizer.phone}`}
              dir="ltr"
              className={`block w-fit text-xs tabular-nums ${TEXT_LINK}`}
            >
              {event.organizer.phone}
            </a>
          ) : null}
        </Meta>
        <Meta label={tCommon('category')}>{event.category.name}</Meta>
        <Meta label={tCommon('starts')}>
          {format.dateTime(new Date(event.startsAt), DATE_TIME_FORMAT)}
        </Meta>
        <Meta label={tCommon('ends')}>
          {format.dateTime(new Date(event.endsAt), DATE_TIME_FORMAT)}
        </Meta>
        <Meta label={tCommon('venue')}>{event.venue ? event.venue.name : tCommon('noVenue')}</Meta>
        <Meta label={t('bookingsLabel')}>
          <span className="tabular-nums">
            {t('bookings', { count: event.confirmedBookings, capacity: event.capacity })}
          </span>
          {event.files.length > 0 ? (
            <span className="mt-0.5 flex items-center gap-1 text-xs text-text-muted">
              <PaperclipIcon className="size-3.5" />
              {t('filesCount', { count: event.files.length })}
            </span>
          ) : null}
        </Meta>
      </MetaList>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {event.status === 'PENDING' ? (
          <>
            <Button
              size="sm"
              icon={<CheckIcon />}
              loading={busy === 'approve'}
              disabled={isBusy}
              onClick={() => onAction(event, 'approve')}
            >
              {busy === 'approve' ? t('approving') : t('approve')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busy === 'reject'}
              disabled={isBusy}
              onClick={() => onAction(event, 'reject')}
            >
              {busy === 'reject' ? t('rejecting') : t('reject')}
            </Button>
          </>
        ) : null}
        <Button variant="ghost" size="sm" href={`/admin/events/${event.id}/edit`}>
          {tCommon('edit')}
        </Button>
        <Button variant="ghost" size="sm" icon={<TicketIcon />} href={`/admin/events/${event.id}/bookings`}>
          {t('bookingsLink')}
        </Button>
        {allowDelete ? (
          <ConfirmAction
            label={tCommon('delete')}
            question={t('deleteConfirm')}
            confirmLabel={tCommon('confirmDelete')}
            busyLabel={tCommon('deleting')}
            busy={busy === 'delete'}
            disabled={isBusy}
            onConfirm={() => onAction(event, 'delete')}
          />
        ) : null}
      </div>
    </Card>
  );
}
