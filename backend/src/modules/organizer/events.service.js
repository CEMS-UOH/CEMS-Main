// Organizer's own events: FR-10 (create), FR-11 (edit), FR-12 (delete), FR-13 (capacity rules
// shared by both), FR-16 (image/attachment URLs - validated in the controller, stored here).
//
// listOwnEvents/getOwnEvent are NOT in the task's FR list, but FR-11, FR-12 and FR-14 are
// unusable without some way for the organizer to discover their own event ids - see the PR
// description for this note.
//
// OWNER: Role 3. Input format (types, string lengths, URL shape) is already validated by the
// controller; this file enforces the rules that need the database: ownership, that the chosen
// venue/category actually exist, FR-13's capacity bounds, and the edit/delete timing windows.
const prisma = require('../../lib/prisma');
const { HttpError } = require('../../lib/response');
const { EVENT_SELECT, toPublicEvent } = require('./shapes');
// Raising the capacity of an approved event hands the new seats to its waitlist.
const { promoteFromWaitlist } = require('../attendee/waitlist.service');

const WAITLIST_TX_OPTIONS = { timeout: 30000, maxWait: 10000 };

const EDITABLE_FIELDS = [
  'title',
  'description',
  'startsAt',
  'endsAt',
  'capacity',
  'categoryId',
  'imageUrl',
  'attachments',
  'customCategory',
];

const NOT_FOUND = () => new HttpError(404, 'Event not found', 'EVENT_NOT_FOUND');
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/** FR-13. `venue` is null when the event has no venue chosen. */
function checkCapacity(capacity, venue, confirmedBookings) {
  if (venue && capacity > venue.capacity) {
    throw new HttpError(
      422,
      `Capacity cannot exceed the venue's capacity (${venue.capacity})`,
      'CAPACITY_EXCEEDS_VENUE'
    );
  }
  if (capacity < confirmedBookings) {
    throw new HttpError(
      422,
      `Capacity cannot be lower than the ${confirmedBookings} seat(s) already booked`,
      'CAPACITY_BELOW_BOOKED'
    );
  }
}

/** startsAt/endsAt must be well-ordered and in the future - shared by create and edit. */
function checkDates(startsAt, endsAt, now = new Date()) {
  if (startsAt <= now) {
    throw new HttpError(422, 'startsAt must be in the future', 'INVALID_DATES');
  }
  if (startsAt >= endsAt) {
    throw new HttpError(422, 'startsAt must be before endsAt', 'INVALID_DATES');
  }
}

/**
 * "Other" needs the organizer's own name for it; any other category clears that name.
 * Returns the value to store.
 */
function resolveCustomCategory(category, customCategory) {
  if (!category.isOther) return null;
  if (!customCategory) {
    throw new HttpError(422, 'Name your category when you choose "Other"', 'CUSTOM_CATEGORY_REQUIRED');
  }
  return customCategory;
}

async function loadCategory(categoryId) {
  const category = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!category) throw new HttpError(422, 'Unknown category', 'INVALID_CATEGORY');
  return category;
}

/** `venueId` is optional - a falsy value means "no venue". */
async function loadVenue(venueId) {
  if (!venueId) return null;
  const venue = await prisma.venue.findUnique({ where: { id: venueId } });
  if (!venue) throw new HttpError(422, 'Unknown venue', 'INVALID_VENUE');
  return venue;
}

// How many requests an Organizer may have waiting for an Admin before any of their events
// has ever been approved. Organizers can sign themselves up, so this keeps a new or throwaway
// account from filling the Admin's queue. The first approval is what lifts the limit.
const MAX_PENDING_BEFORE_FIRST_APPROVAL = 1;

/**
 * Refuses a new request from an Organizer who has nothing approved yet and already has one
 * waiting. A rejected or deleted request frees the slot. This is a courtesy limit, not a
 * lock: two requests sent in the same instant could both pass, which is harmless here.
 */
