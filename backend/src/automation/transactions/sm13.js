const { openTcode, setField, setCheck, fillDates, pressExecute } = require('../sapNavigation');
const { readResult, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { detectDataCancellations } = require('../cancellationDetector');
const { parseCommon, fmtDate, inRange, like, pick, countBy, top, tableOf } = require('./helpers');

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SM13 (Update Requests)...');
  await openTcode(session, 'SM13');

  const missing = [];
  if (!(await setField(session, ['USER', 'UNAME'], /^user/i, f.user || '*'))) missing.push('user');
  await setField(session, ['MANDT', 'CLIENT'], /^client/i, f.client || '*');
  if (!(await fillDates(session, f, 'FROM_DATE', 'FROM_TIME', 'TO_DATE', 'TO_TIME', (d) => fmtDate(d, dateFmt)))) {
    missing.push('dates');
  }
  await setCheck(session, null, /^all\b/i, true);
  if (missing.length) await dumpTree(session);

  await pressExecute(session, () => shots.snap(session, 'SM13 selection screen'));
  let { titles, rows, lines } = await readResult(session, /status|user|time|tcode|module/i, () =>
    shots.snap(session, 'SM13 update requests', true)
  );

  rows = rows.filter(
    (r) => inRange(pick(r, 'date', 'created'), f) && (!f.user || like(pick(r, 'user'), f.user))
  );

  const screenText = lines.join(' ').toLowerCase();
  const findings = [];
  if (/update (is )?(deactivated|inactive)|updating (is )?(switched off|deactivated)/.test(screenText)) {
    findings.push({
      severity: 'Red',
      message: 'The update is DEACTIVATED. Nothing will be updated.',
      errorMessage: 'SAP Update Task is deactivated (SM13).',
      rootCause: 'Update dispatching stopped automatically due to a database/tablespace error or fatal V1 failure, or was manually deactivated.',
      correctiveAction: 'Activate updating in SM13 (Administration > Activate update) after resolving the root DB/ST22 error.',
      action: 'Activate it in SM13 (Administration > Activate update) after checking why it stopped.',
    });
  }

  if (!rows.length) {
    if (!findings.length) findings.push({ severity: 'Green', message: 'No update requests in this selection.' });
    return {
      healthRating: evaluateOverall(findings),
      findings,
      extractedMetrics: { totalUpdates: 0, failedUpdates: 0, waitingUpdates: 0 },
      tables: [],
      rawTexts: [{ title: 'SM13 Screen Text', content: lines.join('\n') }],
      summaryText: findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
    };
  }

  const st = (r) => pick(r, 'status', 'state').toLowerCase();
  const err = rows.filter((r) => /err|cancel|termin|fail|v1 error|v2 error/.test(st(r)));
  const wait = rows.filter((r) => /init|auto|to be updated|waiting/.test(st(r)));

  const groups = new Map();
  for (const r of err) {
    const key = pick(r, 'function', 'module', 'program') || pick(r, 'tcode', 'transaction') || 'unknown module';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const [modName, rs] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const users = countBy(rs, (r) => pick(r, 'user'));
    const sampleErr = rs.map((r) => pick(r, 'error', 'text', 'message', 'status')).find(Boolean) || 'V1/V2 update error';
    findings.push({
      severity: 'Red',
      message: `${rs.length} failed update(s) in ${modName} (user ${top(users)}).`,
      errorMessage: `Update module ${modName} failed (${rs.length}x): ${sampleErr}`,
      rootCause: 'Asynchronous update function module aborted (commonly due to duplicate record, lock conflict, or ABAP short dump).',
      correctiveAction: 'Double-click the failed request in SM13 to inspect the error text, check ST22 for matching dump, and reprocess if safe.',
      action: 'Double-click the request in SM13 to see the error; check ST22 for matching dump.',
    });
  }

  if (wait.length) {
    findings.push({
      severity: 'Yellow',
      message: `${wait.length} update request(s) are still waiting (init/auto).`,
      action: 'Check update work processes (SM50).',
    });
  }
  if (!findings.length) {
    findings.push({ severity: 'Green', message: 'All update requests were processed successfully.' });
  }

  const cancelledItems = detectDataCancellations('SM13', rows);

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      totalUpdates: rows.length,
      failedUpdates: err.length,
      waitingUpdates: wait.length,
    },
    cancelledItems,
    tables: [tableOf(`${rows.length} update requests`, rows, titles)],
    rawTexts: [{ title: 'SM13 Screen Text', content: lines.join('\n') }],
    summaryText: `Update requests: ${rows.length} (Failed: ${err.length}, Waiting: ${wait.length})\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM13',
  name: 'Update Requests',
  description: 'SAP Update Records and failed/terminated updates',
  run,
};
