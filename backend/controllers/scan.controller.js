const { pool } = require('../db');
const { broadcast } = require('../services/realtime.service');
const { isPushConfigured, getPublicVapidKey, sendPushToMember } = require('../services/push.service');
const { getServerNowParts, formatTimeHHMM, timeToSeconds, formatDateInTz } = require('../utils/datetime');
const { normalizeEmail, normalizePhone, isValidEmail, isValidPhone } = require('../utils/validators');

function formatAttendanceRow(row) {
  return {
    id: row.id || null,
    member_id: row.member_id,
    member_name: row.member_name,
    contact_type: row.phone ? 'phone' : 'email',
    contact_value: row.phone || row.email,
    is_verified: Boolean(row.is_verified),
    log_date: formatDateInTz(row.log_date),
    check_in_time: formatTimeHHMM(row.check_in_time),
    check_out_time: formatTimeHHMM(row.check_out_time),
    status: row.status,
  };
}

async function getOrganizationByToken(staticQrToken) {
  const { rows } = await pool.query(
    `SELECT id, name, static_qr_token, cutoff_time
     FROM organizations
     WHERE static_qr_token = $1`,
    [staticQrToken]
  );
  return rows[0] || null;
}

async function getScanPageInfo(req, res, next) {
  try {
    const token = String(req.params.staticQrToken || '').trim();
    const org = await getOrganizationByToken(token);
    if (!org) {
      return res.status(404).json({ error: 'Invalid QR code. Organization not found.' });
    }

    const { dateStr } = getServerNowParts();
    return res.json({
      organization: {
        name: org.name,
        static_qr_token: org.static_qr_token,
        cutoff_configured: Boolean(org.cutoff_time),
        cutoff_time: formatTimeHHMM(org.cutoff_time),
      },
      today_date: dateStr,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Direct verified-member recognition using their already-verified Phone or Email.
 * Does NOT prompt for OTP again.
 */
async function identifyVerifiedMember(req, res, next) {
  try {
    const token = String(req.params.staticQrToken || '').trim();
    const org = await getOrganizationByToken(token);
    if (!org) {
      return res.status(404).json({ error: 'Invalid QR code. Organization not found.' });
    }

    const rawContact = String(req.body.contact || '').trim();
    if (!rawContact) {
      return res.status(400).json({ error: 'Enter your registered Phone Number or Email Address.' });
    }

    const looksLikeEmail = rawContact.includes('@');
    let query;
    let params;

    if (looksLikeEmail) {
      const email = normalizeEmail(rawContact);
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid Email Address.' });
      }
      query = `SELECT id, name, phone, email, is_verified FROM members WHERE org_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`;
      params = [org.id, email];
    } else {
      const phone = normalizePhone(rawContact);
      if (!isValidPhone(phone)) {
        return res.status(400).json({ error: 'Please enter a valid Phone Number.' });
      }
      query = `SELECT id, name, phone, email, is_verified FROM members WHERE org_id = $1 AND phone = $2 LIMIT 1`;
      params = [org.id, phone];
    }

    const memberResult = await pool.query(query, params);
    if (memberResult.rows.length === 0) {
      return res.status(404).json({
        error: 'No member found with that contact in this organization. Please ask your Admin to add you.',
      });
    }

    const member = memberResult.rows[0];
    if (!member.is_verified) {
      return res.status(403).json({
        error: 'Your account is pending one-time verification by the Admin. Please contact your Admin.',
      });
    }

    const { dateStr } = getServerNowParts();
    const logResult = await pool.query(
      `SELECT id, log_date, check_in_time, check_out_time, status
       FROM attendance_logs
       WHERE org_id = $1 AND member_id = $2 AND log_date = $3`,
      [org.id, member.id, dateStr]
    );

    const todayRecord = logResult.rows[0]
      ? {
          log_date: formatDateInTz(logResult.rows[0].log_date),
          check_in_time: formatTimeHHMM(logResult.rows[0].check_in_time),
          check_out_time: formatTimeHHMM(logResult.rows[0].check_out_time),
          status: logResult.rows[0].status,
        }
      : null;

    return res.json({
      member: {
        id: member.id,
        name: member.name,
        contact_type: member.phone ? 'phone' : 'email',
        contact_value: member.phone || member.email,
      },
      today_record: todayRecord,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Process a QR scan with strict idempotent duplicate-scan protection.
 * - First check-in scan of the day: inserts atomically, computes On Time / Late against Admin cutoff_time, returns "Done".
 * - Second/duplicate check-in scan: leaves first record untouched, returns "Already Scanned".
 * - First check-out scan of the day: records check_out_time atomically, returns "Done".
 * - Second/duplicate check-out scan: leaves existing record untouched, returns "Already Scanned".
 */
async function processScan(req, res, next) {
  try {
    const token = String(req.params.staticQrToken || '').trim();
    const memberId = Number(req.body.memberId);
    const action = req.body.action === 'check_out' ? 'check_out' : 'check_in';

    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Member identification is required.' });
    }

    const org = await getOrganizationByToken(token);
    if (!org) {
      return res.status(404).json({ error: 'Invalid QR code. Organization not found.' });
    }

    const memberResult = await pool.query(
      `SELECT id, name, phone, email, is_verified
       FROM members
       WHERE id = $1 AND org_id = $2`,
      [memberId, org.id]
    );

    if (memberResult.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found in this organization.' });
    }

    const member = memberResult.rows[0];
    if (!member.is_verified) {
      return res.status(403).json({
        error: 'Member is not verified yet. Please ask your Admin to complete one-time verification.',
      });
    }

    const { dateStr, timeStr } = getServerNowParts();

    if (action === 'check_in') {
      // Cutoff time MUST be set by Admin — never hardcoded
      if (!org.cutoff_time) {
        return res.status(400).json({
          error: 'Cutoff time has not been set yet by the Admin. Please ask your Admin to configure it in Settings.',
        });
      }

      const nowSeconds = timeToSeconds(timeStr);
      const cutoffSeconds = timeToSeconds(org.cutoff_time);
      const status = nowSeconds <= cutoffSeconds ? 'On Time' : 'Late';

      // Atomic idempotent insert — NEVER overwrites or corrupts an existing record
      const insertResult = await pool.query(
        `INSERT INTO attendance_logs (org_id, member_id, log_date, check_in_time, check_out_time, status)
         VALUES ($1, $2, $3, $4, NULL, $5)
         ON CONFLICT (org_id, member_id, log_date) DO NOTHING
         RETURNING id, org_id, member_id, log_date, check_in_time, check_out_time, status`,
        [org.id, member.id, dateStr, timeStr, status]
      );

      if (insertResult.rows.length > 0) {
        const record = formatAttendanceRow({
          ...insertResult.rows[0],
          member_name: member.name,
          phone: member.phone,
          email: member.email,
          is_verified: member.is_verified,
        });

        broadcast(org.id, 'attendance_updated', {
          action: 'check_in',
          record,
          alert_late: record.status === 'Late',
        });

        // Non-blocking Web Push confirmation to the member's subscribed devices
        sendPushToMember({
          memberId: member.id,
          orgId: org.id,
          payload: {
            title: `${org.name} — Check-In ${record.status}`,
            body: `Checked in at ${record.check_in_time} on ${record.log_date} (${record.status}).`,
            url: `/scan/${org.static_qr_token}`,
            tag: `checkin-${member.id}-${dateStr}`,
          },
        }).catch((err) => {
          console.error('[PUSH] Non-blocking check-in notification error:', err.message);
        });

        console.log(
          `[SCAN] CHECK-IN org=${org.id} member=${member.id} date=${dateStr} time=${timeStr} status=${status}`
        );

        return res.status(201).json({
          result: 'done',
          message: 'Done',
          action: 'check_in',
          record,
        });
      }

      // Duplicate scan — fetch original intact record and return "Already Scanned"
      const existingResult = await pool.query(
        `SELECT id, org_id, member_id, log_date, check_in_time, check_out_time, status
         FROM attendance_logs
         WHERE org_id = $1 AND member_id = $2 AND log_date = $3`,
        [org.id, member.id, dateStr]
      );

      const record = formatAttendanceRow({
        ...existingResult.rows[0],
        member_name: member.name,
        phone: member.phone,
        email: member.email,
        is_verified: member.is_verified,
      });

      console.log(
        `[SCAN] DUPLICATE CHECK-IN IGNORED (kept intact) org=${org.id} member=${member.id} date=${dateStr}`
      );

      return res.json({
        result: 'already_scanned',
        message: 'Already Scanned',
        action: 'check_in',
        record,
      });
    }

    // Check-Out flow (idempotent)
    const existingResult = await pool.query(
      `SELECT id, org_id, member_id, log_date, check_in_time, check_out_time, status
       FROM attendance_logs
       WHERE org_id = $1 AND member_id = $2 AND log_date = $3`,
      [org.id, member.id, dateStr]
    );

    if (existingResult.rows.length === 0) {
      return res.status(400).json({
        error: 'No Check-In found for today. Please Check In first.',
      });
    }

    const updatedResult = await pool.query(
      `UPDATE attendance_logs
       SET check_out_time = $1
       WHERE id = $2 AND check_out_time IS NULL
       RETURNING id, org_id, member_id, log_date, check_in_time, check_out_time, status`,
      [timeStr, existingResult.rows[0].id]
    );

    if (updatedResult.rows.length > 0) {
      const record = formatAttendanceRow({
        ...updatedResult.rows[0],
        member_name: member.name,
        phone: member.phone,
        email: member.email,
        is_verified: member.is_verified,
      });

      broadcast(org.id, 'attendance_updated', {
        action: 'check_out',
        record,
        alert_late: false,
      });

      // Non-blocking Web Push confirmation to the member's subscribed devices
      sendPushToMember({
        memberId: member.id,
        orgId: org.id,
        payload: {
          title: `${org.name} — Check-Out Recorded`,
          body: `Checked out at ${record.check_out_time} on ${record.log_date}.`,
          url: `/scan/${org.static_qr_token}`,
          tag: `checkout-${member.id}-${dateStr}`,
        },
      }).catch((err) => {
        console.error('[PUSH] Non-blocking check-out notification error:', err.message);
      });

      console.log(
        `[SCAN] CHECK-OUT org=${org.id} member=${member.id} date=${dateStr} time=${timeStr}`
      );

      return res.json({
        result: 'done',
        message: 'Done',
        action: 'check_out',
        record,
      });
    }

    // Duplicate Check-Out scan — keep existing record intact
    const intactRecord = formatAttendanceRow({
      ...existingResult.rows[0],
      member_name: member.name,
      phone: member.phone,
      email: member.email,
      is_verified: member.is_verified,
    });

    console.log(
      `[SCAN] DUPLICATE CHECK-OUT IGNORED (kept intact) org=${org.id} member=${member.id} date=${dateStr}`
    );

    return res.json({
      result: 'already_scanned',
      message: 'Already Scanned',
      action: 'check_out',
      record: intactRecord,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Admin daily attendance view for a given date (defaults to today).
 * Shows all members with their check-in/check-out/status, marking unscanned members as Absent.
 */
async function getDailyAttendance(req, res, next) {
  try {
    const { dateStr: todayDate } = getServerNowParts();
    const requestedDate = String(req.query.date || todayDate).trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      return res.status(400).json({ error: 'Invalid date format. Use YYYY-MM-DD.' });
    }

    const { rows } = await pool.query(
      `SELECT
         m.id AS member_id,
         m.name AS member_name,
         m.phone,
         m.email,
         m.is_verified,
         l.id,
         COALESCE(l.log_date, $2::date) AS log_date,
         l.check_in_time,
         l.check_out_time,
         COALESCE(l.status, 'Absent') AS status
       FROM members m
       LEFT JOIN attendance_logs l
         ON l.member_id = m.id
        AND l.org_id = m.org_id
        AND l.log_date = $2::date
       WHERE m.org_id = $1
       ORDER BY
         CASE
           WHEN l.status = 'Late' THEN 1
           WHEN l.status = 'On Time' THEN 2
           ELSE 3
         END,
         m.name ASC`,
      [req.orgId, requestedDate]
    );

    const logs = rows.map(formatAttendanceRow);
    const summary = {
      total_members: logs.length,
      on_time: logs.filter((r) => r.status === 'On Time').length,
      late: logs.filter((r) => r.status === 'Late').length,
      absent: logs.filter((r) => r.status === 'Absent').length,
    };

    return res.json({
      date: requestedDate,
      summary,
      logs,
    });
  } catch (err) {
    return next(err);
  }
}

async function getPushPublicKey(req, res, next) {
  try {
    const token = String(req.params.staticQrToken || '').trim();
    const org = await getOrganizationByToken(token);
    if (!org) {
      return res.status(404).json({ error: 'Invalid QR code. Organization not found.' });
    }

    return res.json({
      configured: isPushConfigured(),
      publicKey: getPublicVapidKey(),
    });
  } catch (err) {
    return next(err);
  }
}

async function subscribePush(req, res, next) {
  try {
    const token = String(req.params.staticQrToken || '').trim();
    const memberId = Number(req.body?.memberId);
    const subscription = req.body?.subscription;

    if (!Number.isInteger(memberId)) {
      return res.status(400).json({ error: 'Valid memberId is required.' });
    }

    const endpoint = String(subscription?.endpoint || '').trim();
    const p256dh = String(subscription?.keys?.p256dh || '').trim();
    const auth = String(subscription?.keys?.auth || '').trim();

    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({
        error: 'Valid push subscription object (endpoint, keys.p256dh, keys.auth) is required.',
      });
    }

    const org = await getOrganizationByToken(token);
    if (!org) {
      return res.status(404).json({ error: 'Invalid QR code. Organization not found.' });
    }

    const memberResult = await pool.query(
      'SELECT id, phone FROM members WHERE id = $1 AND org_id = $2',
      [memberId, org.id]
    );
    if (memberResult.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found in this organization.' });
    }

    const member = memberResult.rows[0];
    const userAgent = String(req.get('user-agent') || '').slice(0, 500) || null;

    await pool.query(
      `INSERT INTO push_subscriptions (org_id, member_id, phone, endpoint, p256dh, auth, user_agent, last_used_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (endpoint) DO UPDATE
       SET org_id = EXCLUDED.org_id,
           member_id = EXCLUDED.member_id,
           phone = EXCLUDED.phone,
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           user_agent = EXCLUDED.user_agent,
           last_used_at = NOW()`,
      [org.id, member.id, member.phone || null, endpoint, p256dh, auth, userAgent]
    );

    broadcast(org.id, 'member_updated', { memberId: member.id });

    return res.status(201).json({
      ok: true,
      message: 'Notifications enabled on this device.',
    });
  } catch (err) {
    return next(err);
  }
}

async function unsubscribePush(req, res, next) {
  try {
    const token = String(req.params.staticQrToken || '').trim();
    const endpoint = String(req.body?.endpoint || '').trim();
    const memberId = req.body?.memberId !== undefined ? Number(req.body.memberId) : null;

    if (!endpoint) {
      return res.status(400).json({ error: 'Subscription endpoint is required.' });
    }

    const org = await getOrganizationByToken(token);
    if (!org) {
      return res.status(404).json({ error: 'Invalid QR code. Organization not found.' });
    }

    let deleteResult;
    if (Number.isInteger(memberId)) {
      deleteResult = await pool.query(
        'DELETE FROM push_subscriptions WHERE org_id = $1 AND member_id = $2 AND endpoint = $3 RETURNING member_id',
        [org.id, memberId, endpoint]
      );
    } else {
      deleteResult = await pool.query(
        'DELETE FROM push_subscriptions WHERE org_id = $1 AND endpoint = $2 RETURNING member_id',
        [org.id, endpoint]
      );
    }

    if (deleteResult.rows.length > 0) {
      broadcast(org.id, 'member_updated', { memberId: deleteResult.rows[0].member_id });
    }

    return res.json({
      ok: true,
      removed: deleteResult.rows.length,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getScanPageInfo,
  identifyVerifiedMember,
  processScan,
  getDailyAttendance,
  getPushPublicKey,
  subscribePush,
  unsubscribePush,
};
