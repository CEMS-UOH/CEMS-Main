'use client';

// Every booking of one event, for the admin: who, when, checked in or not - and cancelling a
// booking on someone's behalf (the attendee is notified, the seat goes to the waitlist).
// Calls GET /api/admin/events/:id/bookings and POST /api/admin/bookings/:id/cancel.
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import Badge from '@/components/Badge';
import Card from '@/components/Card';
import FormMessage from '@/components/FormMessage';
import { SelectField } from '@/components/FormField';
import { BackIcon, CheckIcon } from '@/components/Icons';
import { Link } from '@/i18n/navigation';
import { TEXT_LINK } from '@/components/styles';
import PageHeader from '@/components/PageHeader';
import ConfirmAction from '../../../../../_dashboard/ui/ConfirmAction';
import Pagination from '../../../../../_dashboard/ui/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../../../../../_dashboard/ui/States';
import { BookingStatusBadge } from '../../../../../_dashboard/ui/StatusBadges';
import { DATE_TIME_FORMAT } from '../../../../../_dashboard/lib/campusTime';
import { useApiQuery } from '../../../../../_dashboard/lib/useApiQuery';
import { useDashboardError } from '../../../../../_dashboard/lib/useDashboardError';
import { cancelBooking, listEventBookings } from '../../../../_lib/admin-api';

const PAGE_SIZE = 25;
const ROW = 'grid gap-x-4 gap-y-1 px-5 py-3.5 sm:px-6 md:grid-cols-[2fr_3fr_1fr_2fr_auto] md:items-center';

export default function AdminEventBookingsPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('Admin.bookings');
  const tCommon = useTranslations('Dashboard');
  const tStatus = useTranslations('Dashboard.bookingStatus');
  const format = useFormatter();
  const errorMessage = useDashboardError();

  const [status, setStatus] = useState<'CONFIRMED' | 'CANCELLED' | ''>('');
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const query = useApiQuery(`admin-bookings:${id}:${status}:${page}`, () =>
    listEventBookings(id, { status, page, limit: PAGE_SIZE })
  );

  async function onCancel(bookingId: string, name: string) {
    setNotice(null);
    setCancelling(bookingId);
    const result = await cancelBooking(bookingId);
    setCancelling(null);
    setNotice(result.ok ? { kind: 'success', text: t('cancelled', { name }) } : { kind: 'error', text: errorMessage(result.code) });
    query.reload();
  }

  const data = query.data;
  return (
    <>
      <PageHeader
        title={t('title')}
        subtitle={data?.event.title}
        eyebrow={
          <Link href="/admin/events" className={`flex w-fit items-center gap-1.5 ${TEXT_LINK}`}>
            <BackIcon />
            {t('back')}
          </Link>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="w-full max-w-xs">
          <SelectField
            id="booking-status"
            label={tCommon('filterStatus')}
            value={status}
            onChange={(v) => {
              setStatus(v as typeof status);
              setPage(1);
            }}
            options={[
              { value: '', label: tCommon('all') },
              { value: 'CONFIRMED', label: tStatus('CONFIRMED') },
              { value: 'CANCELLED', label: tStatus('CANCELLED') },
            ]}
          />
        </div>
        {data ? (
          <p className="text-sm font-medium text-text tabular-nums">
            {t('summary', { confirmed: data.summary.confirmed, capacity: data.event.capacity, checkedIn: data.summary.checkedIn })}
          </p>
        ) : null}
      </div>

      {notice ? <FormMessage kind={notice.kind}>{notice.text}</FormMessage> : null}

      {query.loading ? (
        <LoadingState />
      ) : query.errorCode || !data ? (
        <ErrorState code={query.errorCode ?? 'UNKNOWN'} onRetry={query.reload} />
      ) : data.bookings.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <>
          <Card padded={false} aria-busy={query.refreshing} className="overflow-hidden text-start">
            <div aria-hidden className={`${ROW} hidden border-b border-border bg-background text-xs font-medium text-text-muted md:grid`}>
              <span>{t('colName')}</span>
              <span>{t('colEmail')}</span>
              <span>{t('colStatus')}</span>
              <span>{t('colBooked')}</span>
              <span />
            </div>
            <ul className={`divide-y divide-border ${query.refreshing ? 'opacity-60' : ''}`}>
              {data.bookings.map((b) => (
                <li key={b.id} className={ROW}>
                  <span className="text-sm font-medium text-text [overflow-wrap:anywhere]">{b.user.fullName}</span>
                  <span dir="ltr" className="w-fit max-w-full text-sm text-text-muted [overflow-wrap:anywhere]">
                    {b.user.email}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    <BookingStatusBadge status={b.status} />
                    {b.checkedInAt ? (
                      <Badge tone="success" icon={<CheckIcon className="size-3.5" />}>
                        {t('checkedIn')}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="text-sm text-text-muted">{format.dateTime(new Date(b.createdAt), DATE_TIME_FORMAT)}</span>
                  <span>
                    {b.status === 'CONFIRMED' && !b.checkedInAt ? (
                      <ConfirmAction
                        label={t('cancel')}
                        question={t('cancelConfirm', { name: b.user.fullName })}
                        confirmLabel={t('cancelYes')}
                        busyLabel={t('cancelling')}
                        busy={cancelling === b.id}
                        disabled={cancelling !== null}
                        onConfirm={() => onCancel(b.id, b.user.fullName)}
                      />
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Pagination pagination={data.pagination} onPageChange={setPage} disabled={query.refreshing} />
        </>
      )}
    </>
  );
}
