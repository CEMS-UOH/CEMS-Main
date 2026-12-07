// HTTP layer for FR-17 and the event half of FR-22. All request validation happens HERE
// (CLAUDE.md rule 5). requireAuth + requireRole('ADMIN') run first (admin/index.js).
const { ok, fail } = require('../../lib/response');
const { isUuid, parsePositiveInt } = require('./params');
const eventsService = require('./events.service');
const bookingsService = require('./bookings.service');
const eventFiles = require('../../lib/eventFiles');
// Same field rules as the organizer's own form - one definition of a valid event.
const { readEventBody } = require('../organizer/events.controller');

const MAX_REASON_LENGTH = 500;
const BOOKING_STATUSES = ['CONFIRMED', 'CANCELLED'];

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const EVENT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];

/** GET /api/admin/events?status=&organizerId=&page=&limit= - not in the FR list, see events.service.js */
async function list(req, res, next) {
  const { status, organizerId, page, limit } = req.query;

  if (status !== undefined && !EVENT_STATUSES.includes(status)) {
    return fail(res, 'status must be a real event status', 422, 'INVALID_FILTER');
  }
  if (organizerId !== undefined && !isUuid(organizerId)) {
    return fail(res, 'organizerId must be a user id', 422, 'INVALID_FILTER');
  }
  const pageNumber = parsePositiveInt(page, 1);
  const pageSize = parsePositiveInt(limit, DEFAULT_PAGE_SIZE);
  if (pageNumber === null || pageSize === null || pageSize > MAX_PAGE_SIZE) {
    return fail(
      res,
      `page must be 1 or more and limit between 1 and ${MAX_PAGE_SIZE}`,
      422,
      'INVALID_PAGINATION'
    );
  }

  try {
    const result = await eventsService.listEvents({
      status,
      organizerId,
      page: pageNumber,
      limit: pageSize,
    });
    return ok(res, result);
  } catch (e) {
    return next(e);
  }
}

/** POST /api/admin/events/:id/approve */
async function approve(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  try {
    const event = await eventsService.approveEvent(req.params.id);
    return ok(res, { event });
  } catch (e) {
    return next(e);
  }
}

/** POST /api/admin/events/:id/reject { reason? } - the reason is shown to the organizer. */
async function reject(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  const raw = req.body?.reason;
  if (raw !== undefined && raw !== null && (typeof raw !== 'string' || raw.trim().length > MAX_REASON_LENGTH)) {
    return fail(res, 'reason must be at most 500 characters', 422, 'INVALID_REASON');
  }
  const reason = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  try {
    const event = await eventsService.rejectEvent(req.params.id, reason);
    return ok(res, { event });
  } catch (e) {
    return next(e);
  }
}

/** DELETE /api/admin/events/:id */
async function remove(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  try {
    await eventsService.deleteEvent(req.params.id);
    return ok(res, { deleted: true });
  } catch (e) {
    return next(e);
  }
}

/** GET /api/admin/events/:id - one event, for the admin's edit screen. */
async function details(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  try {
    return ok(res, { event: await eventsService.getEvent(req.params.id) });
  } catch (e) {
    return next(e);
  }
}

/** PATCH /api/admin/events/:id - the admin edits any event, any status, any owner. */
async function update(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  const { values, error } = readEventBody(req.body || {}, { partial: true });
  if (error) return fail(res, error[0], 422, error[1]);
  if (Object.keys(values).length === 0) return fail(res, 'Nothing to change', 422, 'INVALID_TITLE');
  try {
    return ok(res, { event: await eventsService.editAnyEvent(req.params.id, values) });
  } catch (e) {
    return next(e);
  }
}

/** GET /api/admin/events/:id/bookings?status=&page=&limit= */
async function bookings(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  const { status, page, limit } = req.query;
  if (status !== undefined && !BOOKING_STATUSES.includes(status)) {
    return fail(res, 'status must be CONFIRMED or CANCELLED', 422, 'INVALID_FILTER');
  }
  const pageNumber = parsePositiveInt(page, 1);
  const pageSize = parsePositiveInt(limit, DEFAULT_PAGE_SIZE);
  if (pageNumber === null || pageSize === null || pageSize > MAX_PAGE_SIZE) {
    return fail(res, `page must be 1 or more and limit between 1 and ${MAX_PAGE_SIZE}`, 422, 'INVALID_PAGINATION');
  }
  try {
    return ok(res, await bookingsService.listEventBookings(req.params.id, { status, page: pageNumber, limit: pageSize }));
  } catch (e) {
    return next(e);
  }
}

/** POST /api/admin/events/:id/files - see lib/eventFiles.js */
async function uploadFile(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  try {
    await eventsService.assertExists(req.params.id);
    return ok(res, { file: await eventFiles.addFile(req.params.id, req.body) }, 201);
  } catch (e) {
    return next(e);
  }
}

/** DELETE /api/admin/events/:id/files/:fileId */
async function deleteFile(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Event not found', 404, 'EVENT_NOT_FOUND');
  if (!isUuid(req.params.fileId)) return fail(res, 'File not found', 404, 'FILE_NOT_FOUND');
  try {
    await eventFiles.removeFile(req.params.id, req.params.fileId);
    return ok(res, { deleted: true });
  } catch (e) {
    return next(e);
  }
}

module.exports = { list, approve, reject, remove, details, update, bookings, uploadFile, deleteFile };
