// HTTP layer for halls (venues). All validation here (CLAUDE.md rule 5).
// Mounted at /api/admin/venues behind requireAuth + requireRole('ADMIN').
const { ok, fail } = require('../../lib/response');
const { isNonEmptyString } = require('../../lib/validate');
const { isUuid } = require('./params');
const venuesService = require('./venues.service');

const MAX_NAME = 100;
const MAX_TEXT = 120;
const MAX_CAPACITY = 100000;

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/** Reads { name, building, location, capacity }; on create all of name and capacity are required. */
function readVenueBody(body, { partial }) {
  const values = {};
  if (!partial || has(body, 'name')) {
    if (!isNonEmptyString(body.name) || body.name.trim().length > MAX_NAME) {
      return { error: ['name is required (max 100 characters)', 'INVALID_NAME'] };
    }
    values.name = body.name.trim();
  }
  for (const key of ['building', 'location']) {
    if (!has(body, key)) continue;
    const value = body[key];
    if (value === null || value === '') values[key] = null;
    else if (typeof value === 'string' && value.trim().length <= MAX_TEXT) values[key] = value.trim() || null;
    else return { error: [`${key} must be at most ${MAX_TEXT} characters`, 'INVALID_VENUE'] };
  }
  if (!partial || has(body, 'capacity')) {
    if (!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > MAX_CAPACITY) {
      return { error: ['capacity must be a whole number from 1', 'INVALID_CAPACITY'] };
    }
    values.capacity = body.capacity;
  }
  if (partial && Object.keys(values).length === 0) return { error: ['Nothing to change', 'INVALID_VENUE'] };
  return { values };
}

async function list(req, res, next) {
  try {
    return ok(res, { venues: await venuesService.listVenues() });
  } catch (e) {
    return next(e);
  }
}

async function create(req, res, next) {
  const { values, error } = readVenueBody(req.body || {}, { partial: false });
  if (error) return fail(res, error[0], 422, error[1]);
  try {
    return ok(res, { venue: await venuesService.createVenue(values) }, 201);
  } catch (e) {
    return next(e);
  }
}

async function update(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Venue not found', 404, 'VENUE_NOT_FOUND');
  const { values, error } = readVenueBody(req.body || {}, { partial: true });
  if (error) return fail(res, error[0], 422, error[1]);
  try {
    return ok(res, { venue: await venuesService.updateVenue(req.params.id, values) });
  } catch (e) {
    return next(e);
  }
}

async function remove(req, res, next) {
  if (!isUuid(req.params.id)) return fail(res, 'Venue not found', 404, 'VENUE_NOT_FOUND');
  try {
    await venuesService.deleteVenue(req.params.id);
    return ok(res, { deleted: true });
  } catch (e) {
    return next(e);
  }
}

module.exports = { list, create, update, remove };
