// Module: admin
// OWNER: Role 3 for this task, by LEADER OVERRIDE (normally Role 2 - see CLAUDE.md).
// Requirements: FR-17 (approve/reject), FR-18 (users), FR-19 (categories), FR-21 (broadcast),
// FR-22 (permanent delete). FR-20 (analytics) lives in ../analytics (Role 6) and is mounted here
// so it shares this admin-only guard.
const router = require('express').Router();
const requireAuth = require('../../middleware/requireAuth');
const requireRole = require('../../middleware/requireRole');

router.use(requireAuth, requireRole('ADMIN'));

router.use('/events', require('./events.routes'));
router.use('/users', require('./users.routes'));
router.use('/categories', require('./categories.routes'));
router.use('/broadcast', require('./broadcast.routes'));
router.use('/analytics', require('../analytics'));

// The dashboard: overview numbers, halls, any booking, and the site settings.
const dashboard = require('./dashboard.controller');
const venues = require('./venues.controller');
router.get('/overview', dashboard.overview);
router.get('/settings', dashboard.readSettings);
router.put('/settings', dashboard.writeSettings);
router.post('/bookings/:id/cancel', dashboard.cancelBooking);
router.get('/venues', venues.list);
router.post('/venues', venues.create);
router.patch('/venues/:id', venues.update);
router.delete('/venues/:id', venues.remove);

module.exports = router;
