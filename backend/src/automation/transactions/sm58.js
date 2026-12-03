const { openTcode, setField, fillRange, pressExecute } = require('../sapNavigation');
const { readResult, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, fmtDate, inRange, pick, countBy, top, tableOf } = require('./helpers');

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SM58 (Transactional RFC)...');
  await openTcode(session, 'SM58');

  const missing = [];
  if (
    !(await fillRange(
      session,
      ['DATE-LOW', 'ARFCDATUM-LOW', 'S_DATE-LOW'],
      ['DATE-HIGH', 'ARFCDATUM-HIGH', 'S_DATE-HIGH'],
      /display period|period|date/i,
      fmtDate(f.dateFrom, dateFmt),
      fmtDate(f.dateTo, dateFmt)
    ))
  ) {
    missing.push('dates');
  }
  await setField(session, ['USER', 'UNAME', 'ARFCUSER'], /user/i, f.user || '*');
  await setField(session, ['FUNCNAME', 'ARFCFNAM', 'FNAME'], /function/i, '*');
  await setField(session, ['DEST', 'ARFCDEST', 'RFCDEST'], /target|destination/i, '*');
  if (missing.length) await dumpTree(session);

  await pressExecute(session, () => shots.snap(session, 'SM58 selection screen'));
  let { titles, rows, lines } = await readResult(session, /caller|function|target|status|date/i, () =>
    shots.snap(session, 'SM58 tRFC calls', true)
  );
  rows = rows.filter((r) => pick(r, 'function', 'target', 'status') && inRange(pick(r, 'date'), f));

  if (!rows.length) {
    return {
      healthRating: 'Green',
      findings: [{ severity: 'Green', message: 'No hanging or failed tRFC calls in this period.' }],
      extractedMetrics: { trfcCount: 0 },
      tables: [],
      rawTexts: [{ title: 'SM58 Screen Text', content: lines.join('\n') }],
      summaryText: 'No hanging or failed tRFC calls in this period.',
    };
  }

  const text = (r) => pick(r, 'status text', 'status', 'text');
  const dest = (r) => pick(r, 'target', 'destination', 'dest');
  const groups = new Map();
  for (const r of rows) {
    const key = `${text(r).slice(0, 80)}|${dest(r)}`;
    if (!groups.has(key)) groups.set(key, { t: text(r).slice(0, 80), d: dest(r), rs: [] });
    groups.get(key).rs.push(r);
  }

  const findings = [];
  for (const { t, d, rs } of [...groups.values()].sort((a, b) => b.rs.length - a.rs.length).slice(0, 10)) {
    const bad = /error|fail|not (exist|found|reach)|denied|closed|refused|exception|dump|timeout|time out|cpi-?c|logon|authoriz|no free/i.test(t);
    const sev = bad || rs.length >= 50 ? 'Red' : 'Yellow';
    const fms = top(countBy(rs, (r) => pick(r, 'function')), 2);
    findings.push({
      severity: sev,
      message: `${rs.length} tRFC call(s) to ${d || '?'}: '${t || 'no status text'}' (function ${fms}).`,
      errorMessage: `tRFC ${d || '?'} (${fms}): ${t || 'No status text'}`,
      rootCause: bad
        ? `Remote RFC call failed with target status '${t}'. Often caused by unavailable destination, gateway/network drop, or remote authorization/application exception.`
        : `tRFC LUWs to ${d || '?'} are queued or delayed (${rs.length} call(s)).`,
      correctiveAction: 'Check destination in SM59 (connection & authorization test), resolve target issue, then re-execute in SM58 (Edit > Execute LUW).',
      action: 'Check destination in SM59 (connection test), then re-execute in SM58 (Edit > Execute LUW).',
    });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: { trfcCount: rows.length, byDest: countBy(rows, dest) },
    tables: [tableOf(`${rows.length} tRFC calls`, rows, titles)],
    rawTexts: [{ title: 'SM58 Screen Text', content: lines.join('\n') }],
    summaryText: `tRFC calls: ${rows.length} | By destination: ${top(countBy(rows, dest), 6)}\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM58',
  name: 'Transactional RFC (tRFC) Errors',
  description: 'Failed or waiting transactional RFC calls',
  run,
};
