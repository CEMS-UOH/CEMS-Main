'use client';

// Organizer dashboard. Top: the numbers that matter (GET /api/organizer/stats) and the next
// event with its door-day actions. Below: the organizer's events, filtered by status with the
// count on each tab (GET /api/organizer/events - list + per-status totals in one request).
// Also: delete (DELETE /api/organizer/events/:id) and "message attendees" (MessageDialog).
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import FormMessage from '@/components/FormMessage';
import Button from '@/components/Button';
import { CalendarIcon, PinIcon, PlusIcon, ScanIcon, SendIcon, UsersIcon } from '@/components/Icons';
import { FOCUS_RING } from '@/components/styles';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import Pagination from '../../_dashboard/ui/Pagination';
import StatTile, { StatGrid } from '../../_dashboard/ui/StatTile';
import { EmptyState, ErrorState, LoadingState } from '../../_dashboard/ui/States';
import { DATE_TIME_FORMAT } from '../../_dashboard/lib/campusTime';
import { EVENT_STATUSES, type EventStatus, type OrganizerEvent, type OrganizerStats } from '../../_dashboard/lib/types';
import { useApiQuery } from '../../_dashboard/lib/useApiQuery';
import { useDashboardError } from '../../_dashboard/lib/useDashboardError';
import { deleteEvent, getOrganizerStats, listMyEvents } from '../_lib/organizer-api';
import { isRequestLimited } from '../_lib/requestLimit';
import EventCard from '../_ui/EventCard';
import MessageDialog from '../_ui/MessageDialog';

const PAGE_SIZE = 10;
type Totals = { all: number; pending: number; approved: number; rejected: number; cancelled: number };
const TOTAL_KEY: Record<EventStatus, keyof Totals> = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
};

export default function OrganizerDashboardPage() {
  const t = useTranslations('Organizer');
  const errorMessage = useDashboardError();

  const [status, setStatus] = useState<EventStatus | ''>('');
  const [page, setPage] = useState(1);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [messaging, setMessaging] = useState<OrganizerEvent | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const stats = useApiQuery('organizer-stats', getOrganizerStats);
  const list = useApiQuery(`organizer-events:${status}:${page}`, () => listMyEvents({ status, page, limit: PAGE_SIZE }));
  const totals = list.data?.totals;
  // A new organizer may have one request waiting until an admin approves their first event
  // (enforced by the API). While that applies, "New event" is replaced by an explanation.
  const limited = totals ? isRequestLimited(totals) : false;
  const newEventButton = (
    <Button href="/organizer/events/new" icon={<PlusIcon />}>
      {t('newEvent')}
    </Button>
  );

  async function onDelete(event: OrganizerEvent) {
    setNotice(null);
    setDeletingId(event.id);
    const result = await deleteEvent(event.id);
    setDeletingId(null);
    if (!result.ok) {
      setNotice({ kind: 'error', text: errorMessage(result.code) });
      return;
    }
    setNotice({ kind: 'success', text: t('deleted') });
    stats.reload();
    if (list.data && list.data.events.length === 1 && page > 1) setPage(page - 1);
    else list.reload();
  }

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={limited ? undefined : newEventButton} />

      {limited ? (
        <Card className="flex flex-col gap-1 text-start">
          <h2 className="type-h3 text-text">{t('limit.title')}</h2>
          <p className="text-sm text-text-muted">{t('limit.body')}</p>
        </Card>
      ) : null}

      <StatsPanel stats={stats.data ?? null} loading={stats.loading} onMessage={setMessaging} />

      <section aria-labelledby="my-events" className="flex flex-col gap-4">
        <h2 id="my-events" className="type-h2 text-start text-text">
          {t('listLabel')}
        </h2>

        <StatusTabs
          value={status}
          totals={totals}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />

        {notice ? <FormMessage kind={notice.kind}>{notice.text}</FormMessage> : null}

        {list.loading ? (
          <LoadingState />
        ) : list.errorCode || !list.data ? (
          <ErrorState code={list.errorCode ?? 'UNKNOWN'} onRetry={list.reload} />
        ) : list.data.events.length === 0 ? (
          status ? (
            <EmptyState title={t('emptyFiltered')} />
          ) : (
            <EmptyState title={t('emptyTitle')} body={t('emptyBody')} action={limited ? undefined : newEventButton} />
          )
        ) : (
          <>
            <ul aria-busy={list.refreshing} className={`grid gap-4 lg:grid-cols-2 ${list.refreshing ? 'opacity-60' : ''}`}>
              {list.data.events.map((event) => (
                <li key={event.id} className="min-w-0">
                  <EventCard event={event} deleting={deletingId === event.id} onDelete={onDelete} onMessage={setMessaging} />
                </li>
              ))}
            </ul>
            <Pagination pagination={list.data.pagination} onPageChange={setPage} disabled={list.refreshing} />
          </>
        )}
      </section>

      <MessageDialog
        event={messaging}
        onClose={() => setMessaging(null)}
        onSent={(sent) => setNotice({ kind: 'success', text: t('message.sent', { count: sent }) })}
      />
    </>
  );
}

