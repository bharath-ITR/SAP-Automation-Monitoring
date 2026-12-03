/**
 * Recurring Issue Detector
 *
 * Queries the last 7 days of TransactionResult findings from MongoDB,
 * normalizes finding keys, and detects issues that appeared on 3+ distinct
 * calendar days. Those are marked recurring: true, severity: 'Red', and
 * prefixed with "[RECURRING - N days]".
 *
 * Also returns the Top-5 recurring problems for prepending to reports and emails.
 */
const TransactionResult = require('../models/TransactionResult');
const AutomationExecution = require('../models/AutomationExecution');
const logger = require('../utils/logger');

/** Format Date as YYYY-MM-DD in local time (so day boundaries match local operations). */
function toLocalDayKey(dateInput) {
  const d = new Date(dateInput);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Normalize a finding message into a stable key for grouping across days. */
function normalizeKey(tcode, msg) {
  const cleaned = String(msg || '')
    .replace(/^\[RECURRING[^\]]*\]\s*/i, '')                // strip recurring prefix if already tagged
    .replace(/\s*\|\s*Log:.*$/i, '')                         // strip variable job log snippet tail
    .replace(/\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/g, '_DATE_')   // dates
    .replace(/\d{1,2}:\d{2}(:\d{2})?/g, '_TIME_')             // times
    .replace(/\b\d+x\b/gi, '_Nx_')                            // "14x", "3x"
    .replace(/\b\d+(?:\.\d+)?\b/g, '_N_')                     // standalone numbers/decimals
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return `${(tcode || '').toUpperCase()}|${cleaned}`;
}

/**
 * Detect recurring issues from the last `lookbackDays` days (default 7).
 * Returns:
 *   {
 *     recurringMap: Map<normalizedKey, { tcode, message, errorMessage, rootCause, correctiveAction, action, severity, distinctDays, dates[], totalOccurrences }>,
 *     top5: Array<{ tcode, message, errorMessage, rootCause, correctiveAction, action, severity, distinctDays, totalOccurrences, dates }>,
 *   }
 */
async function detectRecurringIssues({ systemId = null, lookbackDays = 7 } = {}) {
  const since = new Date();
  since.setDate(since.getDate() - lookbackDays);
  since.setHours(0, 0, 0, 0);

  try {
    const execFilter = { startedAt: { $gte: since } };
    if (systemId) execFilter.systemId = systemId.toUpperCase();
    const executions = await AutomationExecution.find(execFilter, '_id startedAt').lean();
    if (!executions.length) {
      return { recurringMap: new Map(), top5: [] };
    }

    const execIds = executions.map((e) => e._id);
    const execDateMap = new Map();
    for (const e of executions) {
      execDateMap.set(String(e._id), toLocalDayKey(e.startedAt));
    }

    const results = await TransactionResult.find(
      { executionId: { $in: execIds } },
      'executionId tcode findings'
    ).lean();

    const keyMap = new Map();

    for (const tr of results) {
      const dayKey = execDateMap.get(String(tr.executionId));
      if (!dayKey) continue;

      for (const f of tr.findings || []) {
        if (!f.message || f.severity === 'Green') continue;

        const nk = normalizeKey(tr.tcode, f.message);
        const cleanMsg = String(f.message).replace(/^\[RECURRING[^\]]*\]\s*/i, '');

        if (!keyMap.has(nk)) {
          keyMap.set(nk, {
            tcode: tr.tcode,
            message: cleanMsg,
            action: f.action || f.correctiveAction || '',
            rootCause: f.rootCause || '',
            correctiveAction: f.correctiveAction || f.action || '',
            errorMessage: f.errorMessage || cleanMsg,
            severity: f.severity,
            days: new Set(),
            count: 0,
          });
        }
        const entry = keyMap.get(nk);
        entry.days.add(dayKey);
        entry.count++;
        if (f.errorMessage && (!entry.errorMessage || entry.errorMessage === entry.message)) {
          entry.errorMessage = f.errorMessage;
        }
        if (f.rootCause && !entry.rootCause) entry.rootCause = f.rootCause;
        if ((f.correctiveAction || f.action) && !entry.correctiveAction) {
          entry.correctiveAction = f.correctiveAction || f.action;
          entry.action = entry.correctiveAction;
        }
        if (f.severity === 'Red' && entry.severity !== 'Red') entry.severity = 'Red';
      }
    }

    // Filter strictly to issues appearing on 3 or more different days
    const recurringMap = new Map();
    for (const [key, val] of keyMap) {
      if (val.days.size >= 3) {
        recurringMap.set(key, {
          tcode: val.tcode,
          message: val.message,
          action: val.action,
          rootCause: val.rootCause,
          correctiveAction: val.correctiveAction,
          errorMessage: val.errorMessage,
          severity: 'Red',
          distinctDays: val.days.size,
          totalOccurrences: val.count,
          dates: [...val.days].sort(),
        });
      }
    }

    // Top 5 recurring problems in last 7 days ranked by distinct days then occurrences
    const sorted = [...recurringMap.values()].sort(
      (a, b) => b.distinctDays - a.distinctDays || b.totalOccurrences - a.totalOccurrences
    );
    const top5 = sorted.slice(0, 5);

    logger.info(
      `Recurring issue detection: ${recurringMap.size} issue(s) on 3+ distinct days (lookback ${lookbackDays}d, ${executions.length} executions)`
    );
    return { recurringMap, top5 };
  } catch (err) {
    logger.error('Recurring issue detection failed', { error: err.message });
    return { recurringMap: new Map(), top5: [] };
  }
}

