'use client';

// Site settings - what the admin changes without touching code: whether people can sign up
// (per role), the limits on event files, and a banner shown at the top of every page.
// Calls GET /api/admin/settings and PUT /api/admin/settings (only the changed keys).
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import Button from '@/components/Button';
import Card from '@/components/Card';
import FormMessage from '@/components/FormMessage';
import { TextAreaField, TextField } from '@/components/FormField';
import { MegaphoneIcon } from '@/components/Icons';
import { FOCUS_RING } from '@/components/styles';
import PageHeader from '@/components/PageHeader';
import { ErrorState, LoadingState } from '../../../_dashboard/ui/States';
import { useApiQuery } from '../../../_dashboard/lib/useApiQuery';
import { useDashboardError } from '../../../_dashboard/lib/useDashboardError';
import { getSettings, saveSettings, type SiteSettings } from '../../_lib/admin-api';

const BANNER_MAX = 200;

export default function AdminSettingsPage() {
  const t = useTranslations('Admin.settings');
  const query = useApiQuery('admin-settings', getSettings);
  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      {query.loading ? (
        <LoadingState />
      ) : query.errorCode || !query.data ? (
        <ErrorState code={query.errorCode ?? 'UNKNOWN'} onRetry={query.reload} />
      ) : (
        <SettingsForm initial={query.data.settings} />
      )}
    </>
  );
}

