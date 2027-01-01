const nodemailer = require('nodemailer');

/**
 * Real Email OTP delivery service.
 * Supports Brevo HTTPS API, Resend HTTPS API (both work on Render Free),
 * and SMTP via nodemailer with strict 10-second timeouts (for local dev).
 * Never fakes or silently ignores failed deliveries.
 */

const EMAIL_TIMEOUT_MS = 10000;

let cachedTransporter = null;
let cachedConfigKey = null;

function getSmtpTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (!host || !user || !pass) {
    throw new Error(
      'SMTP credentials missing. Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS in config.env.'
    );
  }

  const configKey = `${host}:${port}:${secure}:${user}`;
  if (!cachedTransporter || cachedConfigKey !== configKey) {
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: EMAIL_TIMEOUT_MS,
      greetingTimeout: EMAIL_TIMEOUT_MS,
      socketTimeout: EMAIL_TIMEOUT_MS,
    });
    cachedConfigKey = configKey;
  }

  return cachedTransporter;
}

async function sendViaResend({ toEmail, subject, html, text }) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from =
    (process.env.RESEND_FROM || '').trim() ||
    (process.env.SMTP_FROM || '').trim() ||
    'onboarding@resend.dev';

  if (!apiKey) {
    throw new Error(
      'Resend API key missing. Set RESEND_API_KEY (and optionally RESEND_FROM) in environment variables.'
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);

  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject,
        html,
        text,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Resend API request timed out after 10 seconds.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `Resend API error (${response.status})`);
  }

  return { provider: 'resend', messageId: data.id || null };
}

async function sendViaBrevo({ toEmail, orgName, subject, html }) {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (
    process.env.BREVO_FROM ||
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    ''
  ).trim();
  const senderName = (orgName || '').trim() || 'QR Attendance';

  if (!apiKey) {
    throw new Error(
      'Brevo API key missing. Set BREVO_API_KEY (and BREVO_FROM) in environment variables.'
    );
  }
  if (!senderEmail) {
    throw new Error(
      'Brevo sender email missing. Set BREVO_FROM (or EMAIL_FROM / SMTP_FROM) to a verified Brevo sender address.'
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);

  let response;
  try {
    response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: {
          email: senderEmail,
          name: senderName,
        },
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      const msg = 'Brevo API request timed out after 10 seconds.';
      console.error(`[EMAIL] ${msg}`);
      throw new Error(msg);
    }
    console.error('[EMAIL] Brevo fetch error:', err.message);
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.message || data.code || JSON.stringify(data) || response.statusText;
    const msg = `Brevo API error (${response.status}): ${detail}`;
    console.error(`[EMAIL] ${msg}`);
    throw new Error(msg);
  }

  return { provider: 'brevo', messageId: data.messageId || null };
}

async function sendViaGasWebhook({ toEmail, subject, html }) {
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  if (!webhookUrl) {
    throw new Error(
      'EMAIL_WEBHOOK_URL is missing. Set EMAIL_WEBHOOK_URL to your deployed Google Apps Script Web App URL.'
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: toEmail,
        subject,
        html,
      }),
      redirect: 'follow',
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      const msg = 'Google Apps Script email webhook timed out after 10 seconds.';
      console.error(`[EMAIL] ${msg}`);
      throw new Error(msg);
    }
    console.error('[EMAIL] Google Apps Script webhook fetch error:', err.message);
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawBody = await response.text().catch(() => '');
  let parsed = null;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const detail = (parsed && (parsed.error || parsed.message)) || rawBody.slice(0, 200) || response.statusText;
    const msg = `Google Apps Script webhook error (${response.status}): ${detail}`;
    console.error(`[EMAIL] ${msg}`);
    throw new Error(msg);
  }

  if (parsed && (parsed.ok === false || parsed.success === false || parsed.error)) {
    const detail = parsed.error || parsed.message || 'Webhook reported failure.';
    const msg = `Google Apps Script webhook error: ${detail}`;
    console.error(`[EMAIL] ${msg}`);
    throw new Error(msg);
  }

  return { provider: 'gas', messageId: (parsed && parsed.messageId) || null };
}

function resolveEmailProvider() {
  const hasWebhookUrl = Boolean((process.env.EMAIL_WEBHOOK_URL || '').trim());
  const hasBrevoKey = Boolean((process.env.BREVO_API_KEY || '').trim());
  const hasResendKey = Boolean((process.env.RESEND_API_KEY || '').trim());
  const explicit = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();

  // Prefer Google Apps Script HTTPS webhook whenever EMAIL_WEBHOOK_URL is set or EMAIL_PROVIDER=gas
  if (hasWebhookUrl || explicit === 'gas') {
    return 'gas';
  }
  if (explicit === 'brevo' || (hasBrevoKey && !explicit)) {
    return 'brevo';
  }
  if (explicit === 'resend' || hasResendKey) {
    return 'resend';
  }
  return explicit || 'smtp';
}

async function sendEmailOtp({ toEmail, otpCode, orgName, memberName }) {
  const provider = resolveEmailProvider();
  const subject = `${orgName} — Your One-Time Verification Code: ${otpCode}`;
  const text = [
    `Hello ${memberName},`,
    '',
    `Your one-time verification code for ${orgName} Attendance is: ${otpCode}`,
    '',
    'Share this code with your Admin to complete your one-time verification.',
    'This code expires in 5 minutes.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <h2 style="margin: 0 0 8px; font-size: 20px; color: #0f172a;">${escapeHtml(orgName)}</h2>
      <p style="margin: 0 0 16px; color: #475569; font-size: 14px;">Hello ${escapeHtml(memberName)},</p>
      <p style="margin: 0 0 16px; color: #334155; font-size: 14px;">
        Your one-time verification code is:
      </p>
      <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #0f172a; margin-bottom: 16px;">
        ${escapeHtml(otpCode)}
      </div>
      <p style="margin: 0; color: #64748b; font-size: 13px;">
        Please share this code with your Admin to complete verification. This code expires in 5 minutes.
      </p>
    </div>
  `;

  console.log(`[EMAIL] Sending OTP via "${provider}" to ${toEmail}...`);

  let result;
  if (provider === 'gas') {
    result = await sendViaGasWebhook({ toEmail, subject, html });
  } else if (provider === 'brevo') {
    result = await sendViaBrevo({ toEmail, orgName, subject, html });
  } else if (provider === 'resend') {
    result = await sendViaResend({ toEmail, subject, html, text });
  } else if (provider === 'smtp') {
    const transporter = getSmtpTransporter();
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;
    const info = await transporter.sendMail({
      from: `"${orgName} Attendance" <${from}>`,
      to: toEmail,
      subject,
      text,
      html,
    });
    result = { provider: 'smtp', messageId: info.messageId || null };
  } else {
    throw new Error(`Unsupported EMAIL_PROVIDER "${provider}". Use gas, brevo, resend, or smtp.`);
  }

  console.log(`[EMAIL] OTP delivered via "${provider}" to ${toEmail}.`);
  return result;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = { sendEmailOtp, resolveEmailProvider };
