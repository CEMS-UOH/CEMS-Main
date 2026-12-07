// JSON shapes returned by the organizer and admin APIs.
// Mirrors backend/src/modules/organizer/API.md and backend/src/modules/admin/API.md -
// change these only when those contracts change.
import type { EventFile } from '@/lib/files';

export type { EventFile };

export type EventStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type BookingStatus = 'CONFIRMED' | 'CANCELLED';
export type UserRole = 'ATTENDEE' | 'ORGANIZER' | 'ADMIN';

export const EVENT_STATUSES: EventStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
export const BOOKING_STATUSES: BookingStatus[] = ['CONFIRMED', 'CANCELLED'];
export const USER_ROLES: UserRole[] = ['ATTENDEE', 'ORGANIZER', 'ADMIN'];

export type Pagination = { page: number; limit: number; total: number; totalPages: number };

export type Venue = {
  id: string;
  name: string;
  building: string | null;
  location: string | null;
  capacity: number;
};

/**
 * isOther marks the one "Other" category: an organizer who picks it names their own category
 * (EventBase.customCategory), and events show that name as `category.name`.
 */
export type Category = { id: string; name: string; description: string | null; isOther?: boolean };

/** GET /api/admin/categories adds how many events use each one. */
export type AdminCategory = Category & { eventCount: number };

type EventBase = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  status: EventStatus;
  imageUrl: string | null;
  attachments: string[];
  /** The organizer's own name for the "Other" category; null otherwise. */
  customCategory: string | null;
  /** Why the admin rejected the request; null unless REJECTED. */
  rejectionReason: string | null;
  /** Files attached to the event (download with fileUrl(id)). */
  files: EventFile[];
  createdAt: string;
  category: Category;
  venue: Venue | null;
};

export type OrganizerEvent = EventBase & {
  updatedAt: string;
  seatsTaken: number;
  seatsLeft: number;
  isFull: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** A rejected request that can be sent to the admin again. */
  canResubmit: boolean;
  /** Approved, not ended, and someone holds a seat: a message can reach them. */
  canMessage: boolean;
};

/** GET /api/organizer/stats - the organizer dashboard's numbers. */
export type OrganizerStats = {
  events: { all: number; pending: number; approved: number; rejected: number; cancelled: number; upcoming: number };
  bookings: { confirmed: number; checkedIn: number };
  /** Of the seats at events that are over, the share whose holder came (0..1); null if none ended. */
  attendanceRate: number | null;
  rating: { average: number | null; count: number };
  nextEvent: OrganizerEvent | null;
};

export type AdminEvent = EventBase & {
  /** phone / organization: how the admin reaches the person asking. Often null. */
  organizer: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    organization: string | null;
  };
  confirmedBookings: number;
};

export type Attendee = {
  id: string;
  status: BookingStatus;
  checkedInAt: string | null;
  createdAt: string;
  user: { id: string; fullName: string; email: string };
};

/** Body of POST /api/organizer/events; PATCH accepts the same fields. */
export type EventInput = {
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  categoryId: string;
  venueId: string | null;
  imageUrl: string | null;
  attachments: string[];
  /** Required when categoryId is the "Other" category; null otherwise. */
  customCategory: string | null;
};
