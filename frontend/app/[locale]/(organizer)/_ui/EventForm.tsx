'use client';

// Create / edit form for an event (FR-10, FR-11, FR-13, FR-16) - the organizer's, and the
// admin's when editing any event. Four sections in the order people think about an event:
// what it is, when and where, its category ("Other" asks for a name), and its picture and files.
// Client-side checks mirror the backend's rules so most mistakes are caught before a round
// trip, but the API stays the authority: whatever it rejects is shown next to the field.
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import Card from '@/components/Card';
import FormMessage from '@/components/FormMessage';
import { useRouter } from '@/i18n/navigation';
import type { ApiResult } from '@/lib/api';
import type { FilesApi } from '@/lib/files';
import { DEFAULT_SETTINGS, getPublicSettings } from '@/lib/settings';
import Button from '@/components/Button';
import { SelectField, TextAreaField, TextField } from '@/components/FormField';
import { campusInputToIso, isoToCampusInput } from '../../_dashboard/lib/campusTime';
import type { Category, EventInput, OrganizerEvent, AdminEvent, Venue } from '../../_dashboard/lib/types';
import { useApiQuery } from '../../_dashboard/lib/useApiQuery';
import { useDashboardError } from '../../_dashboard/lib/useDashboardError';
import FileAttachments, { uploadPending } from '../../_dashboard/ui/FileAttachments';

const MAX_TITLE = 200;
const MAX_DESCRIPTION = 5000;
const MAX_ATTACHMENTS = 10;
const MAX_CUSTOM_CATEGORY = 60;

// In the order the fields appear, so "focus the first invalid field" follows the screen.
const FIELDS = [
  'title',
  'description',
  'startsAt',
  'endsAt',
  'venueId',
  'capacity',
  'categoryId',
  'customCategory',
  'imageUrl',
  'attachments',
] as const;
type FieldName = (typeof FIELDS)[number];
type FieldErrors = Partial<Record<FieldName, string>>;

// Which field an API error code belongs to.
const FIELD_BY_CODE: Record<string, FieldName> = {
  INVALID_TITLE: 'title',
  INVALID_DESCRIPTION: 'description',
  INVALID_DATES: 'startsAt',
  INVALID_CAPACITY: 'capacity',
  CAPACITY_EXCEEDS_VENUE: 'capacity',
  CAPACITY_BELOW_BOOKED: 'capacity',
  INVALID_CATEGORY: 'categoryId',
  CUSTOM_CATEGORY_REQUIRED: 'customCategory',
  INVALID_CUSTOM_CATEGORY: 'customCategory',
  INVALID_VENUE: 'venueId',
  INVALID_IMAGE_URL: 'imageUrl',
  INVALID_ATTACHMENTS: 'attachments',
};

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

type Props = {
  /** Present when editing; absent when creating. */
  initial?: OrganizerEvent | AdminEvent;
  categories: Category[];
  venues: Venue[];
  submitLabel: string;
  onSubmit: (input: EventInput) => Promise<ApiResult<{ event: { id: string } }>>;
  /** After a successful save. `failedFiles`: files that could not be uploaded (creating only). */
  onSuccess: (result: { failedFiles: string[] }) => void;
  /** The organizer's or the admin's file endpoints. */
  filesApi: FilesApi;
  /** Where "Cancel" goes. */
  cancelHref?: string;
  /** The admin may correct an event that already started; the organizer may not. */
  allowPastStart?: boolean;
};

/** A titled group of fields. */
function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
      <legend className="contents">
        <span className="flex flex-col gap-0.5 text-start">
          <span className="type-h3 text-text">{title}</span>
          {hint ? <span className="text-sm text-text-muted">{hint}</span> : null}
        </span>
      </legend>
      {children}
    </fieldset>
  );
}

