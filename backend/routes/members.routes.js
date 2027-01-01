const express = require('express');
const { requireAuth } = require('../middleware/auth.middleware');
const membersController = require('../controllers/members.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/', membersController.listMembers);
router.post('/', membersController.createMemberAndSendOtp);
router.post('/:id/send-otp', membersController.resendOtp);
router.post('/:id/verify-otp', membersController.verifyMemberOtp);
router.post('/:id/notify', membersController.notifyMember);
router.put('/:id', membersController.updateMember);
router.delete('/:id', membersController.deleteMember);

module.exports = router;
