// Site settings the admin changes from the dashboard, without a code change or a redeploy.
// Stored one row per key in site_settings; a key with no row uses its default below, so a
// fresh database needs no seed. Read through a short cache: these are read on every
// registration and upload but change rarely, and the database is a long round trip away.
const prisma = require('./prisma');

const BANNER_MAX = 200;

// key -> { default, valid(value) } - valid() is the single source of truth for what may be
// stored, used by the admin PUT and when reading rows (a bad row falls back to the default).
const SCHEMA = {
  attendeeRegistrationOpen: { default: true, valid: (v) => typeof v === 'boolean' },
  organizerRegistrationOpen: { default: true, valid: (v) => typeof v === 'boolean' },
  maxFilesPerEvent: { default: 3, valid: (v) => Number.isInteger(v) && v >= 1 && v <= 10 },
  maxFileSizeMB: { default: 5, valid: (v) => Number.isInteger(v) && v >= 1 && v <= 10 },
  bannerEnabled: { default: false, valid: (v) => typeof v === 'boolean' },
  bannerTextAr: { default: '', valid: (v) => typeof v === 'string' && v.trim().length <= BANNER_MAX },
  bannerTextEn: { default: '', valid: (v) => typeof v === 'string' && v.trim().length <= BANNER_MAX },
};

const KEYS = Object.keys(SCHEMA);
const DEFAULTS = Object.fromEntries(KEYS.map((k) => [k, SCHEMA[k].default]));

const CACHE_MS = 30_000;
let cache = null; // { at, values }

/** Every setting, defaults filled in. */
async function getSettings() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.values;
  const rows = (await prisma.siteSetting.findMany({ where: { key: { in: KEYS } } })) ?? [];
  const values = { ...DEFAULTS };
  for (const row of rows) {
    if (SCHEMA[row.key].valid(row.value)) values[row.key] = row.value;
  }
  cache = { at: Date.now(), values };
  return values;
}

/**
 * Checks a partial update from the admin. Returns { changes } with trimmed strings, or
 * { error: key } for the first unknown key or invalid value.
 */
function validateChanges(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'body' };
  const changes = {};
  for (const [key, value] of Object.entries(body)) {
    if (!SCHEMA[key] || !SCHEMA[key].valid(value)) return { error: key };
    changes[key] = typeof value === 'string' ? value.trim() : value;
  }
  if (Object.keys(changes).length === 0) return { error: 'body' };
  return { changes };
}

/** Saves the given keys (all in one transaction) and returns the full, fresh settings. */
async function updateSettings(changes) {
  await prisma.$transaction(
    Object.entries(changes).map(([key, value]) =>
      prisma.siteSetting.upsert({ where: { key }, update: { value }, create: { key, value } })
    )
  );
  cache = null;
  return getSettings();
}

/** What anyone may read (the banner and whether sign-up is open) - for GET /api/settings. */
function publicSettings(values) {
  return {
    attendeeRegistrationOpen: values.attendeeRegistrationOpen,
    organizerRegistrationOpen: values.organizerRegistrationOpen,
    maxFilesPerEvent: values.maxFilesPerEvent,
    maxFileSizeMB: values.maxFileSizeMB,
    banner: values.bannerEnabled ? { ar: values.bannerTextAr, en: values.bannerTextEn } : null,
  };
}

/** Tests reset the cache between cases. */
const clearSettingsCache = () => {
  cache = null;
};

module.exports = { getSettings, updateSettings, validateChanges, publicSettings, clearSettingsCache, DEFAULTS, BANNER_MAX };