async function checkRequestLimit(organizerId) {
  const rows = await prisma.event.groupBy({
    by: ['status'],
    where: { organizerId, status: { in: ['PENDING', 'APPROVED'] } },
    _count: { _all: true },
  });
  const count = (status) => rows.find((row) => row.status === status)?._count._all ?? 0;

  if (count('APPROVED') === 0 && count('PENDING') >= MAX_PENDING_BEFORE_FIRST_APPROVAL) {
    throw new HttpError(
      409,
      'You already have a request awaiting approval. You can send more once it is approved.',
      'PENDING_LIMIT_REACHED'
    );
  }
}

/** FR-10: always PENDING, always organised by the session user - never from the client. */
async function createEvent({
  organizerId,
  title,
  description,
  startsAt,
  endsAt,
  capacity,
  venueId,
  categoryId,
  imageUrl,
  attachments,
  customCategory,
}) {
  checkDates(startsAt, endsAt);
  await checkRequestLimit(organizerId);
  const category = await loadCategory(categoryId);
  const venue = await loadVenue(venueId);
  checkCapacity(capacity, venue, 0); // a brand new event has no bookings yet

  const event = await prisma.event.create({
    data: {
      title,
      description,
      startsAt,
      endsAt,
      capacity,
      venueId: venueId || null,
      categoryId,
      imageUrl: imageUrl || null,
      attachments: attachments || [],
      customCategory: resolveCustomCategory(category, customCategory),
      organizerId,
      status: 'PENDING',
    },
    select: EVENT_SELECT,
  });
  return toPublicEvent(event);
}

/**
 * FR-11: edit the organizer's own event. `changes` holds only the fields the client actually
 * sent (a partial update) - anything not present keeps its current value.
 * Someone else's event is reported as not found, same as the attendee module's pattern.
 */
async function editEvent(organizerId, eventId, changes) {
  const current = await prisma.event.findUnique({
    where: { id: eventId },
    select: { ...EVENT_SELECT, organizerId: true },
  });
  if (!current || current.organizerId !== organizerId) throw NOT_FOUND();

  // A rejected request can be fixed here, then sent again with POST /:id/resubmit.
  if (!['PENDING', 'APPROVED', 'REJECTED'].includes(current.status)) {
    throw new HttpError(409, 'This event can no longer be edited', 'EVENT_NOT_EDITABLE');
  }
  if (current.startsAt <= new Date()) {
    throw new HttpError(409, 'This event has already started', 'EVENT_ALREADY_STARTED');
  }

  const nextStartsAt = has(changes, 'startsAt') ? changes.startsAt : current.startsAt;
  const nextEndsAt = has(changes, 'endsAt') ? changes.endsAt : current.endsAt;
  checkDates(nextStartsAt, nextEndsAt);

  let venue = current.venue;
  if (has(changes, 'venueId')) venue = await loadVenue(changes.venueId);
  // The category (or its "Other" name) changed: work out the name to keep.
  if (has(changes, 'categoryId') || has(changes, 'customCategory')) {
    const category = has(changes, 'categoryId') ? await loadCategory(changes.categoryId) : current.category;
    const typed = has(changes, 'customCategory') ? changes.customCategory : current.customCategory;
    changes = { ...changes, customCategory: resolveCustomCategory(category, typed) };
  }

  const nextCapacity = has(changes, 'capacity') ? changes.capacity : current.capacity;
  const confirmedBookings = await prisma.registration.count({
    where: { eventId, status: 'CONFIRMED' },
  });
  checkCapacity(nextCapacity, venue, confirmedBookings);

  const data = {};
  for (const key of EDITABLE_FIELDS) {
    if (has(changes, key)) data[key] = changes[key];
  }
  if (has(changes, 'venueId')) data.venueId = changes.venueId || null;

  // More seats on an approved event: give them to the people waiting, in the same
  // transaction (and under the same event lock as booking), so nobody else takes them first.
  if (current.status === 'APPROVED' && nextCapacity > current.capacity) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
      await tx.event.update({ where: { id: eventId }, data });
      await promoteFromWaitlist(tx, eventId);
      return toPublicEvent(await tx.event.findUnique({ where: { id: eventId }, select: EVENT_SELECT }));
    }, WAITLIST_TX_OPTIONS);
  }

  const updated = await prisma.event.update({ where: { id: eventId }, data, select: EVENT_SELECT });
  return toPublicEvent(updated);
}