/**
 * Enrich an array of findings with recurring flags.
 * Any finding appearing on 3+ different days is escalated to RED and marked Recurring.
 */
function enrichFindingsWithRecurrence(findings, tcode, recurringMap) {
  if (!Array.isArray(findings) || !recurringMap || !recurringMap.size) return findings;

  for (const f of findings) {
    if (!f.message || f.severity === 'Green') continue;
    const nk = normalizeKey(tcode, f.message);
    const match = recurringMap.get(nk);
    if (match) {
      f.recurring = true;
      f.recurringDays = match.distinctDays;
      f.severity = 'Red';
      const stripped = String(f.message).replace(/^\[RECURRING[^\]]*\]\s*/i, '');
      f.message = `[RECURRING - ${match.distinctDays} days] ${stripped}`;
      if (!f.errorMessage && match.errorMessage) f.errorMessage = match.errorMessage;
      if (!f.rootCause && match.rootCause) f.rootCause = match.rootCause;
      if (!f.correctiveAction && match.correctiveAction) {
        f.correctiveAction = match.correctiveAction;
        f.action = f.action || match.correctiveAction;
      }
    }
  }
  return findings;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Format Top 5 recurring problems as plain text for TXT reports.
 */
function formatTop5Text(top5 = []) {
  if (!top5.length) return '';

  const lines = [
    '======================================================================',
    'TOP 5 RECURRING PROBLEMS (LAST 7 DAYS - APPEARING ON 3+ DIFFERENT DAYS)',
    '======================================================================',
    '',
  ];

  top5.forEach((r, idx) => {
    lines.push(`${idx + 1}. [RED / RECURRING - ${r.distinctDays} days | ${r.totalOccurrences} hits] [${r.tcode}] ${r.message}`);
    if (r.errorMessage && r.errorMessage !== r.message) lines.push(`   SAP Error         : ${r.errorMessage}`);
    if (r.rootCause) lines.push(`   Likely Root Cause : ${r.rootCause}`);
    if (r.correctiveAction || r.action) lines.push(`   Corrective Action : ${r.correctiveAction || r.action}`);
    if (r.dates?.length) lines.push(`   Days Observed     : ${r.dates.join(', ')}`);
    lines.push('');
  });

  lines.push('----------------------------------------------------------------------');
  lines.push('');
  return lines.join('\n');
}

/**
 * Format Top 5 recurring problems as styled HTML block (RED highlighted) for HTML reports and HTML emails.
 */
function formatTop5Html(top5 = []) {
  if (!top5.length) {
    return `
    <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:14px 18px;margin-bottom:20px;color:#166534;font-size:13px;">
      <strong>Top 5 Recurring Problems (Last 7 Days):</strong> No recurring issues observed across 3 or more different days.
    </div>`;
  }

  const rowsHtml = top5
    .map(
      (r, idx) => `
      <tr style="background:${idx % 2 === 0 ? '#fff5f5' : '#ffffff'};border-bottom:1px solid #fecaca;">
        <td style="padding:10px;font-weight:bold;color:#dc2626;vertical-align:top;">#${idx + 1}</td>
        <td style="padding:10px;vertical-align:top;">
          <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#dc2626;color:#ffffff;font-weight:bold;font-size:11px;">RECURRING (${r.distinctDays}d)</span>
          <div style="margin-top:4px;font-weight:bold;color:#1e293b;">${escapeHtml(r.tcode)}</div>
        </td>
        <td style="padding:10px;vertical-align:top;color:#7f1d1d;">
          <div style="font-weight:600;color:#dc2626;">${escapeHtml(r.message)}</div>
          ${r.errorMessage && r.errorMessage !== r.message ? `<div style="margin-top:4px;font-size:12px;color:#991b1b;"><strong>SAP Error:</strong> ${escapeHtml(r.errorMessage)}</div>` : ''}
          ${r.rootCause ? `<div style="margin-top:3px;font-size:12px;color:#334155;"><strong>Root Cause:</strong> ${escapeHtml(r.rootCause)}</div>` : ''}
          ${r.correctiveAction || r.action ? `<div style="margin-top:3px;font-size:12px;color:#0f172a;"><strong>Corrective Action:</strong> ${escapeHtml(r.correctiveAction || r.action)}</div>` : ''}
        </td>
        <td style="padding:10px;text-align:center;font-weight:bold;color:#dc2626;vertical-align:top;">${r.distinctDays} days<br/><span style="font-weight:normal;font-size:11px;color:#64748b;">(${r.totalOccurrences} hits)</span></td>
      </tr>`
    )
    .join('');

  return `
  <div style="background:#fef2f2;border:2px solid #dc2626;border-radius:10px;padding:18px;margin-bottom:24px;">
    <h2 style="color:#dc2626;margin:0 0 12px 0;font-size:18px;">TOP 5 RECURRING PROBLEMS (Last 7 Days - 3+ Different Days)</h2>
    <table style="width:100%;border-collapse:collapse;background:#ffffff;border-radius:6px;overflow:hidden;">
      <thead>
        <tr style="background:#dc2626;color:#ffffff;text-align:left;font-size:12px;">
          <th style="padding:8px 10px;width:40px;">Rank</th>
          <th style="padding:8px 10px;width:130px;">Status / T-Code</th>
          <th style="padding:8px 10px;">Error Details, Root Cause &amp; Recommended Action</th>
          <th style="padding:8px 10px;width:95px;text-align:center;">Frequency</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;
}

module.exports = {
  toLocalDayKey,
  normalizeKey,
  detectRecurringIssues,
  enrichFindingsWithRecurrence,
  formatTop5Text,
  formatTop5Html,
};
