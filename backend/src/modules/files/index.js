// Module: files - downloads the files organizers attach to events (see lib/eventFiles.js).
// GET /api/files/:id
//
// Who may download: anyone, once the event is APPROVED (it is public then, like the event
// page). Before that - a request still pending, or rejected - only its own organizer and
// admins, read from the session cookie when there is one.
const router = require('express').Router();
const prisma = require('../../lib/prisma');
const { fail } = require('../../lib/response');
const { COOKIE_NAME, verifyToken } = require('../../lib/session');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Opened in the browser tab; anything else (Word, PowerPoint, Excel) downloads.
const INLINE = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

/** The signed-in user (id, role), or null - never an error: this route is public. */
async function sessionUser(req) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  try {
    const { sub } = verifyToken(token);
    return await prisma.user.findFirst({ where: { id: sub, isActive: true }, select: { id: true, role: true } });
  } catch {
    return null;
  }
}

router.get('/:id', async (req, res, next) => {
  if (!UUID_RE.test(req.params.id)) return fail(res, 'File not found', 404, 'FILE_NOT_FOUND');
  try {
    const file = await prisma.eventFile.findUnique({
      where: { id: req.params.id },
      select: { fileName: true, mimeType: true, size: true, data: true, event: { select: { status: true, organizerId: true } } },
    });
    if (!file) return fail(res, 'File not found', 404, 'FILE_NOT_FOUND');

    if (file.event.status !== 'APPROVED') {
      const user = await sessionUser(req);
      const allowed = user && (user.role === 'ADMIN' || user.id === file.event.organizerId);
      // Same answer as a missing file, so a private request's files cannot be discovered.
      if (!allowed) return fail(res, 'File not found', 404, 'FILE_NOT_FOUND');
    }

    const disposition = INLINE.includes(file.mimeType) ? 'inline' : 'attachment';
    // ASCII fallback plus the real (possibly Arabic) name, RFC 6266 / RFC 5987.
    const ascii = file.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
    res.set({
      'Content-Type': file.mimeType,
      'Content-Length': String(file.size),
      'Content-Disposition': `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      // Served as data, never as a page of our site: no sniffing, no scripts.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': file.event.status === 'APPROVED' ? 'public, max-age=3600' : 'private, no-store',
    });
    return res.send(Buffer.from(file.data));
  } catch (e) {
    return next(e);
  }
});

module.exports = router;
