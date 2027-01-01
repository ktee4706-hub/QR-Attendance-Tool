const webpush = require('web-push');
const { pool } = require('../db');

/**
 * Web Push notification service powered by `web-push` and VAPID keys from config.env.
 * Never fakes delivery and automatically deletes stale 404/410 subscriptions.
 */

let configuredKey = null;

function getVapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || '').trim();
  return { publicKey, privateKey, subject };
}

function isPushConfigured() {
  const { publicKey, privateKey, subject } = getVapidConfig();
  return Boolean(publicKey && privateKey && subject);
}

function getPublicVapidKey() {
  const { publicKey } = getVapidConfig();
  return publicKey || null;
}

function ensureVapidConfigured() {
  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!publicKey || !privateKey || !subject) {
    return { ok: false, error: 'VAPID keys are not fully configured in config.env.' };
  }

  const nextKey = `${subject}|${publicKey}|${privateKey}`;
  if (configuredKey !== nextKey) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      configuredKey = nextKey;
    } catch (err) {
      configuredKey = null;
      console.error('[PUSH] Invalid VAPID configuration:', err.message);
      return { ok: false, error: `Invalid VAPID configuration: ${err.message}` };
    }
  }
  return { ok: true, error: null };
}

async function deleteSubscriptionById(id) {
  await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [id]);
}

async function sendPushToMember({ memberId, orgId, payload }) {
  const vapidCheck = ensureVapidConfigured();
  if (!vapidCheck.ok) {
    console.warn(`[PUSH] Skipped: ${vapidCheck.error}`);
    return {
      attempted: 0,
      sent: 0,
      failed: 0,
      removed: 0,
      configured: false,
      errors: [{ message: vapidCheck.error }],
    };
  }

  const params = [memberId];
  let query = `
    SELECT id, endpoint, p256dh, auth
    FROM push_subscriptions
    WHERE member_id = $1
  `;
  if (orgId !== undefined && orgId !== null) {
    params.push(orgId);
    query += ' AND org_id = $2';
  }

  const { rows } = await pool.query(query, params);
  if (rows.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      failed: 0,
      removed: 0,
      errors: [],
    };
  }

  const serializedPayload = JSON.stringify({
    title: payload?.title || 'Attendance Notification',
    body: payload?.body || '',
    url: payload?.url || '/',
    tag: payload?.tag || 'attendance-notification',
    timestamp: Date.now(),
  });

  const results = await Promise.allSettled(
    rows.map((sub) =>
      webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        serializedPayload,
        { TTL: 60 * 60 }
      )
    )
  );

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const errors = [];
  const usedIds = [];

  for (let i = 0; i < results.length; i++) {
    const sub = rows[i];
    const outcome = results[i];

    if (outcome.status === 'fulfilled') {
      sent += 1;
      usedIds.push(sub.id);
      continue;
    }

    const err = outcome.reason || {};
    const statusCode = Number(err.statusCode) || null;
    const message = err.body || err.message || 'Unknown push delivery error';

    if (statusCode === 404 || statusCode === 410) {
      removed += 1;
      try {
        await deleteSubscriptionById(sub.id);
        console.log(`[PUSH] Removed expired subscription #${sub.id} (HTTP ${statusCode}).`);
      } catch (deleteErr) {
        console.error(`[PUSH] Failed deleting expired subscription #${sub.id}:`, deleteErr.message);
      }
      errors.push({
        subscription_id: sub.id,
        statusCode,
        removed: true,
        message: 'Subscription expired or unsubscribed; removed automatically.',
      });
    } else {
      failed += 1;
      console.error(`[PUSH] Delivery error for subscription #${sub.id} (HTTP ${statusCode}):`, message);
      errors.push({
        subscription_id: sub.id,
        statusCode,
        removed: false,
        message: String(message).slice(0, 240),
      });
    }
  }

  if (usedIds.length > 0) {
    await pool
      .query('UPDATE push_subscriptions SET last_used_at = NOW() WHERE id = ANY($1::int[])', [usedIds])
      .catch((err) => {
        console.warn('[PUSH] Failed to update last_used_at:', err.message);
      });
  }

  console.log(
    `[PUSH] Member #${memberId}: attempted=${rows.length} sent=${sent} failed=${failed} removed=${removed}`
  );

  return {
    attempted: rows.length,
    sent,
    failed,
    removed,
    errors,
  };
}

module.exports = {
  isPushConfigured,
  getPublicVapidKey,
  sendPushToMember,
};
