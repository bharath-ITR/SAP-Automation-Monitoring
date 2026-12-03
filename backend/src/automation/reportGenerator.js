const fs = require('fs');
const path = require('path');
const archiver = require('archiver');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  HeadingLevel,
  WidthType,
  ImageRun,
  PageOrientation,
} = require('docx');
const env = require('../config/env');
const logger = require('../utils/logger');
const { formatTop5Text, formatTop5Html } = require('../services/recurringIssueDetector');

function escapeCsvCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function writeCsvFile(filePath, headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(r.map(escapeCsvCell).join(','));
  }
  fs.writeFileSync(filePath, '\ufeff' + lines.join('\r\n'), 'utf-8');
  return filePath;
}

/**
 * Generate CSV files for each transaction and the 00_summary.csv
 */
function generateCsvReports({ stamp, csvDir, results }) {
  fs.mkdirSync(csvDir, { recursive: true });
  const generated = [];

  // Summary CSV
  const summaryPath = path.join(csvDir, `sap_health_report_${stamp}_00_summary.csv`);
  const summaryHeaders = ['TCode', 'Title', 'Status', 'Health', 'Duration (s)', 'Cancelled', 'Summary'];
  const summaryRows = results.map((r) => [
    r.tcode.toUpperCase(),
    r.tcodeName,
    r.status,
    r.healthRating,
    Math.round((r.durationMs || 0) / 1000),
    r.cancellationInfo?.isCancelled ? 'YES' : 'NO',
    (r.summaryText || r.errorMessage || '').slice(0, 300),
  ]);
  writeCsvFile(summaryPath, summaryHeaders, summaryRows);
  generated.push({
    tcode: 'ALL',
    reportType: 'csv_summary',
    title: 'Execution Summary CSV',
    filename: path.basename(summaryPath),
    filePath: summaryPath,
    mimeType: 'text/csv',
    sizeBytes: fs.statSync(summaryPath).size,
  });

  // Per-transaction CSVs
  for (const r of results) {
    const tables = r.tables || [];
    tables.forEach((tbl, idx) => {
      const filename = `sap_health_report_${stamp}_${r.tcode.toLowerCase()}_${idx + 1}.csv`;
      const filePath = path.join(csvDir, filename);
      writeCsvFile(filePath, tbl.headers || [], tbl.rows || []);
      generated.push({
        tcode: r.tcode.toUpperCase(),
        transactionExecutionId: r._id,
        reportType: 'csv',
        title: tbl.title || `${r.tcode.toUpperCase()} Table ${idx + 1}`,
        filename,
        filePath,
        mimeType: 'text/csv',
        sizeBytes: fs.statSync(filePath).size,
      });
    });
  }

  return generated;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const COLOR_MAP = {
  Red: '#dc2626',
  Yellow: '#d97706',
  Green: '#16a34a',
  Unknown: '#64748b',
};

/**
 * Generate HTML and TXT reports
 */
function generateHtmlAndTxtReports({ stamp, reportsDir, execution, results, topRecurringIssues = [] }) {
  fs.mkdirSync(reportsDir, { recursive: true });
  const baseName = `sap_health_report_${stamp}`;
  const htmlPath = path.join(reportsDir, `${baseName}.html`);
  const txtPath = path.join(reportsDir, `${baseName}.txt`);

  // Build TXT
  const txtLines = [
    '======================================================================',
    `SAP HEALTH REPORT - ${execution.executionCode}`,
    `System: ${execution.systemId} | Env: ${execution.environment} | Date: ${new Date(execution.startedAt).toLocaleString()}`,
    `OVERALL: ${execution.overallHealth} | Status: ${execution.status} | Health Score: ${execution.healthScorePercent}%`,
    '======================================================================',
    '',
  ];

  const top5Txt = formatTop5Text(topRecurringIssues);
  if (top5Txt) {
    txtLines.push(top5Txt);
  } else {
    txtLines.push('TOP 5 RECURRING PROBLEMS (LAST 7 DAYS): None detected across 3+ different days.', '');
  }

  txtLines.push('SUMMARY', '-------');
  for (const r of results) {
    const recCount = (r.findings || []).filter((f) => f.recurring).length;
    const recTag = recCount ? ` | RECURRING: ${recCount}` : '';
    txtLines.push(
      `${r.tcode.toUpperCase().padEnd(12)} | Status: ${r.status.padEnd(11)} | Health: ${r.healthRating.padEnd(7)} | ${Math.round((r.durationMs || 0) / 1000)}s${recTag}`
    );
  }
  txtLines.push('');
  for (const r of results) {
    txtLines.push('----------------------------------------------------------------------');
    txtLines.push(`${r.tcode.toUpperCase()} - ${r.tcodeName} [${r.status} / ${r.healthRating}]`);
    if (r.cancellationInfo?.isCancelled) {
      txtLines.push(`CANCELLED: ${r.cancellationInfo.reason}`);
    }
    if (r.errorMessage) txtLines.push(`ERROR: ${r.errorMessage}`);
    const problemFindings = (r.findings || []).filter((f) => f.severity !== 'Green');
    if (problemFindings.length) {
      txtLines.push('Error Details:');
      for (const f of problemFindings) {
        const badge = f.recurring ? `[RED / RECURRING - ${f.recurringDays} days]` : `[${f.severity}]`;
        txtLines.push(`  * ${badge} ${f.message}`);
        if (f.errorMessage && f.errorMessage !== f.message) txtLines.push(`      SAP Error         : ${f.errorMessage}`);
        if (f.rootCause) txtLines.push(`      Likely Root Cause : ${f.rootCause}`);
        if (f.correctiveAction || f.action) txtLines.push(`      Corrective Action : ${f.correctiveAction || f.action}`);
      }
    }
    if (r.summaryText) txtLines.push(r.summaryText);
    txtLines.push('');
  }
  fs.writeFileSync(txtPath, txtLines.join('\n'), 'utf-8');

  // Build HTML
  const top5Html = formatTop5Html(topRecurringIssues);
  const summaryRowsHtml = results
    .map((r) => {
      const hasRec = (r.findings || []).some((f) => f.recurring);
      return `
      <tr style="${hasRec ? 'background:#fef2f2;' : ''}">
        <td><strong>${escapeHtml(r.tcode.toUpperCase())}</strong> ${hasRec ? '<span style="padding:2px 6px;border-radius:4px;background:#dc2626;color:#fff;font-size:10px;font-weight:bold;">RECURRING</span>' : ''}</td>
        <td>${escapeHtml(r.tcodeName)}</td>
        <td>${escapeHtml(r.status)}</td>
        <td><span style="padding:2px 8px;border-radius:4px;color:#fff;background:${COLOR_MAP[r.healthRating] || '#64748b'}">${escapeHtml(r.healthRating)}</span></td>
        <td>${Math.round((r.durationMs || 0) / 1000)}s</td>
      </tr>`;
    })
    .join('');

  const sectionsHtml = results
    .map((r) => {
      const shotsHtml = (r.screenshots || [])
        .map((s) => {
          try {
            const b64 = fs.readFileSync(s.filePath).toString('base64');
            return `<div style="margin:10px 0;"><div style="font-size:12px;color:#64748b;">${escapeHtml(s.label)}</div><img src="data:image/png;base64,${b64}" style="max-width:100%;border:1px solid #cbd5e1;border-radius:6px;" /></div>`;
          } catch {
            return '';
          }
        })
        .join('');

      const findingsHtml = (r.findings || [])
        .map((f) => {
          const isRec = Boolean(f.recurring);
          const borderColor = isRec ? '#dc2626' : COLOR_MAP[f.severity] || '#cbd5e1';
          const bgColor = isRec ? '#fef2f2' : f.severity === 'Red' ? '#fff5f5' : f.severity === 'Yellow' ? '#fffbeb' : '#f0fdf4';
          const badgeBg = isRec ? '#dc2626' : COLOR_MAP[f.severity] || '#64748b';
          const badgeText = isRec ? `RECURRING (${f.recurringDays}d) - RED` : f.severity;
          const act = f.correctiveAction || f.action;
          return `
          <div style="border-left:4px solid ${borderColor};background:${bgColor};padding:10px 12px;border-radius:6px;margin-bottom:8px;">
            <div>
              <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:${badgeBg};color:#fff;font-size:11px;font-weight:bold;margin-right:8px;">${escapeHtml(badgeText)}</span>
              <span style="font-weight:${isRec ? '700' : '600'};color:${isRec ? '#b91c1c' : '#0f172a'};">${escapeHtml(f.message)}</span>
            </div>
            ${f.errorMessage && f.errorMessage !== f.message ? `<div style="margin-top:5px;font-size:12px;color:#991b1b;"><strong>SAP Error:</strong> ${escapeHtml(f.errorMessage)}</div>` : ''}
            ${f.rootCause ? `<div style="margin-top:3px;font-size:12px;color:#334155;"><strong>Likely Root Cause:</strong> ${escapeHtml(f.rootCause)}</div>` : ''}
            ${act ? `<div style="margin-top:3px;font-size:12px;color:#0f172a;"><strong>Corrective Action:</strong> ${escapeHtml(act)}</div>` : ''}
          </div>`;
        })
        .join('');

      return `
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:18px;margin-bottom:20px;">
        <h2 style="margin-top:0;border-bottom:2px solid ${COLOR_MAP[r.healthRating] || '#64748b'};padding-bottom:6px;">
          ${escapeHtml(r.tcode.toUpperCase())} - ${escapeHtml(r.tcodeName)}
          <span style="float:right;font-size:14px;color:${COLOR_MAP[r.healthRating] || '#64748b'}">${escapeHtml(r.healthRating)} (${escapeHtml(r.status)})</span>
        </h2>
        ${r.cancellationInfo?.isCancelled ? `<p style="color:#b91c1c;font-weight:bold;">CANCELLED: ${escapeHtml(r.cancellationInfo.reason)}</p>` : ''}
        ${r.errorMessage ? `<p style="color:#dc2626;">Error: ${escapeHtml(r.errorMessage)}</p>` : ''}
        ${findingsHtml ? `<div style="margin:12px 0;">${findingsHtml}</div>` : ''}
        <pre style="white-space:pre-wrap;font-family:Consolas,monospace;font-size:13px;background:#f8fafc;padding:12px;border-radius:6px;">${escapeHtml(r.summaryText || 'No summary')}</pre>
        ${shotsHtml}
      </div>`;
    })
    .join('');

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SAP Health Report - ${escapeHtml(execution.executionCode)}</title>
</head>
<body style="font-family:Segoe UI,Arial,sans-serif;background:#f1f5f9;color:#0f172a;margin:0;padding:24px;">
  <div style="max-width:1100px;margin:0 auto;">
    <div style="background:#0f172a;color:#fff;padding:24px;border-radius:10px;margin-bottom:20px;">
      <h1 style="margin:0 0 8px 0;">SAP Automation Health Report</h1>
      <div>Execution: <strong>${escapeHtml(execution.executionCode)}</strong> | System: <strong>${escapeHtml(execution.systemId)}</strong> | Overall Health: <strong style="color:${COLOR_MAP[execution.overallHealth]}">${escapeHtml(execution.overallHealth)} (${execution.healthScorePercent}%)</strong></div>
    </div>
    ${top5Html}
    <table style="width:100%;border-collapse:collapse;background:#fff;margin-bottom:24px;border-radius:8px;overflow:hidden;">
      <thead><tr style="background:#1e293b;color:#fff;text-align:left;"><th style="padding:10px;">T-Code</th><th style="padding:10px;">Description</th><th style="padding:10px;">Status</th><th style="padding:10px;">Health</th><th style="padding:10px;">Duration</th></tr></thead>
      <tbody>${summaryRowsHtml}</tbody>
    </table>
    ${sectionsHtml}
  </div>
</body>
</html>`;

  fs.writeFileSync(htmlPath, htmlContent, 'utf-8');

  return [
    {
      tcode: 'ALL',
      reportType: 'html',
      title: 'Full HTML Report',
      filename: path.basename(htmlPath),
      filePath: htmlPath,
      mimeType: 'text/html',
      sizeBytes: fs.statSync(htmlPath).size,
    },
    {
      tcode: 'ALL',
      reportType: 'txt',
      title: 'Plain Text Report',
      filename: path.basename(txtPath),
      filePath: txtPath,
      mimeType: 'text/plain',
      sizeBytes: fs.statSync(txtPath).size,
    },
  ];
}

/**
 * Generate Word DOCX report (landscape orientation, tables, findings, optional screenshots)
 */
async function generateDocxReport({ stamp, reportsDir, execution, results, topRecurringIssues = [], includeShots = true, suffix = '' }) {
  fs.mkdirSync(reportsDir, { recursive: true });
  const filename = `sap_health_report_${stamp}${suffix}.docx`;
  const filePath = path.join(reportsDir, filename);

  const children = [
    new Paragraph({
      text: `SAP Health Report - ${execution.systemId}`,
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Execution: ${execution.executionCode}   |   `, bold: true }),
        new TextRun({ text: `Overall Health: ${execution.overallHealth} (${execution.healthScorePercent}%)   |   `, bold: true }),
        new TextRun({ text: `Date: ${new Date(execution.startedAt).toLocaleString()}` }),
      ],
    }),
    new Paragraph({ text: '' }),
  ];

  // Top 5 Recurring Problems at the beginning of the report
  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: 'TOP 5 RECURRING PROBLEMS (Last 7 Days - Appearing on 3+ Different Days)',
          bold: true,
          color: 'DC2626',
          size: 28,
        }),
      ],
      heading: HeadingLevel.HEADING_1,
    })
  );

  if (topRecurringIssues.length) {
    const recRows = [
      new TableRow({
        children: ['#', 'T-Code', 'Issue & SAP Error', 'Days', 'Root Cause & Corrective Action'].map(
          (h) =>
            new TableCell({
              children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: 'DC2626' })] })],
            })
        ),
      }),
      ...topRecurringIssues.map(
        (r, idx) =>
          new TableRow({
            children: [
              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(idx + 1), bold: true, color: 'DC2626' })] })] }),
              new TableCell({
                children: [
                  new Paragraph({ children: [new TextRun({ text: `RECURRING (${r.distinctDays}d)`, bold: true, color: 'DC2626' })] }),
                  new Paragraph({ children: [new TextRun({ text: r.tcode || '', bold: true })] }),
                ],
              }),
              new TableCell({
                children: [
                  new Paragraph({ children: [new TextRun({ text: r.message || '', bold: true, color: 'B91C1C' })] }),
                  ...(r.errorMessage && r.errorMessage !== r.message
                    ? [new Paragraph({ children: [new TextRun({ text: `SAP Error: ${r.errorMessage}`, color: '991B1B' })] })]
                    : []),
                ],
              }),
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: `${r.distinctDays} days (${r.totalOccurrences} hits)`, bold: true, color: 'DC2626' })] })],
              }),
              new TableCell({
                children: [
                  ...(r.rootCause ? [new Paragraph(`Root Cause: ${r.rootCause}`)] : []),
                  ...(r.correctiveAction || r.action ? [new Paragraph(`Action: ${r.correctiveAction || r.action}`)] : []),
                ],
              }),
            ],
          })
      ),
    ];
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: recRows,
      })
    );
  } else {
    children.push(new Paragraph('No recurring issues observed on 3 or more different days in the last 7 days.'));
  }

  children.push(
    new Paragraph({ text: '' }),
    new Paragraph({ text: 'Executive Summary', heading: HeadingLevel.HEADING_1 })
  );

  const summaryTableRows = [
    new TableRow({
      children: ['T-Code', 'Name', 'Status', 'Health', 'Duration (s)'].map(
        (h) =>
          new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })],
          })
      ),
    }),
    ...results.map(
      (r) =>
        new TableRow({
          children: [
            r.tcode.toUpperCase(),
            r.tcodeName,
            r.status,
            r.healthRating,
            String(Math.round((r.durationMs || 0) / 1000)),
          ].map((val) => new TableCell({ children: [new Paragraph(String(val))] })),
        })
    ),
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: summaryTableRows,
    })
  );

  for (const r of results) {
    children.push(new Paragraph({ text: '' }));
    children.push(
      new Paragraph({
        text: `${r.tcode.toUpperCase()} - ${r.tcodeName} [${r.status} | ${r.healthRating}]`,
        heading: HeadingLevel.HEADING_2,
      })
    );
    if (r.cancellationInfo?.isCancelled) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `CANCELLED: ${r.cancellationInfo.reason}`, bold: true, color: 'B91C1C' })],
        })
      );
    }
    if (r.errorMessage) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `Error: ${r.errorMessage}`, color: 'DC2626' })],
        })
      );
    }
    for (const f of r.findings || []) {
      if (f.severity === 'Green' && !f.recurring) continue;
      const isRec = Boolean(f.recurring);
      const color = isRec || f.severity === 'Red' ? 'DC2626' : 'D97706';
      const prefix = isRec ? `[RECURRING - ${f.recurringDays} days] ` : `[${f.severity}] `;
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `${prefix}${f.message}`, bold: isRec, color })],
        })
      );
      if (f.errorMessage && f.errorMessage !== f.message) {
        children.push(new Paragraph({ children: [new TextRun({ text: `   SAP Error: ${f.errorMessage}`, color: '991B1B' })] }));
      }
      if (f.rootCause) {
        children.push(new Paragraph(`   Likely Root Cause: ${f.rootCause}`));
      }
      if (f.correctiveAction || f.action) {
        children.push(new Paragraph(`   Corrective Action: ${f.correctiveAction || f.action}`));
      }
    }
    const lines = String(r.summaryText || '').split(/\r?\n/).slice(0, 40);
    for (const line of lines) {
      children.push(new Paragraph(line));
    }

    if (includeShots && r.screenshots?.length) {
      for (const s of r.screenshots.slice(0, 3)) {
        try {
          const imgBuf = fs.readFileSync(s.filePath);
          children.push(new Paragraph({ text: s.label }));
          children.push(
            new Paragraph({
              children: [
                new ImageRun({
                  data: imgBuf,
                  transformation: { width: 650, height: 380 },
                  type: 'png',
                }),
              ],
            })
          );
        } catch {
          // skip unreadable image
        }
      }
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { orientation: PageOrientation.LANDSCAPE },
          },
        },
        children,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(filePath, buffer);

  return {
    tcode: 'ALL',
    reportType: suffix ? 'docx_mail' : 'docx',
    title: suffix ? 'Word Report (Email Edition)' : 'Full Word Report (DOCX)',
    filename,
    filePath,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    sizeBytes: fs.statSync(filePath).size,
  };
}

