// FR-23: AI assistant. groq.js is mocked at the module boundary, so Groq is never called and
// no network traffic happens - only tests/groq.test.js exercises the real HTTP wrapper logic
// (with fetch mocked). Prisma is mocked like health.test.js.
jest.mock('../src/lib/prisma', () => ({
  user: { findUnique: jest.fn() },
  event: { findMany: jest.fn(), findUnique: jest.fn() },
  registration: { findMany: jest.fn(), findUnique: jest.fn() },
  waitlistEntry: { findMany: jest.fn(), findUnique: jest.fn() },
  chatSession: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

// The mock factory may not reference out-of-scope variables (Jest hoists jest.mock calls
// above imports), so AssistantError is defined inline here and read back via the mocked module.
jest.mock('../src/modules/chatbot/groq', () => ({
  chat: jest.fn(),
  AssistantError: class AssistantError extends Error {},
}));

const request = require('supertest');
const prisma = require('../src/lib/prisma');
const { chat, AssistantError: FakeAssistantError } = require('../src/modules/chatbot/groq');
const app = require('../src/app');
const { COOKIE_NAME, signToken } = require('../src/lib/session');

const BASE = '/api/chatbot';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';

const attendee = {
  id: 'user-1',
  email: 'sara@example.com',
  fullName: 'Sara Ahmed',
  role: 'ATTENDEE',
  isActive: true,
  createdAt: new Date(),
};

const sessionFor = (user = attendee) => {
  prisma.user.findUnique.mockResolvedValueOnce(user);
  return `${COOKIE_NAME}=${signToken(user)}`;
};

beforeEach(() => jest.resetAllMocks());

/** A plain text answer from the model (no tool calls). */
const says = (content) => ({ content, toolCalls: [] });
/** The model calling one tool. */
const calls = (name, args = {}, id = 'call-1') => ({
  content: '',
  toolCalls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});

// ---------------------------------------------------------------- auth

describe('chatbot auth', () => {
  it('returns 401 without a session', async () => {
    const res = await request(app).post(BASE).send({ message: 'hi' });
    expect(res.status).toBe(401);
  });

  it.each(['ATTENDEE', 'ORGANIZER', 'ADMIN'])('allows a logged-in %s (no role restriction)', async (role) => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('Hello!'));

    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor({ ...attendee, role }))
      .send({ message: 'hi' });

    expect(res.status).toBe(201);
  });
});

// ---------------------------------------------------------------- happy path

describe('POST /chatbot (FR-23)', () => {
  it('starts a new session, asks the model with the event list in the system prompt, and saves both turns', async () => {
    prisma.event.findMany.mockResolvedValueOnce([
      {
        title: 'AI Workshop',
        startsAt: new Date('2026-12-01T10:00:00.000Z'),
        venue: { name: 'Main Hall' },
        category: { name: 'Workshop' },
      },
    ]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('There is an AI Workshop on Dec 1st.'));

    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'What events are coming up?', locale: 'en' });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ sessionId: SESSION_ID, reply: 'There is an AI Workshop on Dec 1st.', actions: [] });

    const { messages: input } = chat.mock.calls[0][0];
    expect(input[0].role).toBe('system');
    expect(input[0].content).toMatch(/AI Workshop/);
    // 10:00 UTC is 13:00 on campus (Asia/Riyadh, UTC+3).
    expect(input[0].content).toMatch(/Tuesday, December 1 at 1:00 PM/);
    // Plain text only: the chat panel does not render tables or markdown.
    expect(input[0].content).toMatch(/no tables, no markdown/);
    expect(input[0].content).toMatch(/Reply in English/);
    expect(input[input.length - 1]).toEqual({ role: 'user', content: 'What events are coming up?' });

    const saved = prisma.chatSession.create.mock.calls[0][0].data;
    expect(saved.userId).toBe('user-1');
    expect(saved.messages).toEqual([
      { role: 'user', content: 'What events are coming up?' },
      { role: 'assistant', content: 'There is an AI Workshop on Dec 1st.' },
    ]);
  });

  it('only queries APPROVED, not-yet-ended events for the prompt', async () => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('No events yet.'));

    await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: 'hi', locale: 'en' });

    const args = prisma.event.findMany.mock.calls[0][0];
    expect(args.where.status).toBe('APPROVED');
    expect(args.where.endsAt.gt).toBeInstanceOf(Date);
  });

  it('continues an existing session owned by the caller, resending its history', async () => {
    prisma.chatSession.findUnique.mockResolvedValueOnce({
      id: SESSION_ID,
      userId: 'user-1',
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How can I help?' },
      ],
    });
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.update.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('Sure, here is more detail.'));

    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'Tell me more', sessionId: SESSION_ID, locale: 'en' });

    expect(res.status).toBe(201);
    const { messages: input } = chat.mock.calls[0][0];
    expect(input).toEqual([
      expect.objectContaining({ role: 'system' }),
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello! How can I help?' },
      { role: 'user', content: 'Tell me more' },
    ]);

    const updateCall = prisma.chatSession.update.mock.calls[0][0];
    expect(updateCall.where).toEqual({ id: SESSION_ID });
    expect(updateCall.data.messages).toHaveLength(4);
    expect(prisma.chatSession.create).not.toHaveBeenCalled();
  });

  it('replies in Arabic when the message is in Arabic and locale is not given', async () => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('مرحباً!'));

    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'ما هي الفعاليات القادمة؟' });

    expect(res.status).toBe(201);
    expect(chat.mock.calls[0][0].messages[0].content).toMatch(/Reply in Arabic/);
  });

  it('respects an explicit locale even when the message itself is in the other language', async () => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('ok'));

    await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'hello', locale: 'ar' });

    expect(chat.mock.calls[0][0].messages[0].content).toMatch(/Reply in Arabic/);
  });
});

