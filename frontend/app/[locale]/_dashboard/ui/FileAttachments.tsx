'use client';

// Files on an event (programme, poster, slides), for the organizer's form and the admin's.
// Two modes:
//   - editing (eventId given): a chosen file uploads at once, and removing deletes it;
//   - creating (no eventId yet): chosen files wait in the list and are uploaded right after the
//     event is created - the parent calls uploadPending() with them.
// Type, size and count are checked here first (the admin's limits), then again by the API.
import { useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CloseIcon, PaperclipIcon, SpinnerIcon } from '@/components/Icons';
import { FOCUS_RING, TEXT_LINK } from '@/components/styles';
import { FILE_ACCEPT, fileKind, fileType, fileUrl, formatBytes, toUpload, type EventFile, type FilesApi } from '@/lib/files';
import { useDashboardError } from '../lib/useDashboardError';

type Row =
  | { key: string; kind: 'saved'; file: EventFile }
  | { key: string; kind: 'pending'; file: File }
  | { key: string; kind: 'uploading'; file: File };

type Props = {
  /** Present when the event exists (editing): files upload and delete immediately. */
  eventId?: string;
  initialFiles?: EventFile[];
  api: FilesApi;
  maxFiles: number;
  maxSizeMB: number;
  disabled?: boolean;
  /** Creating: the files waiting to be uploaded once the event exists. */
  onPendingChange?: (files: File[]) => void;
};

let counter = 0;
const nextKey = () => `f${(counter += 1)}`;

export default function FileAttachments({
  eventId,
  initialFiles = [],
  api,
  maxFiles,
  maxSizeMB,
  disabled = false,
  onPendingChange,
}: Props) {
  const t = useTranslations('Files');
  const locale = useLocale();
  const errorMessage = useDashboardError();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>(() => initialFiles.map((file) => ({ key: file.id, kind: 'saved', file })));
  const [problems, setProblems] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const full = rows.length >= maxFiles;

  function update(next: Row[]) {
    setRows(next);
    onPendingChange?.(next.filter((r) => r.kind === 'pending').map((r) => r.file as File));
  }

  async function add(list: FileList | File[]) {
    const found: string[] = [];
    const accepted: File[] = [];
    let room = maxFiles - rows.length;
    for (const file of Array.from(list)) {
      if (!fileType(file.name)) found.push(t('wrongType', { name: file.name }));
      else if (file.size > maxSizeMB * 1024 * 1024) found.push(t('tooLarge', { name: file.name, max: maxSizeMB }));
      else if (room <= 0) found.push(t('tooMany', { max: maxFiles }));
      else {
        accepted.push(file);
        room -= 1;
      }
    }
    setProblems([...new Set(found)]);
    if (accepted.length === 0) return;

    if (!eventId) {
      update([...rows, ...accepted.map((file) => ({ key: nextKey(), kind: 'pending' as const, file }))]);
      return;
    }

    // Editing: upload one by one, so each file shows its own progress and result.
    let current: Row[] = [...rows, ...accepted.map((file) => ({ key: nextKey(), kind: 'uploading' as const, file }))];
    setRows(current);
    for (const row of current.filter((r) => r.kind === 'uploading')) {
      const result = await api.upload(eventId, await toUpload(row.file as File));
      current = result.ok
        ? current.map((r) => (r.key === row.key ? { key: result.data.file.id, kind: 'saved', file: result.data.file } : r))
        : current.filter((r) => r.key !== row.key);
      if (!result.ok) setProblems((p) => [...p, `${(row.file as File).name}: ${errorMessage(result.code)}`]);
      setRows(current);
    }
  }

  async function remove(row: Row) {
    setProblems([]);
    if (row.kind !== 'saved' || !eventId) {
      update(rows.filter((r) => r.key !== row.key));
      return;
    }
    setRemoving(row.key);
    const result = await api.remove(eventId, row.file.id);
    setRemoving(null);
    if (!result.ok) {
      setProblems([errorMessage(result.code)]);
      return;
    }
    update(rows.filter((r) => r.key !== row.key));
  }

  const name = (row: Row) => (row.kind === 'saved' ? row.file.fileName : row.file.name);
  const size = (row: Row) => (row.kind === 'saved' ? row.file.size : row.file.size);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-text">{t('label')}</span>
        <span className="text-xs text-text-muted tabular-nums">
          {t('limits', { count: rows.length, max: maxFiles, size: maxSizeMB })}
        </span>
      </div>

      {/* The whole area is a drop target; the button inside it opens the picker. */}
      {full ? null : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!disabled && e.dataTransfer.files.length) add(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors duration-150 ${
            dragging ? 'border-primary bg-primary-light' : 'border-border bg-background'
          }`}
        >
          <span className="grid size-10 place-items-center rounded-full bg-surface text-primary shadow-[var(--shadow-card)]">
            <PaperclipIcon className="size-5" />
          </span>
          <p className="text-sm text-text">
            <label htmlFor={inputId} className={`cursor-pointer ${TEXT_LINK}`}>
              {t('choose')}
            </label>{' '}
            <span className="text-text-muted">{t('orDrop')}</span>
          </p>
          <p className="text-xs text-text-muted">{t('types')}</p>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            disabled={disabled}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) add(e.target.files);
              e.target.value = ''; // the same file can be chosen again after removing it
            }}
          />
        </div>
      )}

      {problems.length > 0 ? (
        <ul role="alert" className="flex flex-col gap-1 rounded-md bg-danger-light px-3 py-2 text-sm text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}

      {rows.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {rows.map((row) => (
            <li key={row.key} className="flex animate-fade-in items-center gap-3 px-3 py-2.5">
              <span className="grid h-9 w-11 shrink-0 place-items-center rounded-md bg-primary-light text-[0.6875rem] font-bold text-primary-dark">
                {fileKind(name(row))}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                {row.kind === 'saved' ? (
                  <a
                    href={fileUrl(row.file.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="auto"
                    className={`truncate text-start text-sm ${TEXT_LINK}`}
                  >
                    {name(row)}
                  </a>
                ) : (
                  <span dir="auto" className="truncate text-start text-sm text-text">
                    {name(row)}
                  </span>
                )}
                <span className="text-xs text-text-muted tabular-nums">
                  {formatBytes(size(row), locale)}
                  {row.kind === 'pending' ? ` · ${t('pending')}` : row.kind === 'uploading' ? ` · ${t('uploading')}` : ''}
                </span>
              </span>
              {row.kind === 'uploading' || removing === row.key ? (
                <SpinnerIcon className="size-5 shrink-0 animate-spin text-primary" />
              ) : (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => remove(row)}
                  aria-label={t('remove', { name: name(row) })}
                  title={t('remove', { name: name(row) })}
                  className={`grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-text-muted transition-colors duration-150 hover:bg-danger-light hover:text-danger disabled:cursor-not-allowed ${FOCUS_RING}`}
                >
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** After creating an event: uploads the files that were waiting. Returns the names that failed. */
export async function uploadPending(api: FilesApi, eventId: string, files: File[]): Promise<string[]> {
  const failed: string[] = [];
  for (const file of files) {
    const result = await api.upload(eventId, await toUpload(file));
    if (!result.ok) failed.push(file.name);
  }
  return failed;
}
