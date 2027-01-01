const { pool } = require('../db');
const { sendEmailOtp } = require('../services/email.service');
const { isPushConfigured, sendPushToMember } = require('../services/push.service');
const { broadcast } = require('../services/realtime.service');
const {
  normalizeEmail,
  isValidEmail,
  isValidOtp,
} = require('../utils/validators');
const {
  OTP_EXPIRY_MINUTES,
  generateOtpCode,
  hashOtp,
  verifyOtpHash,
  getOtpExpiryDate,
} = require('../utils/otp');

function formatMember(row) {
  return {
    id: row.id,
    org_id: row.org_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    contact_type: row.email ? 'email' : 'phone',
    contact_value: row.email || row.phone,
    is_verified: row.is_verified,
    verified_at: row.verified_at,
    created_at: row.created_at,
    push_subscription_count: Number(row.push_subscription_count || 0),
  };
}

function validateMemberEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) {
    return { error: 'A valid Email Address is required for verification.' };
  }
  if (!isValidEmail(email)) {
    return { error: 'Please enter a valid Email Address.' };
  }
  return { email };
}

async function issueAndDispatchOtp({ member, orgName }) {
  const email = normalizeEmail(member.email);
  if (!email || !isValidEmail(email)) {
    const err = new Error('Member does not have a valid Email Address configured for OTP verification.');
    err.statusCode = 400;
    throw err;
  }

  const otpCode = generateOtpCode();
  const otpHash = hashOtp(otpCode, member.id);
  const expiresAt = getOtpExpiryDate();

  // Invalidate any previous unverified OTPs for this member
  await pool.query(
    'DELETE FROM otp_verifications WHERE member_id = $1 AND verified = FALSE',
    [member.id]
  );

  await pool.query(
    `INSERT INTO otp_verifications (member_id, contact_type, contact_value, otp_hash, expires_at, verified)
     VALUES ($1, 'email', $2, $3, $4, FALSE)`,
    [member.id, email, otpHash, expiresAt]
  );

  await sendEmailOtp({
    toEmail: email,
    otpCode,
    orgName,
    memberName: member.name,
  });

  return {
    contactType: 'email',
    contactValue: email,
    expiresAt,
    channel: 'email',
    otp_sent: true,
    delivery_status: 'sent',
  };
}

async function listMembers(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT
         m.id,
         m.org_id,
         m.name,
         m.phone,
         m.email,
         m.is_verified,
         m.verified_at,
         m.created_at,
         COALESCE(ps.push_subscription_count, 0)::int AS push_subscription_count
       FROM members m
       LEFT JOIN (
         SELECT member_id, COUNT(*)::int AS push_subscription_count
         FROM push_subscriptions
         WHERE org_id = $1
         GROUP BY member_id
       ) ps ON ps.member_id = m.id
       WHERE m.org_id = $1
       ORDER BY m.created_at DESC`,
      [req.orgId]
    );
    return res.json({ members: rows.map(formatMember) });
  } catch (err) {
    return next(err);
  }
}

async function createMemberAndSendOtp(req, res, next) {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Member Name is required.' });
    }

    const validated = validateMemberEmail(req.body.email);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    // Load organization name for OTP email
    const orgResult = await pool.query('SELECT name FROM organizations WHERE id = $1', [req.orgId]);
    if (orgResult.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }
    const orgName = orgResult.rows[0].name;

    // Insert member as unverified with email verification only (static_qr_token is NEVER modified)
    const insertResult = await pool.query(
      `INSERT INTO members (org_id, name, phone, email, is_verified, verified_at)
       VALUES ($1, $2, NULL, $3, FALSE, NULL)
       RETURNING id, org_id, name, phone, email, is_verified, verified_at, created_at`,
      [req.orgId, name, validated.email]
    );

    const member = { ...insertResult.rows[0], push_subscription_count: 0 };

    try {
      const otpInfo = await issueAndDispatchOtp({ member, orgName });
      const formattedMember = formatMember(member);
      broadcast(req.orgId, 'member_updated', { member: formattedMember });

      return res.status(201).json({
        message: `Email OTP sent to ${otpInfo.contactValue}. Expires in ${OTP_EXPIRY_MINUTES} minutes.`,
        member: formattedMember,
        otp_sent: true,
        emailSent: true,
        channel: 'email',
        delivery_status: 'sent',
        expires_at: otpInfo.expiresAt,
      });
    } catch (deliveryErr) {
      const formattedMember = formatMember(member);
      console.error(
        `[OTP DELIVERY ERROR] Member #${member.id} (email: ${validated.email}):`,
        deliveryErr.message
      );
      broadcast(req.orgId, 'member_updated', { member: formattedMember });
      return res.status(201).json({
        message: `Member saved, but Email OTP delivery failed: ${deliveryErr.message}`,
        warning: `Email delivery failed: ${deliveryErr.message}`,
        member: formattedMember,
        otp_sent: false,
        emailSent: false,
        channel: 'email',
        delivery_status: 'failed',
      });
    }
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'A member with this Email Address already exists in your organization.',
      });
    }
    return next(err);
  }
}