// ---------------------------------------------------------------- validation

describe('POST /chatbot validation', () => {
  it('rejects an empty message with 422', async () => {
    const res = await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: '   ' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_MESSAGE');
    expect(chat).not.toHaveBeenCalled();
  });

  it('rejects a too-long message with 422', async () => {
    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'x'.repeat(2001) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_MESSAGE');
  });

  it('rejects an invalid locale with 422', async () => {
    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'hi', locale: 'fr' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_LOCALE');
  });

  it('rejects a malformed sessionId with 404 SESSION_NOT_FOUND, without touching the database', async () => {
    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'hi', sessionId: 'not-a-uuid' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
    expect(prisma.chatSession.findUnique).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown sessionId', async () => {
    prisma.chatSession.findUnique.mockResolvedValueOnce(null);
    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'hi', sessionId: SESSION_ID });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
  });

  it("returns 404 for someone else's sessionId, same as an unknown one", async () => {
    prisma.chatSession.findUnique.mockResolvedValueOnce({
      id: SESSION_ID,
      userId: 'someone-else',
      messages: [],
    });
    const res = await request(app)
      .post(BASE)
      .set('Cookie', sessionFor())
      .send({ message: 'hi', sessionId: SESSION_ID });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
  });
});

// ---------------------------------------------------------------- Groq failure

describe('POST /chatbot when Groq fails', () => {
  it('returns a clean 503 instead of crashing, and saves nothing', async () => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    chat.mockRejectedValueOnce(new FakeAssistantError('GROK_API_KEY is not configured'));

    const res = await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: 'hi' });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CHATBOT_UNAVAILABLE');
    expect(res.body.error.message).not.toMatch(/GROQ_API_KEY/);
    expect(prisma.chatSession.create).not.toHaveBeenCalled();
    expect(prisma.chatSession.update).not.toHaveBeenCalled();
  });

  it('returns CHATBOT_BUSY when Groq says the per-minute limit is used up', async () => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    const err = new FakeAssistantError('Groq responded with HTTP 429');
    err.rateLimited = true;
    chat.mockRejectedValueOnce(err);

    const res = await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: 'hi' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CHATBOT_BUSY');
  });
});

// ---------------------------------------------------------------- Sanad: persona and tools

const EVENT_ID = '22222222-2222-4222-8222-222222222222';
const BOOKING_ID = '33333333-3333-4333-8333-333333333333';
const future = () => new Date(Date.now() + 3 * 24 * 3600 * 1000);
const openEvent = (over = {}) => ({
  id: EVENT_ID,
  title: 'AI Workshop',
  startsAt: future(),
  status: 'APPROVED',
  capacity: 30,
  venue: { name: 'Fab Lab' },
  _count: { registrations: 10 },
  ...over,
});
/** The JSON the service sent back to the model for its n-th tool call (0-based). */
const toolResult = (n = 0) => {
  const sent = chat.mock.calls.flatMap((c) => c[0].messages).filter((m) => m.role === 'tool');
  return JSON.parse(sent[n].content);
};

