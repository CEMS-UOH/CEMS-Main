// Every admin call, through the shared apiFetch (never a bare fetch - CLAUDE.md rule 9).
// Contract: backend/src/modules/admin/API.md.
import { apiFetch, type PublicUser } from '@/lib/api';
import { filesApiFor } from '@/lib/files';
import { toQuery } from '../../_dashboard/lib/query';
import type {
  AdminCategory,
  AdminEvent,
  EventInput,
  EventStatus,
  Pagination,
  UserRole,
  Venue,
} from '../../_dashboard/lib/types';

const BASE = '/api/admin';
const path = (id: string) => encodeURIComponent(id);

// --- Events (FR-17, FR-22) ---

/** GET /api/admin/events */
export const listEvents = (params: { status?: EventStatus | ''; page?: number; limit?: number }) =>
  apiFetch<{ events: AdminEvent[]; pagination: Pagination }>(`${BASE}/events${toQuery(params)}`);

/** POST /api/admin/events/:id/approve */
export const approveEvent = (id: string) =>
  apiFetch<{ event: AdminEvent }>(`${BASE}/events/${path(id)}/approve`, { method: 'POST' });

/** POST /api/admin/events/:id/reject */
export const rejectEvent = (id: string) =>
  apiFetch<{ event: AdminEvent }>(`${BASE}/events/${path(id)}/reject`, { method: 'POST' });

/** DELETE /api/admin/events/:id */
export const deleteEvent = (id: string) =>
  apiFetch<{ deleted: boolean }>(`${BASE}/events/${path(id)}`, { method: 'DELETE' });

// --- Users (FR-18, FR-22) ---

/** GET /api/admin/users */
export const listUsers = (params: {
  role?: UserRole | '';
  q?: string;
  page?: number;
  limit?: number;
}) => apiFetch<{ users: PublicUser[]; pagination: Pagination }>(`${BASE}/users${toQuery(params)}`);

/** POST /api/admin/users - Organizer or Admin accounts only (Attendees self-register). */
export const createUser = (input: {
  email: string;
  password: string;
  fullName: string;
  role: 'ORGANIZER' | 'ADMIN';
}) =>
  apiFetch<{ user: PublicUser }>(`${BASE}/users`, { method: 'POST', body: JSON.stringify(input) });

/** POST /api/admin/users/:id/activate | /deactivate */
export const setUserActive = (id: string, active: boolean) =>
  apiFetch<{ user: PublicUser }>(
    `${BASE}/users/${path(id)}/${active ? 'activate' : 'deactivate'}`,
    { method: 'POST' }
  );

/** POST /api/admin/users/:id/role */
export const changeUserRole = (id: string, role: UserRole) =>
  apiFetch<{ user: PublicUser }>(`${BASE}/users/${path(id)}/role`, {
    method: 'POST',
    body: JSON.stringify({ role }),
  });

/** DELETE /api/admin/users/:id */
export const deleteUser = (id: string) =>
  apiFetch<{ deleted: boolean }>(`${BASE}/users/${path(id)}`, { method: 'DELETE' });

// --- Categories (FR-19) ---

/** GET /api/admin/categories */
export const listCategories = () =>
  apiFetch<{ categories: AdminCategory[] }>(`${BASE}/categories`);

/** POST /api/admin/categories */
export const createCategory = (input: { name: string; description?: string }) =>
  apiFetch<{ category: AdminCategory }>(`${BASE}/categories`, {
    method: 'POST',
    body: JSON.stringify(input),
  });

