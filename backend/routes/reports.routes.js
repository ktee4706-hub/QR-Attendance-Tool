const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const reportsController = require('../controllers/reports.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/monthly', reportsController.getMonthlyReport);
router.get('/monthly/pdf', reportsController.downloadMonthlyReportPdf);

module.exports = router;
