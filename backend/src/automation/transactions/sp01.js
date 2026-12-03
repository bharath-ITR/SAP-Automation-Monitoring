const { openTcode, setField, fillRange, pressExecute, statusMessage } = require('../sapNavigation');
const { readResult, dumpTree, MAX_ROWS } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, fmtDate, pick, countBy, top, tableOf } = require('./helpers');

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SP01 (Spool Requests)...');
  await openTcode(session, 'SP01');

  const missing = [];
  if (!(await setField(session, ['RQOWNER', 'OWNER', 'S_OWNER'], /created by/i, f.user || '*'))) missing.push('user');
  if (
    !(await fillRange(
      session,
      ['RQCRETIME-LOW', 'CREDATE-LOW', 'RQCREDATE-LOW', 'S_DATE-LOW'],
      ['RQCRETIME-HIGH', 'CREDATE-HIGH', 'RQCREDATE-HIGH', 'S_DATE-HIGH'],
      /date created|created on|creation date/i,
      fmtDate(f.dateFrom, dateFmt),
      fmtDate(f.dateTo, dateFmt)
    ))
  ) {
    missing.push('dates');
  }
  await setField(session, ['RQCLIENT', 'CLIENT'], /^client/i, f.client || '*');
  if (missing.length) await dumpTree(session);

  await pressExecute(session, () => shots.snap(session, 'SP01 selection screen'));
  let { titles, rows, lines } = await readResult(session, /spool|status|title|pages|created/i, () =>
    shots.snap(session, 'SP01 spool requests', true)
  );
  rows = rows.filter((r) => pick(r, 'spool', 'status', 'title'));

  if (!rows.length) {
    return {
      healthRating: 'Green',
      findings: [{ severity: 'Green', message: `No spool requests in this selection. ${statusMessage(session)}`.trim() }],
      extractedMetrics: { totalSpools: 0, errorSpools: 0, problemSpools: 0 },
      tables: [],
      rawTexts: [{ title: 'SP01 Screen Text', content: lines.join('\n') }],
      summaryText: 'No spool requests found.',
    };
  }

  const st = (r) => pick(r, 'status').toLowerCase();
  const err = rows.filter((r) => /error|\berr\b/.test(st(r)));
  const prob = rows.filter((r) => /probl/.test(st(r)));
  const wait = rows.filter((r) => /wait|in proc|process|\bprint\b/.test(st(r)));

  const findings = [];
  if (err.length) {
    const devs = countBy(err, (r) => pick(r, 'device', 'output device', 'printer'));
    findings.push({
      severity: 'Red',
      message: `${err.length} spool request(s) in ERROR (devices: ${top(devs) || '?'}).`,
      action: 'Check output device in SPAD and spool server (SM50 SPO process); reprint from SP01.',
    });
  }
  if (prob.length) {
    findings.push({ severity: 'Yellow', message: `${prob.length} spool request(s) with PROBLEM status.` });
  }
  if (wait.length >= 50) {
    findings.push({ severity: 'Yellow', message: `${wait.length} spool request(s) waiting/in process - spool queue may be stuck.` });
  }
  if (!findings.length) {
    findings.push({ severity: 'Green', message: `${rows.length} spool request(s), none in error.` });
  }

  const tables = [];
  if (err.length || prob.length) {
    tables.push(tableOf(`${err.length + prob.length} spool requests in error/problem`, [...err, ...prob], titles));
  }
  tables.push(tableOf(`${rows.length} spool requests`, rows, titles));

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      totalSpools: rows.length,
      errorSpools: err.length,
      problemSpools: prob.length,
      waitingSpools: wait.length,
      capped: rows.length >= MAX_ROWS,
    },
    tables,
    rawTexts: [{ title: 'SP01 Screen Text', content: lines.join('\n') }],
    summaryText: `Spool requests: ${rows.length} (Errors: ${err.length}, Problems: ${prob.length})\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SP01',
  name: 'Spool Requests',
  description: 'SAP Spool and Output Controller monitoring',
  run,
};
