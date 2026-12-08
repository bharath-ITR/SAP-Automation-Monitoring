const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const logger = require('../utils/logger');
const EmailNotification = require('../models/EmailNotification');
const { detectRecurringIssues, formatTop5Html } = require('../services/recurringIssueDetector');

const GRAPH_INLINE_LIMIT_MB = 3.0;

function fileSizeMb(filePath) {
  try {
    return fs.statSync(filePath).size / 1048576;
  } catch {
    return 0;
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function selectAttachments(reports = []) {
  const priorityOrder = ['docx_mail', 'docx', 'txt', 'zip'];
  if (env.mail.attachHtml) priorityOrder.push('html');

  const files = [];
  for (const type of priorityOrder) {
    const match = reports.find((r) => r.reportType === type && fs.existsSync(r.filePath));
    if (match) {
      if (type === 'docx' && files.some((f) => f.reportType === 'docx_mail')) continue;
      files.push(match);
    }
  }

  const limit = Math.min(GRAPH_INLINE_LIMIT_MB, env.mail.maxTotalMb || GRAPH_INLINE_LIMIT_MB);
  const totalMb = () => files.reduce((s, f) => s + fileSizeMb(f.filePath), 0) * 1.37;

  while (totalMb() > limit && files.length > 0) {
    const dropped = files.pop();
    logger.info(`Email attachment dropped due to Graph size limit: ${dropped.filename}`);
  }
  return files;
}

/**
 * Acquire an OAuth2 client-credentials access token from Microsoft Entra ID (Azure AD)
 */
async function getGraphAccessToken({ tenantId, clientId, clientSecret }) {
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth token request failed (${res.status})`);
  }
  return data.access_token;
}

/**
 * Send email via Microsoft Graph API (/users/{sender}/sendMail)
 */
async function sendViaGraph({ recipients, sender, subject, body, contentType = 'HTML', attachmentPaths = [] }) {
  const senderAddress = sender || env.mail.senderAddress || 'noreply@itradiant.com';
  const baseUrl = env.mail.graphApiBaseUrl || 'https://graph.microsoft.com/v1.0';

  const credentialSets = [env.mail.oauth, env.mail.azureAd].filter(
    (c) => c && c.tenantId && c.clientId && c.clientSecret
  );

  // Deduplicate identical credential sets
  const uniqueCreds = [];
  const seen = new Set();
  for (const c of credentialSets) {
    const key = `${c.tenantId}|${c.clientId}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueCreds.push(c);
    }
  }

  if (!uniqueCreds.length) {
    throw new Error('Missing OAuth / Azure AD credentials for Microsoft Graph email.');
  }

  const attachments = attachmentPaths
    .filter((p) => fs.existsSync(p))
    .map((p) => ({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: path.basename(p),
      contentBytes: fs.readFileSync(p).toString('base64'),
    }));

  const payload = {
    message: {
      subject,
      body: {
        contentType,
        content: body,
      },
      toRecipients: recipients.map((address) => ({
        emailAddress: { address },
      })),
      ...(attachments.length ? { attachments } : {}),
    },
    saveToSentItems: false,
  };

  let lastError = null;
  for (const creds of uniqueCreds) {
    try {
      const token = await getGraphAccessToken(creds);
      const url = `${baseUrl}/users/${encodeURIComponent(senderAddress)}/sendMail`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Graph sendMail failed (${res.status}): ${errText}`);
      }
      return;
    } catch (err) {
      lastError = err;
      logger.warn('Graph email attempt failed, checking next credential set if available', {
        clientId: creds.clientId,
        error: err.message,
      });
    }
  }

  throw lastError || new Error('Failed to send email via Microsoft Graph API.');
}

function healthPillStyle(rating) {
  switch (rating) {
    case 'Green':
      return { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0', dot: '#10b981' };
    case 'Yellow':
      return { bg: '#fffbeb', text: '#b45309', border: '#fde68a', dot: '#f59e0b' };
    case 'Red':
      return { bg: '#fef2f2', text: '#b91c1c', border: '#fecaca', dot: '#dc2626' };
    default:
      return { bg: '#f4f4f5', text: '#52525b', border: '#e4e4e7', dot: '#71717a' };
  }
}

function buildEmailHtml({ execution, transactions = [], topRecurringIssues = [], dashboardUrl, attachments = [] }) {
  const overall = execution.overallHealth || 'Unknown';
  const pill = healthPillStyle(overall);
  const top5Html = formatTop5Html(topRecurringIssues);
  const durationSec = Math.round((execution.durationMs || 0) / 1000);
  const failedOrCancelled = (execution.failedTransactions || 0) + (execution.cancelledTransactions || 0);
  const startedLabel = execution.startedAt ? new Date(execution.startedAt).toLocaleString() : new Date().toLocaleString();

  // Build Critical / Recurring / Warning issue cards
  const issueCards = [];
  for (const t of transactions) {
    const problemFindings = (t.findings || []).filter((f) => f.severity !== 'Green' || f.recurring);
    if (problemFindings.length > 0) {
      for (const f of problemFindings) {
        const isRec = Boolean(f.recurring);
        const isRed = isRec || f.severity === 'Red';
        const bg = isRec ? '#fef2f2' : isRed ? '#fff5f5' : '#fffbeb';
        const borderLeft = isRed ? '#dc2626' : '#d97706';
        const borderOuter = isRec ? '#fca5a5' : isRed ? '#fecaca' : '#fde68a';
        const badgeBg = isRed ? '#dc2626' : '#d97706';
        const badgeText = isRec ? `RECURRING (${f.recurringDays}d) &bull; RED` : f.severity.toUpperCase();
        const act = f.correctiveAction || f.action;

        issueCards.push(`
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:10px;background-color:${bg};border:1px solid ${borderOuter};border-left:4px solid ${borderLeft};border-radius:8px;">
            <tr>
              <td style="padding:12px 14px;font-family:'Segoe UI',Arial,sans-serif;">
                <div style="margin-bottom:4px;">
                  <span style="display:inline-block;padding:2px 8px;border-radius:4px;background-color:${badgeBg};color:#ffffff;font-size:10px;font-weight:700;letter-spacing:0.4px;vertical-align:middle;margin-right:6px;">${badgeText}</span>
                  <span style="display:inline-block;padding:2px 7px;border-radius:4px;background-color:#18181b;color:#ffffff;font-family:Consolas,'Courier New',monospace;font-size:11px;font-weight:700;vertical-align:middle;margin-right:6px;">${escapeHtml(t.tcode)}</span>
                  <span style="font-weight:${isRec ? '700' : '600'};font-size:13px;color:${isRed ? '#991b1b' : '#18181b'};vertical-align:middle;">${escapeHtml(f.message)}</span>
                </div>
                ${
                  f.errorMessage && f.errorMessage !== f.message
                    ? `<div style="margin-top:6px;font-size:12px;line-height:1.45;color:#991b1b;"><strong style="color:#7f1d1d;">SAP Error:</strong> ${escapeHtml(f.errorMessage)}</div>`
                    : ''
                }
                ${
                  f.rootCause
                    ? `<div style="margin-top:4px;font-size:12px;line-height:1.45;color:#3f3f46;"><strong style="color:#18181b;">Likely Root Cause:</strong> ${escapeHtml(f.rootCause)}</div>`
                    : ''
                }
                ${
                  act
                    ? `<div style="margin-top:4px;font-size:12px;line-height:1.45;color:#18181b;"><strong>Recommended Action:</strong> ${escapeHtml(act)}</div>`
                    : ''
                }
              </td>
            </tr>
          </table>
        `);
      }
    } else if (t.healthRating === 'Red' || t.status === 'Failed' || t.status === 'Cancelled') {
      issueCards.push(`
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:10px;background-color:#fff5f5;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:8px;">
          <tr>
            <td style="padding:12px 14px;font-family:'Segoe UI',Arial,sans-serif;">
              <span style="display:inline-block;padding:2px 8px;border-radius:4px;background-color:#dc2626;color:#ffffff;font-size:10px;font-weight:700;letter-spacing:0.4px;vertical-align:middle;margin-right:6px;">${escapeHtml(t.status.toUpperCase())}</span>
              <span style="display:inline-block;padding:2px 7px;border-radius:4px;background-color:#18181b;color:#ffffff;font-family:Consolas,'Courier New',monospace;font-size:11px;font-weight:700;vertical-align:middle;margin-right:6px;">${escapeHtml(t.tcode)}</span>
              <span style="font-weight:600;font-size:13px;color:#991b1b;vertical-align:middle;">${escapeHtml(t.errorMessage || (t.summaryText || '').split('\n')[0])}</span>
            </td>
          </tr>
        </table>
      `);
    }
  }

  // Build compact Transaction Overview Table
  const txRowsHtml = transactions
    .map((t, idx) => {
      const p = healthPillStyle(t.healthRating);
      const sec = Math.round((t.durationMs || 0) / 1000);
      const rowBg = idx % 2 === 0 ? '#ffffff' : '#fafaf9';
      const hasRec = (t.findings || []).some((f) => f.recurring);
      return `
      <tr style="background-color:${hasRec ? '#fef2f2' : rowBg};border-bottom:1px solid #f4f4f5;">
        <td style="padding:8px 10px;font-family:Consolas,'Courier New',monospace;font-weight:700;font-size:12px;color:#f05a28;white-space:nowrap;">
          ${escapeHtml(t.tcode)}
          ${hasRec ? '<span style="display:inline-block;margin-left:4px;padding:1px 5px;border-radius:3px;background-color:#dc2626;color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:9px;font-weight:700;">REC</span>' : ''}
        </td>
        <td style="padding:8px 10px;font-family:'Segoe UI',Arial,sans-serif;font-size:12px;color:#27272a;">${escapeHtml(t.tcodeName || t.tcode)}</td>
        <td style="padding:8px 10px;font-family:'Segoe UI',Arial,sans-serif;font-size:11px;color:#52525b;">${escapeHtml(t.status)}</td>
        <td style="padding:8px 10px;font-family:'Segoe UI',Arial,sans-serif;">
          <span style="display:inline-block;padding:2px 8px;border-radius:999px;background-color:${p.bg};color:${p.text};border:1px solid ${p.border};font-size:10px;font-weight:700;">${escapeHtml(t.healthRating || 'Unknown')}</span>
        </td>
        <td align="right" style="padding:8px 10px;font-family:Consolas,'Courier New',monospace;font-size:11px;color:#71717a;">${sec}s</td>
      </tr>`;
    })
    .join('');

  const attachmentNote = attachments.length
    ? `Attached files: ${attachments.map((a) => escapeHtml(a.filename)).join(' &bull; ')}`
    : 'Full tabular details available in the live dashboard.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SAP Health Report - ${escapeHtml(execution.executionCode)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f5f4;color:#18181b;font-family:'Segoe UI',Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f5f5f4;padding:24px 12px;">
    <tr>
      <td align="center">
        <!-- Main Container -->
        <table role="presentation" width="720" cellpadding="0" cellspacing="0" border="0" style="max-width:720px;width:100%;background-color:#ffffff;border:1px solid #e7e5e4;border-radius:14px;overflow:hidden;">
          <!-- Top Brand Banner -->
          <tr>
            <td style="background-color:#18181b;padding:20px 26px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 9px;border-radius:6px;background-color:#f05a28;color:#ffffff;font-weight:700;font-size:11px;letter-spacing:0.5px;margin-right:8px;vertical-align:middle;">SAP</span>
                    <span style="color:#ffffff;font-size:17px;font-weight:700;letter-spacing:-0.2px;vertical-align:middle;">sapmonitor.io</span>
                    <div style="margin-top:5px;color:#a1a1aa;font-size:12px;">
                      Automated SAP Health Report &bull; <strong style="color:#f4f4f5;">${escapeHtml(execution.systemId)}</strong> (${escapeHtml(execution.environment)})
                    </div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:6px 14px;border-radius:999px;background-color:${pill.bg};color:${pill.text};border:1px solid ${pill.border};font-size:12px;font-weight:700;">
                      ${escapeHtml(overall.toUpperCase())} &bull; ${execution.healthScorePercent ?? 0}%
                    </span>
                    <div style="margin-top:6px;font-family:Consolas,'Courier New',monospace;font-size:11px;color:#a1a1aa;">
                      ${escapeHtml(execution.executionCode)}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Accent Hairline -->
          <tr>
            <td style="height:3px;background-color:#f05a28;font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding:24px 26px;">
              <!-- 1. TOP 5 RECURRING PROBLEMS (Always first, at the beginning of the email) -->
              ${top5Html}

              <!-- 2. Executive KPI Cards -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
                <tr>
                  <td width="25%" style="padding-right:6px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:10px;">
                      <tr>
                        <td style="padding:12px 14px;">
                          <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Health Score</div>
                          <div style="margin-top:4px;font-size:22px;font-weight:700;color:${pill.text};">${execution.healthScorePercent ?? 0}%</div>
                          <div style="margin-top:2px;font-size:11px;color:#71717a;">${escapeHtml(execution.status)}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td width="25%" style="padding:0 4px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:10px;">
                      <tr>
                        <td style="padding:12px 14px;">
                          <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Passed</div>
                          <div style="margin-top:4px;font-size:22px;font-weight:700;color:#047857;">${execution.successfulTransactions || 0} <span style="font-size:13px;font-weight:500;color:#71717a;">/ ${execution.totalTransactions || 0}</span></div>
                          <div style="margin-top:2px;font-size:11px;color:#71717a;">Transactions OK</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td width="25%" style="padding:0 4px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:10px;">
                      <tr>
                        <td style="padding:12px 14px;">
                          <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Fail / Cancel</div>
                          <div style="margin-top:4px;font-size:22px;font-weight:700;color:${failedOrCancelled > 0 ? '#dc2626' : '#18181b'};">${failedOrCancelled}</div>
                          <div style="margin-top:2px;font-size:11px;color:#71717a;">${execution.warningsCount || 0} warning(s)</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td width="25%" style="padding-left:6px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:10px;">
                      <tr>
                        <td style="padding:12px 14px;">
                          <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Duration</div>
                          <div style="margin-top:4px;font-size:22px;font-weight:700;color:#18181b;">${durationSec}s</div>
                          <div style="margin-top:2px;font-size:11px;color:#71717a;">SAP GUI sweep</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Metadata + CTA Row -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:10px;">
                <tr>
                  <td style="padding:12px 16px;font-size:12px;color:#52525b;vertical-align:middle;">
                    <div><strong style="color:#18181b;">Executed:</strong> ${escapeHtml(startedLabel)}</div>
                    <div style="margin-top:2px;"><strong style="color:#18181b;">Trigger:</strong> ${escapeHtml((execution.triggerType || 'manual').toUpperCase())} &bull; <strong style="color:#18181b;">System:</strong> ${escapeHtml(execution.systemId)}</div>
                  </td>
                  <td align="right" style="padding:12px 16px;vertical-align:middle;">
                    <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:9px 16px;border-radius:8px;background-color:#f05a28;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;">
                      Open in Dashboard &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <!-- 3. Critical Issues, Recurring Alerts & Structured Error Details -->
              <div style="margin-bottom:24px;">
                <div style="font-size:14px;font-weight:700;color:#18181b;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid #e7e5e4;">
                  Critical Issues, Recurring Alerts &amp; Error Details
                </div>
                ${
                  issueCards.length
                    ? issueCards.join('')
                    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;">
                        <tr><td style="padding:14px 16px;font-size:13px;font-weight:600;color:#166534;">All monitored SAP checks passed with no critical or warning findings.</td></tr>
                      </table>`
                }
              </div>

              <!-- 4. Transaction Health Overview Table -->
              ${
                transactions.length
                  ? `
              <div style="margin-bottom:8px;">
                <div style="font-size:14px;font-weight:700;color:#18181b;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid #e7e5e4;">
                  Transaction Execution Breakdown (${transactions.length})
                </div>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e7e5e4;border-radius:8px;border-collapse:collapse;overflow:hidden;">
                  <thead>
                    <tr style="background-color:#fafaf9;border-bottom:1px solid #e7e5e4;">
                      <th align="left" style="padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">T-Code</th>
                      <th align="left" style="padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Transaction</th>
                      <th align="left" style="padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Status</th>
                      <th align="left" style="padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Health</th>
                      <th align="right" style="padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">Time</th>
                    </tr>
                  </thead>
                  <tbody>${txRowsHtml}</tbody>
                </table>
              </div>`
                  : ''
              }
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#fafaf9;border-top:1px solid #e7e5e4;padding:14px 26px;font-size:11px;color:#71717a;">
              <div>${attachmentNote}</div>
              <div style="margin-top:4px;color:#a1a1aa;">Sent automatically by <strong>sapmonitor.io</strong> via Microsoft Graph (${escapeHtml(env.mail.senderAddress || 'noreply@itradiant.com')})</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendExecutionEmail({ execution, transactions, reports, config, topRecurringIssues = null }) {
  const mailEnabled = config?.mailEnabled ?? env.mail.sendMail;
  const mode = 'graph';
  const recipients = (config?.mailRecipients?.length ? config.mailRecipients : env.mail.to.split(/[;,]/))
    .map((s) => s.trim())
    .filter(Boolean);

  if (!mailEnabled || !recipients.length) {
    logger.info('Email notification skipped (disabled or no recipients).');
    return null;
  }

  let top5 = topRecurringIssues;
  if (!Array.isArray(top5)) {
    const detected = await detectRecurringIssues({ systemId: execution.systemId, lookbackDays: 7 });
    top5 = detected.top5;
  }

  const selected = selectAttachments(reports);
  const attachmentPaths = selected.map((r) => r.filePath);

  const dashboardUrl = `${env.frontendUrl}/executions/${execution._id}`;
  const subject = `SAP Health Report [${execution.systemId}] ${new Date(execution.startedAt).toLocaleString()} - ${execution.overallHealth} (${execution.status})`;
  const body = buildEmailHtml({
    execution,
    transactions,
    topRecurringIssues: top5,
    dashboardUrl,
    attachments: selected,
  });

  let status = 'Sent';
  let errorMessage = '';
  try {
    await sendViaGraph({
      recipients,
      sender: env.mail.senderAddress,
      subject,
      body,
      contentType: 'HTML',
      attachmentPaths,
    });
    logger.info('Execution email sent via Microsoft Graph', {
      sender: env.mail.senderAddress,
      recipients,
    });
  } catch (err) {
    status = 'Failed';
    errorMessage = err.message;
    logger.error('Failed to send execution email via Microsoft Graph', { error: err.message });
  }

  const record = await EmailNotification.create({
    executionId: execution._id,
    mode,
    recipients,
    subject,
    status,
    attachments: selected.map((s) => ({ filename: s.filename, sizeBytes: s.sizeBytes })),
    errorMessage,
  });

  return record;
}

module.exports = {
  sendExecutionEmail,
  sendViaGraph,
  getGraphAccessToken,
  buildEmailHtml,
};
