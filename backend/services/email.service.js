const nodemailer = require('nodemailer');

/**
 * Real Email OTP delivery service.
 * Primary: Resend HTTPS API (recommended on Render Free, which blocks outbound SMTP).
 * Fallback: SMTP via nodemailer with strict 10-second timeouts (for local dev).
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

function resolveEmailProvider() {
  const hasResendKey = Boolean((process.env.RESEND_API_KEY || '').trim());
  const explicit = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();

  // Always prefer Resend HTTPS API when RESEND_API_KEY is set or EMAIL_PROVIDER=resend
  if (hasResendKey || explicit === 'resend') {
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
  if (provider === 'resend') {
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
    throw new Error(`Unsupported EMAIL_PROVIDER "${provider}". Use resend or smtp.`);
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