function SettingsForm({ initial }: { initial: SiteSettings }) {
  const t = useTranslations('Admin.settings');
  const tCommon = useTranslations('Dashboard');
  const errorMessage = useDashboardError();
  const [saved, setSaved] = useState<SiteSettings>(initial);
  const [draft, setDraft] = useState<SiteSettings>(initial);
  const [files, setFiles] = useState({ count: String(initial.maxFilesPerEvent), size: String(initial.maxFileSizeMB) });
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const count = Number(files.count);
    const size = Number(files.size);
    if (!Number.isInteger(count) || count < 1 || count > 10 || !Number.isInteger(size) || size < 1 || size > 10) {
      setNotice({ kind: 'error', text: t('v.limits') });
      return;
    }
    if (draft.bannerEnabled && !draft.bannerTextAr.trim() && !draft.bannerTextEn.trim()) {
      setNotice({ kind: 'error', text: t('v.banner') });
      return;
    }
    const next: SiteSettings = { ...draft, maxFilesPerEvent: count, maxFileSizeMB: size };
    // Send only what changed.
    const changes = Object.fromEntries(
      (Object.keys(next) as (keyof SiteSettings)[]).filter((k) => next[k] !== saved[k]).map((k) => [k, next[k]])
    ) as Partial<SiteSettings>;
    if (Object.keys(changes).length === 0) {
      setNotice({ kind: 'success', text: t('nothing') });
      return;
    }
    setBusy(true);
    const result = await saveSettings(changes);
    setBusy(false);
    if (!result.ok) {
      setNotice({ kind: 'error', text: errorMessage(result.code) });
      return;
    }
    setSaved(result.data.settings);
    setDraft(result.data.settings);
    setNotice({ kind: 'success', text: t('saved') });
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-6">
      {notice ? <FormMessage kind={notice.kind}>{notice.text}</FormMessage> : null}

      <Section title={t('registration.title')} hint={t('registration.hint')}>
        <Toggle
          id="attendee-open"
          label={t('registration.attendee')}
          description={draft.attendeeRegistrationOpen ? t('open') : t('closed')}
          checked={draft.attendeeRegistrationOpen}
          onChange={(v) => set('attendeeRegistrationOpen', v)}
          disabled={busy}
        />
        <Toggle
          id="organizer-open"
          label={t('registration.organizer')}
          description={draft.organizerRegistrationOpen ? t('open') : t('closed')}
          checked={draft.organizerRegistrationOpen}
          onChange={(v) => set('organizerRegistrationOpen', v)}
          disabled={busy}
        />
      </Section>

      <Section title={t('files.title')} hint={t('files.hint')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="max-files"
            label={t('files.count')}
            type="number"
            inputMode="numeric"
            min={1}
            value={files.count}
            onChange={(v) => setFiles((f) => ({ ...f, count: v }))}
            hint={t('files.range')}
            disabled={busy}
          />
          <TextField
            id="max-size"
            label={t('files.size')}
            type="number"
            inputMode="numeric"
            min={1}
            value={files.size}
            onChange={(v) => setFiles((f) => ({ ...f, size: v }))}
            hint={t('files.range')}
            disabled={busy}
          />
        </div>
      </Section>

      <Section title={t('banner.title')} hint={t('banner.hint')}>
        <Toggle
          id="banner-on"
          label={t('banner.show')}
          description={draft.bannerEnabled ? t('banner.on') : t('banner.off')}
          checked={draft.bannerEnabled}
          onChange={(v) => set('bannerEnabled', v)}
          disabled={busy}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <TextAreaField
            id="banner-ar"
            label={t('banner.ar')}
            value={draft.bannerTextAr}
            onChange={(v) => set('bannerTextAr', v)}
            maxLength={BANNER_MAX}
            rows={2}
            hint={t('banner.count', { used: draft.bannerTextAr.length, max: BANNER_MAX })}
            disabled={busy}
          />
          <TextAreaField
            id="banner-en"
            label={t('banner.en')}
            value={draft.bannerTextEn}
            onChange={(v) => set('bannerTextEn', v)}
            maxLength={BANNER_MAX}
            rows={2}
            ltrValue
            hint={t('banner.count', { used: draft.bannerTextEn.length, max: BANNER_MAX })}
            disabled={busy}
          />
        </div>
        {/* What visitors will see, as they will see it. */}
        {draft.bannerEnabled && (draft.bannerTextAr.trim() || draft.bannerTextEn.trim()) ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-text-muted">{t('banner.preview')}</span>
            <div className="flex items-center gap-2.5 rounded-md bg-primary-dark px-4 py-2.5 text-sm text-white dark:bg-primary-light dark:text-primary-dark">
              <MegaphoneIcon className="size-4 shrink-0" />
              <span dir="auto" className="text-start">
                {draft.bannerTextAr.trim() || draft.bannerTextEn.trim()}
              </span>
            </div>
          </div>
        ) : null}
      </Section>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>
          {busy ? tCommon('saving') : t('save')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setDraft(saved);
            setFiles({ count: String(saved.maxFilesPerEvent), size: String(saved.maxFileSizeMB) });
            setNotice(null);
          }}
        >
          {t('reset')}
        </Button>
      </div>
    </form>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4 text-start">
      <div className="flex flex-col gap-0.5">
        <h2 className="type-h3 text-text">{title}</h2>
        <p className="text-sm text-text-muted">{hint}</p>
      </div>
      {children}
    </Card>
  );
}

/** An on/off switch: a real checkbox (role="switch") under a styled track. */
function Toggle({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border px-4 py-3">
      <span className="flex flex-col">
        <span className="text-sm font-medium text-text">{label}</span>
        <span className={`text-xs ${checked ? 'text-success' : 'text-text-muted'}`}>{description}</span>
      </span>
      <span className="relative inline-flex shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-label={label}
          aria-description={description}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className={`peer h-6 w-11 cursor-pointer appearance-none rounded-full bg-border transition-colors duration-150 checked:bg-primary disabled:cursor-not-allowed ${FOCUS_RING}`}
        />
        {/* The knob slides toward the reading end when on (left in Arabic, right in English). */}
        <span
          aria-hidden
          className="pointer-events-none absolute top-0.5 start-0.5 size-5 rounded-full bg-white shadow transition-transform duration-150 ease-[var(--ease-out-expo)] peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5"
        />
      </span>
    </label>
  );
}
