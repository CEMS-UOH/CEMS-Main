// The admin dashboard's own endpoints: the overview numbers, site settings, booking
// cancellation and halls routes are wired in admin/index.js. Validation here (rule 5).
const { ok, fail } = require('../../lib/response');
const prisma = require('../../lib/prisma');
const { getSettings, updateSettings, validateChanges } = require('../../lib/settings');
const { withDisplayCategory } = require('../../lib/eventCategory');
const { isUuid } = require('./params');
const bookingsService = require('./bookings.service');

const DAY = 24 * 60 * 60 * 1000;

/** GET /api/admin/overview - everything the dashboard's first screen shows, in one request. */
async function overview(req, res, next) {
  const now = new Date();
  try {
    const [
      eventsByStatus,
      upcoming,
      usersByRole,
      inactiveUsers,
      bookings,
      bookingsThisWeek,
      checkIns,
      customCategories,
      recentBookings,
      recentUsers,
      nextEvents,
    ] = await Promise.all([
      prisma.event.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.event.count({ where: { status: 'APPROVED', startsAt: { gt: now } } }),
      prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
      prisma.user.count({ where: { isActive: false } }),
      prisma.registration.count({ where: { status: 'CONFIRMED' } }),
      prisma.registration.count({ where: { status: 'CONFIRMED', createdAt: { gte: new Date(now - 7 * DAY) } } }),
      prisma.registration.count({ where: { status: 'CONFIRMED', checkedInAt: { not: null } } }),
      prisma.event.groupBy({
        by: ['customCategory'],
        where: { category: { isOther: true }, customCategory: { not: null } },
        _count: { _all: true },
      }),
      prisma.registration.findMany({
        select: {
          id: true,
          status: true,
          createdAt: true,
          user: { select: { fullName: true } },
          event: { select: { id: true, title: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.user.findMany({
        select: { id: true, fullName: true, role: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.event.findMany({
        where: { status: 'APPROVED', startsAt: { gt: now } },
        select: {
          id: true,
          title: true,
          startsAt: true,
          capacity: true,
          customCategory: true,
          category: { select: { id: true, name: true, isOther: true } },
          venue: { select: { name: true } },
          _count: { select: { registrations: { where: { status: 'CONFIRMED' } } } },
        },
        orderBy: { startsAt: 'asc' },
        take: 5,
      }),
    ]);

    const eventCount = (s) => eventsByStatus.find((r) => r.status === s)?._count._all ?? 0;
    const roleCount = (r) => usersByRole.find((row) => row.role === r)?._count._all ?? 0;

    return ok(res, {
      events: {
        all: eventsByStatus.reduce((sum, r) => sum + r._count._all, 0),
        pending: eventCount('PENDING'),
        approved: eventCount('APPROVED'),
        rejected: eventCount('REJECTED'),
        cancelled: eventCount('CANCELLED'),
        upcoming,
      },
      users: {
        all: usersByRole.reduce((sum, r) => sum + r._count._all, 0),
        attendees: roleCount('ATTENDEE'),
        organizers: roleCount('ORGANIZER'),
        admins: roleCount('ADMIN'),
        inactive: inactiveUsers,
      },
      bookings: { confirmed: bookings, thisWeek: bookingsThisWeek, checkIns },
      // Names organizers typed under "Other" that could become real categories.
      customCategories: customCategories
        .map((r) => ({ name: r.customCategory, count: r._count._all }))
        .sort((a, b) => b.count - a.count),
      recentBookings,
      recentUsers,
      nextEvents: nextEvents.map(({ _count, ...e }) => withDisplayCategory({ ...e, seatsTaken: _count.registrations })),
    });
  } catch (e) {
    return next(e);
  }
}

/** GET /api/admin/settings */
async function readSettings(req, res, next) {
  try {
    return ok(res, { settings: await getSettings() });
  } catch (e) {
    return next(e);
  }
}

/** PUT /api/admin/settings - a partial update; unknown keys and bad values are refused. */
async function writeSettings(req, res, next) {
  const { changes, error } = validateChanges(req.body);
  if (error) return fail(res, `Invalid setting: ${error}`, 422, 'INVALID_SETTING');
  try {
    return ok(res, { settings: await updateSettings(changes) });
  } catch (e) {
    return next(e);
  }
}

/** POST /api/admin/bookings/:id/cancel */
async function cancelBooking(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Booking not found', 404, 'BOOKING_NOT_FOUND');
  try {
    return ok(res, { booking: await bookingsService.cancelBooking(req.params.id) });
  } catch (e) {
    return next(e);
  }
}

module.exports = { overview, readSettings, writeSettings, cancelBooking };
