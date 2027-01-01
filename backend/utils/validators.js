const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

function isValidEmail(value) {
  return EMAIL_REGEX.test(normalizeEmail(value));
}

function normalizePhone(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

function isValidPhone(value) {
  const normalized = normalizePhone(value);
  const digits = normalized.replace(/\D/g, '');
  return /^\+?\d{7,15}$/.test(normalized) && digits.length >= 7 && digits.length <= 15;
}

function isValidTimeHHMM(value) {
  if (typeof value !== 'string') return false;
  return /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/.test(value.trim());
}

function isValidOtp(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  return /^\d{4,6}$/.test(String(value).trim());
}

module.exports = {
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  isValidPhone,
  isValidTimeHHMM,
  isValidOtp,
};
