const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const orgController = require('../controllers/organization.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/', orgController.getOrganization);
router.put('/name', orgController.updateOrganizationName);
router.put('/cutoff-time', orgController.updateCutoffTime);
router.get('/qr', orgController.getQrCode);
router.get('/qr/download', orgController.downloadQrCodePng);
router.get('/stream', orgController.streamEvents);

module.exports = router;
