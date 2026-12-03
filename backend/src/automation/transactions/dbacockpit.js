const { openTcode, waitReady, trees, expandAll, treeItems, openTreeNode, clearPopups } = require('../sapNavigation');
const { sleep } = require('../sapConnection');
const { readLines, readResult, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { detectDataCancellations } = require('../cancellationDetector');
const { pick, num, ageHours, tableOf } = require('./helpers');

const CHECKS = [
  ['Alerts', [/^alert monitor$/i, /^current alerts?$/i, /^alerts?$/i, /alert/i]],
  ['Backups', [/^backup overview$/i, /^backup catalog$/i, /backup (overview|catalog|history|log)/i, /^backups?$/i, /backup/i]],
  ['Space', [/^space overview$/i, /^(database|db) space/i, /^tablespaces?$/i, /^data ?files?$/i, /^space$/i, /^overview$/i]],
];

function checkAlerts(rows, lines) {
  const out = [];
  const red = rows.filter((r) => /\bred\b|critical|error|high/i.test(Object.values(r).join(' ')));
  const yel = rows.filter((r) => !red.includes(r) && /yellow|warning|medium/i.test(Object.values(r).join(' ')));
  for (const r of red.slice(0, 6)) {
    const detail = Object.values(r).filter(Boolean).join(' | ').slice(0, 220);
    out.push({
      severity: 'Red',
      message: 'DB alert: ' + detail,
      errorMessage: detail,
      rootCause: 'Critical database alert reported in DBACOCKPIT > Alert Monitor.',
      correctiveAction: 'Inspect alert details in DBACOCKPIT > Alerts and resolve the underlying DB resource or log issue.',
    });
  }
  if (yel.length) {
    const sample = Object.values(yel[0]).filter(Boolean).join(' | ').slice(0, 180);
    out.push({
      severity: 'Yellow',
      message: `${yel.length} database warning(s), e.g. ${sample}`,
      errorMessage: sample,
      rootCause: 'Database warning threshold exceeded in DBACOCKPIT.',
      correctiveAction: 'Monitor the warning in DBACOCKPIT > Alerts before it escalates to critical.',
    });
  }
  if (!rows.length) {
    const txt = lines.join('\n');
    if (/\bred\b|critical/i.test(txt)) {
      out.push({
        severity: 'Red',
        message: 'Critical database alerts are shown in DBACOCKPIT > Alerts - open it to read them.',
        errorMessage: 'Critical DB alert detected on DBACOCKPIT Alerts screen.',
        rootCause: 'Critical database alert reported in DBACOCKPIT.',
        correctiveAction: 'Open DBACOCKPIT > Current Alerts / Alert Monitor to inspect details.',
      });
    } else if (/warning|yellow/i.test(txt)) {
      out.push({
        severity: 'Yellow',
        message: 'Database warnings are shown in DBACOCKPIT > Alerts.',
        errorMessage: 'Database warning detected on DBACOCKPIT Alerts screen.',
        rootCause: 'Database warning reported in DBACOCKPIT.',
        correctiveAction: 'Review DBACOCKPIT > Alerts.',
      });
    }
  }
  return out.length ? out : [{ severity: 'Green', message: 'No database alerts.' }];
}

function checkBackups(rows) {
  const out = [];
  const when = (r) => [pick(r, 'start date', 'date', 'start', 'begin'), pick(r, 'start time', 'time')];
  const res = (r) => [pick(r, 'status', 'result', 'state', 'return'), pick(r, 'message', 'text')].join(' ').toLowerCase();
  const failed = rows.filter((r) => /error|fail|abort|cancel|\bred\b/.test(res(r)));
  const good = rows.filter((r) => !failed.includes(r));
  const ages = good.map((r) => ageHours(...when(r))).filter((h) => h !== null).sort((a, b) => a - b);
  const recentFail = failed.filter((r) => (ageHours(...when(r)) ?? 999) <= 48);

  if (recentFail.length) {
    const sample = recentFail[0];
    const whenTxt = when(sample).filter(Boolean).join(' ');
    const statusTxt = res(sample).slice(0, 120);
    out.push({
      severity: 'Red',
      message: `${recentFail.length} backup(s) FAILED in the last 48 h (latest ${whenTxt}: ${statusTxt}).`,
      errorMessage: `Database backup failure (${whenTxt}): ${statusTxt}`,
      rootCause: 'Scheduled database backup terminated with errors (media/target space, permissions, or DB connectivity).',
      correctiveAction: 'Check the backup log in DBACOCKPIT > Backup and Recovery / DB12 and rerun a full backup.',
      action: 'Check the backup log in DBACOCKPIT.',
    });
  }
  if (ages.length) {
    const h = ages[0];
    if (h > 48) {
      out.push({
        severity: 'Red',
        message: `Last successful backup is ${(h / 24).toFixed(1)} days old. Run/repair the backup schedule now.`,
        errorMessage: `No successful DB backup in the last ${(h / 24).toFixed(1)} days.`,
        rootCause: 'Database backup job is disabled, failing, or unscheduled in DB13 / DBACOCKPIT.',
        correctiveAction: 'Verify backup schedule in DBACOCKPIT/DB13 and execute a full backup immediately.',
        action: 'Run/repair backup schedule.',
      });
    } else if (h > 26) {
      out.push({
        severity: 'Yellow',
        message: `Last successful backup is ${h.toFixed(0)} h old (more than a day).`,
        errorMessage: `Last DB backup age: ${h.toFixed(0)} hours.`,
        rootCause: 'Daily database backup window was delayed or skipped.',
        correctiveAction: 'Confirm DB13/DBACOCKPIT backup schedule is active.',
      });
    } else {
      out.push({ severity: 'Green', message: `Last successful backup ${h.toFixed(0)} h ago.` });
    }
  } else if (!recentFail.length) {
    out.push({
      severity: 'Yellow',
      message: 'The backup date could not be read - check DBACOCKPIT > Backup and Recovery on screen.',
      errorMessage: 'Backup date column unavailable in DBACOCKPIT output.',
      rootCause: 'DBACOCKPIT backup view returned empty or non-standard columns.',
      correctiveAction: 'Verify DBACOCKPIT > Backup Overview / DB12 manually.',
    });
  }
  return out;
}

function checkSpace(rows) {
  const out = [];
  for (const r of rows) {
    let used = null;
    for (const [k, v] of Object.entries(r)) {
      if (/used.*%|%.*used|usage|fill|used \(%\)|percent/i.test(k)) {
        used = num(v);
        break;
      }
    }
    if (used === null || used > 100) continue;
    const name = pick(r, 'tablespace', 'name', 'file', 'volume', 'data') || '?';
    if (used >= 95) {
      out.push({
        severity: 'Red',
        message: `${name} is ${used.toFixed(0)}% full - extend it now.`,
        errorMessage: `Tablespace/Volume ${name} at ${used.toFixed(0)}% capacity.`,
        rootCause: 'Database tablespace or storage volume is nearly exhausted.',
        correctiveAction: `Extend ${name} (add datafile or enable autoextend) immediately before DB writes fail.`,
      });
    } else if (used >= 85) {
      out.push({
        severity: 'Yellow',
        message: `${name} is ${used.toFixed(0)}% full.`,
        errorMessage: `Tablespace/Volume ${name} at ${used.toFixed(0)}% capacity.`,
        rootCause: 'Database space consumption exceeded 85% warning threshold.',
        correctiveAction: `Plan tablespace expansion or archiving for ${name}.`,
      });
    }
  }
  if (!out.length) out.push({ severity: 'Green', message: 'No tablespace/data area above 85% (as far as the overview shows).' });
  return out;
}

async function run({ session, shots, log }) {
  log('Opening DBACOCKPIT (Database Health)...');
  await openTcode(session, 'DBACOCKPIT');
  await waitReady(session, 60);
  await clearPopups(session);
  await sleep(3000);

  const tr = await trees(session);
  if (!tr.length) {
    await dumpTree(session);
    const lines = await readLines(session);
    await shots.snap(session, 'DBACOCKPIT overview', true);
    const fallbackAlerts = checkAlerts([], lines);
    const hasOverviewIssue = fallbackAlerts.some((f) => f.severity !== 'Green');
    return {
      healthRating: hasOverviewIssue ? evaluateOverall(fallbackAlerts) : 'Yellow',
      findings: hasOverviewIssue
        ? fallbackAlerts
        : [
            {
              severity: 'Yellow',
              message: 'The DBACOCKPIT menu tree was not found (screen text captured).',
              errorMessage: 'DBACOCKPIT navigation tree control not present on initial screen.',
              rootCause: 'DBACOCKPIT opened into a non-tree overview, web/HTML container, or requires connection selection.',
              correctiveAction: 'Check DBACOCKPIT screen screenshot or raw text output.',
            },
          ],
      extractedMetrics: { treeCount: 0, linesRead: lines.length },
      tables: [],
      rawTexts: [{ title: 'DBACOCKPIT Screen Text', content: lines.join('\n') }],
      summaryText: hasOverviewIssue
        ? fallbackAlerts.map((f) => `- [${f.severity}] ${f.message}`).join('\n')
        : 'DBACOCKPIT menu tree was not found; captured screen text.',
    };
  }

  for (const t of tr) {
    await expandAll(t, 2, session);
  }
  const menuSet = new Set();
  for (const t of tr) {
    for (const [, txt] of treeItems(t)) {
      if (txt) menuSet.add(txt);
    }
  }

  const findings = [];
  const tables = [];
  const raws = [];
  const opened = [];
  let cancelledItems = [];

  for (const [name, pats] of CHECKS) {
    log(`DBACOCKPIT: opening ${name}...`);
    const node = await openTreeNode(session, pats);
    if (!node) {
      findings.push({
        severity: 'Yellow',
        message: `${name}: no matching entry in DBACOCKPIT menu.`,
        errorMessage: `Menu node for ${name} not found in DBACOCKPIT tree (${menuSet.size} nodes scanned).`,
        rootCause: 'Database type uses a different menu label or current user lacks authorization for this DBACOCKPIT node.',
        correctiveAction: 'Verify DBACOCKPIT authorizations (S_ADMI_FCD / S_DBCON) and available tree nodes.',
      });
      continue;
    }
    opened.push(`${name} = '${node}'`);
    let { titles, rows, lines } = await readResult(session, /status|date|alert|backup|size|free|used|name/i, () =>
      shots.snap(session, `DBACOCKPIT ${name}`)
    );
    lines = lines.filter((l) => l.trim() && !menuSet.has(l.trim()));
    raws.push({ title: `DBACOCKPIT > ${node}`, content: lines.join('\n') });
    if (rows.length) tables.push(tableOf(`DBACOCKPIT ${name}: ${node} (${rows.length} rows)`, rows, titles));
    if (name === 'Backups') cancelledItems.push(...detectDataCancellations('DBACOCKPIT', rows));

    const fn = name === 'Alerts' ? checkAlerts : name === 'Backups' ? checkBackups : checkSpace;
    for (const f of fn(rows, lines)) {
      findings.push({
        severity: f.severity,
        message: `${name}: ${f.message}`,
        errorMessage: f.errorMessage || '',
        rootCause: f.rootCause || '',
        correctiveAction: f.correctiveAction || f.action || '',
        action: f.action || f.correctiveAction || '',
      });
    }
  }

  if (!findings.length) {
    findings.push({ severity: 'Yellow', message: 'Nothing could be read from DBACOCKPIT.' });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: { openedNodes: opened, treeNodesCount: menuSet.size },
    cancelledItems,
    tables,
    rawTexts: raws,
    summaryText: `Opened: ${opened.join(', ') || 'none'}\n` + findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'DBACOCKPIT',
  name: 'Database Health (Alerts, Backups & Space)',
  description: 'Database alerts, backup catalog, and tablespace usage',
  run,
};
