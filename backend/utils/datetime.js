/**
 * Timezone-aware server date/time helpers.
 * Uses APP_TIMEZONE from config.env when set; otherwise falls back to server local timezone.
 */

function getConfiguredTimeZone() {
  const tz = (process.env.APP_TIMEZONE || '').trim();
  return tz || undefined;
}

function getServerNowParts(date = new Date()) {
  const timeZone = getConfiguredTimeZone();
  const options = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  };

  const parts = new Intl.DateTimeFormat('en-CA', options).formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  // Some engines emit "24" for midnight when hour12: false
  const hour = map.hour === '24' ? '00' : map.hour;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const timeStr = `${hour}:${map.minute}:${map.second}`;
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);

  return { dateStr, timeStr, year, month, day };
}

function formatDateInTz(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return getServerNowParts(d).dateStr;
}

function normalizeTimeToHHMMSS(timeStr) {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = Number(match[3] || '00');
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
  return `${match[1]}:${match[2]}:${match[3] || '00'}`;
}

function formatTimeHHMM(timeStr) {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{2}:\d{2})/);
  return match ? match[1] : String(timeStr);
}

function timeToSeconds(timeStr) {
  const normalized = normalizeTimeToHHMMSS(timeStr);
  if (!normalized) return null;
  const [hh, mm, ss] = normalized.split(':').map(Number);
  return hh * 3600 + mm * 60 + ss;
}

function getDaysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function buildDateStr(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

module.exports = {
  getServerNowParts,
  formatDateInTz,
  normalizeTimeToHHMMSS,
  formatTimeHHMM,
  timeToSeconds,
  getDaysInMonth,
  buildDateStr,
  pad2,
};
