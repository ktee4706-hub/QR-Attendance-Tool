const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const scanController = require('../controllers/scan.controller');

const router = express.Router();

// Admin protected daily attendance logs endpoint
router.get('/logs/daily', requireAuth, scanController.getDailyAttendance);

// Public static QR endpoints (verified members only, NO OTP re-verification)
router.get('/:staticQrToken/push/public-key', scanController.getPushPublicKey);
router.post('/:staticQrToken/push/subscribe', scanController.subscribePush);
router.delete('/:staticQrToken/push/unsubscribe', scanController.unsubscribePush);
router.get('/:staticQrToken', scanController.getScanPageInfo);
router.post('/:staticQrToken/identify', scanController.identifyVerifiedMember);
router.post('/:staticQrToken', scanController.processScan);

module.exports = router;
