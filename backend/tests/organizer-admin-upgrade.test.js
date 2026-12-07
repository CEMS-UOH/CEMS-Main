// The organizer and admin upgrade: event files, the "Other" category, rejection reasons and
// resubmission, messages to attendees, organizer stats, and the admin dashboard (edit any
// event, halls, users, bookings, categories, site settings, overview). Prisma is mocked - same
// pattern as health.test.js; $transaction runs its callback against the same mock.
jest.mock('../src/lib/prisma', () => ({
  user: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), create: jest.fn(), groupBy: jest.fn(), count: jest.fn() },
  event: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    count: jest.fn(),
    groupBy: jest.fn(),
  },
  category: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
  venue: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  registration: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
  feedback: { aggregate: jest.fn() },
  notification: { create: jest.fn(), createMany: jest.fn() },
  eventFile: { findUnique: jest.fn(), count: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
  siteSetting: { findMany: jest.fn(), upsert: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
}));
jest.mock('../src/modules/attendee/waitlist.service', () => ({
  ...jest.requireActual('../src/modules/attendee/waitlist.service'),
  promoteFromWaitlist: jest.fn(),
}));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const prisma = require('../src/lib/prisma');
const app = require('../src/app');
const { COOKIE_NAME, signToken } = require('../src/lib/session');
const { readUpload, cleanFileName } = require('../src/lib/eventFiles');
const { clearSettingsCache } = require('../src/lib/settings');
const { promoteFromWaitlist } = require('../src/modules/attendee/waitlist.service');

const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const CATEGORY_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '55555555-5555-4555-8555-555555555555';
const VENUE_ID = '33333333-3333-4333-8333-333333333333';
const FILE_ID = '66666666-6666-4666-8666-666666666666';
const REG_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '77777777-7777-4777-8777-777777777777';
const inDays = (n) => new Date(Date.now() + n * 864e5);

const organizer = { id: 'org-1', email: 'o@x.com', fullName: 'Omar', role: 'ORGANIZER', isActive: true, createdAt: new Date() };
const admin = { id: 'admin-1', email: 'a@x.com', fullName: 'Noura', role: 'ADMIN', isActive: true, createdAt: new Date() };
const sessionFor = (user) => {
  prisma.user.findUnique.mockResolvedValueOnce(user);
  return `${COOKIE_NAME}=${signToken(user)}`;
};

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 0x20)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
const upload = (buf, fileName = 'programme.pdf', mimeType = 'application/pdf') => ({ fileName, mimeType, data: buf.toString('base64') });

const category = { id: CATEGORY_ID, name: 'Workshop', description: null, isOther: false };
const other = { id: OTHER_ID, name: 'Other', description: null, isOther: true };
const venue = { id: VENUE_ID, name: 'Hall', building: null, location: null, capacity: 100 };

const orgEvent = (o = {}) => ({
  id: EVENT_ID,
  title: 'AI Workshop',
  description: 'd',
  startsAt: inDays(5),
  endsAt: inDays(5.1),
  capacity: 50,
  status: 'PENDING',
  imageUrl: null,
  attachments: [],
  customCategory: null,
  rejectionReason: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  category,
  venue,
  files: [],
  organizerId: organizer.id,
  _count: { registrations: 0 },
  ...o,
});
const adminEvent = (o = {}) => {
  const { organizerId, updatedAt, ...rest } = orgEvent(o);
  return { ...rest, organizer: { id: organizer.id, fullName: 'Omar', email: 'o@x.com', phone: null, organization: null } };
};

beforeEach(() => {
  jest.resetAllMocks();
  clearSettingsCache();
  prisma.$transaction.mockImplementation((arg) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg)));
  prisma.$queryRaw.mockResolvedValue([{ id: EVENT_ID }]);
  prisma.siteSetting.findMany.mockResolvedValue([]);
});

// =================================================================== file validation (unit)

