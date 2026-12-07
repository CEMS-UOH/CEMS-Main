'use client';

// FR-11: edit the organizer's own event (PENDING/APPROVED, or REJECTED to fix it - only before
// it starts; the API reports that as `canEdit`). A rejected request shows the admin's reason,
// and saving sends it back for approval (POST .../resubmit). Calls GET /api/organizer/events/:id, GET categories,
// GET venues, PATCH /api/organizer/events/:id.
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import Card from '@/components/Card';
import FormMessage from '@/components/FormMessage';
import { Link } from '@/i18n/navigation';
import type { ApiResult } from '@/lib/api';
import { AlertIcon, BackIcon } from '@/components/Icons';
import { TEXT_LINK } from '@/components/styles';
import PageHeader from '@/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../../../../_dashboard/ui/States';
import type { Category, OrganizerEvent, Venue } from '../../../../../_dashboard/lib/types';
import { useApiQuery } from '../../../../../_dashboard/lib/useApiQuery';
import {
  getMyEvent,
  listCategories,
  listVenues,
  organizerFilesApi,
  resubmitEvent,
  updateEvent,
} from '../../../../_lib/organizer-api';
import EventForm from '../../../../_ui/EventForm';

type EditData = { event: OrganizerEvent; categories: Category[]; venues: Venue[] };

/** The event and both lookup lists in parallel - none depends on another. */
async function loadEditData(id: string): Promise<ApiResult<EditData>> {
  const [event, categories, venues] = await Promise.all([
    getMyEvent(id),
    listCategories(),
    listVenues(),
  ]);
  if (!event.ok) return event;
  if (!categories.ok) return categories;
  if (!venues.ok) return venues;
  return {
    ok: true,
    status: 200,
    data: {
      event: event.data.event,
      categories: categories.data.categories,
      venues: venues.data.venues,
    },
  };
}

export default function EditEventPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('Organizer.form');
  const tNav = useTranslations('Organizer');

  const [saved, setSaved] = useState<'saved' | 'resubmitted' | null>(null);
  const query = useApiQuery(`organizer-edit:${id}`, () => loadEditData(id));

  const backLink = (
    <Link href="/organizer" className={`flex w-fit items-center gap-1.5 ${TEXT_LINK}`}>
      <BackIcon />
      {tNav('backToEvents')}
    </Link>
  );

  return (
    <>
      <PageHeader
        title={t('editTitle')}
        subtitle={query.data ? query.data.event.title : undefined}
        eyebrow={backLink}
      />

      {query.loading ? (
        <LoadingState />
      ) : query.errorCode || !query.data ? (
        <ErrorState code={query.errorCode ?? 'UNKNOWN'} onRetry={query.reload} />
      ) : !query.data.event.canEdit ? (
        <EmptyState title={t('notEditable')} />
      ) : (
        <>
          {saved ? <FormMessage kind="success">{saved === 'resubmitted' ? t('resubmitted') : t('saved')}</FormMessage> : null}
          {query.data.event.status === 'REJECTED' ? (
            <Card className="flex gap-3 border-danger/30 bg-danger-light text-start">
              <AlertIcon className="mt-0.5 size-5 shrink-0 text-danger" />
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="font-bold text-danger">{tNav('rejectedTitle')}</h2>
                <p className="text-sm text-text [overflow-wrap:anywhere]">
                  {query.data.event.rejectionReason ?? tNav('noReason')}
                </p>
                <p className="text-sm text-text-muted">{t('fixAndResubmit')}</p>
              </div>
            </Card>
          ) : null}
          <EventForm
            key={query.data.event.status}
            initial={query.data.event}
            categories={query.data.categories}
            venues={query.data.venues}
            filesApi={organizerFilesApi}
            submitLabel={query.data.event.status === 'REJECTED' ? t('submitResubmit') : t('submitEdit')}
            onSubmit={async (input) => {
              setSaved(null);
              const result = await updateEvent(id, input);
              // Fixed: send the request back to the admin straight away.
              if (!result.ok || query.data?.event.status !== 'REJECTED') return result;
              return resubmitEvent(id);
            }}
            onSuccess={() => {
              setSaved(query.data?.event.status === 'REJECTED' ? 'resubmitted' : 'saved');
              query.reload();
            }}
          />
        </>
      )}
    </>
  );
}
