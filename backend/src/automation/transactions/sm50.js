const { openTcode } = require('../sapNavigation');
const { sleep } = require('../sapConnection');
const { readResult, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, like, pick, countBy, top, tableOf } = require('./helpers');

function toSecs(v) {
  return parseInt(String(v || '').replace(/[^0-9]/g, '') || '0', 10);
}

async function run({ session, phrase, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SM50 (Work Process Overview)...');
  await openTcode(session, 'SM50');
  await sleep(1000);

  let { titles, rows, lines } = await readResult(session, /\bno\b|type|pid|status|reason|program/i, () =>
    shots.snap(session, 'SM50 work processes', true)
  );
  if (!rows.length) await dumpTree(session);
  if (f.user) rows = rows.filter((r) => like(pick(r, 'user'), f.user));

  if (!rows.length) {
    return {
      healthRating: 'Yellow',
      findings: [{ severity: 'Yellow', message: 'No work processes could be read from SM50.' }],
      extractedMetrics: { totalProcesses: 0 },
      tables: [],
      rawTexts: [{ title: 'SM50 Screen Text', content: lines.join('\n') }],
      summaryText: 'No work processes could be read.',
    };
  }

  const typ = (r) => pick(r, 'type').toUpperCase();
  const stat = (r) => pick(r, 'status').toLowerCase();
  const findings = [];

  const types = [...new Set(rows.map(typ).filter(Boolean))].sort();
  for (const t of types) {
    const grp = rows.filter((r) => typ(r) === t);
    const busy = grp.filter(
      (r) =>
        /run|stopped|hold|held|priv|debug|sleep|wait.*(rfc|enq|lock)/.test(stat(r) + ' ' + pick(r, 'reason').toLowerCase()) &&
        stat(r) !== 'waiting'
    );
    const waiting = grp.filter((r) => stat(r) === 'waiting');
    if (['DIA', 'BTC', 'UPD', 'UP2'].includes(t) && grp.length >= 2) {
      if (!waiting.length) {
        findings.push({
          severity: 'Red',
          message: `All ${grp.length} ${t} work processes are busy - new requests will queue.`,
          action: `Check long-running programs and SM66/ST03N; consider more ${t} processes.`,
        });
      } else if (busy.length >= 0.8 * grp.length) {
        findings.push({ severity: 'Yellow', message: `${busy.length} of ${grp.length} ${t} work processes are busy.` });
      }
    }
  }

  for (const r of rows) {
    const secs = toSecs(pick(r, 'time'));
    const pid = pick(r, 'pid') || pick(r, 'no');
    if (stat(r) === 'running' && secs >= 600) {
      findings.push({
        severity: secs >= 3600 ? 'Red' : 'Yellow',
        message: `${typ(r)} process ${pid} has run ${(secs / 60).toFixed(0)} min: program ${pick(r, 'program')}, user ${pick(r, 'user')}.`,
        action: 'Check in SM66/ST05; cancel in SM50 if stuck.',
      });
    }
    const reasonAndStat = pick(r, 'reason').toLowerCase() + ' ' + stat(r);
    if (reasonAndStat.includes('priv')) {
      findings.push({
        severity: 'Red',
        message: `Work process ${pid} is in PRIV mode (user ${pick(r, 'user')}).`,
      });
    }
    if (reasonAndStat.includes('debug')) {
      findings.push({
        severity: 'Yellow',
        message: `Work process ${pid} is held in debugging by ${pick(r, 'user')}.`,
      });
    }
    const err = pick(r, 'err').trim();
    if (err && err !== '0') {
      findings.push({
        severity: 'Yellow',
        message: `Work process ${pid} has restarted ${err} time(s) after errors.`,
        action: 'Check dev_w* trace and SM21.',
      });
    }
  }

  if (!findings.length) {
    findings.push({ severity: 'Green', message: 'Work processes look healthy: free capacity in every type and nothing long-running.' });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      totalProcesses: rows.length,
      byType: countBy(rows, (r) => typ(r) || '?'),
      byStatus: countBy(rows, (r) => pick(r, 'status') || '?'),
    },
    tables: [tableOf(`${rows.length} work processes`, rows, titles)],
    rawTexts: [{ title: 'SM50 Screen Text', content: lines.join('\n') }],
    summaryText: `Work processes: ${rows.length} | By type: ${top(countBy(rows, typ), 6)}\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM50',
  name: 'Work Process Overview',
  description: 'Local application server work processes (DIA, BTC, UPD, SPO)',
  run,
};
