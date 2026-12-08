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

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const recurringCache = new Map();

function invalidateRecurringCache() {
  recurringCache.clear();
}

/**
 * Detect recurring issues from the last `lookbackDays` days (default 7).
 * Results are cached in memory for 30 minutes (or until invalidated on execution completion)
 * so dashboard polling/navigation does not re-scan MongoDB every minute.
 */
async function detectRecurringIssues({ systemId = null, lookbackDays = 7, forceRefresh = false } = {}) {
  const cacheKey = `${systemId ? systemId.toUpperCase() : 'ALL'}|${lookbackDays}`;
  const cached = recurringCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const since = new Date();
  since.setDate(since.getDate() - lookbackDays);
  since.setHours(0, 0, 0, 0);

  try {
    const execFilter = { startedAt: { $gte: since } };
    if (systemId) execFilter.systemId = systemId.toUpperCase();
    const executions = await AutomationExecution.find(execFilter, '_id startedAt').lean();
    if (!executions.length) {
      const emptyResult = { recurringMap: new Map(), top5: [] };
      recurringCache.set(cacheKey, { ts: Date.now(), data: emptyResult });
      return emptyResult;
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

    const result = { recurringMap, top5 };
    recurringCache.set(cacheKey, { ts: Date.now(), data: result });

    if (forceRefresh) {
      logger.info(
        `Recurring issue detection: ${recurringMap.size} issue(s) on 3+ distinct days (lookback ${lookbackDays}d, ${executions.length} executions)`
      );
    }
    return result;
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
 * Format Top 5 recurring problems as styled, Outlook-safe HTML block (RED highlighted) for HTML reports and HTML emails.
 */
function formatTop5Html(top5 = []) {
  if (!top5.length) {
    return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;">
      <tr>
        <td style="padding:14px 18px;font-family:'Segoe UI',Arial,sans-serif;font-size:13px;color:#166534;">
          <span style="display:inline-block;padding:2px 8px;border-radius:999px;background-color:#16a34a;color:#ffffff;font-size:10px;font-weight:700;letter-spacing:0.5px;vertical-align:middle;margin-right:8px;">CLEAR</span>
          <strong>Top 5 Recurring Problems (Last 7 Days):</strong> No recurring issues detected across 3 or more different days.
        </td>
      </tr>
    </table>`;
  }

  const rowsHtml = top5
    .map((r, idx) => {
      const act = r.correctiveAction || r.action || '-';
      const borderTop = idx > 0 ? 'border-top:1px solid #fee2e2;' : '';
      return `
      <tr style="background-color:${idx % 2 === 0 ? '#ffffff' : '#fff7f7'};">
        <td style="padding:12px 10px;vertical-align:top;${borderTop}font-family:'Segoe UI',Arial,sans-serif;font-weight:700;font-size:13px;color:#dc2626;text-align:center;width:36px;">
          #${idx + 1}
        </td>
        <td style="padding:12px 10px;vertical-align:top;${borderTop}font-family:'Segoe UI',Arial,sans-serif;width:128px;">
          <span style="display:inline-block;padding:3px 8px;border-radius:4px;background-color:#dc2626;color:#ffffff;font-weight:700;font-size:10px;letter-spacing:0.4px;text-transform:uppercase;">RECURRING &bull; ${r.distinctDays}d</span>
          <div style="margin-top:6px;font-family:Consolas,'Courier New',monospace;font-weight:700;font-size:12px;color:#18181b;">${escapeHtml(r.tcode)}</div>
          <div style="margin-top:2px;font-size:11px;color:#71717a;">${r.totalOccurrences} total hits</div>
        </td>
        <td style="padding:12px 12px;vertical-align:top;${borderTop}font-family:'Segoe UI',Arial,sans-serif;">
          <div style="font-weight:700;font-size:13px;line-height:1.4;color:#b91c1c;">${escapeHtml(r.message)}</div>
          ${r.errorMessage && r.errorMessage !== r.message ? `<div style="margin-top:6px;font-size:12px;line-height:1.45;color:#991b1b;"><strong style="color:#7f1d1d;">SAP Error:</strong> ${escapeHtml(r.errorMessage)}</div>` : ''}
          ${r.rootCause ? `<div style="margin-top:4px;font-size:12px;line-height:1.45;color:#3f3f46;"><strong style="color:#18181b;">Likely Root Cause:</strong> ${escapeHtml(r.rootCause)}</div>` : ''}
          <div style="margin-top:4px;font-size:12px;line-height:1.45;color:#18181b;"><strong>Corrective Action:</strong> ${escapeHtml(act)}</div>
        </td>
      </tr>`;
    })
    .join('');

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px;background-color:#fef2f2;border:2px solid #dc2626;border-radius:10px;overflow:hidden;">
    <tr>
      <td style="padding:14px 18px;background-color:#dc2626;font-family:'Segoe UI',Arial,sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="color:#ffffff;font-size:14px;font-weight:700;letter-spacing:0.3px;">
              TOP 5 RECURRING PROBLEMS (LAST 7 DAYS)
            </td>
            <td align="right" style="color:#fecaca;font-size:11px;font-weight:600;">
              3+ Different Days &bull; Priority Red
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;border-collapse:collapse;">
          <thead>
            <tr style="background-color:#fef2f2;border-bottom:1px solid #fecaca;">
              <th align="center" style="padding:8px 10px;font-family:'Segoe UI',Arial,sans-serif;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#991b1b;">#</th>
              <th align="left" style="padding:8px 10px;font-family:'Segoe UI',Arial,sans-serif;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#991b1b;">Tag / T-Code</th>
              <th align="left" style="padding:8px 12px;font-family:'Segoe UI',Arial,sans-serif;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#991b1b;">SAP Error, Root Cause &amp; Corrective Action</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </td>
    </tr>
  </table>`;
}

module.exports = {
  toLocalDayKey,
  normalizeKey,
  detectRecurringIssues,
  invalidateRecurringCache,
  enrichFindingsWithRecurrence,
  formatTop5Text,
  formatTop5Html,
};
