const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const authController = require('../controllers/auth.controller');

const router = express.Router();

router.get('/config', authController.getAuthConfig);
router.post('/signup', authController.signup);
router.post('/signin', authController.signin);
router.post('/google', authController.googleSignin);
router.get('/me', requireAuth, authController.getMe);
router.post('/logout', authController.logout);

module.exports = router;