/** FR-12: only the organizer's own event, only before it starts, never with confirmed bookings. */
async function deleteEvent(organizerId, eventId) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, organizerId: true, startsAt: true },
  });
  if (!event || event.organizerId !== organizerId) throw NOT_FOUND();

  if (event.startsAt <= new Date()) {
    throw new HttpError(
      409,
      'An event that has already started cannot be deleted',
      'EVENT_ALREADY_STARTED'
    );
  }

  const confirmedBookings = await prisma.registration.count({
    where: { eventId, status: 'CONFIRMED' },
  });
  if (confirmedBookings > 0) {
    throw new HttpError(
      409,
      'This event has confirmed bookings and cannot be deleted',
      'EVENT_HAS_BOOKINGS'
    );
  }

  await prisma.event.delete({ where: { id: eventId } });
}

/** Not in the FR list - see the file header note. */
async function listOwnEvents({ organizerId, status, page, limit }) {
  const where = { organizerId, ...(status ? { status } : {}) };
  const [events, total, byStatus] = await Promise.all([
    prisma.event.findMany({
      where,
      select: EVENT_SELECT,
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.event.count({ where }),
    // The dashboard's counters (and the new-organizer request limit) come with the list, in
    // the same round trip, instead of one request per status.
    prisma.event.groupBy({ by: ['status'], where: { organizerId }, _count: { _all: true } }),
  ]);
  const count = (s) => byStatus.find((row) => row.status === s)?._count._all ?? 0;
  return {
    events: events.map((e) => toPublicEvent(e)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    totals: {
      all: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      pending: count('PENDING'),
      approved: count('APPROVED'),
      rejected: count('REJECTED'),
      cancelled: count('CANCELLED'),
    },
  };
}

/** Not in the FR list - see the file header note. */
async function getOwnEvent(organizerId, eventId) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { ...EVENT_SELECT, organizerId: true },
  });
  if (!event || event.organizerId !== organizerId) throw NOT_FOUND();
  const { organizerId: _drop, ...publicFields } = event;
  return toPublicEvent(publicFields);
}

/** The organizer's own event, or not found (someone else's event looks the same as none). */
async function loadOwn(organizerId, eventId, select) {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { ...select, organizerId: true } });
  if (!event || event.organizerId !== organizerId) throw NOT_FOUND();
  return event;
}

/** A rejected request, fixed by the organizer, goes back to the admin as PENDING. */
async function resubmitEvent(organizerId, eventId) {
  const event = await loadOwn(organizerId, eventId, { status: true, startsAt: true });
  if (event.status !== 'REJECTED') {
    throw new HttpError(409, 'Only a rejected request can be sent again', 'EVENT_NOT_REJECTED');
  }
  if (event.startsAt <= new Date()) {
    throw new HttpError(409, 'This event has already started', 'EVENT_ALREADY_STARTED');
  }
  await checkRequestLimit(organizerId);
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, status: 'REJECTED' },
    data: { status: 'PENDING', rejectionReason: null },
  });
  if (count === 0) throw new HttpError(409, 'Only a rejected request can be sent again', 'EVENT_NOT_REJECTED');
  return getOwnEvent(organizerId, eventId);
}

// A message goes to every seat holder at once, so a slip of the finger must not become ten
// notifications. Kept in memory (per server process): MESSAGE_LIMIT per event per day.
const MESSAGE_LIMIT = 5;
const MESSAGE_WINDOW_MS = 24 * 60 * 60 * 1000;
const sentMessages = new Map(); // eventId -> [timestamps]

