const { openTcode } = require('../sapNavigation');
const { sleep } = require('../sapConnection');
const { readResult, dumpTree, noEntries } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, like, pick, countBy, top, tableOf } = require('./helpers');

function toSecs(v) {
  return parseInt(String(v || '').replace(/[^0-9]/g, '') || '0', 10);
}

async function run({ session, phrase, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SM66 (Global Work Process Overview)...');
  await openTcode(session, 'SM66');
  await sleep(1500);

  let { titles, rows, lines } = await readResult(session, /server|type|pid|status|program|user/i, () =>
    shots.snap(session, 'SM66 global work processes', true)
  );
  if (f.user) rows = rows.filter((r) => like(pick(r, 'user'), f.user));

  if (!rows.length) {
    if (!lines.length) await dumpTree(session);
    const msg = noEntries(session, lines) || lines.length
      ? 'No work process is busy right now on any server.'
      : 'Nothing could be read from SM66.';
    return {
      healthRating: lines.length ? 'Green' : 'Yellow',
      findings: [{ severity: lines.length ? 'Green' : 'Yellow', message: msg }],
      extractedMetrics: { busyProcesses: 0 },
      tables: [],
      rawTexts: [{ title: 'SM66 Screen Text', content: lines.join('\n') }],
      summaryText: msg,
    };
  }

  const typ = (r) => pick(r, 'type').toUpperCase();
  const stat = (r) => pick(r, 'status').toLowerCase();
  const wid = (r) => `${pick(r, 'server')} ${typ(r)} ${pick(r, 'no', 'pid')}`.trim();
  const findings = [];

  for (const r of rows) {
    const secs = toSecs(pick(r, 'time'));
    if (secs >= 600 && stat(r) !== 'waiting') {
      findings.push({
        severity: secs >= 3600 ? 'Red' : 'Yellow',
        message: `${wid(r)} running ${(secs / 60).toFixed(0)} min: program ${pick(r, 'program')}, user ${pick(r, 'user')}.`,
        action: 'Check in SM50/ST05 and cancel if stuck.',
      });
    }
    const both = pick(r, 'reason').toLowerCase() + ' ' + stat(r);
    if (both.includes('priv')) {
      findings.push({ severity: 'Red', message: `${wid(r)} is in PRIV mode (user ${pick(r, 'user')}).` });
    }
    if (both.includes('debug')) {
      findings.push({ severity: 'Yellow', message: `${wid(r)} is held in the debugger by ${pick(r, 'user')}.` });
    }
    if (/stopped|hold/.test(stat(r)) && /rfc|cpic|enq|lock|sem/.test(pick(r, 'reason').toLowerCase())) {
      findings.push({ severity: 'Yellow', message: `${wid(r)} is on hold (${pick(r, 'reason')}) - program ${pick(r, 'program')}.` });
    }
  }

  if (!findings.length) {
    findings.push({ severity: 'Green', message: `${rows.length} work process(es) busy across the system, nothing long-running or blocked.` });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      busyProcesses: rows.length,
      byServer: countBy(rows, (r) => pick(r, 'server') || '?'),
      byType: countBy(rows, typ),
    },
    tables: [tableOf(`${rows.length} busy work processes`, rows, titles)],
    rawTexts: [{ title: 'SM66 Screen Text', content: lines.join('\n') }],
    summaryText: `Busy work processes: ${rows.length} | By server: ${top(countBy(rows, (r) => pick(r, 'server') || '?'), 6)}\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM66',
  name: 'Global Work Processes',
  description: 'Global work process overview across all servers',
  run,
};
