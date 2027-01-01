const PDFDocument = require('pdfkit');

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function ensureSpace(doc, neededHeight) {
  const bottomLimit = doc.page.height - doc.page.margins.bottom;
  if (doc.y + neededHeight > bottomLimit) {
    doc.addPage();
  }
}

function generateMonthlyReportPdf(report, res) {
  return new Promise((resolve, reject) => {
    const monthLabel = MONTH_NAMES[(report.month - 1)] || String(report.month);
    const filename = `attendance-report-${report.year}-${String(report.month).padStart(2, '0')}.pdf`;

    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      bufferPages: true,
      info: {
        Title: `${report.organization.name} - Attendance Report (${monthLabel} ${report.year})`,
        Author: report.organization.name,
      },
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    doc.on('error', reject);
    res.on('error', reject);
    res.on('finish', resolve);

    doc.pipe(res);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const leftX = doc.page.margins.left;

    // Header Banner
    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor('#0f172a')
      .text(report.organization.name, leftX, doc.y);

    doc
      .font('Helvetica')
      .fontSize(12)
      .fillColor('#334155')
      .text(`Monthly Attendance Report — ${monthLabel} ${report.year}`, leftX, doc.y + 4);

    doc
      .fontSize(9)
      .fillColor('#64748b')
      .text(
        `Cutoff Time: ${report.organization.cutoff_time || 'Not Configured'}   |   Period: ${report.period_start} to ${report.period_end}   |   Generated: ${new Date().toISOString().replace('T', ' ').slice(0, 19)}`,
        leftX,
        doc.y + 4
      );

    doc
      .moveTo(leftX, doc.y + 10)
      .lineTo(leftX + pageWidth, doc.y + 10)
      .lineWidth(1)
      .strokeColor('#cbd5e1')
      .stroke();

    doc.y += 22;

    if (!report.members || report.members.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(11)
        .fillColor('#475569')
        .text('No members have been added to this organization yet.', leftX, doc.y);
      doc.end();
      return;
    }

    // Summary Table
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor('#0f172a')
      .text('Summary Overview', leftX, doc.y);
    doc.y += 8;

    const cols = [
      { label: 'Member Name', width: pageWidth * 0.30, align: 'left' },
      { label: 'Contact', width: pageWidth * 0.25, align: 'left' },
      { label: 'Present', width: pageWidth * 0.11, align: 'center' },
      { label: 'Late', width: pageWidth * 0.10, align: 'center' },
      { label: 'Absent', width: pageWidth * 0.11, align: 'center' },
      { label: 'Verified', width: pageWidth * 0.13, align: 'center' },
    ];

    const drawTableHeader = () => {
      const y = doc.y;
      doc.rect(leftX, y, pageWidth, 22).fill('#0f172a');
      let x = leftX + 6;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#ffffff');
      cols.forEach((col) => {
        doc.text(col.label, x, y + 7, { width: col.width - 10, align: col.align });
        x += col.width;
      });
      doc.y = y + 22;
    };

    drawTableHeader();

    report.members.forEach((m, idx) => {
      ensureSpace(doc, 24);
      if (doc.y <= doc.page.margins.top + 5) {
        drawTableHeader();
      }
      const rowY = doc.y;
      if (idx % 2 === 1) {
        doc.rect(leftX, rowY, pageWidth, 20).fill('#f8fafc');
      }
      let x = leftX + 6;
      doc.font('Helvetica').fontSize(8.5).fillColor('#1e293b');
      const values = [
        m.name,
        m.contact_value || '-',
        String(m.total_present),
        String(m.total_late),
        String(m.total_absent),
        m.is_verified ? 'Yes' : 'Pending',
      ];
      cols.forEach((col, ci) => {
        doc.text(values[ci], x, rowY + 6, {
          width: col.width - 10,
          align: col.align,
          ellipsis: true,
          lineBreak: false,
        });
        x += col.width;
      });
      doc
        .moveTo(leftX, rowY + 20)
        .lineTo(leftX + pageWidth, rowY + 20)
        .lineWidth(0.5)
        .strokeColor('#e2e8f0')
        .stroke();
      doc.y = rowY + 20;
    });

    // Detailed Per-Member Breakdown
    doc.y += 22;
    ensureSpace(doc, 40);
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor('#0f172a')
      .text('Detailed Member Breakdown', leftX, doc.y);
    doc.y += 10;

    report.members.forEach((m) => {
      ensureSpace(doc, 90);

      // Member header box
      const boxTop = doc.y;
      doc.rect(leftX, boxTop, pageWidth, 22).fill('#f1f5f9');
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#0f172a')
        .text(
          `${m.name}  (${m.contact_type === 'phone' ? 'Phone' : 'Email'}: ${m.contact_value})`,
          leftX + 8,
          boxTop + 6,
          { width: pageWidth * 0.68, ellipsis: true, lineBreak: false }
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#334155')
        .text(
          `Present: ${m.total_present}   Late: ${m.total_late}   Absent: ${m.total_absent}`,
          leftX + pageWidth * 0.68,
          boxTop + 7,
          { width: pageWidth * 0.30, align: 'right' }
        );
      doc.y = boxTop + 28;

      // Exact Absent Dates
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#991b1b').text('Absent Dates:', leftX + 8, doc.y, {
        continued: true,
      });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#334155')
        .text(m.absent_dates.length > 0 ? ` ${m.absent_dates.join(', ')}` : ' None', {
          width: pageWidth - 16,
        });
      doc.y += 4;

      // Exact Late Dates & Times
      const lateText =
        m.late_entries.length > 0
          ? m.late_entries.map((entry) => `${entry.date} (${entry.check_in_time})`).join(', ')
          : 'None';
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#92400e').text('Late Dates & Arrival Time:', leftX + 8, doc.y, {
        continued: true,
      });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#334155')
        .text(` ${lateText}`, { width: pageWidth - 16 });
      doc.y += 4;

      // Check-in / Check-out summary
      const checkSummary =
        m.attendance_records.length > 0
          ? m.attendance_records
              .map(
                (r) =>
                  `${r.date}: In ${r.check_in_time || '--'} / Out ${r.check_out_time || '--'} [${r.status}]`
              )
              .join('  |  ')
          : 'No attendance scans recorded in this period.';
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1e293b').text('Check-In / Check-Out Summary:', leftX + 8, doc.y, {
        continued: true,
      });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#475569')
        .text(` ${checkSummary}`, { width: pageWidth - 16 });

      doc.y += 14;
    });

    // Footer page numbers
    const pages = doc.bufferedPageRange();
    for (let i = pages.start; i < pages.start + pages.count; i++) {
      doc.switchToPage(i);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#94a3b8')
        .text(
          `Page ${i + 1} of ${pages.count}`,
          leftX,
          doc.page.height - 28,
          { width: pageWidth, align: 'center' }
        );
    }

    doc.end();
  });
}

module.exports = { generateMonthlyReportPdf };
