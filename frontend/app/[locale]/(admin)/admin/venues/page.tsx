'use client';

// Halls and rooms: what organizers choose from when they place an event, and the seat limit
// each event in that hall must respect (FR-13). Add, edit in place, delete (refused while
// events use the hall). Calls GET/POST /api/admin/venues and PATCH/DELETE /api/admin/venues/:id.
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import Button from '@/components/Button';
import Card from '@/components/Card';
import FormMessage from '@/components/FormMessage';
import { TextField } from '@/components/FormField';
import { PinIcon, PlusIcon } from '@/components/Icons';
import PageHeader from '@/components/PageHeader';
import ConfirmAction from '../../../_dashboard/ui/ConfirmAction';
import { EmptyState, ErrorState, LoadingState } from '../../../_dashboard/ui/States';
import { useApiQuery } from '../../../_dashboard/lib/useApiQuery';
import { useDashboardError } from '../../../_dashboard/lib/useDashboardError';
import { createVenue, deleteVenue, listVenues, updateVenue, type AdminVenue, type VenueInput } from '../../_lib/admin-api';

type Draft = { name: string; building: string; location: string; capacity: string };
const EMPTY: Draft = { name: '', building: '', location: '', capacity: '' };
const toDraft = (v: AdminVenue): Draft => ({
  name: v.name,
  building: v.building ?? '',
  location: v.location ?? '',
  capacity: String(v.capacity),
});

export default function AdminVenuesPage() {
  const t = useTranslations('Admin.venues');
  const errorMessage = useDashboardError();
  const query = useApiQuery('admin-venues', listVenues);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function onDelete(venue: AdminVenue) {
    setNotice(null);
    setDeleting(venue.id);
    const result = await deleteVenue(venue.id);
    setDeleting(null);
    setNotice(result.ok ? { kind: 'success', text: t('deleted') } : { kind: 'error', text: errorMessage(result.code) });
    if (result.ok) query.reload();
  }

  return (
    <>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          adding ? undefined : (
            <Button icon={<PlusIcon />} onClick={() => setAdding(true)}>
              {t('add')}
            </Button>
          )
        }
      />
      {notice ? <FormMessage kind={notice.kind}>{notice.text}</FormMessage> : null}

      {adding ? (
        <VenueForm
          title={t('addTitle')}
          initial={EMPTY}
          submitLabel={t('create')}
          onCancel={() => setAdding(false)}
          onSubmit={createVenue}
          onDone={() => {
            setAdding(false);
            setNotice({ kind: 'success', text: t('created') });
            query.reload();
          }}
        />
      ) : null}

      {query.loading ? (
        <LoadingState />
      ) : query.errorCode || !query.data ? (
        <ErrorState code={query.errorCode ?? 'UNKNOWN'} onRetry={query.reload} />
      ) : query.data.venues.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {query.data.venues.map((venue) =>
            editing === venue.id ? (
              <li key={venue.id} className="md:col-span-2">
                <VenueForm
                  title={t('editTitle', { name: venue.name })}
                  initial={toDraft(venue)}
                  submitLabel={t('save')}
                  onCancel={() => setEditing(null)}
                  onSubmit={(input) => updateVenue(venue.id, input)}
                  onDone={() => {
                    setEditing(null);
                    setNotice({ kind: 'success', text: t('saved') });
                    query.reload();
                  }}
                />
              </li>
            ) : (
              <li key={venue.id} className="min-w-0">
                <VenueCard
                  venue={venue}
                  deleting={deleting === venue.id}
                  onEdit={() => {
                    setNotice(null);
                    setEditing(venue.id);
                  }}
                  onDelete={() => onDelete(venue)}
                />
              </li>
            )
          )}
        </ul>
      )}
    </>
  );
}

function VenueCard({
  venue,
  deleting,
  onEdit,
  onDelete,
}: {
  venue: AdminVenue;
  deleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('Admin.venues');
  const tCommon = useTranslations('Dashboard');
  const format = useFormatter();
  return (
    <Card className="flex h-full flex-col gap-3 text-start">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-light text-primary">
          <PinIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 dir="auto" className="type-h3 text-start text-text [overflow-wrap:anywhere]">
            {venue.name}
          </h2>
          <p className="text-sm text-text-muted [overflow-wrap:anywhere]">
            {[venue.building, venue.location].filter(Boolean).join(' · ') || t('noDetails')}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span className="text-text">
          <span className="font-bold tabular-nums">{format.number(venue.capacity)}</span> {t('seatsUnit')}
        </span>
        <span className="text-text-muted">{t('eventCount', { count: venue.eventCount })}</span>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button variant="secondary" size="sm" onClick={onEdit}>
          {tCommon('edit')}
        </Button>
        {venue.eventCount === 0 ? (
          <ConfirmAction
            label={tCommon('delete')}
            question={t('deleteConfirm')}
            confirmLabel={tCommon('confirmDelete')}
            busyLabel={tCommon('deleting')}
            busy={deleting}
            onConfirm={onDelete}
          />
        ) : (
          <span className="text-xs text-text-muted">{t('inUse')}</span>
        )}
      </div>
    </Card>
  );
}

function VenueForm({
  title,
  initial,
  submitLabel,
  onSubmit,
  onDone,
  onCancel,
}: {
  title: string;
  initial: Draft;
  submitLabel: string;
  onSubmit: (input: VenueInput) => Promise<{ ok: boolean; code?: string }>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('Admin.venues');
  const tCommon = useTranslations('Dashboard');
  const errorMessage = useDashboardError();
  const [draft, setDraft] = useState<Draft>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof Draft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const seats = /^\d+$/.test(draft.capacity.trim()) ? Number(draft.capacity.trim()) : NaN;
    if (!draft.name.trim()) return setError(t('v.name'));
    if (!Number.isSafeInteger(seats) || seats < 1) return setError(t('v.capacity'));
    setBusy(true);
    const result = await onSubmit({
      name: draft.name.trim(),
      building: draft.building.trim() || null,
      location: draft.location.trim() || null,
      capacity: seats,
    });
    setBusy(false);
    if (!result.ok) return setError(errorMessage(result.code ?? 'UNKNOWN'));
    onDone();
  }

  return (
    <Card className="animate-fade-in">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 text-start">
        <h2 className="type-h3 text-text">{title}</h2>
        {error ? <FormMessage kind="error">{error}</FormMessage> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="venue-name" label={t('name')} value={draft.name} onChange={set('name')} maxLength={100} disabled={busy} required />
          <TextField
            id="venue-capacity"
            label={t('capacity')}
            type="number"
            inputMode="numeric"
            min={1}
            value={draft.capacity}
            onChange={set('capacity')}
            hint={t('capacityHint')}
            disabled={busy}
            required
          />
          <TextField id="venue-building" label={t('building')} value={draft.building} onChange={set('building')} maxLength={120} disabled={busy} />
          <TextField id="venue-location" label={t('location')} value={draft.location} onChange={set('location')} maxLength={120} disabled={busy} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>
            {busy ? tCommon('saving') : submitLabel}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            {tCommon('cancel')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