/** The four numbers, then the next event. */
function StatsPanel({
  stats,
  loading,
  onMessage,
}: {
  stats: OrganizerStats | null;
  loading: boolean;
  onMessage: (event: OrganizerEvent) => void;
}) {
  const t = useTranslations('Organizer.stats');
  const format = useFormatter();
  if (loading) return <LoadingState />;
  if (!stats) return null; // the list below shows any error and its retry

  return (
    <section aria-label={t('label')} className="flex flex-col gap-4">
      <StatGrid>
        <StatTile label={t('upcoming')} value={format.number(stats.events.upcoming)} highlight />
        <StatTile label={t('seats')} value={format.number(stats.bookings.confirmed)} />
        <StatTile
          label={t('attendance')}
          value={stats.attendanceRate === null ? '—' : format.number(stats.attendanceRate, { style: 'percent' })}
        />
        <StatTile
          label={t('rating', { count: stats.rating.count })}
          value={stats.rating.average === null ? '—' : format.number(stats.rating.average, { minimumFractionDigits: 1 })}
        />
      </StatGrid>
      {stats.nextEvent ? <NextEvent event={stats.nextEvent} onMessage={onMessage} /> : null}
    </section>
  );
}

function NextEvent({ event, onMessage }: { event: OrganizerEvent; onMessage: (event: OrganizerEvent) => void }) {
  const t = useTranslations('Organizer');
  const format = useFormatter();
  const filled = event.capacity > 0 ? Math.min(100, (event.seatsTaken / event.capacity) * 100) : 0;
  return (
    <Card className="flex flex-col gap-4 border-primary/25 bg-primary-light text-start sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-xs font-bold text-primary">
          {t('stats.next')} · {format.relativeTime(new Date(event.startsAt), new Date())}
        </span>
        <h3 dir="auto" className="type-h3 text-start text-primary-dark [overflow-wrap:anywhere]">
          {event.title}
        </h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-primary-dark/80">
          <span className="flex items-center gap-1.5">
            <CalendarIcon className="size-4" />
            {format.dateTime(new Date(event.startsAt), DATE_TIME_FORMAT)}
          </span>
          {event.venue ? (
            <span className="flex items-center gap-1.5">
              <PinIcon className="size-4" />
              {event.venue.name}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <div aria-hidden className="h-2 w-40 overflow-hidden rounded-lg bg-surface">
            <div className="h-2 rounded-lg bg-primary" style={{ width: `${filled}%` }} />
          </div>
          <span className="text-sm text-primary-dark tabular-nums">
            {t('seats', { taken: event.seatsTaken, capacity: event.capacity })}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={<ScanIcon />} href={`/organizer/events/${event.id}/check-in`}>
          {t('attendeesPage.scan')}
        </Button>
        <Button size="sm" variant="secondary" icon={<UsersIcon />} href={`/organizer/events/${event.id}/attendees`}>
          {t('attendees')}
        </Button>
        {event.canMessage ? (
          <Button size="sm" variant="secondary" icon={<SendIcon />} onClick={() => onMessage(event)}>
            {t('messageAttendees')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

/** All / pending / approved / rejected / cancelled, each with its count. */
function StatusTabs({
  value,
  totals,
  onChange,
}: {
  value: EventStatus | '';
  totals: Totals | undefined;
  onChange: (status: EventStatus | '') => void;
}) {
  const t = useTranslations('Dashboard');
  const tStatus = useTranslations('Dashboard.eventStatus');
  const tabs: { key: EventStatus | ''; label: string; count?: number }[] = [
    { key: '', label: t('all'), count: totals?.all },
    ...EVENT_STATUSES.map((s) => ({ key: s, label: tStatus(s), count: totals?.[TOTAL_KEY[s]] })),
  ];
  return (
    <div
      role="group"
      aria-label={t('filterStatus')}
      className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-card)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((tab) => {
        const on = tab.key === value;
        return (
          <button
            key={tab.key || 'all'}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(tab.key)}
            className={`flex min-h-10 flex-1 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 ${FOCUS_RING} ${
              on ? 'bg-primary text-on-fill' : 'text-text-muted hover:bg-primary-light hover:text-primary-dark'
            }`}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className={`rounded-full px-2 text-xs tabular-nums ${on ? 'bg-on-fill/20' : 'bg-background'}`}>
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
