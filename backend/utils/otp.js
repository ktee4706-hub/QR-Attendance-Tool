const crypto = require('crypto');

const OTP_EXPIRY_MINUTES = 5;

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function getOtpSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    const err = new Error('JWT_SECRET must be set in config.env to securely hash OTP codes.');
    err.statusCode = 500;
    throw err;
  }
  return secret;
}

function hashOtp(otpCode, memberId) {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${memberId}:${String(otpCode).trim()}`)
    .digest('hex');
}

function verifyOtpHash(otpCode, memberId, storedHash) {
  const candidate = hashOtp(otpCode, memberId);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getOtpExpiryDate() {
  return new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
}

module.exports = {
  OTP_EXPIRY_MINUTES,
  generateOtpCode,
  hashOtp,
  verifyOtpHash,
  getOtpExpiryDate,
};
