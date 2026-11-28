// What the admin set in the dashboard that every visitor's screens need: whether sign-up is
// open, the file limits, and the site banner. GET /api/settings (public).
import { apiFetch } from './api';

export type PublicSettings = {
  attendeeRegistrationOpen: boolean;
  organizerRegistrationOpen: boolean;
  maxFilesPerEvent: number;
  maxFileSizeMB: number;
  /** null when the admin turned the banner off. */
  banner: { ar: string; en: string } | null;
};

export const getPublicSettings = () => apiFetch<{ settings: PublicSettings }>('/api/settings');

/** Used until the settings arrive (and if they cannot be loaded) - the API's own defaults. */
export const DEFAULT_SETTINGS: PublicSettings = {
  attendeeRegistrationOpen: true,
  organizerRegistrationOpen: true,
  maxFilesPerEvent: 3,
  maxFileSizeMB: 5,
  banner: null,
};