/**
 * Create a ZIP archive containing a list of files
 */
async function createZipArchive(zipPath, filePaths) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', () => resolve(zipPath));
    archive.on('error', (err) => reject(err));

    archive.pipe(output);
    for (const fp of filePaths) {
      if (fp && fs.existsSync(fp)) {
        archive.file(fp, { name: path.basename(fp) });
      }
    }
    archive.finalize();
  });
}

/**
 * Generate all report artifacts (CSVs, HTML, TXT, DOCX, ZIP)
 */
async function generateAllReports({ stamp, execution, results, topRecurringIssues = [] }) {
  const csvDir = env.output.getOutFolder('csv');
  const reportsDir = env.output.getOutFolder('reports');

  const reports = [];
  const csvReports = generateCsvReports({ stamp, csvDir, results });
  reports.push(...csvReports);

  const htmlTxt = generateHtmlAndTxtReports({ stamp, reportsDir, execution, results, topRecurringIssues });
  reports.push(...htmlTxt);

  try {
    const fullDocx = await generateDocxReport({
      stamp,
      reportsDir,
      execution,
      results,
      topRecurringIssues,
      includeShots: true,
    });
    reports.push(fullDocx);

    const mailDocx = await generateDocxReport({
      stamp,
      reportsDir,
      execution,
      results,
      topRecurringIssues,
      includeShots: env.output.mailScreenshots,
      suffix: '_mail',
    });
    reports.push(mailDocx);
  } catch (err) {
    logger.error('Failed to generate DOCX report', { error: err.message });
  }

  // Create ZIP of CSV tables
  const csvPaths = csvReports.map((c) => c.filePath);
  if (csvPaths.length) {
    const zipPath = path.join(reportsDir, `sap_health_report_${stamp}_tables.zip`);
    await createZipArchive(zipPath, csvPaths);
    reports.push({
      tcode: 'ALL',
      reportType: 'zip',
      title: 'CSV Tables Archive (ZIP)',
      filename: path.basename(zipPath),
      filePath: zipPath,
      mimeType: 'application/zip',
      sizeBytes: fs.statSync(zipPath).size,
    });
  }

  return reports;
}

module.exports = {
  generateCsvReports,
  generateHtmlAndTxtReports,
  generateDocxReport,
  createZipArchive,
  generateAllReports,
};
