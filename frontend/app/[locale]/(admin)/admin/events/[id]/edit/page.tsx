'use client';

// The admin edits any event - any status, any organizer - with the same form the organizer
// uses (title, dates, hall, seats, category or "Other", picture, files). Calls
// GET /api/admin/events/:id, GET categories, GET venues, PATCH /api/admin/events/:id, and the
// admin file endpoints. Approve / reject / delete stay on the events list.
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import FormMessage from '@/components/FormMessage';
import { Link } from '@/i18n/navigation';
import type { ApiResult } from '@/lib/api';
import { BackIcon } from '@/components/Icons';
import { TEXT_LINK } from '@/components/styles';
import PageHeader from '@/components/PageHeader';
import { ErrorState, LoadingState } from '../../../../../_dashboard/ui/States';
import { EventStatusBadge } from '../../../../../_dashboard/ui/StatusBadges';
import type { AdminCategory, AdminEvent } from '../../../../../_dashboard/lib/types';
import { useApiQuery } from '../../../../../_dashboard/lib/useApiQuery';
import EventForm from '../../../../../(organizer)/_ui/EventForm';
import { adminFilesApi, getEvent, listCategories, listVenues, updateEvent, type AdminVenue } from '../../../../_lib/admin-api';

type EditData = { event: AdminEvent; categories: AdminCategory[]; venues: AdminVenue[] };

async function load(id: string): Promise<ApiResult<EditData>> {
  const [event, categories, venues] = await Promise.all([getEvent(id), listCategories(), listVenues()]);
  if (!event.ok) return event;
  if (!categories.ok) return categories;
  if (!venues.ok) return venues;
  return { ok: true, status: 200, data: { event: event.data.event, categories: categories.data.categories, venues: venues.data.venues } };
}

export default function AdminEditEventPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('Admin.editEvent');
  const [saved, setSaved] = useState(false);
  const query = useApiQuery(`admin-edit:${id}`, () => load(id));

  return (
    <>
      <PageHeader
        title={t('title')}
        subtitle={query.data?.event.title}
        eyebrow={
          <Link href="/admin/events" className={`flex w-fit items-center gap-1.5 ${TEXT_LINK}`}>
            <BackIcon />
            {t('back')}
          </Link>
        }
        actions={query.data ? <EventStatusBadge status={query.data.event.status} /> : undefined}
      />
      {query.loading ? (
        <LoadingState />
      ) : query.errorCode || !query.data ? (
        <ErrorState code={query.errorCode ?? 'UNKNOWN'} onRetry={query.reload} />
      ) : (
        <>
          <p className="text-start text-sm text-text-muted">
            {t('owner', { name: query.data.event.organizer.fullName })}
          </p>
          {saved ? <FormMessage kind="success">{t('saved')}</FormMessage> : null}
          <EventForm
            initial={query.data.event}
            categories={query.data.categories}
            venues={query.data.venues}
            filesApi={adminFilesApi}
            submitLabel={t('submit')}
            cancelHref="/admin/events"
            allowPastStart
            onSubmit={(input) => {
              setSaved(false);
              return updateEvent(id, input);
            }}
            onSuccess={() => setSaved(true)}
          />
        </>
      )}
    </>
  );
}
