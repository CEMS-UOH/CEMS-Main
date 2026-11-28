// Files attached to events, in the browser: which types are allowed, reading a file into the
// JSON the API takes, sizes for people, and the download link. The API checks everything
// again (backend/src/lib/eventFiles.js) - these checks only save a pointless upload.
import { apiFetch, apiUrl, type ApiResult } from './api';

export type EventFile = { id: string; fileName: string; mimeType: string; size: number; createdAt: string };

/** extension -> the type the API expects. Keep in step with backend/src/lib/eventFiles.js. */
const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** For <input type="file" accept>. */
export const FILE_ACCEPT = Object.keys(TYPES).map((ext) => `.${ext}`).join(',');

/** The type for a file name, or null when that kind of file is not allowed. */
export function fileType(name: string): string | null {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  return TYPES[ext] ?? null;
}

/** "PDF", "DOCX"... - a short label for the file's kind. */
export const fileKind = (name: string) => (name.includes('.') ? name.split('.').pop()!.toUpperCase() : '');

/** The upload body: { fileName, mimeType, data (base64) }. */
export type FileUpload = { fileName: string; mimeType: string; data: string };

export async function toUpload(file: File): Promise<FileUpload> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return { fileName: file.name, mimeType: fileType(file.name) ?? file.type, data: dataUrl.slice(dataUrl.indexOf(',') + 1) };
}

/** 2.4 MB / 340 KB, in the reader's language. */
export function formatBytes(bytes: number, locale: string): string {
  const mb = bytes / (1024 * 1024);
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return mb >= 1 ? `${n.format(mb)} MB` : `${n.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/** Where a file is downloaded from (public for approved events). */
export const fileUrl = (id: string) => apiUrl(`/api/files/${encodeURIComponent(id)}`);

/** Uploading and removing go to the organizer's or the admin's API - same shape for both. */
export type FilesApi = {
  upload: (eventId: string, body: FileUpload) => Promise<ApiResult<{ file: EventFile }>>;
  remove: (eventId: string, fileId: string) => Promise<ApiResult<{ deleted: boolean }>>;
};

/** The organizer's and admin's endpoints for files, built from their base path. */
export const filesApiFor = (base: '/api/organizer' | '/api/admin'): FilesApi => ({
  upload: (eventId, body) =>
    apiFetch<{ file: EventFile }>(`${base}/events/${encodeURIComponent(eventId)}/files`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  remove: (eventId, fileId) =>
    apiFetch<{ deleted: boolean }>(
      `${base}/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`,
      { method: 'DELETE' }
    ),
});
