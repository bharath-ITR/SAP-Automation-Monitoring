const { openTcode, waitReady } = require('../sapNavigation');
const { sleep } = require('../sapConnection');
const { readLines, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');

async function run({ session, shots, log }) {
  log('Opening SICK (SAP Installation Check)...');
  await openTcode(session, 'SICK');
  await waitReady(session, 60);
  await sleep(1500);

  let lines = await readLines(session);
  if (!lines.length) {
    await sleep(1500);
    lines = await readLines(session);
  }
  await shots.snap(session, 'SICK result', true);
  const text = lines.join('\n');

  if (!lines.length) {
    await dumpTree(session);
    return {
      healthRating: 'Yellow',
      findings: [{ severity: 'Yellow', message: 'The SICK result could not be read.' }],
      extractedMetrics: { linesRead: 0 },
      tables: [],
      rawTexts: [{ title: 'SICK Screen Text', content: '' }],
      summaryText: 'SICK result could not be read.',
    };
  }

  if (/no errors reported/i.test(text)) {
    return {
      healthRating: 'Green',
      findings: [{ severity: 'Green', message: 'SAP System Check: no errors reported.' }],
      extractedMetrics: { linesRead: lines.length, errors: 0, warnings: 0 },
      tables: [],
      rawTexts: [{ title: 'SICK Screen Text', content: text }],
      summaryText: 'SAP System Check: no errors reported.',
    };
  }

  const headingRe = /^\s*(errors?|warnings?|messages?|sap system check)\s*:?\s*$/i;
  lines = lines.filter((l) => !headingRe.test(l));
  const errs = lines
    .filter((l) => /\berror|inconsisten|not (compatible|supported)|mismatch/i.test(l) && !/no errors/i.test(l))
    .map((l) => l.trim());
  const warns = lines.filter((l) => /warning/i.test(l) && !errs.includes(l.trim())).map((l) => l.trim());

  const findings = [
    ...errs.slice(0, 8).map((e) => ({ severity: 'Red', message: e.slice(0, 200) })),
    ...warns.slice(0, 5).map((w) => ({ severity: 'Yellow', message: w.slice(0, 200) })),
  ];
  if (!findings.length) {
    findings.push({ severity: 'Yellow', message: "SICK did not say 'no errors reported' - review SICK output." });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: { linesRead: lines.length, errors: errs.length, warnings: warns.length },
    tables: [],
    rawTexts: [{ title: 'SICK Screen Text', content: text }],
    summaryText: findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SICK',
  name: 'Installation Check',
  description: 'SAP installation consistency check (kernel, DB, OS)',
  run,
};