/** Sends a notification to everyone holding a confirmed seat. Returns how many were sent. */
async function messageAttendees(organizerId, eventId, text, now = new Date()) {
  const event = await loadOwn(organizerId, eventId, { title: true, status: true, endsAt: true });
  if (event.status !== 'APPROVED' || event.endsAt <= now) {
    throw new HttpError(409, 'Messages can be sent for an approved event that has not ended', 'EVENT_NOT_MESSAGEABLE');
  }
  const recent = (sentMessages.get(eventId) || []).filter((t) => now - t < MESSAGE_WINDOW_MS);
  if (recent.length >= MESSAGE_LIMIT) {
    throw new HttpError(429, 'Too many messages for this event today', 'MESSAGE_LIMIT_REACHED');
  }

  const seats = await prisma.registration.findMany({
    where: { eventId, status: 'CONFIRMED' },
    select: { userId: true },
  });
  if (seats.length === 0) throw new HttpError(409, 'Nobody holds a seat yet', 'NO_ATTENDEES');

  await prisma.notification.createMany({
    data: seats.map(({ userId }) => ({ userId, type: 'EVENT_MESSAGE', title: event.title, body: text })),
  });
  sentMessages.set(eventId, [...recent, now]);
  return { sent: seats.length };
}

/** Files can be added or removed while the event itself can still be edited. */
async function assertFilesEditable(organizerId, eventId) {
  const event = await loadOwn(organizerId, eventId, { status: true, startsAt: true });
  if (!['PENDING', 'APPROVED', 'REJECTED'].includes(event.status) || event.startsAt <= new Date()) {
    throw new HttpError(409, 'This event can no longer be edited', 'EVENT_NOT_EDITABLE');
  }
}

/** The organizer dashboard's numbers, in one round of parallel queries. */
async function organizerStats(organizerId, now = new Date()) {
  const mine = { organizerId };
  const ended = { organizerId, status: 'APPROVED', endsAt: { lte: now } };
  const [byStatus, upcoming, confirmed, checkedIn, endedConfirmed, endedCheckedIn, ratings, next] =
    await Promise.all([
      prisma.event.groupBy({ by: ['status'], where: mine, _count: { _all: true } }),
      prisma.event.count({ where: { organizerId, status: 'APPROVED', startsAt: { gt: now } } }),
      prisma.registration.count({ where: { status: 'CONFIRMED', event: mine } }),
      prisma.registration.count({ where: { status: 'CONFIRMED', checkedInAt: { not: null }, event: mine } }),
      prisma.registration.count({ where: { status: 'CONFIRMED', event: ended } }),
      prisma.registration.count({ where: { status: 'CONFIRMED', checkedInAt: { not: null }, event: ended } }),
      prisma.feedback.aggregate({ where: { event: mine }, _avg: { rating: true }, _count: { _all: true } }),
      prisma.event.findFirst({
        where: { organizerId, status: 'APPROVED', startsAt: { gt: now } },
        orderBy: { startsAt: 'asc' },
        select: EVENT_SELECT,
      }),
    ]);
  const count = (status) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
  const average = ratings._avg.rating;
  return {
    events: {
      all: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      pending: count('PENDING'),
      approved: count('APPROVED'),
      rejected: count('REJECTED'),
      cancelled: count('CANCELLED'),
      upcoming,
    },
    bookings: { confirmed, checkedIn },
    // Of the seats at events that are over, the share whose holder was checked in.
    attendanceRate: endedConfirmed > 0 ? endedCheckedIn / endedConfirmed : null,
    rating: { average: average === null ? null : Math.round(average * 10) / 10, count: ratings._count._all },
    nextEvent: next ? toPublicEvent(next, now) : null,
  };
}

module.exports = {
  createEvent,
  editEvent,
  deleteEvent,
  listOwnEvents,
  getOwnEvent,
  resubmitEvent,
  messageAttendees,
  assertFilesEditable,
  organizerStats,
  // Shared with the admin module (same rules when an admin edits any event).
  checkDates,
  checkCapacity,
  loadCategory,
  loadVenue,
  resolveCustomCategory,
};
