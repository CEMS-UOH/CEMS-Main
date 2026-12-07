// The admin's view of the bookings of any event, and cancelling one on someone's behalf.
// OWNER: Role 3 (Leader override). Input is already validated by the controllers.
const prisma = require('../../lib/prisma');
const { HttpError } = require('../../lib/response');
// A seat the admin frees goes to the first person waiting, same as an attendee's own cancel.
const { promoteFromWaitlist } = require('../attendee/waitlist.service');

const TX_OPTIONS = { timeout: 30000, maxWait: 10000 };

const BOOKING_SELECT = {
  id: true,
  status: true,
  checkedInAt: true,
  createdAt: true,
  user: { select: { id: true, fullName: true, email: true } },
};

async function listEventBookings(eventId, { status, page, limit }) {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true, title: true, capacity: true } });
  if (!event) throw new HttpError(404, 'Event not found', 'EVENT_NOT_FOUND');

  const where = { eventId, ...(status ? { status } : {}) };
  const [bookings, total, confirmed, checkedIn] = await Promise.all([
    prisma.registration.findMany({
      where,
      select: BOOKING_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.registration.count({ where }),
    prisma.registration.count({ where: { eventId, status: 'CONFIRMED' } }),
    prisma.registration.count({ where: { eventId, status: 'CONFIRMED', checkedInAt: { not: null } } }),
  ]);
  return {
    event,
    bookings,
    summary: { confirmed, checkedIn },
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/**
 * Cancels a confirmed booking, frees the seat for the waitlist and tells the attendee - all in
 * one transaction under the event's row lock (the same lock booking takes), so the freed seat
 * cannot be taken twice.
 */
async function cancelBooking(registrationId) {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.registration.findUnique({
      where: { id: registrationId },
      select: { id: true, status: true, checkedInAt: true, userId: true, eventId: true, event: { select: { title: true } } },
    });
    if (!booking) throw new HttpError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.status !== 'CONFIRMED') throw new HttpError(409, 'This booking is already cancelled', 'ALREADY_CANCELLED');
    if (booking.checkedInAt) throw new HttpError(409, 'This attendee was already checked in', 'ALREADY_CHECKED_IN');

    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${booking.eventId} FOR UPDATE`;
    const { count } = await tx.registration.updateMany({
      where: { id: registrationId, status: 'CONFIRMED' },
      data: { status: 'CANCELLED' },
    });
    if (count === 0) throw new HttpError(409, 'This booking is already cancelled', 'ALREADY_CANCELLED');

    await tx.notification.create({
      data: {
        userId: booking.userId,
        type: 'SYSTEM',
        title: booking.event.title,
        body: `Your booking for "${booking.event.title}" was cancelled by an admin.`,
      },
    });
    await promoteFromWaitlist(tx, booking.eventId);
    return { id: registrationId, status: 'CANCELLED' };
  }, TX_OPTIONS);
}

module.exports = { listEventBookings, cancelBooking };
