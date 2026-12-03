const { openTcode, fillRange, pressExecute, statusMessage } = require('../sapNavigation');
const { readResult, dumpTree, MAX_ROWS } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, fmtDate, pick, countBy, top, tableOf } = require('./helpers');

const ERR_CODES = new Set(['02', '04', '05', '07', '25', '26', '29', '51', '56', '60', '61', '63', '65', '69']);
const WAIT_CODES = new Set(['30', '64', '66', '52', '01', '75']);

function codeOf(r) {
  for (const v of [pick(r, 'status'), pick(r, 'stat')]) {
    const m = String(v).match(/\b(\d{2})\b/);
    if (m) return m[1];
  }
  for (const v of Object.values(r)) {
    const s = String(v || '').trim();
    if (/^\d{2}$/.test(s)) return s;
  }
  return '';
}

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening WE02 (IDoc List)...');
  await openTcode(session, 'WE02');

  if (!(await fillRange(session, ['CREDAT-LOW'], ['CREDAT-HIGH'], /created on|creation date/i, fmtDate(f.dateFrom, dateFmt), fmtDate(f.dateTo, dateFmt)))) {
    await dumpTree(session);
  }
  await fillRange(session, ['CRETIM-LOW'], ['CRETIM-HIGH'], null, f.timeFrom || '00:00:00', f.timeTo || '23:59:59');

  await pressExecute(session, () => shots.snap(session, 'WE02 selection screen'));
  let { titles, rows, lines } = await readResult(session, /idoc|status|message|basic type|partner/i, () =>
    shots.snap(session, 'WE02 IDoc list', true)
  );
  rows = rows.filter((r) => pick(r, 'idoc', 'status', 'message'));

  if (!rows.length) {
    return {
      healthRating: 'Green',
      findings: [{ severity: 'Green', message: `No IDocs in this period. ${statusMessage(session)}`.trim() }],
      extractedMetrics: { totalIdocs: 0, errorIdocs: 0, waitingIdocs: 0 },
      tables: [],
      rawTexts: [{ title: 'WE02 Screen Text', content: lines.join('\n') }],
      summaryText: 'No IDocs found in this period.',
    };
  }

  const mtype = (r) => pick(r, 'message type', 'mes. type', 'msg');
  const stext = (r) => pick(r, 'status text', 'short text', 'description');
  const err = rows.filter((r) => ERR_CODES.has(codeOf(r)));
  const wait = rows.filter((r) => WAIT_CODES.has(codeOf(r)));

  const findings = [];
  const groups = new Map();
  for (const r of err) {
    const key = `${codeOf(r)}|${mtype(r)}`;
    if (!groups.has(key)) groups.set(key, { c: codeOf(r), m: mtype(r), rs: [] });
    groups.get(key).rs.push(r);
  }
  for (const { c, m, rs } of [...groups.values()].sort((a, b) => b.rs.length - a.rs.length).slice(0, 10)) {
    const partners = top(countBy(rs, (r) => pick(r, 'partner', 'partn')), 2);
    const statusTxt = stext(rs[0]) || 'error';
    findings.push({
      severity: 'Red',
      message: `${rs.length} IDoc(s) in status ${c} (${statusTxt}), message type ${m || '?'}, partner ${partners || '?'}.`,
      errorMessage: `IDoc status ${c}: ${statusTxt} (Msg: ${m || '?'}, Partner: ${partners || '?'})`,
      rootCause: `IDoc processing failed with SAP status ${c} (${statusTxt}) for partner ${partners || '?'}.`,
      correctiveAction: 'Open the IDoc status records in WE02 for the exact application error message, verify partner profile (WE20), fix master/config data, and reprocess via BD87.',
      action: 'Open in WE02 > status records for error text; fix and reprocess with BD87.',
    });
  }
  if (wait.length) {
    findings.push({
      severity: 'Yellow',
      message: `${wait.length} IDoc(s) waiting/not yet processed (status ${top(countBy(wait, codeOf), 4)}).`,
      action: 'Check partner profile (WE20) and RBDAPP01/RSEOUT00 jobs.',
    });
  }
  if (!findings.length) {
    findings.push({ severity: 'Green', message: `${rows.length} IDoc(s), none in error.` });
  }

  const tables = [];
  if (err.length) tables.push(tableOf(`${err.length} IDocs in error`, err, titles));
  tables.push(tableOf(`${rows.length} IDocs`, rows, titles));

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      totalIdocs: rows.length,
      errorIdocs: err.length,
      waitingIdocs: wait.length,
      capped: rows.length >= MAX_ROWS,
    },
    tables,
    rawTexts: [{ title: 'WE02 Screen Text', content: lines.join('\n') }],
    summaryText: `IDocs read: ${rows.length} (Errors: ${err.length}, Waiting: ${wait.length})\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'WE02',
  name: 'IDocs Monitoring',
  description: 'IDoc status monitoring and error detection',
  run,
};