describe('lib/eventFiles readUpload', () => {
  it('accepts a real PDF', () => {
    const { file, error } = readUpload(upload(PDF), 5);
    expect(error).toBeUndefined();
    expect(file).toMatchObject({ fileName: 'programme.pdf', mimeType: 'application/pdf', size: PDF.length });
  });

  it.each([
    ['a type not on the list', upload(PDF, 'tool.exe', 'application/x-msdownload'), 'FILE_TYPE_NOT_ALLOWED'],
    ['an extension that does not match the type', upload(PDF, 'programme.png', 'application/pdf'), 'FILE_TYPE_NOT_ALLOWED'],
    ['content that is not what it claims (renamed file)', upload(PNG, 'programme.pdf', 'application/pdf'), 'FILE_TYPE_NOT_ALLOWED'],
    ['data that is not base64', { fileName: 'a.pdf', mimeType: 'application/pdf', data: 'not base64!' }, 'INVALID_FILE'],
    ['no file name', { ...upload(PDF), fileName: '   ' }, 'INVALID_FILE'],
  ])('refuses %s', (_, body, code) => {
    expect(readUpload(body, 5).error[1]).toBe(code);
  });

  it('refuses a file over the size limit', () => {
    const big = Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(1024 * 1024 + 10)]);
    expect(readUpload(upload(big), 1).error[1]).toBe('FILE_TOO_LARGE');
  });

  it('cleans folders and unsafe characters from names, keeps Arabic', () => {
    expect(cleanFileName('C:\\fake\\..\\برنامج "الورشة".pdf')).toBe('برنامج الورشة.pdf');
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
  });
});

// =================================================================== organizer: files

describe('organizer event files', () => {
  const url = `/api/organizer/events/${EVENT_ID}/files`;

  it('uploads a file within the limits (bodies over 1 MB are accepted on this path)', async () => {
    const twoMb = Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(2 * 1024 * 1024)]);
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'PENDING', startsAt: inDays(3), organizerId: organizer.id });
    prisma.eventFile.count.mockResolvedValueOnce(0);
    prisma.eventFile.create.mockResolvedValueOnce({ id: FILE_ID, fileName: 'programme.pdf', mimeType: 'application/pdf', size: twoMb.length });

    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send(upload(twoMb));

    expect(res.status).toBe(201);
    expect(res.body.data.file.id).toBe(FILE_ID);
    const saved = prisma.eventFile.create.mock.calls[0][0];
    expect(saved.data.eventId).toBe(EVENT_ID);
    expect(Buffer.isBuffer(saved.data.data)).toBe(true);
    expect(saved.select.data).toBeUndefined(); // the bytes never come back in a response
  });

  it('refuses a fourth file when the limit is 3', async () => {
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'APPROVED', startsAt: inDays(3), organizerId: organizer.id });
    prisma.eventFile.count.mockResolvedValueOnce(3);
    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send(upload(PDF));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('FILE_LIMIT_REACHED');
    expect(prisma.eventFile.create).not.toHaveBeenCalled();
  });

  it('follows the admin size setting', async () => {
    prisma.siteSetting.findMany.mockResolvedValue([{ key: 'maxFileSizeMB', value: 1 }]);
    const twoMb = Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(2 * 1024 * 1024)]);
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'PENDING', startsAt: inDays(3), organizerId: organizer.id });
    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send(upload(twoMb));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it("refuses another organizer's event as not found", async () => {
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'PENDING', startsAt: inDays(3), organizerId: 'someone-else' });
    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send(upload(PDF));
    expect(res.status).toBe(404);
  });

  it('refuses changes once the event has started', async () => {
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'APPROVED', startsAt: inDays(-1), organizerId: organizer.id });
    const res = await request(app).delete(`${url}/${FILE_ID}`).set('Cookie', sessionFor(organizer));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_NOT_EDITABLE');
  });

  it('deletes a file of its own event', async () => {
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'PENDING', startsAt: inDays(3), organizerId: organizer.id });
    prisma.eventFile.deleteMany.mockResolvedValueOnce({ count: 1 });
    const res = await request(app).delete(`${url}/${FILE_ID}`).set('Cookie', sessionFor(organizer));
    expect(res.status).toBe(200);
    expect(prisma.eventFile.deleteMany).toHaveBeenCalledWith({ where: { id: FILE_ID, eventId: EVENT_ID } });
  });
});

