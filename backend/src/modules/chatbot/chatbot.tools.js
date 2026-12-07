// The tools Sanad (the FR-23 assistant) may call. OWNER: Role 3.
//
// None of them changes anything. propose_booking / propose_cancel only CHECK that the action
// is possible right now and, if so, return an "action" that the chat panel shows as a confirm
// button. The seat is booked (or cancelled) only when the person presses that button, which
// calls the normal attendee endpoints - with all their checks, locks and notifications. So a
// model that misunderstands, or a message that tries to trick it, can at worst show a button
// the person does not press.
//
// Tools are offered to Attendee accounts only: only attendees book seats.
const prisma = require('../../lib/prisma');
const { isUuid } = require('./params');

const MAX_LISTED = 10;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'my_bookings',
      description:
        "List the user's upcoming seat bookings (with booking_id) and the waitlists they are on. " +
        'Call it when they ask what they booked, and before proposing a cancellation.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_booking',
      description:
        'Prepare a seat booking for the user at one event (or a waitlist place when the event is full). ' +
        'It does NOT book: it shows the user a confirm button under your reply. Call it only when the ' +
        'user clearly asked to book one specific event.',
      parameters: {
        type: 'object',
        properties: {
          event_id: { type: 'string', description: 'The event id, copied exactly from the events list.' },
        },
        required: ['event_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_cancel',
      description:
        "Prepare cancelling one of the user's bookings. It does NOT cancel: it shows a confirm button. " +
        'Get the booking_id from my_bookings first.',
      parameters: {
        type: 'object',
        properties: {
          booking_id: { type: 'string', description: 'The booking id from my_bookings.' },
        },
        required: ['booking_id'],
        additionalProperties: false,
      },
    },
  },
];

const PENDING_NOTE =
  'NOT DONE YET. A confirm button is now shown under your reply; nothing happens until the user presses it. ' +
  'Tell them it is prepared and to press the button - do not say it is booked or cancelled.';
// A sentence the model can use as is - left to itself it sometimes says "I booked you" before
// the button was pressed.
const SUGGESTED_REPLY = {
  ar: {
    BOOK: 'أبشر، جهزت لك الحجز - اضغط زر التأكيد تحت 👇',
    WAITLIST: 'الفعالية مكتملة، بس جهزت لك مكان في قائمة الانتظار - اضغط زر التأكيد تحت 👇',
    CANCEL: 'جهزت لك الإلغاء - اضغط زر التأكيد تحت إذا متأكد 👇',
  },
  en: {
    BOOK: 'Got it - your booking is ready, just hit the confirm button below 👇',
    WAITLIST: 'It is full, but your waitlist spot is ready - hit the confirm button below 👇',
    CANCEL: 'Cancellation ready - hit the confirm button below if you are sure 👇',
  },
};
const prepared = (action, lang) => ({
  ok: true,
  action,
  note: PENDING_NOTE,
  suggested_reply: SUGGESTED_REPLY[lang === 'ar' ? 'ar' : 'en'][action.type],
});

const no = (reason) => ({ ok: false, reason });

/** The fields both the model and the confirm card need about an event. */
const eventCard = (event, format) => ({
  eventId: event.id,
  title: event.title,
  startsAt: event.startsAt.toISOString(),
  when: format(event.startsAt),
  venue: event.venue?.name ?? null,
});

async function myBookings({ userId, format, now }) {
  const [bookings, waitlists] = await Promise.all([
    prisma.registration.findMany({
      where: { userId, status: 'CONFIRMED', event: { endsAt: { gt: now } } },
      select: {
        id: true,
        checkedInAt: true,
        event: { select: { id: true, title: true, startsAt: true, venue: { select: { name: true } } } },
      },
      orderBy: { event: { startsAt: 'asc' } },
      take: MAX_LISTED,
    }),
    prisma.waitlistEntry.findMany({
      where: { userId, event: { status: 'APPROVED', startsAt: { gt: now } } },
      select: { event: { select: { id: true, title: true, startsAt: true, venue: { select: { name: true } } } } },
      orderBy: { event: { startsAt: 'asc' } },
      take: MAX_LISTED,
    }),
  ]);
  return {
    ok: true,
    bookings: bookings.map((b) => {
      const { eventId, title, when, venue } = eventCard(b.event, format);
      return { booking_id: b.id, event_id: eventId, title, when, venue, checked_in: Boolean(b.checkedInAt) };
    }),
    waitlists: waitlists.map((w) => {
      const { eventId, title, when } = eventCard(w.event, format);
      return { event_id: eventId, title, when };
    }),
  };
}

async function proposeBooking({ userId, format, now, lang }, { event_id: eventId }) {
  if (!isUuid(eventId)) return no('EVENT_NOT_FOUND');
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      title: true,
      startsAt: true,
      status: true,
      capacity: true,
      venue: { select: { name: true } },
      _count: { select: { registrations: { where: { status: 'CONFIRMED' } } } },
    },
  });
  if (!event || event.status !== 'APPROVED') return no('EVENT_NOT_FOUND');
  if (event.startsAt <= now) return no('BOOKING_CLOSED');

  const booking = await prisma.registration.findUnique({
    where: { eventId_userId: { eventId, userId } },
    select: { status: true },
  });
  if (booking?.status === 'CONFIRMED') return no('ALREADY_BOOKED');

  const full = event._count.registrations >= event.capacity;
  if (full) {
    const waiting = await prisma.waitlistEntry.findUnique({
      where: { eventId_userId: { eventId, userId } },
      select: { id: true },
    });
    if (waiting) return no('ALREADY_WAITLISTED');
  }
  return prepared({ type: full ? 'WAITLIST' : 'BOOK', ...eventCard(event, format) }, lang);
}

async function proposeCancel({ userId, format, now, lang }, { booking_id: bookingId }) {
  if (!isUuid(bookingId)) return no('BOOKING_NOT_FOUND');
  const booking = await prisma.registration.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      userId: true,
      status: true,
      checkedInAt: true,
      event: { select: { id: true, title: true, startsAt: true, venue: { select: { name: true } } } },
    },
  });
  // Someone else's booking looks exactly like a missing one.
  if (!booking || booking.userId !== userId) return no('BOOKING_NOT_FOUND');
  if (booking.status !== 'CONFIRMED') return no('ALREADY_CANCELLED');
  if (booking.checkedInAt) return no('ALREADY_CHECKED_IN');
  if (booking.event.startsAt <= now) return no('CANCELLATION_CLOSED');
  return prepared({ type: 'CANCEL', bookingId: booking.id, ...eventCard(booking.event, format) }, lang);
}

const HANDLERS = { my_bookings: myBookings, propose_booking: proposeBooking, propose_cancel: proposeCancel };

/**
 * Run one tool call from the model. Never throws for a bad call - the model gets a reason it
 * can explain instead. Database errors still throw (they are ours, not the model's).
 * @param {{ function: { name: string, arguments: string } }} call
 * @param {{ userId: string, role: string, lang: 'ar' | 'en', format: (d: Date) => string, now: Date }} ctx
 */
async function runTool(call, ctx) {
  const handler = HANDLERS[call?.function?.name];
  if (!handler) return no('UNKNOWN_TOOL');
  // Defence in depth: the tools are not even offered to other roles.
  if (ctx.role !== 'ATTENDEE') return no('ATTENDEE_ONLY');
  let args;
  try {
    args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
  } catch {
    return no('BAD_ARGUMENTS');
  }
  if (!args || typeof args !== 'object') return no('BAD_ARGUMENTS');
  return handler(ctx, args);
}

module.exports = { TOOLS, runTool };
