const router = require('express').Router();
const protect = require('../middleware/internalApiAuth');
const monitor = require('../services/whatsappMonitorService');

router.get('/admin/whatsapp/status', protect, async (_req, res, next) => {
  try { res.set('X-Robots-Tag', 'noindex, nofollow').json(await monitor.status()); }
  catch (error) { next(error); }
});

module.exports = router;