'use client';

// One of the organizer's own events: status, when/where, how full it is, why it was rejected
// (if it was), and only the actions the API says are allowed right now (canEdit, canDelete,
// canResubmit, canMessage come from the backend).
import { useFormatter, useTranslations } from 'next-intl';
import Card from '@/components/Card';
import Badge from '@/components/Badge';
import Button from '@/components/Button';
import { AlertIcon, PaperclipIcon, ScanIcon, SendIcon, StarIcon, UsersIcon } from '@/components/Icons';
import ConfirmAction from '../../_dashboard/ui/ConfirmAction';
import { Meta, MetaList } from '../../_dashboard/ui/Meta';
import { EventStatusBadge } from '../../_dashboard/ui/StatusBadges';
import { DATE_TIME_FORMAT } from '../../_dashboard/lib/campusTime';
import type { OrganizerEvent } from '../../_dashboard/lib/types';

type Props = {
  event: OrganizerEvent;
  deleting: boolean;
  onDelete: (event: OrganizerEvent) => void;
  onMessage: (event: OrganizerEvent) => void;
};

export default function EventCard({ event, deleting, onDelete, onMessage }: Props) {
  const t = useTranslations('Organizer');
  const tCommon = useTranslations('Dashboard');
  const format = useFormatter();
  const now = new Date();

  const filled = event.capacity > 0 ? Math.min(100, (event.seatsTaken / event.capacity) * 100) : 0;
  const live = event.status === 'APPROVED' && new Date(event.endsAt) > now;

  return (
    <Card className="flex h-full min-w-0 flex-col gap-4 text-start">
      {/* The status chip drops below the title when there is no room for both. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <h2 className="type-h3 min-w-0 flex-1 basis-44 text-text [overflow-wrap:anywhere]">{event.title}</h2>
        <EventStatusBadge status={event.status} />
      </div>

      {event.status === 'REJECTED' ? (
        <div className="flex gap-2.5 rounded-md border border-danger/25 bg-danger-light px-3 py-2.5">
          <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
          <div className="flex min-w-0 flex-col gap-0.5 text-sm">
            <span className="font-bold text-danger">{t('rejectedTitle')}</span>
            <span className="text-text [overflow-wrap:anywhere]">{event.rejectionReason ?? t('noReason')}</span>
          </div>
        </div>
      ) : null}

      <MetaList>
        <Meta label={tCommon('starts')}>{format.dateTime(new Date(event.startsAt), DATE_TIME_FORMAT)}</Meta>
        <Meta label={tCommon('ends')}>{format.dateTime(new Date(event.endsAt), DATE_TIME_FORMAT)}</Meta>
        <Meta label={tCommon('venue')}>{event.venue ? event.venue.name : tCommon('noVenue')}</Meta>
        <Meta label={tCommon('category')}>{event.category.name}</Meta>
      </MetaList>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-text tabular-nums">
            {t('seats', { taken: event.seatsTaken, capacity: event.capacity })}
          </span>
          <span className="flex items-center gap-2">
            {event.files.length > 0 ? (
              <span className="flex items-center gap-1 text-xs text-text-muted">
                <PaperclipIcon className="size-3.5" />
                {t('filesCount', { count: event.files.length })}
              </span>
            ) : null}
            {event.isFull ? <Badge tone="neutral">{t('full')}</Badge> : null}
          </span>
        </div>
        <div aria-hidden="true" className="h-2 overflow-hidden rounded-lg bg-background">
          <div className="h-2 rounded-lg bg-primary transition-[width] duration-300" style={{ width: `${filled}%` }} />
        </div>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {event.canResubmit ? (
          <Button size="sm" href={`/organizer/events/${event.id}/edit`}>
            {t('fixAndResubmit')}
          </Button>
        ) : null}
        <Button variant="secondary" size="sm" icon={<UsersIcon />} href={`/organizer/events/${event.id}/attendees`}>
          {t('attendees')}
        </Button>
        {/* Check-in is open while the event is approved and has not ended (same rule as the API). */}
        {live ? (
          <Button variant="secondary" size="sm" icon={<ScanIcon />} href={`/organizer/events/${event.id}/check-in`}>
            {t('attendeesPage.scan')}
          </Button>
        ) : null}
        {event.canMessage ? (
          <Button type="button" variant="secondary" size="sm" icon={<SendIcon />} onClick={() => onMessage(event)}>
            {t('messageAttendees')}
          </Button>
        ) : null}
        {/* Ratings open once the event has started (attendees rate it after it ends). */}
        {event.status === 'APPROVED' && new Date(event.startsAt) <= now ? (
          <Button
            variant="secondary"
            size="sm"
            icon={<StarIcon filled={false} className="size-4" />}
            href={`/organizer/events/${event.id}/feedback`}
          >
            {t('ratings')}
          </Button>
        ) : null}
        {event.canEdit && !event.canResubmit ? (
          <Button variant="ghost" size="sm" href={`/organizer/events/${event.id}/edit`}>
            {tCommon('edit')}
          </Button>
        ) : null}
        {event.canDelete ? (
          <ConfirmAction
            label={tCommon('delete')}
            question={t('deleteConfirm')}
            confirmLabel={tCommon('confirmDelete')}
            busyLabel={tCommon('deleting')}
            busy={deleting}
            onConfirm={() => onDelete(event)}
          />
        ) : null}
      </div>
    </Card>
  );
}
