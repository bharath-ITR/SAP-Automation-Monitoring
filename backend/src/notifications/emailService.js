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

function buildEmailHtml({ execution, transactions, topRecurringIssues, dashboardUrl }) {
  const healthColors = { Red: '#dc2626', Yellow: '#d97706', Green: '#16a34a', Unknown: '#64748b' };
  const top5Html = formatTop5Html(topRecurringIssues);

  const issueCards = [];
  for (const t of transactions) {
    const problemFindings = (t.findings || []).filter((f) => f.severity !== 'Green' || f.recurring);
    if (problemFindings.length > 0) {
      for (const f of problemFindings) {
        const isRec = Boolean(f.recurring);
        const bg = isRec ? '#fef2f2' : f.severity === 'Red' ? '#fff5f5' : '#fffbeb';
        const border = isRec || f.severity === 'Red' ? '#dc2626' : '#d97706';
        const badgeBg = isRec || f.severity === 'Red' ? '#dc2626' : '#d97706';
        const badgeText = isRec ? `RECURRING (${f.recurringDays}d) - RED` : f.severity.toUpperCase();
        const act = f.correctiveAction || f.action;

        issueCards.push(`
          <div style="border-left:4px solid ${border};background:${bg};padding:12px 14px;border-radius:6px;margin-bottom:10px;">
            <div>
              <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:${badgeBg};color:#ffffff;font-size:11px;font-weight:bold;margin-right:6px;">${escapeHtml(badgeText)}</span>
              <strong style="color:#0f172a;">${escapeHtml(t.tcode)}</strong> —
              <span style="font-weight:${isRec ? '700' : '600'};color:${isRec ? '#dc2626' : '#0f172a'};">${escapeHtml(f.message)}</span>
            </div>
            ${f.errorMessage && f.errorMessage !== f.message ? `<div style="margin-top:5px;font-size:12px;color:#991b1b;"><strong>SAP Error:</strong> ${escapeHtml(f.errorMessage)}</div>` : ''}
            ${f.rootCause ? `<div style="margin-top:3px;font-size:12px;color:#334155;"><strong>Likely Root Cause:</strong> ${escapeHtml(f.rootCause)}</div>` : ''}
            ${act ? `<div style="margin-top:3px;font-size:12px;color:#0f172a;"><strong>Corrective Action:</strong> ${escapeHtml(act)}</div>` : ''}
          </div>
        `);
      }
    } else if (t.healthRating === 'Red' || t.status === 'Failed' || t.status === 'Cancelled') {
      issueCards.push(`
        <div style="border-left:4px solid #dc2626;background:#fff5f5;padding:12px 14px;border-radius:6px;margin-bottom:10px;">
          <div>
            <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#dc2626;color:#ffffff;font-size:11px;font-weight:bold;margin-right:6px;">${escapeHtml(t.status.toUpperCase())}</span>
            <strong>${escapeHtml(t.tcode)}</strong> — ${escapeHtml(t.errorMessage || (t.summaryText || '').split('\n')[0])}
          </div>
        </div>
      `);
    }
  }

  return `<!DOCTYPE html>
<html>
<body style="font-family:Segoe UI,Arial,sans-serif;background:#f8fafc;color:#0f172a;margin:0;padding:20px;">
  <div style="max-width:900px;margin:0 auto;">
    ${top5Html}
    <div style="background:#0f172a;color:#ffffff;padding:18px 22px;border-radius:8px;margin-bottom:18px;">
      <h2 style="margin:0 0 8px 0;">SAP Automation Execution Summary</h2>
      <div style="font-size:13px;line-height:1.6;">
        <strong>Execution ID:</strong> ${escapeHtml(execution.executionCode)} &nbsp;|&nbsp;
        <strong>SAP System:</strong> ${escapeHtml(execution.systemId)} (${escapeHtml(execution.environment)})<br/>
        <strong>Status:</strong> ${escapeHtml(execution.status)} &nbsp;|&nbsp;
        <strong>Overall Health:</strong> <span style="color:${healthColors[execution.overallHealth] || '#fff'};font-weight:bold;">${escapeHtml(execution.overallHealth)} (${execution.healthScorePercent}%)</span><br/>
        <strong>Transactions:</strong> ${execution.successfulTransactions} Success / ${execution.failedTransactions} Failed / ${execution.cancelledTransactions} Cancelled (Total: ${execution.totalTransactions}) &nbsp;|&nbsp;
        <strong>Duration:</strong> ${Math.round((execution.durationMs || 0) / 1000)}s<br/>
        <strong>Dashboard:</strong> <a href="${escapeHtml(dashboardUrl)}" style="color:#93c5fd;">${escapeHtml(dashboardUrl)}</a>
      </div>
    </div>

    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:18px;">
      <h3 style="margin:0 0 12px 0;color:#0f172a;">Critical Issues, Recurring Alerts &amp; Error Details</h3>
      ${issueCards.length ? issueCards.join('') : '<p style="color:#16a34a;font-weight:600;">No critical or warning issues detected during this execution.</p>'}
    </div>
  </div>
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

  const dashboardUrl = `${env.frontendUrl}/executions/${execution._id}`;
  const subject = `SAP Health Report [${execution.systemId}] ${new Date(execution.startedAt).toLocaleString()} - ${execution.overallHealth} (${execution.status})`;
  const body = buildEmailHtml({ execution, transactions, topRecurringIssues: top5, dashboardUrl });

  const selected = selectAttachments(reports);
  const attachmentPaths = selected.map((r) => r.filePath);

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
};