describe('Sanad persona', () => {
  it('speaks casual Saudi Arabic, stays on topic, and lists seats and ids for each event', async () => {
    prisma.event.findMany.mockResolvedValueOnce([
      { ...openEvent(), description: 'Hands-on\nintro', organizer: { fullName: 'College of Computer Science' }, category: { name: 'Workshop' } },
    ]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('هلا والله!'));

    await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: 'هلا', locale: 'ar' });

    const prompt = chat.mock.calls[0][0].messages[0].content;
    expect(prompt).toMatch(/Sanad/);
    expect(prompt).toMatch(/Reply in Arabic only/);
    expect(prompt).toMatch(/عامية سعودية/);
    expect(prompt).toMatch(/politely decline/);
    expect(prompt).toMatch(/uoh\.edu\.sa/);
    expect(prompt).toMatch(/20 seats left/);
    expect(prompt).toContain(`id ${EVENT_ID}`);
    expect(prompt).toContain('Hands-on intro');
    expect(prompt).toContain('College of Computer Science');
  });

  it('marks a full event as FULL', async () => {
    prisma.event.findMany.mockResolvedValueOnce([
      { ...openEvent({ capacity: 10 }), description: '', organizer: null, category: { name: 'Workshop' } },
    ]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('ok'));

    await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: 'hi', locale: 'en' });
    expect(chat.mock.calls[0][0].messages[0].content).toMatch(/\| FULL \|/);
  });

  it.each(['ORGANIZER', 'ADMIN'])('offers no booking tools to an %s and says why in the prompt', async (role) => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('ok'));

    await request(app).post(BASE).set('Cookie', sessionFor({ ...attendee, role })).send({ message: 'book it', locale: 'en' });

    expect(chat.mock.calls[0][0].tools).toBeUndefined();
    expect(chat.mock.calls[0][0].messages[0].content).toMatch(/booked by Attendee accounts only/);
  });

  it('offers the three tools to an Attendee', async () => {
    prisma.event.findMany.mockResolvedValueOnce([]);
    prisma.chatSession.create.mockResolvedValueOnce({ id: SESSION_ID });
    chat.mockResolvedValueOnce(says('ok'));

    await request(app).post(BASE).set('Cookie', sessionFor()).send({ message: 'hi', locale: 'en' });

    expect(chat.mock.calls[0][0].tools.map((t) => t.function.name)).toEqual(['my_bookings', 'propose_booking', 'propose_cancel']);
  });
});

