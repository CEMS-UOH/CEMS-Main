// The public shapes admin queries select through, for FR-17..FR-19, FR-21, FR-22.
// See API.md for the JSON contract.
const { PUBLIC_USER_FIELDS } = require('../../lib/userFields');
const { withDisplayCategory } = require('../../lib/eventCategory');
const { FILE_SELECT } = require('../../lib/eventFiles');

// Reused as-is: passwordHash is absent by construction, so it can never leak here either.
const USER_SELECT = PUBLIC_USER_FIELDS;

const VENUE_SELECT = { id: true, name: true, building: true, location: true, capacity: true };
const CATEGORY_SELECT = { id: true, name: true, description: true, isOther: true };

// Admin sees every event regardless of status, plus who organizes it and how to reach them
// (their own module-local concern - the attendee API deliberately never exposes an
// organizer's email or phone, but an admin deciding on a request genuinely needs them).
const EVENT_SELECT = {
  id: true,
  title: true,
  description: true,
  startsAt: true,
  endsAt: true,
  capacity: true,
  status: true,
  imageUrl: true,
  attachments: true,
  customCategory: true,
  rejectionReason: true,
  createdAt: true,
  files: { select: FILE_SELECT, orderBy: { createdAt: 'asc' } },
  organizer: {
    select: { id: true, fullName: true, email: true, phone: true, organization: true },
  },
  category: { select: CATEGORY_SELECT },
  venue: { select: VENUE_SELECT },
  _count: { select: { registrations: { where: { status: 'CONFIRMED' } } } },
};

function toPublicEvent(event) {
  const { _count, ...rest } = event;
  return withDisplayCategory({ ...rest, confirmedBookings: _count.registrations });
}

function toPublicCategory(category) {
  const { _count, ...rest } = category;
  return _count ? { ...rest, eventCount: _count.events } : rest;
}

module.exports = {
  USER_SELECT,
  VENUE_SELECT,
  CATEGORY_SELECT,
  EVENT_SELECT,
  toPublicEvent,
  toPublicCategory,
};
