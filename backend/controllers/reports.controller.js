const { pool } = require('../db');
const { generateMonthlyReportPdf } = require('../services/pdf.service');
const {
  getServerNowParts,
  formatDateInTz,
  formatTimeHHMM,
  getDaysInMonth,
  buildDateStr,
} = require('../utils/datetime');

function parseYearMonth(query) {
  const now = getServerNowParts();
  const year = query.year !== undefined ? Number(query.year) : now.year;
  const month = query.month !== undefined ? Number(query.month) : now.month;

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { error: 'Invalid year. Provide a year between 2000 and 2100.' };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { error: 'Invalid month. Provide a month between 1 and 12.' };
  }

  return { year, month, now };
}

async function buildMonthlyReport(orgId, year, month, now) {
  const orgResult = await pool.query(
    'SELECT id, name, cutoff_time FROM organizations WHERE id = $1',
    [orgId]
  );
  if (orgResult.rows.length === 0) {
    const err = new Error('Organization not found.');
    err.statusCode = 404;
    throw err;
  }
  const org = orgResult.rows[0];

  const totalDaysInMonth = getDaysInMonth(year, month);
  const periodStart = buildDateStr(year, month, 1);
  const periodEndFull = buildDateStr(year, month, totalDaysInMonth);

  // Determine last relevant day to evaluate Absent dates (do not count future days)
  let lastDayToCheck = totalDaysInMonth;
  if (year > now.year || (year === now.year && month > now.month)) {
    lastDayToCheck = 0;
  } else if (year === now.year && month === now.month) {
    lastDayToCheck = now.day;
  }

  const periodEnd = lastDayToCheck > 0 ? buildDateStr(year, month, lastDayToCheck) : periodStart;

  const membersResult = await pool.query(
    `SELECT id, name, phone, email, is_verified, created_at
     FROM members
     WHERE org_id = $1
     ORDER BY name ASC`,
    [orgId]
  );

  const logsResult = await pool.query(
    `SELECT member_id, log_date, check_in_time, check_out_time, status
     FROM attendance_logs
     WHERE org_id = $1
       AND log_date >= $2::date
       AND log_date <= $3::date
     ORDER BY log_date ASC`,
    [orgId, periodStart, periodEndFull]
  );

  const logsByMember = new Map();
  for (const row of logsResult.rows) {
    const list = logsByMember.get(row.member_id) || [];
    list.push({
      date: formatDateInTz(row.log_date),
      check_in_time: formatTimeHHMM(row.check_in_time),
      check_out_time: formatTimeHHMM(row.check_out_time),
      status: row.status,
    });
    logsByMember.set(row.member_id, list);
  }

  const membersReport = membersResult.rows.map((member) => {
    const records = logsByMember.get(member.id) || [];
    const byDate = new Map(records.map((r) => [r.date, r]));
    const createdDateStr = formatDateInTz(member.created_at) || periodStart;

    const absentDates = [];
    for (let day = 1; day <= lastDayToCheck; day++) {
      const dateStr = buildDateStr(year, month, day);
      if (dateStr < createdDateStr) continue;
      const entry = byDate.get(dateStr);
      if (!entry || entry.status === 'Absent' || !entry.check_in_time) {
        absentDates.push(dateStr);
      }
    }

    const lateEntries = records
      .filter((r) => r.status === 'Late')
      .map((r) => ({
        date: r.date,
        check_in_time: r.check_in_time,
      }));

    const totalPresent = records.filter((r) => Boolean(r.check_in_time)).length;

    return {
      member_id: member.id,
      name: member.name,
      contact_type: member.phone ? 'phone' : 'email',
      contact_value: member.phone || member.email,
      is_verified: member.is_verified,
      total_present: totalPresent,
      total_late: lateEntries.length,
      total_absent: absentDates.length,
      absent_dates: absentDates,
      late_entries: lateEntries,
      attendance_records: records,
    };
  });

  return {
    organization: {
      id: org.id,
      name: org.name,
      cutoff_time: formatTimeHHMM(org.cutoff_time),
    },
    year,
    month,
    period_start: periodStart,
    period_end: periodEnd,
    members: membersReport,
  };
}

async function getMonthlyReport(req, res, next) {
  try {
    const parsed = parseYearMonth(req.query);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const report = await buildMonthlyReport(req.orgId, parsed.year, parsed.month, parsed.now);
    return res.json(report);
  } catch (err) {
    return next(err);
  }
}

async function downloadMonthlyReportPdf(req, res, next) {
  try {
    const parsed = parseYearMonth(req.query);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const report = await buildMonthlyReport(req.orgId, parsed.year, parsed.month, parsed.now);
    await generateMonthlyReportPdf(report, res);
  } catch (err) {
    if (res.headersSent) {
      console.error('[PDF ERROR] After headers sent:', err.message);
      res.end();
      return;
    }
    return next(err);
  }
}

module.exports = {
  getMonthlyReport,
  downloadMonthlyReportPdf,
};
