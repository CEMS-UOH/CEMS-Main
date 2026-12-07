'use client';

// The admin dashboard's first screen: everything at a glance, and a way into everything.
//   1. What needs you now (requests waiting, "Other" names to review, disabled accounts).
//   2. The numbers (upcoming events, attendees, bookings this week, turn-up rate).
//   3. Requests waiting for a decision (approve / reject with a reason) and the next events.
//   4. What just happened (latest bookings, newest accounts).
//   5. Every part of the site the admin manages, one click away.
// Calls GET /api/admin/overview (one request for the numbers and lists) and
// GET /api/admin/events?status=PENDING (the requests, with the full card and its actions).
import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import Card from '@/components/Card';
import FormMessage from '@/components/FormMessage';
import {
  AlertIcon,
  CalendarIcon,
  ChartIcon,
  CheckIcon,
  ForwardIcon,
  MegaphoneIcon,
  PinIcon,
  SettingsIcon,
  SparkIcon,
  TagIcon,
  TicketIcon,
  UsersIcon,
} from '@/components/Icons';
import { Link } from '@/i18n/navigation';
import { FOCUS_RING, TEXT_LINK } from '@/components/styles';
import PageHeader from '@/components/PageHeader';
import StatTile, { StatGrid } from '../../_dashboard/ui/StatTile';
import { EmptyState, ErrorState, LoadingState } from '../../_dashboard/ui/States';
import { DATE_TIME_FORMAT } from '../../_dashboard/lib/campusTime';
import { useApiQuery } from '../../_dashboard/lib/useApiQuery';
import { getOverview, listEvents, type AdminOverview } from '../_lib/admin-api';
import { useEventModeration } from '../_lib/useEventModeration';
import AdminEventCard from '../_ui/AdminEventCard';
import RejectDialog from '../_ui/RejectDialog';

const PENDING_PREVIEW = 4;

export default function AdminOverviewPage() {
  const t = useTranslations('Admin.overview');
  const overview = useApiQuery('admin-overview', getOverview);
  const pending = useApiQuery('admin-pending', () => listEvents({ status: 'PENDING', limit: PENDING_PREVIEW }));
  const moderation = useEventModeration(() => {
    pending.reload();
    overview.reload();
  });

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      {overview.loading ? (
        <LoadingState />
      ) : overview.errorCode || !overview.data ? (
        <ErrorState code={overview.errorCode ?? 'UNKNOWN'} onRetry={overview.reload} />
      ) : (
        <>
          <Attention data={overview.data} />
          <Numbers data={overview.data} />

          <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
            <section aria-labelledby="pending-heading" className="flex min-w-0 flex-col gap-4">
              <SectionHeading id="pending-heading" title={t('pendingTitle')} href="/admin/events" link={t('viewAllEvents')} />
              {moderation.notice ? <FormMessage kind={moderation.notice.kind}>{moderation.notice.text}</FormMessage> : null}
              {pending.loading ? (
                <LoadingState />
              ) : pending.errorCode || !pending.data ? (
                <ErrorState code={pending.errorCode ?? 'UNKNOWN'} onRetry={pending.reload} />
              ) : pending.data.events.length === 0 ? (
                <EmptyState title={t('pendingEmpty')} />
              ) : (
                <ul aria-busy={pending.refreshing} className={`flex flex-col gap-4 ${pending.refreshing ? 'opacity-60' : ''}`}>
                  {pending.data.events.map((event) => (
                    <li key={event.id} className="min-w-0">
                      <AdminEventCard
                        event={event}
                        busy={moderation.busyFor(event.id)}
                        onAction={moderation.run}
                        allowDelete={false}
                        titleAs="h3"
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <NextEvents events={overview.data.nextEvents} />
          </div>

          <Activity data={overview.data} />
          <ManageGrid />
        </>
      )}

      <RejectDialog {...moderation.rejectDialog} />
    </>
  );
}

function SectionHeading({ id, title, href, link }: { id: string; title: string; href?: string; link?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={id} className="type-h2 text-start text-text">
        {title}
      </h2>
      {href && link ? (
        <Link href={href} className={`text-sm ${TEXT_LINK}`}>
          {link}
        </Link>
      ) : null}
    </div>
  );
}

/** The few things that are waiting on the admin, each a link straight to where to act. */
function Attention({ data }: { data: AdminOverview }) {
  const t = useTranslations('Admin.overview.attention');
  const items = [
    { count: data.events.pending, label: t('pending', { count: data.events.pending }), href: '/admin/events', icon: <CalendarIcon className="size-5" /> },
    {
      count: data.customCategories.length,
      label: t('custom', { count: data.customCategories.length }),
      href: '/admin/categories',
      icon: <SparkIcon className="size-5" />,
    },
    { count: data.users.inactive, label: t('inactive', { count: data.users.inactive }), href: '/admin/users', icon: <UsersIcon className="size-5" /> },
  ].filter((item) => item.count > 0);

  if (items.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-success/25 bg-success-light px-4 py-3 text-start">
        <CheckIcon className="size-5 shrink-0 text-success" />
        <p className="text-sm font-medium text-text">{t('allClear')}</p>
      </div>
    );
  }
  return (
    <section aria-label={t('label')} className="grid gap-3 md:grid-cols-3">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`group flex items-center gap-3 rounded-lg border border-accent/40 bg-accent-light px-4 py-3 text-start transition-[border-color,box-shadow] duration-150 hover:border-accent hover:shadow-[var(--shadow-card)] ${FOCUS_RING}`}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-accent-dark">{item.icon}</span>
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <AlertIcon className="size-4 shrink-0 text-accent-dark" />
            <span className="text-sm font-medium text-text">{item.label}</span>
          </span>
          <ForwardIcon className="size-4 shrink-0 text-accent-dark transition-transform duration-150 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
        </Link>
      ))}
    </section>
  );
}