/** PATCH /api/admin/categories/:id */
export const updateCategory = (id: string, input: { name: string; description: string | null }) =>
  apiFetch<{ category: AdminCategory }>(`${BASE}/categories/${path(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });

/** DELETE /api/admin/categories/:id */
export const deleteCategory = (id: string) =>
  apiFetch<{ deleted: boolean }>(`${BASE}/categories/${path(id)}`, { method: 'DELETE' });

// --- Broadcast (FR-21) ---

/** POST /api/admin/broadcast */
export const sendBroadcast = (input: { title: string; body: string }) =>
  apiFetch<{ notified: number }>(`${BASE}/broadcast`, {
    method: 'POST',
    body: JSON.stringify(input),
  });

// --- Analytics (FR-20) - backend/src/modules/analytics/API.md ---

export type AnalyticsOverview = {
  totals: {
    events: { total: number; pending: number; approved: number; rejected: number; cancelled: number };
    users: { total: number; attendees: number; organizers: number; admins: number };
    bookings: { confirmed: number; cancelled: number };
    /** Events that are over: confirmed seats and how many were checked in. rate is 0..1. */
    attendance: { confirmed: number; checkedIn: number; rate: number | null };
    ratings: { count: number; average: number | null };
  };
  byCategory: {
    id: string;
    name: string;
    events: number;
    bookings: number;
    checkIns: number;
    averageRating: number | null;
    ratings: number;
  }[];
  /** Eight months, oldest first, "YYYY-MM" in campus time. */
  byMonth: { month: string; events: number; bookings: number; checkIns: number }[];
  topEvents: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    capacity: number;
    bookings: number;
    checkIns: number;
    fillRate: number | null;
    averageRating: number | null;
  }[];
  generatedAt: string;
};

export type AttendancePredictions = {
  /** 'model' (trained), 'baseline' (too little history), 'none' (nothing upcoming). */
  method: 'model' | 'baseline' | 'none';
  trainedOn: number;
  showUpRate: number | null;
  predictions: {
    eventId: string;
    title: string;
    startsAt: string;
    capacity: number;
    bookingsSoFar: number;
    expectedBookings: number;
    expectedAttendance: number;
  }[];
};

/** GET /api/admin/analytics */
export const getAnalytics = () => apiFetch<AnalyticsOverview>(`${BASE}/analytics`);

/** GET /api/admin/analytics/predictions - needs the Python analytics service. */
export const getPredictions = () => apiFetch<AttendancePredictions>(`${BASE}/analytics/predictions`);

// --- The admin dashboard (overview, edit any event, bookings, halls, users, settings) ---
// Contract: backend/src/modules/admin/API.md, "Upgrade: the admin dashboard".

export type AdminOverview = {
  events: { all: number; pending: number; approved: number; rejected: number; cancelled: number; upcoming: number };
  users: { all: number; attendees: number; organizers: number; admins: number; inactive: number };
  bookings: { confirmed: number; thisWeek: number; checkIns: number };
  /** Names organizers typed under "Other" - candidates for real categories. */
  customCategories: CustomCategoryName[];
  recentBookings: {
    id: string;
    status: 'CONFIRMED' | 'CANCELLED';
    createdAt: string;
    user: { fullName: string };
    event: { id: string; title: string };
  }[];
  recentUsers: { id: string; fullName: string; role: UserRole; createdAt: string }[];
  nextEvents: {
    id: string;
    title: string;
    startsAt: string;
    capacity: number;
    seatsTaken: number;
    category: { id: string; name: string; isOther?: boolean };
    venue: { name: string } | null;
  }[];
};

export type CustomCategoryName = { name: string; count: number };
export type AdminVenue = Venue & { eventCount: number };
export type AdminBooking = {
  id: string;
  status: 'CONFIRMED' | 'CANCELLED';
  checkedInAt: string | null;
  createdAt: string;
  user: { id: string; fullName: string; email: string };
};

/** Everything the admin can change from the dashboard (GET/PUT /api/admin/settings). */
export type SiteSettings = {
  attendeeRegistrationOpen: boolean;
  organizerRegistrationOpen: boolean;
  maxFilesPerEvent: number;
  maxFileSizeMB: number;
  bannerEnabled: boolean;
  bannerTextAr: string;
  bannerTextEn: string;
};

/** GET /api/admin/overview */
export const getOverview = () => apiFetch<AdminOverview>(`${BASE}/overview`);

/** GET /api/admin/events/:id */
export const getEvent = (id: string) => apiFetch<{ event: AdminEvent }>(`${BASE}/events/${path(id)}`);

/** PATCH /api/admin/events/:id - edit any event. */
export const updateEvent = (id: string, input: EventInput) =>
  apiFetch<{ event: AdminEvent }>(`${BASE}/events/${path(id)}`, { method: 'PATCH', body: JSON.stringify(input) });

/** POST /api/admin/events/:id/reject with the reason the organizer will read. */
export const REJECT_REASON_MAX = 500;
export const rejectEventWithReason = (id: string, reason: string) =>
  apiFetch<{ event: AdminEvent }>(`${BASE}/events/${path(id)}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason.trim() || null }),
  });

/** Files on any event (lib/files.ts). */
export const adminFilesApi = filesApiFor(BASE);

/** GET /api/admin/events/:id/bookings */
export const listEventBookings = (id: string, params: { status?: 'CONFIRMED' | 'CANCELLED' | ''; page?: number; limit?: number }) =>
  apiFetch<{
    event: { id: string; title: string; capacity: number };
    bookings: AdminBooking[];
    summary: { confirmed: number; checkedIn: number };
    pagination: Pagination;
  }>(`${BASE}/events/${path(id)}/bookings${toQuery(params)}`);

/** POST /api/admin/bookings/:id/cancel - tells the attendee, frees the seat for the waitlist. */
export const cancelBooking = (id: string) =>
  apiFetch<{ booking: { id: string; status: 'CANCELLED' } }>(`${BASE}/bookings/${path(id)}/cancel`, { method: 'POST' });

// --- Halls ---
export type VenueInput = { name: string; building: string | null; location: string | null; capacity: number };
export const listVenues = () => apiFetch<{ venues: AdminVenue[] }>(`${BASE}/venues`);
export const createVenue = (input: VenueInput) =>
  apiFetch<{ venue: AdminVenue }>(`${BASE}/venues`, { method: 'POST', body: JSON.stringify(input) });
export const updateVenue = (id: string, input: Partial<VenueInput>) =>
  apiFetch<{ venue: AdminVenue }>(`${BASE}/venues/${path(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
export const deleteVenue = (id: string) => apiFetch<{ deleted: boolean }>(`${BASE}/venues/${path(id)}`, { method: 'DELETE' });

// --- Users: edit and set a password ---
export type UserEdit = { fullName?: string; email?: string; phone?: string | null; organization?: string | null };
export const updateUser = (id: string, input: UserEdit) =>
  apiFetch<{ user: PublicUser }>(`${BASE}/users/${path(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
export const setUserPassword = (id: string, password: string) =>
  apiFetch<{ updated: boolean }>(`${BASE}/users/${path(id)}/password`, { method: 'POST', body: JSON.stringify({ password }) });

// --- "Other" names -> real categories ---
export const listCustomCategories = () => apiFetch<{ names: CustomCategoryName[] }>(`${BASE}/categories/custom`);
export const promoteCategory = (name: string) =>
  apiFetch<{ category: AdminCategory; moved: number }>(`${BASE}/categories/promote`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });

// --- Site settings ---
export const getSettings = () => apiFetch<{ settings: SiteSettings }>(`${BASE}/settings`);
export const saveSettings = (changes: Partial<SiteSettings>) =>
  apiFetch<{ settings: SiteSettings }>(`${BASE}/settings`, { method: 'PUT', body: JSON.stringify(changes) });
