'use client';

// The admin's announcement banner (dashboard -> Settings), across the top of every page in the
// reader's language. Hidden when the admin turned it off, or when this visitor closed this
// exact text (remembered in the browser - a new text shows again).
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { getPublicSettings, type PublicSettings } from '@/lib/settings';
import { CloseIcon, MegaphoneIcon } from './Icons';
import { FOCUS_RING } from './styles';

const DISMISSED_KEY = 'scems-banner-dismissed';

// One request per page load, shared by every header that mounts the banner.
let pending: Promise<PublicSettings | null> | null = null;
const loadSettings = () =>
  (pending ??= getPublicSettings().then((r) => (r.ok ? r.data.settings : null)));

export default function SiteBanner() {
  const t = useTranslations('Banner');
  const locale = useLocale();
  const [banner, setBanner] = useState<PublicSettings['banner']>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadSettings().then((s) => alive && setBanner(s?.banner ?? null));
    try {
      setDismissed(localStorage.getItem(DISMISSED_KEY));
    } catch {
      // storage blocked: the banner simply shows
    }
    return () => {
      alive = false;
    };
  }, []);

  // The reader's language first, the other one if the admin wrote only that.
  const text = banner ? (locale === 'ar' ? banner.ar || banner.en : banner.en || banner.ar).trim() : '';
  if (!text || dismissed === text) return null;

  return (
    <div role="region" aria-label={t('label')} className="animate-fade-in bg-primary-dark text-white dark:bg-primary-light dark:text-primary-dark">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-2 sm:px-6">
        <MegaphoneIcon className="size-4 shrink-0" />
        <p dir="auto" className="min-w-0 flex-1 text-start text-sm">
          {text}
        </p>
        <button
          type="button"
          aria-label={t('close')}
          title={t('close')}
          onClick={() => {
            setDismissed(text);
            try {
              localStorage.setItem(DISMISSED_KEY, text);
            } catch {
              // not remembered, but hidden for now
            }
          }}
          className={`grid size-7 shrink-0 cursor-pointer place-items-center rounded-md opacity-80 transition-opacity duration-150 hover:opacity-100 ${FOCUS_RING}`}
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  );
}
