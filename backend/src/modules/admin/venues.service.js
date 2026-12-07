// Halls and rooms (venues) - managed by the admin from the dashboard. OWNER: Role 3 (Leader
// override). Input is already validated by venues.controller.js.
const prisma = require('../../lib/prisma');
const { HttpError } = require('../../lib/response');
const { VENUE_SELECT } = require('./shapes');

const NOT_FOUND = () => new HttpError(404, 'Venue not found', 'VENUE_NOT_FOUND');

const toPublicVenue = ({ _count, ...venue }) => ({ ...venue, eventCount: _count?.events ?? 0 });

async function listVenues() {
  const venues = await prisma.venue.findMany({
    select: { ...VENUE_SELECT, _count: { select: { events: true } } },
    orderBy: { name: 'asc' },
  });
  return venues.map(toPublicVenue);
}

async function createVenue(values) {
  const venue = await prisma.venue.create({ data: values, select: VENUE_SELECT });
  return { ...venue, eventCount: 0 };
}

/**
 * A smaller capacity must still fit every approved, not-yet-ended event booked into the hall
 * (FR-13 says an event's capacity never exceeds its venue's).
 */
async function updateVenue(id, changes) {
  const existing = await prisma.venue.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw NOT_FOUND();

  if (changes.capacity !== undefined) {
    const biggest = await prisma.event.findFirst({
      where: { venueId: id, status: { in: ['PENDING', 'APPROVED'] }, endsAt: { gt: new Date() }, capacity: { gt: changes.capacity } },
      select: { capacity: true },
      orderBy: { capacity: 'desc' },
    });
    if (biggest) {
      throw new HttpError(
        409,
        `An upcoming event in this hall has ${biggest.capacity} seats`,
        'VENUE_CAPACITY_BELOW_EVENTS'
      );
    }
  }

  const venue = await prisma.venue.update({
    where: { id },
    data: changes,
    select: { ...VENUE_SELECT, _count: { select: { events: true } } },
  });
  return toPublicVenue(venue);
}

/** Refused while any event uses the hall - the event history must keep its place. */
async function deleteVenue(id) {
  const existing = await prisma.venue.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw NOT_FOUND();
  const inUse = await prisma.event.count({ where: { venueId: id } });
  if (inUse > 0) throw new HttpError(409, 'Events are held in this hall, so it cannot be deleted', 'VENUE_IN_USE');
  await prisma.venue.delete({ where: { id } });
}

module.exports = { listVenues, createVenue, updateVenue, deleteVenue };