describe('Sanad booking tools', () => {
  const send = (message = 'book the AI workshop') =>
    request(app).post(BASE).set('Cookie', sessionFor()).send({ message, locale: 'en' });

  beforeEach(() => {
    prisma.event.findMany.mockResolvedValue([]);
    prisma.chatSession.create.mockResolvedValue({ id: SESSION_ID });
  });

  it('prepares a booking as a confirm button - and books nothing itself', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(openEvent());
    prisma.registration.findUnique.mockResolvedValueOnce(null);
    chat.mockResolvedValueOnce(calls('propose_booking', { event_id: EVENT_ID }));
    chat.mockResolvedValueOnce(says('Ready! Press the confirm button below.'));

    const res = await send();

    expect(res.status).toBe(201);
    expect(res.body.data.reply).toBe('Ready! Press the confirm button below.');
    expect(res.body.data.actions).toEqual([
      expect.objectContaining({ type: 'BOOK', eventId: EVENT_ID, title: 'AI Workshop', venue: 'Fab Lab' }),
    ]);
    expect(toolResult()).toMatchObject({
      ok: true,
      note: expect.stringMatching(/NOT DONE YET/),
      suggested_reply: expect.stringMatching(/confirm button/),
    });
    // The model's tool call goes back to it before the result, as Groq expects.
    const second = chat.mock.calls[1][0].messages;
    expect(second[second.length - 2]).toMatchObject({ role: 'assistant', tool_calls: [expect.any(Object)] });
    expect(second[second.length - 1]).toMatchObject({ role: 'tool', tool_call_id: 'call-1', name: 'propose_booking' });
    // Only the words are saved in the session.
    expect(prisma.chatSession.create.mock.calls[0][0].data.messages).toEqual([
      { role: 'user', content: 'book the AI workshop' },
      { role: 'assistant', content: 'Ready! Press the confirm button below.' },
    ]);
  });

  it('offers a waitlist place when the event is full', async () => {
    prisma.event.findUnique.mockResolvedValueOnce(openEvent({ capacity: 10 }));
    prisma.registration.findUnique.mockResolvedValueOnce(null);
    prisma.waitlistEntry.findUnique.mockResolvedValueOnce(null);
    chat.mockResolvedValueOnce(calls('propose_booking', { event_id: EVENT_ID }));
    chat.mockResolvedValueOnce(says('It is full - want the waitlist?'));

    const res = await send();
    expect(res.body.data.actions).toEqual([expect.objectContaining({ type: 'WAITLIST', eventId: EVENT_ID })]);
  });

  it.each([
    ['ALREADY_BOOKED', () => prisma.registration.findUnique.mockResolvedValueOnce({ status: 'CONFIRMED' }), openEvent()],
    ['ALREADY_WAITLISTED', () => {
      prisma.registration.findUnique.mockResolvedValueOnce(null);
      prisma.waitlistEntry.findUnique.mockResolvedValueOnce({ id: 'w1' });
    }, openEvent({ capacity: 10 })],
    ['BOOKING_CLOSED', () => {}, openEvent({ startsAt: new Date(Date.now() - 1000) })],
    ['EVENT_NOT_FOUND', () => {}, openEvent({ status: 'PENDING' })],
  ])('refuses with %s and shows no button', async (reason, arrange, event) => {
    prisma.event.findUnique.mockResolvedValueOnce(event);
    arrange();
    chat.mockResolvedValueOnce(calls('propose_booking', { event_id: EVENT_ID }));
    chat.mockResolvedValueOnce(says('Sorry!'));

    const res = await send();
    expect(toolResult()).toEqual({ ok: false, reason });
    expect(res.body.data.actions).toEqual([]);
  });

  it('rejects a made-up event id without touching the database', async () => {
    chat.mockResolvedValueOnce(calls('propose_booking', { event_id: 'event-1' }));
    chat.mockResolvedValueOnce(says('Hmm, which one?'));

    await send();
    expect(toolResult()).toEqual({ ok: false, reason: 'EVENT_NOT_FOUND' });
    expect(prisma.event.findUnique).not.toHaveBeenCalled();
  });

  it('answers bad arguments and unknown tools without crashing', async () => {
    chat.mockResolvedValueOnce({
      content: '',
      toolCalls: [{ id: 'c1', type: 'function', function: { name: 'propose_booking', arguments: '{not json' } }],
    });
    chat.mockResolvedValueOnce(calls('drop_tables', {}, 'c2'));
    chat.mockResolvedValueOnce(says('Let me try again.'));

    const res = await send();
    expect(res.status).toBe(201);
    expect(toolResult(0)).toEqual({ ok: false, reason: 'BAD_ARGUMENTS' });
    expect(toolResult(1)).toEqual({ ok: false, reason: 'UNKNOWN_TOOL' });
  });

  it('looks up the bookings, then prepares a cancellation', async () => {
    prisma.registration.findMany.mockResolvedValueOnce([
      { id: BOOKING_ID, checkedInAt: null, event: { id: EVENT_ID, title: 'AI Workshop', startsAt: future(), venue: { name: 'Fab Lab' } } },
    ]);
    prisma.waitlistEntry.findMany.mockResolvedValueOnce([]);
    prisma.registration.findUnique.mockResolvedValueOnce({
      id: BOOKING_ID,
      userId: 'user-1',
      status: 'CONFIRMED',
      checkedInAt: null,
      event: { id: EVENT_ID, title: 'AI Workshop', startsAt: future(), venue: { name: 'Fab Lab' } },
    });
    chat.mockResolvedValueOnce(calls('my_bookings'));
    chat.mockResolvedValueOnce(calls('propose_cancel', { booking_id: BOOKING_ID }, 'call-2'));
    chat.mockResolvedValueOnce(says('Press confirm to cancel.'));

    const res = await send('cancel my AI workshop booking');

    expect(toolResult(0).bookings).toEqual([expect.objectContaining({ booking_id: BOOKING_ID, title: 'AI Workshop' })]);
    expect(prisma.registration.findMany.mock.calls[0][0].where).toMatchObject({ userId: 'user-1', status: 'CONFIRMED' });
    expect(res.body.data.actions).toEqual([expect.objectContaining({ type: 'CANCEL', bookingId: BOOKING_ID, eventId: EVENT_ID })]);
  });

  it("treats someone else's booking as not found", async () => {
    prisma.registration.findUnique.mockResolvedValueOnce({
      id: BOOKING_ID, userId: 'someone-else', status: 'CONFIRMED', checkedInAt: null,
      event: { id: EVENT_ID, title: 'X', startsAt: future(), venue: null },
    });
    chat.mockResolvedValueOnce(calls('propose_cancel', { booking_id: BOOKING_ID }));
    chat.mockResolvedValueOnce(says('Cannot find it.'));

    const res = await send('cancel');
    expect(toolResult()).toEqual({ ok: false, reason: 'BOOKING_NOT_FOUND' });
    expect(res.body.data.actions).toEqual([]);
  });

  it('stops after a few rounds and still shows the prepared button', async () => {
    prisma.event.findUnique.mockResolvedValue(openEvent());
    prisma.registration.findUnique.mockResolvedValue(null);
    chat.mockResolvedValue(calls('propose_booking', { event_id: EVENT_ID }));

    const res = await send();
    expect(chat).toHaveBeenCalledTimes(4);
    expect(res.status).toBe(201);
    expect(res.body.data.actions).toHaveLength(1); // the same event, once
    expect(res.body.data.reply).toMatch(/button/);
  });

  it('returns 503 when the model loops on tools without ever preparing anything', async () => {
    prisma.registration.findMany.mockResolvedValue([]);
    prisma.waitlistEntry.findMany.mockResolvedValue([]);
    chat.mockResolvedValue(calls('my_bookings'));

    const res = await send('loop');
    expect(res.status).toBe(503);
    expect(prisma.chatSession.create).not.toHaveBeenCalled();
  });
});
