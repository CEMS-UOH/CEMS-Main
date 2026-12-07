// Files attached to an event (programme, poster, slides), shared by the organizer and admin
// modules. Uploaded as JSON { fileName, mimeType, data: <base64> } - no multipart library
// needed for files this small - and stored in event_files (see schema.prisma).
//
// Checked here, never trusted from the client: the type must be on the list below AND the
// file's first bytes must match it (a renamed .exe is refused), the name is cleaned, and the
// size and count limits come from the admin's settings.
const prisma = require('./prisma');
const { HttpError } = require('./response');
const { getSettings } = require('./settings');

const startsWith = (buf, bytes) => bytes.every((b, i) => buf[i] === b);
const OOXML = (buf) => startsWith(buf, [0x50, 0x4b, 0x03, 0x04]); // a zip: docx/pptx/xlsx

// mimeType -> allowed extensions and a check of the file's own first bytes.
const TYPES = {
  'application/pdf': { ext: ['pdf'], magic: (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46]) },
  'image/png': { ext: ['png'], magic: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  'image/jpeg': { ext: ['jpg', 'jpeg'], magic: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  'image/webp': {
    ext: ['webp'],
    magic: (b) => startsWith(b, [0x52, 0x49, 0x46, 0x46]) && b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: ['docx'], magic: OOXML },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { ext: ['pptx'], magic: OOXML },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: ['xlsx'], magic: OOXML },
};

const ALLOWED_MIME_TYPES = Object.keys(TYPES);
const MAX_NAME = 120;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Metadata only - the bytes are read by the download endpoint and nowhere else. */
const FILE_SELECT = { id: true, fileName: true, mimeType: true, size: true, createdAt: true };

/** Strips folders and characters that are unsafe in a file name; keeps Arabic and spaces. */
function cleanFileName(name) {
  const base = String(name).split(/[\\/]/).pop();
  return base
    .replace(/[\u0000-\u001f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
}

/**
 * Validates an upload body against the type list and the admin's size limit.
 * Returns { file: { fileName, mimeType, size, data: Buffer } } or { error: [message, code] }.
 */
function readUpload(body, maxFileSizeMB) {
  const { fileName, mimeType, data } = body || {};
  const name = typeof fileName === 'string' ? cleanFileName(fileName) : '';
  if (!name) return { error: ['fileName is required', 'INVALID_FILE'] };

  const type = TYPES[mimeType];
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (!type || !type.ext.includes(ext)) {
    return { error: ['Allowed files: PDF, images (PNG, JPG, WEBP), Word, PowerPoint, Excel', 'FILE_TYPE_NOT_ALLOWED'] };
  }

  if (typeof data !== 'string' || data.length === 0 || data.length % 4 !== 0 || !BASE64_RE.test(data)) {
    return { error: ['data must be the file content in base64', 'INVALID_FILE'] };
  }
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > maxFileSizeMB * 1024 * 1024) {
    return { error: [`Each file can be at most ${maxFileSizeMB} MB`, 'FILE_TOO_LARGE'] };
  }
  if (!type.magic(bytes)) {
    return { error: ['The file content does not match its type', 'FILE_TYPE_NOT_ALLOWED'] };
  }
  return { file: { fileName: name, mimeType, size: bytes.length, data: bytes } };
}

/** Adds a file to an event, within the admin's count limit. Returns the file's metadata. */
async function addFile(eventId, body) {
  const settings = await getSettings();
  const { file, error } = readUpload(body, settings.maxFileSizeMB);
  if (error) throw new HttpError(error[1] === 'FILE_TOO_LARGE' ? 413 : 422, error[0], error[1]);

  const count = await prisma.eventFile.count({ where: { eventId } });
  if (count >= settings.maxFilesPerEvent) {
    throw new HttpError(
      409,
      `An event can have at most ${settings.maxFilesPerEvent} files`,
      'FILE_LIMIT_REACHED'
    );
  }
  return prisma.eventFile.create({ data: { ...file, eventId }, select: FILE_SELECT });
}

/** Removes one file from an event. A file of another event is reported as not found. */
async function removeFile(eventId, fileId) {
  const { count } = await prisma.eventFile.deleteMany({ where: { id: fileId, eventId } });
  if (count === 0) throw new HttpError(404, 'File not found', 'FILE_NOT_FOUND');
}

/** Upload bodies are larger than the 1 MB the rest of the API accepts (base64 adds a third). */
const UPLOAD_PATH = /^\/api\/(organizer|admin)\/events\/[^/]+\/files$/;
const UPLOAD_BODY_LIMIT = '15mb';

module.exports = {
  ALLOWED_MIME_TYPES,
  FILE_SELECT,
  UPLOAD_PATH,
  UPLOAD_BODY_LIMIT,
  cleanFileName,
  readUpload,
  addFile,
  removeFile,
};
