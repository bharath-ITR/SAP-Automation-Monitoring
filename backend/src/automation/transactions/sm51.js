const { openTcode } = require('../sapNavigation');
const { sleep } = require('../sapConnection');
const { readResult, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { pick, countBy, tableOf } = require('./helpers');

async function run({ session, shots, log }) {
  log('Opening SM51 (SAP Application Servers)...');
  await openTcode(session, 'SM51');
  await sleep(1000);

  let { titles, rows, lines } = await readResult(session, /server|host|status|type/i, () =>
    shots.snap(session, 'SM51 application servers', true)
  );
  rows = rows.filter((r) => pick(r, 'server', 'name', 'host'));

  if (!rows.length) {
    await dumpTree(session);
    return {
      healthRating: 'Yellow',
      findings: [{ severity: 'Yellow', message: 'The server list could not be read.' }],
      extractedMetrics: { serverCount: 0 },
      tables: [],
      rawTexts: [{ title: 'SM51 Screen Text', content: lines.join('\n') }],
      summaryText: 'The server list could not be read.',
    };
  }

  const name = (r) => pick(r, 'server name', 'server', 'name');
  const st = (r) => pick(r, 'status', 'state');
  const known = rows.filter((r) => st(r));
  const bad = known.filter((r) => !/activ|running|\bok\b|green|started/i.test(st(r)));

  const findings = bad.map((r) => ({
    severity: 'Red',
    message: `Server ${name(r)} (host ${pick(r, 'host')}) is '${st(r)}'.`,
    action: 'Check dispatcher/work process traces (ST11) and SM21; restart instance if down.',
  }));

  if (!known.length) {
    findings.push({ severity: 'Yellow', message: `${rows.length} server(s) listed but status column could not be read.` });
  }
  if (!findings.length) {
    findings.push({
      severity: 'Green',
      message: `All ${rows.length} application server(s) are active: ${rows.slice(0, 8).map(name).join(', ')}.`,
    });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: { serverCount: rows.length, inactiveCount: bad.length },
    tables: [tableOf(`${rows.length} application servers`, rows, titles)],
    rawTexts: [{ title: 'SM51 Screen Text', content: lines.join('\n') }],
    summaryText: findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM51',
  name: 'SAP Application Servers',
  description: 'List of SAP application servers and instance status',
  run,
};