async function resendOtp(req, res, next) {
  try {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Invalid member ID.' });
    }

    const { rows } = await pool.query(
      `SELECT m.id, m.org_id, m.name, m.phone, m.email, m.is_verified, m.verified_at, m.created_at,
              o.name AS org_name
       FROM members m
       JOIN organizations o ON o.id = m.org_id
       WHERE m.id = $1 AND m.org_id = $2`,
      [memberId, req.orgId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = rows[0];
    if (member.is_verified) {
      return res.status(400).json({ error: 'This member is already verified.' });
    }
    if (!member.email) {
      return res.status(400).json({
        error: 'This member has no Email Address on file. Edit the member to add a valid Email Address for OTP verification.',
      });
    }

    try {
      const otpInfo = await issueAndDispatchOtp({ member, orgName: member.org_name });
      return res.json({
        message: `Email OTP resent to ${otpInfo.contactValue}. Expires in ${OTP_EXPIRY_MINUTES} minutes.`,
        otp_sent: true,
        emailSent: true,
        channel: 'email',
        delivery_status: 'sent',
        expires_at: otpInfo.expiresAt,
      });
    } catch (deliveryErr) {
      console.error(`[OTP RESEND ERROR] Member #${member.id}:`, deliveryErr.message);
      return res.status(503).json({
        error: `Email delivery failed: ${deliveryErr.message}`,
        otp_sent: false,
        emailSent: false,
        channel: 'email',
        delivery_status: 'failed',
      });
    }
  } catch (err) {
    return next(err);
  }
}

async function notifyMember(req, res, next) {
  try {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Invalid member ID.' });
    }

    const { rows } = await pool.query(
      `SELECT m.id, m.org_id, m.name, m.phone, m.email, o.name AS org_name, o.static_qr_token
       FROM members m
       JOIN organizations o ON o.id = m.org_id
       WHERE m.id = $1 AND m.org_id = $2`,
      [memberId, req.orgId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = rows[0];
    if (!isPushConfigured()) {
      return res.status(503).json({
        error: 'Web Push VAPID keys are not configured on the server.',
        delivered: false,
        delivery_status: 'push_not_configured',
        push: { attempted: 0, sent: 0, failed: 0, removed: 0, errors: [] },
      });
    }

    const title = String(req.body?.title || '').trim() || `${member.org_name} Notification`;
    const body =
      String(req.body?.body || '').trim() ||
      `Hello ${member.name}, please check your attendance status.`;
    const url = String(req.body?.url || '').trim() || `/scan/${member.static_qr_token}`;

    const pushResult = await sendPushToMember({
      memberId: member.id,
      orgId: member.org_id,
      payload: {
        title: title.slice(0, 120),
        body: body.slice(0, 300),
        url,
        tag: `member-notify-${member.id}`,
      },
    });

    if (pushResult.configured === false) {
      return res.status(503).json({
        error: pushResult.errors?.[0]?.message || 'Web Push VAPID keys are not validly configured on the server.',
        delivered: false,
        delivery_status: 'push_not_configured',
        push: pushResult,
      });
    }

    if (pushResult.attempted === 0) {
      return res.json({
        delivered: false,
        delivery_status: 'pending_subscription',
        message: 'No subscribed browser/device found for this member yet.',
        push: pushResult,
      });
    }

    if (pushResult.removed > 0) {
      broadcast(req.orgId, 'member_updated', { memberId: member.id });
    }

    if (pushResult.sent > 0) {
      const removedNote =
        pushResult.removed > 0 ? ` Removed ${pushResult.removed} expired subscription(s).` : '';
      return res.json({
        delivered: true,
        delivery_status: 'sent',
        message: `Notification sent to ${pushResult.sent} of ${pushResult.attempted} device(s).${removedNote}`,
        push: pushResult,
      });
    }

    const removedNote =
      pushResult.removed > 0 ? ` Removed ${pushResult.removed} expired subscription(s).` : '';
    return res.status(502).json({
      delivered: false,
      delivery_status: 'failed',
      error: `Notification failed for all ${pushResult.attempted} subscribed device(s).${removedNote}`,
      push: pushResult,
    });
  } catch (err) {
    return next(err);
  }
}

async function verifyMemberOtp(req, res, next) {
  try {
    const memberId = Number(req.params.id);
    const otpCode = String(req.body.otp || '').trim();

    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Invalid member ID.' });
    }
    if (!isValidOtp(otpCode)) {
      return res.status(400).json({ error: 'Please enter a valid 6-digit OTP code.' });
    }

    // Fast single lookup for member + latest unverified OTP
    const { rows } = await pool.query(
      `SELECT m.id, m.org_id, m.name, m.phone, m.email, m.is_verified, m.verified_at, m.created_at,
              COALESCE((SELECT COUNT(*)::int FROM push_subscriptions ps WHERE ps.member_id = m.id), 0) AS push_subscription_count,
              v.id AS otp_id, v.otp_hash, v.expires_at, v.verified AS otp_verified
       FROM members m
       LEFT JOIN LATERAL (
         SELECT id, otp_hash, expires_at, verified
         FROM otp_verifications
         WHERE member_id = m.id AND verified = FALSE
         ORDER BY created_at DESC
         LIMIT 1
       ) v ON TRUE
       WHERE m.id = $1 AND m.org_id = $2`,
      [memberId, req.orgId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const row = rows[0];
    if (row.is_verified) {
      return res.json({
        success: true,
        message: 'Verified Successfully!',
        member: formatMember(row),
      });
    }

    if (!row.otp_id) {
      return res.status(400).json({
        error: 'No active Email OTP found for this member. Please resend OTP.',
      });
    }

    if (new Date(row.expires_at).getTime() < Date.now()) {
      return res.status(400).json({
        error: 'OTP has expired. Please request a new Email OTP.',
      });
    }

    const isMatch = verifyOtpHash(otpCode, row.id, row.otp_hash);
    if (!isMatch) {
      return res.status(400).json({
        error: 'Invalid OTP code. Please double-check and try again.',
      });
    }

    await pool.query('UPDATE otp_verifications SET verified = TRUE WHERE id = $1', [row.otp_id]);
    const updated = await pool.query(
      `UPDATE members
       SET is_verified = TRUE, verified_at = NOW()
       WHERE id = $1 AND org_id = $2
       RETURNING id, org_id, name, phone, email, is_verified, verified_at, created_at`,
      [memberId, req.orgId]
    );

    const formatted = formatMember({
      ...updated.rows[0],
      push_subscription_count: row.push_subscription_count,
    });
    broadcast(req.orgId, 'member_verified', { member: formatted });

    return res.json({
      success: true,
      message: 'Verified Successfully!',
      member: formatted,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateMember(req, res, next) {
  try {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Invalid member ID.' });
    }

    const name = String(req.body.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Member Name is required.' });
    }

    const validated = validateMemberEmail(req.body.email);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const existingResult = await pool.query(
      `SELECT id, phone, email, is_verified, verified_at
       FROM members
       WHERE id = $1 AND org_id = $2`,
      [memberId, req.orgId]
    );

    if (existingResult.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const existing = existingResult.rows[0];
    const emailChanged =
      (existing.email || '').toLowerCase() !== validated.email.toLowerCase();

    const updatedResult = await pool.query(
      `UPDATE members
       SET name = $1,
           phone = NULL,
           email = $2,
           is_verified = CASE WHEN $3 THEN FALSE ELSE is_verified END,
           verified_at = CASE WHEN $3 THEN NULL ELSE verified_at END
       WHERE id = $4 AND org_id = $5
       RETURNING id, org_id, name, phone, email, is_verified, verified_at, created_at`,
      [name, validated.email, emailChanged, memberId, req.orgId]
    );

    if (emailChanged) {
      await pool.query('DELETE FROM otp_verifications WHERE member_id = $1 AND verified = FALSE', [memberId]);
    }

    await pool.query(
      'UPDATE push_subscriptions SET phone = NULL WHERE member_id = $1 AND org_id = $2',
      [memberId, req.orgId]
    );

    const subCountResult = await pool.query(
      'SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE member_id = $1 AND org_id = $2',
      [memberId, req.orgId]
    );

    const formatted = formatMember({
      ...updatedResult.rows[0],
      push_subscription_count: subCountResult.rows[0]?.count || 0,
    });
    broadcast(req.orgId, 'member_updated', { member: formatted });

    return res.json({
      member: formatted,
      contact_changed: emailChanged,
      message: emailChanged
        ? 'Member updated. Because the Email Address changed, please send and verify a new Email OTP.'
        : 'Member updated successfully.',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'Another member already uses this Email Address.',
      });
    }
    return next(err);
  }
}

async function deleteMember(req, res, next) {
  try {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Invalid member ID.' });
    }

    const { rows } = await pool.query(
      'DELETE FROM members WHERE id = $1 AND org_id = $2 RETURNING id',
      [memberId, req.orgId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    broadcast(req.orgId, 'member_deleted', { memberId });
    return res.json({ ok: true, message: 'Member deleted successfully.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMembers,
  createMemberAndSendOtp,
  resendOtp,
  notifyMember,
  verifyMemberOtp,
  updateMember,
  deleteMember,
};