function Numbers({ data }: { data: AdminOverview }) {
  const t = useTranslations('Admin.overview.numbers');
  const format = useFormatter();
  const rate = data.bookings.confirmed > 0 ? data.bookings.checkIns / data.bookings.confirmed : null;
  return (
    <section aria-label={t('label')} className="flex flex-col gap-3">
      <StatGrid>
        <StatTile label={t('upcoming')} value={format.number(data.events.upcoming)} highlight />
        <StatTile label={t('attendees')} value={format.number(data.users.attendees)} />
        <StatTile label={t('bookingsWeek')} value={format.number(data.bookings.thisWeek)} />
        <StatTile label={t('checkInRate')} value={rate === null ? '—' : format.number(rate, { style: 'percent' })} />
      </StatGrid>
      <p className="text-start text-sm text-text-muted">
        {t('line', {
          events: data.events.all,
          approved: data.events.approved,
          organizers: data.users.organizers,
          bookings: data.bookings.confirmed,
        })}
      </p>
    </section>
  );
}

function NextEvents({ events }: { events: AdminOverview['nextEvents'] }) {
  const t = useTranslations('Admin.overview');
  const format = useFormatter();
  return (
    <section aria-labelledby="next-heading" className="flex min-w-0 flex-col gap-4">
      <SectionHeading id="next-heading" title={t('nextTitle')} />
      {events.length === 0 ? (
        <EmptyState title={t('nextEmpty')} />
      ) : (
        <Card padded={false} className="overflow-hidden text-start">
          <ul className="divide-y divide-border">
            {events.map((event) => {
              const filled = event.capacity > 0 ? Math.min(100, (event.seatsTaken / event.capacity) * 100) : 0;
              return (
                <li key={event.id} className="flex flex-col gap-2 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <span dir="auto" className="min-w-0 text-start text-sm font-bold text-text [overflow-wrap:anywhere]">
                      {event.title}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <Link href={`/admin/events/${event.id}/edit`} className={`rounded-sm px-1.5 text-xs ${TEXT_LINK}`}>
                        {t('edit')}
                      </Link>
                      <Link href={`/admin/events/${event.id}/bookings`} className={`rounded-sm px-1.5 text-xs ${TEXT_LINK}`}>
                        {t('bookings')}
                      </Link>
                    </span>
                  </div>
                  <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-muted">
                    <span className="flex items-center gap-1">
                      <CalendarIcon className="size-3.5" />
                      {format.dateTime(new Date(event.startsAt), DATE_TIME_FORMAT)}
                    </span>
                    {event.venue ? (
                      <span className="flex items-center gap-1">
                        <PinIcon className="size-3.5" />
                        {event.venue.name}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-background">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${filled}%` }} />
                    </span>
                    <span className="text-xs text-text-muted tabular-nums">
                      {t('seats', { taken: event.seatsTaken, capacity: event.capacity })}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </section>
  );
}

function Activity({ data }: { data: AdminOverview }) {
  const t = useTranslations('Admin.overview.activity');
  const tRoles = useTranslations('Roles');
  const format = useFormatter();
  const now = new Date();
  return (
    <section aria-label={t('label')} className="grid gap-6 lg:grid-cols-2">
      <ActivityList title={t('bookings')} empty={t('noBookings')}>
        {data.recentBookings.map((b) => (
          <li key={b.id} className="flex items-center gap-3 px-4 py-3">
            <span
              className={`grid size-8 shrink-0 place-items-center rounded-full ${
                b.status === 'CONFIRMED' ? 'bg-primary-light text-primary' : 'bg-background text-text-muted'
              }`}
            >
              <TicketIcon className="size-4" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm text-text [overflow-wrap:anywhere]">
                {t(b.status === 'CONFIRMED' ? 'booked' : 'cancelled', { name: b.user.fullName })}
              </span>
              <span dir="auto" className="truncate text-start text-xs text-text-muted">
                {b.event.title}
              </span>
            </span>
            <time className="shrink-0 text-xs text-text-muted">{format.relativeTime(new Date(b.createdAt), now)}</time>
          </li>
        ))}
      </ActivityList>
      <ActivityList title={t('users')} empty={t('noUsers')}>
        {data.recentUsers.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-4 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-light text-sm font-bold text-primary-dark">
              {u.fullName.trim().charAt(0)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm text-text [overflow-wrap:anywhere]">{u.fullName}</span>
              <span className="text-xs text-text-muted">{tRoles(u.role)}</span>
            </span>
            <time className="shrink-0 text-xs text-text-muted">{format.relativeTime(new Date(u.createdAt), now)}</time>
          </li>
        ))}
      </ActivityList>
    </section>
  );
}

function ActivityList({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="type-h3 text-start text-text">{title}</h2>
      <Card padded={false} className="overflow-hidden text-start">
        {children.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">{empty}</p> : <ul className="divide-y divide-border">{children}</ul>}
      </Card>
    </div>
  );
}

/** Every part of the site the admin manages, with what it is for. */
function ManageGrid() {
  const t = useTranslations('Admin.overview.manage');
  const areas = [
    { href: '/admin/events', icon: <CalendarIcon className="size-5" />, key: 'events' },
    { href: '/admin/users', icon: <UsersIcon className="size-5" />, key: 'users' },
    { href: '/admin/venues', icon: <PinIcon className="size-5" />, key: 'venues' },
    { href: '/admin/categories', icon: <TagIcon className="size-5" />, key: 'categories' },
    { href: '/admin/broadcast', icon: <MegaphoneIcon className="size-5" />, key: 'broadcast' },
    { href: '/admin/analytics', icon: <ChartIcon className="size-5" />, key: 'analytics' },
    { href: '/admin/settings', icon: <SettingsIcon className="size-5" />, key: 'settings' },
  ] as const;
  return (
    <section aria-labelledby="manage-heading" className="flex flex-col gap-4">
      <h2 id="manage-heading" className="type-h2 text-start text-text">
        {t('title')}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {areas.map((area) => (
          <li key={area.href} className="flex">
            <Link
              href={area.href}
              className={`group flex w-full items-start gap-3 rounded-lg border border-border bg-surface p-4 text-start shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-150 hover:border-primary/40 hover:shadow-[var(--shadow-card-hover)] ${FOCUS_RING}`}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-light text-primary transition-colors duration-150 group-hover:bg-primary group-hover:text-on-fill">
                {area.icon}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-bold text-text">{t(`${area.key}.title`)}</span>
                <span className="text-xs text-text-muted">{t(`${area.key}.body`)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
