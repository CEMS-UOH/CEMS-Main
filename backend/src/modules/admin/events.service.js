// FR-17 (approve/reject) and the event half of FR-22 (permanent delete).
// listEvents is NOT in the task's FR list, but is added for the same reason as the organizer
// module's list endpoint: FR-17 cannot be used at all if the admin has no way to find out
// which events are PENDING. See the PR description.
// OWNER: Role 3. Input is already validated by the controller.
const prisma = require('../../lib/prisma');
const { HttpError } = require('../../lib/response');
const { EVENT_SELECT, toPublicEvent } = require('./shapes');
// One set of event rules: the admin edits with the same checks as the organizer's form.
const organizerRules = require('../organizer/events.service');
const { promoteFromWaitlist } = require('../attendee/waitlist.service');

const NOT_FOUND = () => new HttpError(404, 'Event not found', 'EVENT_NOT_FOUND');

const NOT_PENDING = () =>
  new HttpError(409, 'Only a PENDING event can be approved or rejected', 'EVENT_NOT_PENDING');

// Same reason as BOOKING_TX_OPTIONS in attendee/bookings.service.js: four round trips to a
// database far from the API can pass Prisma's 5 s default.
const DECISION_TX_OPTIONS = { timeout: 30000, maxWait: 10000 };

// What the organizer is told, by decision. The UI shows these by `type` in the reader's
// language; title is the event title and body is the stored English fallback.
const DECISIONS = {
  APPROVED: { type: 'EVENT_APPROVED', verb: 'approved' },
  REJECTED: { type: 'EVENT_REJECTED', verb: 'rejected' },
};

/**
 * FR-17: approve or reject a PENDING event, and tell its organizer in the same transaction.
 * The status change is conditional on the event still being PENDING, so two admins deciding
 * at the same moment cannot both succeed (and the organizer is never notified twice).
 */
async function decide(eventId, status, reason = null) {
  const { type, verb } = DECISIONS[status];
  return prisma.$transaction(async (tx) => {
    const current = await tx.event.findUnique({
      where: { id: eventId },
      select: { id: true, title: true, status: true, organizerId: true },
    });
    if (!current) throw NOT_FOUND();
    if (current.status !== 'PENDING') throw NOT_PENDING();

    const { count } = await tx.event.updateMany({
      where: { id: eventId, status: 'PENDING' },
      // A rejection keeps its reason for the organizer; an approval clears any old one.
      data: { status, rejectionReason: status === 'REJECTED' ? reason : null },
    });
    if (count === 0) throw NOT_PENDING();

    await tx.notification.create({
      data: {
        userId: current.organizerId,
        type,
        title: current.title,
        body: `Your event "${current.title}" (id: ${current.id}) was ${verb} by an admin.${reason ? ` Reason: ${reason}` : ''}`,
      },
    });

    const event = await tx.event.findUnique({ where: { id: eventId }, select: EVENT_SELECT });
    return toPublicEvent(event);
  }, DECISION_TX_OPTIONS);
}

/** FR-17 */
const approveEvent = (eventId) => decide(eventId, 'APPROVED');

/** FR-17 */
const rejectEvent = (eventId, reason) => decide(eventId, 'REJECTED', reason);

/**
 * FR-22: permanent delete of ANY event, any status, any owner. Unlike the organizer's own
 * FR-12 delete, admin override is not blocked by existing bookings - Registration.event and
 * Feedback.event both cascade, so they are removed along with the event.
 */
async function deleteEvent(eventId) {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (!event) throw NOT_FOUND();
  await prisma.event.delete({ where: { id: eventId } });
}

/** Not in the FR list - see the file header note. */
async function listEvents({ status, organizerId, page, limit }) {
  const where = { ...(status ? { status } : {}), ...(organizerId ? { organizerId } : {}) };
  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      select: EVENT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.event.count({ where }),
  ]);
  return {
    events: events.map(toPublicEvent),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const EDITABLE_FIELDS = ['title', 'description', 'startsAt', 'endsAt', 'capacity', 'categoryId', 'imageUrl', 'attachments', 'customCategory'];

async function getEvent(eventId) {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: EVENT_SELECT });
  if (!event) throw NOT_FOUND();
  return toPublicEvent(event);
}

async function assertExists(eventId) {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (!event) throw NOT_FOUND();
}

/**
 * The admin edits any event, whatever its status or owner. Same rules as the organizer's
 * form (capacity within the hall and above the seats taken, "Other" needs a name), except the
 * admin may correct an event that has already started - so only the order of the dates is
 * checked, not that they are in the future. Status changes go through approve/reject/delete.
 */
async function editAnyEvent(eventId, changes) {
  const current = await prisma.event.findUnique({ where: { id: eventId }, select: EVENT_SELECT });
  if (!current) throw NOT_FOUND();

  const startsAt = has(changes, 'startsAt') ? changes.startsAt : current.startsAt;
  const endsAt = has(changes, 'endsAt') ? changes.endsAt : current.endsAt;
  if (startsAt >= endsAt) throw new HttpError(422, 'startsAt must be before endsAt', 'INVALID_DATES');

  const venue = has(changes, 'venueId') ? await organizerRules.loadVenue(changes.venueId) : current.venue;
  let next = changes;
  if (has(changes, 'categoryId') || has(changes, 'customCategory')) {
    const category = has(changes, 'categoryId') ? await organizerRules.loadCategory(changes.categoryId) : current.category;
    const typed = has(changes, 'customCategory') ? changes.customCategory : current.customCategory;
    next = { ...changes, customCategory: organizerRules.resolveCustomCategory(category, typed) };
  }
  const capacity = has(next, 'capacity') ? next.capacity : current.capacity;
  organizerRules.checkCapacity(capacity, venue, current._count.registrations);

  const data = {};
  for (const key of EDITABLE_FIELDS) if (has(next, key)) data[key] = next[key];
  if (has(next, 'venueId')) data.venueId = next.venueId || null;

  if (current.status === 'APPROVED' && capacity > current.capacity) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
      await tx.event.update({ where: { id: eventId }, data });
      await promoteFromWaitlist(tx, eventId);
      return toPublicEvent(await tx.event.findUnique({ where: { id: eventId }, select: EVENT_SELECT }));
    }, DECISION_TX_OPTIONS);
  }
  return toPublicEvent(await prisma.event.update({ where: { id: eventId }, data, select: EVENT_SELECT }));
}

module.exports = { approveEvent, rejectEvent, deleteEvent, listEvents, editAnyEvent, assertExists, getEvent };