describe('GET /api/files/:id', () => {
  const stored = (status) => ({
    fileName: 'برنامج.pdf',
    mimeType: 'application/pdf',
    size: PDF.length,
    data: PDF,
    event: { status, organizerId: organizer.id },
  });

  it('serves a file of an approved event to anyone, safely', async () => {
    prisma.eventFile.findUnique.mockResolvedValueOnce(stored('APPROVED'));
    const res = await request(app).get(`/api/files/${FILE_ID}`).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent('برنامج.pdf')}`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(Buffer.compare(res.body, PDF)).toBe(0);
  });

  it('hides a file of a pending request from visitors', async () => {
    prisma.eventFile.findUnique.mockResolvedValueOnce(stored('PENDING'));
    const res = await request(app).get(`/api/files/${FILE_ID}`);
    expect(res.status).toBe(404);
  });

  it('shows a file of a pending request to its organizer', async () => {
    prisma.eventFile.findUnique.mockResolvedValueOnce(stored('PENDING'));
    prisma.user.findFirst.mockResolvedValueOnce({ id: organizer.id, role: 'ORGANIZER' });
    const res = await request(app).get(`/api/files/${FILE_ID}`).set('Cookie', `${COOKIE_NAME}=${signToken(organizer)}`);
    expect(res.status).toBe(200);
  });
});

// =================================================================== "Other" category

describe('the "Other" category', () => {
  const body = (o = {}) => ({
    title: 'Art show',
    description: 'd',
    startsAt: inDays(5).toISOString(),
    endsAt: inDays(5.1).toISOString(),
    capacity: 20,
    categoryId: OTHER_ID,
    ...o,
  });

  it('requires the organizer to name it', async () => {
    prisma.event.groupBy.mockResolvedValueOnce([]);
    prisma.category.findUnique.mockResolvedValueOnce(other);
    const res = await request(app).post('/api/organizer/events').set('Cookie', sessionFor(organizer)).send(body());
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CUSTOM_CATEGORY_REQUIRED');
  });

  it('stores the typed name, and shows it as the category', async () => {
    prisma.event.groupBy.mockResolvedValueOnce([]);
    prisma.category.findUnique.mockResolvedValueOnce(other);
    prisma.event.create.mockResolvedValueOnce(orgEvent({ category: other, customCategory: 'Art exhibition', venue: null }));
    const res = await request(app)
      .post('/api/organizer/events')
      .set('Cookie', sessionFor(organizer))
      .send(body({ customCategory: '  Art exhibition ' }));
    expect(res.status).toBe(201);
    expect(prisma.event.create.mock.calls[0][0].data.customCategory).toBe('Art exhibition');
    expect(res.body.data.event.category.name).toBe('Art exhibition');
    expect(res.body.data.event.category.isOther).toBe(true);
  });

  it('drops a typed name when a regular category is chosen', async () => {
    prisma.event.groupBy.mockResolvedValueOnce([]);
    prisma.category.findUnique.mockResolvedValueOnce(category);
    prisma.event.create.mockResolvedValueOnce(orgEvent({ venue: null }));
    await request(app)
      .post('/api/organizer/events')
      .set('Cookie', sessionFor(organizer))
      .send(body({ categoryId: CATEGORY_ID, customCategory: 'ignored' }));
    expect(prisma.event.create.mock.calls[0][0].data.customCategory).toBeNull();
  });

  it('refuses a name over 60 characters', async () => {
    const res = await request(app)
      .post('/api/organizer/events')
      .set('Cookie', sessionFor(organizer))
      .send(body({ customCategory: 'x'.repeat(61) }));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_CUSTOM_CATEGORY');
  });
});

// =================================================================== reject reason + resubmit

describe('rejection reason and resubmission', () => {
  it('the admin rejects with a reason; it is stored and sent to the organizer', async () => {
    prisma.event.findUnique
      .mockResolvedValueOnce({ id: EVENT_ID, title: 'AI Workshop', status: 'PENDING', organizerId: organizer.id })
      .mockResolvedValueOnce(adminEvent({ status: 'REJECTED', rejectionReason: 'Pick another hall' }));
    prisma.event.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await request(app)
      .post(`/api/admin/events/${EVENT_ID}/reject`)
      .set('Cookie', sessionFor(admin))
      .send({ reason: '  Pick another hall ' });

    expect(res.status).toBe(200);
    expect(prisma.event.updateMany.mock.calls[0][0].data).toEqual({ status: 'REJECTED', rejectionReason: 'Pick another hall' });
    expect(prisma.notification.create.mock.calls[0][0].data.body).toContain('Reason: Pick another hall');
  });

  it('refuses a reason over 500 characters', async () => {
    const res = await request(app)
      .post(`/api/admin/events/${EVENT_ID}/reject`)
      .set('Cookie', sessionFor(admin))
      .send({ reason: 'x'.repeat(501) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_REASON');
  });

  it('the organizer sends a rejected request again: PENDING, reason cleared', async () => {
    prisma.event.findUnique
      .mockResolvedValueOnce({ status: 'REJECTED', startsAt: inDays(4), organizerId: organizer.id })
      .mockResolvedValueOnce(orgEvent({ status: 'PENDING' }));
    prisma.event.groupBy.mockResolvedValueOnce([]);
    prisma.event.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await request(app).post(`/api/organizer/events/${EVENT_ID}/resubmit`).set('Cookie', sessionFor(organizer));

    expect(res.status).toBe(200);
    expect(prisma.event.updateMany.mock.calls[0][0]).toEqual({
      where: { id: EVENT_ID, status: 'REJECTED' },
      data: { status: 'PENDING', rejectionReason: null },
    });
    expect(res.body.data.event.status).toBe('PENDING');
  });

  it('only a rejected request can be resubmitted', async () => {
    prisma.event.findUnique.mockResolvedValueOnce({ status: 'APPROVED', startsAt: inDays(4), organizerId: organizer.id });
    const res = await request(app).post(`/api/organizer/events/${EVENT_ID}/resubmit`).set('Cookie', sessionFor(organizer));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_NOT_REJECTED');
  });
});

// =================================================================== messages + stats

describe('organizer message to attendees', () => {
  const url = `/api/organizer/events/${EVENT_ID}/message`;
  const approved = { title: 'AI Workshop', status: 'APPROVED', endsAt: inDays(2), organizerId: organizer.id };

  it('notifies every confirmed seat holder', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(approved);
    prisma.registration.findMany.mockResolvedValueOnce([{ userId: 'u1' }, { userId: 'u2' }]);
    prisma.notification.createMany.mockResolvedValueOnce({ count: 2 });

    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send({ message: ' The hall moved to B12 ' });

    expect(res.status).toBe(200);
    expect(res.body.data.sent).toBe(2);
    expect(prisma.notification.createMany.mock.calls[0][0].data).toEqual([
      { userId: 'u1', type: 'EVENT_MESSAGE', title: 'AI Workshop', body: 'The hall moved to B12' },
      { userId: 'u2', type: 'EVENT_MESSAGE', title: 'AI Workshop', body: 'The hall moved to B12' },
    ]);
  });

  it('refuses an empty message', async () => {
    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send({ message: '   ' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_MESSAGE');
  });

  it('refuses an event that is not approved', async () => {
    prisma.event.findUnique.mockResolvedValueOnce({ ...approved, status: 'PENDING' });
    const res = await request(app).post(url).set('Cookie', sessionFor(organizer)).send({ message: 'hi' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_NOT_MESSAGEABLE');
  });

  it('allows 5 messages per event per day', async () => {
    const OTHER_EVENT = '99999999-9999-4999-8999-999999999999';
    for (let i = 0; i < 5; i += 1) {
      prisma.event.findUnique.mockResolvedValueOnce(approved);
      prisma.registration.findMany.mockResolvedValueOnce([{ userId: 'u1' }]);
      const ok = await request(app).post(`/api/organizer/events/${OTHER_EVENT}/message`).set('Cookie', sessionFor(organizer)).send({ message: `m${i}` });
      expect(ok.status).toBe(200);
    }
    prisma.event.findUnique.mockResolvedValueOnce(approved);
    const res = await request(app).post(`/api/organizer/events/${OTHER_EVENT}/message`).set('Cookie', sessionFor(organizer)).send({ message: 'one more' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('MESSAGE_LIMIT_REACHED');
  });
});

describe('GET /api/organizer/stats', () => {
  it('returns event counts, seats, turn-up rate, rating and the next event', async () => {
    prisma.event.groupBy.mockResolvedValueOnce([
      { status: 'APPROVED', _count: { _all: 3 } },
      { status: 'PENDING', _count: { _all: 1 } },
    ]);
    prisma.event.count.mockResolvedValueOnce(2);
    prisma.registration.count
      .mockResolvedValueOnce(40) // confirmed
      .mockResolvedValueOnce(25) // checked in
      .mockResolvedValueOnce(30) // confirmed at ended events
      .mockResolvedValueOnce(24); // checked in at ended events
    prisma.feedback.aggregate.mockResolvedValueOnce({ _avg: { rating: 4.333 }, _count: { _all: 12 } });
    prisma.event.findFirst.mockResolvedValueOnce(orgEvent({ status: 'APPROVED', _count: { registrations: 10 } }));

    const res = await request(app).get('/api/organizer/stats').set('Cookie', sessionFor(organizer));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      events: { all: 4, approved: 3, pending: 1, rejected: 0, upcoming: 2 },
      bookings: { confirmed: 40, checkedIn: 25 },
      attendanceRate: 0.8,
      rating: { average: 4.3, count: 12 },
    });
    expect(res.body.data.nextEvent.seatsTaken).toBe(10);
  });
});

// =================================================================== admin: edit any event

describe('PATCH /api/admin/events/:id', () => {
  const url = `/api/admin/events/${EVENT_ID}`;

  it('edits an event that has already started (correcting the record)', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(adminEvent({ status: 'APPROVED', startsAt: inDays(-1), endsAt: inDays(0.5) }));
    prisma.event.update.mockResolvedValueOnce(adminEvent({ title: 'Fixed title' }));
    const res = await request(app).patch(url).set('Cookie', sessionFor(admin)).send({ title: 'Fixed title' });
    expect(res.status).toBe(200);
    expect(prisma.event.update.mock.calls[0][0].data).toEqual({ title: 'Fixed title' });
  });

  it('keeps the capacity rules (not below the seats booked)', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(adminEvent({ status: 'APPROVED', _count: { registrations: 30 } }));
    const res = await request(app).patch(url).set('Cookie', sessionFor(admin)).send({ capacity: 10 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CAPACITY_BELOW_BOOKED');
  });

  it('hands new seats to the waitlist when an approved event grows', async () => {
    prisma.event.findUnique
      .mockResolvedValueOnce(adminEvent({ status: 'APPROVED', capacity: 50 }))
      .mockResolvedValueOnce(adminEvent({ status: 'APPROVED', capacity: 60 }));
    const res = await request(app).patch(url).set('Cookie', sessionFor(admin)).send({ capacity: 60 });
    expect(res.status).toBe(200);
    expect(promoteFromWaitlist).toHaveBeenCalledWith(prisma, EVENT_ID);
  });

  it('GET returns one event for the edit screen', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(adminEvent({ category: other, customCategory: 'Art exhibition' }));
    const res = await request(app).get(url).set('Cookie', sessionFor(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.event.category.name).toBe('Art exhibition');
    expect(res.body.data.event.confirmedBookings).toBe(0);
  });

  it('is for admins only', async () => {
    const res = await request(app).patch(url).set('Cookie', sessionFor(organizer)).send({ title: 'x' });
    expect(res.status).toBe(403);
  });
});

// =================================================================== admin: halls

describe('admin halls (venues)', () => {
  it('creates a hall', async () => {
    prisma.venue.create.mockResolvedValueOnce({ id: VENUE_ID, name: 'B12', building: 'Science', location: null, capacity: 80 });
    const res = await request(app)
      .post('/api/admin/venues')
      .set('Cookie', sessionFor(admin))
      .send({ name: ' B12 ', building: 'Science', capacity: 80 });
    expect(res.status).toBe(201);
    expect(prisma.venue.create.mock.calls[0][0].data).toEqual({ name: 'B12', building: 'Science', capacity: 80 });
  });

  it('refuses a hall without a valid capacity', async () => {
    const res = await request(app).post('/api/admin/venues').set('Cookie', sessionFor(admin)).send({ name: 'B12', capacity: 0 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_CAPACITY');
  });

  it('will not shrink a hall below an upcoming event in it', async () => {
    prisma.venue.findUnique.mockResolvedValueOnce({ id: VENUE_ID });
    prisma.event.findFirst.mockResolvedValueOnce({ capacity: 90 });
    const res = await request(app).patch(`/api/admin/venues/${VENUE_ID}`).set('Cookie', sessionFor(admin)).send({ capacity: 50 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VENUE_CAPACITY_BELOW_EVENTS');
  });

  it('will not delete a hall that events use', async () => {
    prisma.venue.findUnique.mockResolvedValueOnce({ id: VENUE_ID });
    prisma.event.count.mockResolvedValueOnce(2);
    const res = await request(app).delete(`/api/admin/venues/${VENUE_ID}`).set('Cookie', sessionFor(admin));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VENUE_IN_USE');
  });
});

// =================================================================== admin: users

describe('admin user editing', () => {
  it('edits name and email', async () => {
    const cookie = sessionFor(admin);
    prisma.user.findUnique.mockResolvedValueOnce({ id: USER_ID, role: 'ATTENDEE', isActive: true });
    prisma.user.update.mockResolvedValueOnce({ id: USER_ID, fullName: 'New Name', email: 'new@x.com' });
    const res = await request(app)
      .patch(`/api/admin/users/${USER_ID}`)
      .set('Cookie', cookie)
      .send({ fullName: ' New Name ', email: 'NEW@x.com' });
    expect(res.status).toBe(200);
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ fullName: 'New Name', email: 'new@x.com' });
  });

  it('refuses an email someone else has', async () => {
    const cookie = sessionFor(admin);
    prisma.user.findUnique.mockResolvedValueOnce({ id: USER_ID });
    prisma.user.update.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    const res = await request(app).patch(`/api/admin/users/${USER_ID}`).set('Cookie', cookie).send({ email: 'taken@x.com' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('sets a new password, hashed', async () => {
    const cookie = sessionFor(admin);
    prisma.user.findUnique.mockResolvedValueOnce({ id: USER_ID });
    const res = await request(app)
      .post(`/api/admin/users/${USER_ID}/password`)
      .set('Cookie', cookie)
      .send({ password: 'a-new-password' });
    expect(res.status).toBe(200);
    const hash = prisma.user.update.mock.calls[0][0].data.passwordHash;
    expect(await bcrypt.compare('a-new-password', hash)).toBe(true);
  });

  it('refuses a short password', async () => {
    const res = await request(app).post(`/api/admin/users/${USER_ID}/password`).set('Cookie', sessionFor(admin)).send({ password: 'short' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('WEAK_PASSWORD');
  });
});

// =================================================================== admin: bookings

describe('admin booking cancellation', () => {
  it('cancels, tells the attendee, and frees the seat for the waitlist', async () => {
    prisma.registration.findUnique.mockResolvedValueOnce({
      id: REG_ID,
      status: 'CONFIRMED',
      checkedInAt: null,
      userId: 'u1',
      eventId: EVENT_ID,
      event: { title: 'AI Workshop' },
    });
    prisma.registration.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await request(app).post(`/api/admin/bookings/${REG_ID}/cancel`).set('Cookie', sessionFor(admin));

    expect(res.status).toBe(200);
    expect(prisma.notification.create.mock.calls[0][0].data.userId).toBe('u1');
    expect(promoteFromWaitlist).toHaveBeenCalledWith(prisma, EVENT_ID);
  });

  it('will not cancel after check-in', async () => {
    prisma.registration.findUnique.mockResolvedValueOnce({ id: REG_ID, status: 'CONFIRMED', checkedInAt: new Date(), event: { title: 'x' } });
    const res = await request(app).post(`/api/admin/bookings/${REG_ID}/cancel`).set('Cookie', sessionFor(admin));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_CHECKED_IN');
  });
});

// =================================================================== admin: categories

describe('admin categories and "Other"', () => {
  it('never deletes the Other category', async () => {
    prisma.category.findUnique.mockResolvedValueOnce({ id: OTHER_ID, isOther: true });
    const res = await request(app).delete(`/api/admin/categories/${OTHER_ID}`).set('Cookie', sessionFor(admin));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('OTHER_CATEGORY_PROTECTED');
  });

  it('turns a typed name into a real category and moves its events', async () => {
    prisma.category.findFirst.mockResolvedValueOnce({ id: OTHER_ID }).mockResolvedValueOnce(null);
    prisma.category.create.mockResolvedValueOnce({ id: CATEGORY_ID });
    prisma.event.updateMany.mockResolvedValueOnce({ count: 3 });
    prisma.category.findUnique.mockResolvedValueOnce({ ...category, name: 'Art exhibition', _count: { events: 3 } });

    const res = await request(app)
      .post('/api/admin/categories/promote')
      .set('Cookie', sessionFor(admin))
      .send({ name: 'Art exhibition' });

    expect(res.status).toBe(201);
    expect(res.body.data.moved).toBe(3);
    expect(prisma.event.updateMany.mock.calls[0][0]).toEqual({
      where: { categoryId: OTHER_ID, customCategory: { equals: 'Art exhibition', mode: 'insensitive' } },
      data: { categoryId: CATEGORY_ID, customCategory: null },
    });
  });
});

// =================================================================== settings

describe('site settings', () => {
  it('the admin saves valid settings', async () => {
    prisma.siteSetting.findMany.mockResolvedValue([{ key: 'maxFilesPerEvent', value: 5 }]);
    const res = await request(app)
      .put('/api/admin/settings')
      .set('Cookie', sessionFor(admin))
      .send({ maxFilesPerEvent: 5, bannerTextAr: '  مرحبًا ' });
    expect(res.status).toBe(200);
    expect(prisma.siteSetting.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.siteSetting.upsert.mock.calls[1][0].create).toEqual({ key: 'bannerTextAr', value: 'مرحبًا' });
    expect(res.body.data.settings.maxFilesPerEvent).toBe(5);
  });

  it.each([
    ['an unknown key', { theme: 'pink' }],
    ['a value out of range', { maxFileSizeMB: 50 }],
    ['a wrong type', { attendeeRegistrationOpen: 'yes' }],
  ])('refuses %s', async (_, body) => {
    const res = await request(app).put('/api/admin/settings').set('Cookie', sessionFor(admin)).send(body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_SETTING');
  });

  it('anyone reads the public part; the banner shows only when enabled', async () => {
    prisma.siteSetting.findMany.mockResolvedValue([
      { key: 'bannerEnabled', value: true },
      { key: 'bannerTextEn', value: 'Welcome week!' },
    ]);
    const res = await request(app).get('/api/settings');
    expect(res.status).toBe(200);
    expect(res.body.data.settings.banner).toEqual({ ar: '', en: 'Welcome week!' });
    expect(res.body.data.settings.attendeeRegistrationOpen).toBe(true);
  });

  it('closed registration refuses sign-up for that role', async () => {
    prisma.siteSetting.findMany.mockResolvedValue([{ key: 'attendeeRegistrationOpen', value: false }]);
    const res = await request(app)
      .post('/api/attendee/auth/register')
      .send({ email: 'new@x.com', password: 'longenough1', fullName: 'New' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('REGISTRATION_CLOSED');
  });
});

// =================================================================== overview

describe('GET /api/admin/overview', () => {
  it('gathers the dashboard numbers in one request', async () => {
    prisma.event.groupBy
      .mockResolvedValueOnce([
        { status: 'PENDING', _count: { _all: 2 } },
        { status: 'APPROVED', _count: { _all: 7 } },
      ])
      .mockResolvedValueOnce([{ customCategory: 'Art exhibition', _count: { _all: 2 } }]);
    prisma.event.count.mockResolvedValueOnce(4);
    prisma.user.groupBy.mockResolvedValueOnce([
      { role: 'ATTENDEE', _count: { _all: 120 } },
      { role: 'ORGANIZER', _count: { _all: 6 } },
      { role: 'ADMIN', _count: { _all: 1 } },
    ]);
    prisma.user.count.mockResolvedValueOnce(3);
    prisma.registration.count.mockResolvedValueOnce(215).mockResolvedValueOnce(18).mockResolvedValueOnce(160);
    prisma.registration.findMany.mockResolvedValueOnce([]);
    prisma.user.findMany.mockResolvedValueOnce([]);
    prisma.event.findMany.mockResolvedValueOnce([
      { id: EVENT_ID, title: 'Show', startsAt: inDays(2), capacity: 50, customCategory: 'Art exhibition', category: other, venue: null, _count: { registrations: 9 } },
    ]);

    const res = await request(app).get('/api/admin/overview').set('Cookie', sessionFor(admin));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      events: { all: 9, pending: 2, approved: 7, upcoming: 4 },
      users: { all: 127, attendees: 120, organizers: 6, admins: 1, inactive: 3 },
      bookings: { confirmed: 215, thisWeek: 18, checkIns: 160 },
      customCategories: [{ name: 'Art exhibition', count: 2 }],
    });
    expect(res.body.data.nextEvents[0]).toMatchObject({ seatsTaken: 9, category: { name: 'Art exhibition' } });
  });
});