export default function EventForm({
  initial,
  categories,
  venues,
  submitLabel,
  onSubmit,
  onSuccess,
  filesApi,
  cancelHref = '/organizer',
  allowPastStart = false,
}: Props) {
  const t = useTranslations('Organizer.form');
  const tCommon = useTranslations('Dashboard');
  const errorMessage = useDashboardError();
  const router = useRouter();
  const settings = useApiQuery('public-settings', getPublicSettings);
  const limits = settings.data?.settings ?? DEFAULT_SETTINGS;

  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [startsAt, setStartsAt] = useState(initial ? isoToCampusInput(initial.startsAt) : '');
  const [endsAt, setEndsAt] = useState(initial ? isoToCampusInput(initial.endsAt) : '');
  const [capacity, setCapacity] = useState(initial ? String(initial.capacity) : '');
  const [categoryId, setCategoryId] = useState(initial?.category.id ?? '');
  const [customCategory, setCustomCategory] = useState(initial?.customCategory ?? '');
  const [venueId, setVenueId] = useState(initial?.venue?.id ?? '');
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? '');
  const [attachments, setAttachments] = useState((initial?.attachments ?? []).join('\n'));
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const seatsBooked = initial ? ('seatsTaken' in initial ? initial.seatsTaken : initial.confirmedBookings) : 0;
  const otherCategory = categories.find((c) => c.isOther);
  const isOther = Boolean(otherCategory && categoryId === otherCategory.id);
  // "Other" last, under its translated name; the rest as the admin named them.
  const sortedCategories = [...categories.filter((c) => !c.isOther), ...(otherCategory ? [otherCategory] : [])];
  const busy = submitting || uploading;

  /** Returns the request body, or the per-field problems that stop it being sent. */
  function validate(): { input: EventInput } | { problems: FieldErrors } {
    const problems: FieldErrors = {};

    const cleanTitle = title.trim();
    if (!cleanTitle) problems.title = tCommon('required');
    else if (cleanTitle.length > MAX_TITLE) problems.title = t('v.titleLength');

    const cleanDescription = description.trim();
    if (!cleanDescription) problems.description = tCommon('required');
    else if (cleanDescription.length > MAX_DESCRIPTION) problems.description = t('v.descriptionLength');

    const startIso = campusInputToIso(startsAt);
    const endIso = campusInputToIso(endsAt);
    if (!startIso) problems.startsAt = t('v.dateInvalid');
    else if (!allowPastStart && new Date(startIso).getTime() <= Date.now()) problems.startsAt = t('v.startFuture');
    if (!endIso) problems.endsAt = t('v.dateInvalid');
    else if (startIso && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      problems.endsAt = t('v.endAfterStart');
    }

    const venue = venues.find((v) => v.id === venueId) ?? null;
    const seats = /^\d+$/.test(capacity.trim()) ? Number(capacity.trim()) : NaN;
    if (!Number.isSafeInteger(seats) || seats < 1) problems.capacity = t('v.capacity');
    else if (venue && seats > venue.capacity) problems.capacity = t('v.capacityVenue', { capacity: venue.capacity });
    else if (seats < seatsBooked) problems.capacity = t('v.capacityBooked', { count: seatsBooked });

    if (!categoryId) problems.categoryId = tCommon('required');
    const cleanCustom = customCategory.trim();
    if (isOther && !cleanCustom) problems.customCategory = t('v.customCategory');
    else if (isOther && cleanCustom.length > MAX_CUSTOM_CATEGORY) problems.customCategory = t('v.customCategoryLength');

    const cleanImageUrl = imageUrl.trim();
    if (cleanImageUrl && !isHttpUrl(cleanImageUrl)) problems.imageUrl = t('v.url');

    const links = attachments
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (links.length > MAX_ATTACHMENTS) problems.attachments = t('v.attachmentsMax');
    else if (!links.every(isHttpUrl)) problems.attachments = t('v.url');

    if (Object.keys(problems).length > 0 || !startIso || !endIso) return { problems };

    return {
      input: {
        title: cleanTitle,
        description: cleanDescription,
        startsAt: startIso,
        endsAt: endIso,
        capacity: seats,
        categoryId,
        customCategory: isOther ? cleanCustom : null,
        venueId: venueId || null,
        imageUrl: cleanImageUrl || null,
        attachments: links,
      },
    };
  }

  function focusFirstInvalid(problems: FieldErrors) {
    const first = FIELDS.find((name) => problems[name]);
    if (first) document.getElementById(first)?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const checked = validate();
    if ('problems' in checked) {
      setErrors(checked.problems);
      setFormError(t('v.fixErrors'));
      focusFirstInvalid(checked.problems);
      return;
    }

    setErrors({});
    setSubmitting(true);
    const result = await onSubmit(checked.input);
    setSubmitting(false);

    if (result.ok) {
      // A new event: its files were waiting for it to exist.
      let failedFiles: string[] = [];
      if (pendingFiles.length > 0) {
        setUploading(true);
        failedFiles = await uploadPending(filesApi, result.data.event.id, pendingFiles);
        setUploading(false);
      }
      onSuccess({ failedFiles });
      return;
    }

    const message = errorMessage(result.code);
    setFormError(message);
    const field = FIELD_BY_CODE[result.code];
    if (field) {
      const problems: FieldErrors = { [field]: message };
      setErrors(problems);
      focusFirstInvalid(problems);
    }
  }

  return (
    <Card>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        {formError ? <FormMessage kind="error">{formError}</FormMessage> : null}

        <Section title={t('sections.about')}>
          <TextField
            id="title"
            label={t('title')}
            value={title}
            onChange={setTitle}
            error={errors.title}
            maxLength={MAX_TITLE}
            disabled={busy}
            required
          />
          <TextAreaField
            id="description"
            label={t('description')}
            value={description}
            onChange={setDescription}
            error={errors.description}
            maxLength={MAX_DESCRIPTION}
            rows={5}
            disabled={busy}
            required
          />
        </Section>

        <Section title={t('sections.when')} hint={tCommon('campusTimeHint')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="startsAt"
              label={t('startsAt')}
              type="datetime-local"
              value={startsAt}
              onChange={setStartsAt}
              error={errors.startsAt}
              disabled={busy}
              required
            />
            <TextField
              id="endsAt"
              label={t('endsAt')}
              type="datetime-local"
              value={endsAt}
              onChange={setEndsAt}
              error={errors.endsAt}
              disabled={busy}
              required
            />
            <SelectField
              id="venueId"
              label={t('venue')}
              value={venueId}
              onChange={setVenueId}
              error={errors.venueId}
              disabled={busy}
              options={[
                { value: '', label: tCommon('noVenue') },
                ...venues.map((v) => ({ value: v.id, label: t('venueOption', { name: v.name, capacity: v.capacity }) })),
              ]}
            />
            <TextField
              id="capacity"
              label={t('capacity')}
              type="number"
              inputMode="numeric"
              min={1}
              value={capacity}
              onChange={setCapacity}
              error={errors.capacity}
              hint={seatsBooked > 0 ? t('capacityBookedHint', { count: seatsBooked }) : t('capacityHint')}
              disabled={busy}
              required
            />
          </div>
        </Section>

        <Section title={t('sections.category')} hint={t('categoryHint')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              id="categoryId"
              label={t('category')}
              value={categoryId}
              onChange={setCategoryId}
              error={errors.categoryId}
              disabled={busy}
              required
              options={[
                { value: '', label: t('categoryPlaceholder') },
                ...sortedCategories.map((c) => ({ value: c.id, label: c.isOther ? t('otherCategory') : c.name })),
              ]}
            />
            {isOther ? (
              <div className="animate-fade-in">
                <TextField
                  id="customCategory"
                  label={t('customCategory')}
                  value={customCategory}
                  onChange={setCustomCategory}
                  error={errors.customCategory}
                  hint={t('customCategoryHint')}
                  maxLength={MAX_CUSTOM_CATEGORY}
                  disabled={busy}
                  required
                />
              </div>
            ) : null}
          </div>
        </Section>

        <Section title={t('sections.media')} hint={t('mediaHint')}>
          <TextField
            id="imageUrl"
            label={t('imageUrl')}
            type="url"
            inputMode="url"
            ltrValue
            value={imageUrl}
            onChange={setImageUrl}
            error={errors.imageUrl}
            hint={t('imageUrlHint')}
            disabled={busy}
          />
          <FileAttachments
            key={`${limits.maxFilesPerEvent}-${limits.maxFileSizeMB}`}
            eventId={initial?.id}
            initialFiles={initial?.files ?? []}
            api={filesApi}
            maxFiles={limits.maxFilesPerEvent}
            maxSizeMB={limits.maxFileSizeMB}
            disabled={busy}
            onPendingChange={setPendingFiles}
          />
          <TextAreaField
            id="attachments"
            label={t('attachments')}
            value={attachments}
            onChange={setAttachments}
            error={errors.attachments}
            hint={t('attachmentsHint')}
            rows={2}
            ltrValue
            disabled={busy}
          />
        </Section>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-6">
          <Button type="submit" loading={busy}>
            {uploading ? t('uploadingFiles') : submitting ? tCommon('saving') : submitLabel}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => router.push(cancelHref)}>
            {tCommon('cancel')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
