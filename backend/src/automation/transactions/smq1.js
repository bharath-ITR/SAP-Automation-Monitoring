const { openTcode, setField, hasFields, pressExecute } = require('../sapNavigation');
const { readResult } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { pick, num, ageHours, countBy, top, tableOf } = require('./helpers');

function createSmqModule(tcode, kind) {
  async function run({ session, shots, log }) {
    log(`Opening ${tcode} (qRFC ${kind} queues)...`);
    await openTcode(session, tcode);
    await setField(session, ['CLIENT', 'MANDT'], /^client/i, '*');
    await setField(session, ['QNAME', 'QUEUE'], /queue name/i, '*');
    await setField(session, ['DEST', 'QDEST'], /destination/i, '*');
    if (await hasFields(session, 1)) {
      await pressExecute(session, () => shots.snap(session, `${tcode} selection screen`));
    }

    let { titles, rows, lines } = await readResult(session, /queue|destination|entries|status/i, () =>
      shots.snap(session, `${tcode} ${kind} queues`, true)
    );
    rows = rows.filter((r) => pick(r, 'queue'));

    if (!rows.length) {
      return {
        healthRating: 'Green',
        findings: [{ severity: 'Green', message: `No ${kind} queue entries waiting - all queues are empty.` }],
        extractedMetrics: { queueCount: 0, totalEntries: 0 },
        tables: [],
        rawTexts: [{ title: `${tcode} Screen Text`, content: lines.join('\n') }],
        summaryText: `All ${kind} queues are empty.`,
      };
    }

    const st = (r) => pick(r, 'status', 'state').toUpperCase();
    const entries = (r) => Math.trunc(num(pick(r, 'entries', 'entry')) || 0);
    const hard = rows.filter((r) => /SYSFAIL|CPICERR|STOP|ERR|FAIL/.test(st(r)));
    const soft = rows.filter((r) => /RETRY|WAITSTOP|WAITUPDA|WAITING|NOEXEC/.test(st(r)));

    const findings = [];
    for (const r of hard.slice(0, 10)) {
      findings.push({
        severity: 'Red',
        message: `Queue ${pick(r, 'queue')} (${pick(r, 'destination', 'dest')}) is ${st(r)} with ${entries(r)} entry(ies).`,
        action: `Double-click in ${tcode} to read the error, fix cause, then unlock/activate.`,
      });
    }
    if (hard.length > 10) {
      findings.push({ severity: 'Red', message: `... and ${hard.length - 10} more queues in error.` });
    }
    if (soft.length) {
      findings.push({ severity: 'Yellow', message: `${soft.length} queue(s) waiting/retrying.` });
    }

    const old = [];
    for (const r of rows) {
      if (hard.includes(r)) continue;
      const h = ageHours(pick(r, 'date (first)', 'first date', 'date'), pick(r, 'time (first)', 'first time', 'time'));
      if (h !== null && h >= 1) old.push({ h, r });
    }
    old.sort((a, b) => b.h - a.h);
    for (const { h, r } of old.slice(0, 5)) {
      findings.push({
        severity: h >= 24 ? 'Red' : 'Yellow',
        message: `Queue ${pick(r, 'queue')} has ${entries(r)} entries, oldest ${h.toFixed(1)} h old.`,
        action: `Check ${tcode} and SMQR/SMQS registration.`,
      });
    }

    const totalEntries = rows.reduce((acc, r) => acc + entries(r), 0);
    if (totalEntries >= 10000) {
      findings.push({ severity: 'Yellow', message: `${totalEntries} entries in ${rows.length} queues - large backlog.` });
    }
    if (!findings.length) {
      findings.push({ severity: 'Green', message: `${rows.length} queue(s) with ${totalEntries} entries, none in error or old.` });
    }

    return {
      healthRating: evaluateOverall(findings),
      findings,
      extractedMetrics: { queueCount: rows.length, totalEntries, hardErrors: hard.length },
      tables: [tableOf(`${rows.length} ${kind} queues`, rows, titles)],
      rawTexts: [{ title: `${tcode} Screen Text`, content: lines.join('\n') }],
      summaryText: `Queues: ${rows.length}, Total entries: ${totalEntries} | Status: ${top(countBy(rows, (r) => st(r) || '?'), 6)}\n` +
        findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
    };
  }

  return {
    tcode,
    name: `qRFC ${kind.charAt(0).toUpperCase() + kind.slice(1)} Queues`,
    description: `qRFC ${kind} queue status and backlog monitoring`,
    run,
  };
}

module.exports = createSmqModule('SMQ1', 'outbound');
