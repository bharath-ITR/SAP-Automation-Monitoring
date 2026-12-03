const { openTcode, setField, findButton, waitReady } = require('../sapNavigation');
const { readResult } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, pick, like, countBy, top, secondsOfTime, toDate, tableOf } = require('./helpers');

async function run({ session, phrase, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SM12 (Lock Entries)...');
  await openTcode(session, 'SM12');

  await setField(session, ['GUNAME', 'UNAME', 'USER'], /user/i, f.user || '*');
  await setField(session, ['GNAME', 'TABNAME', 'TABLE'], /table/i, f.table || '');
  await setField(session, ['GCLIENT', 'MANDT', 'CLIENT'], /client/i, f.client || '*');
  await shots.snap(session, 'SM12 selection screen');

  const b = await findButton(session, /^\s*list\b|^\s*execute/i);
  if (b) {
    b.press();
    await waitReady(session);
  } else {
    session.findById('wnd[0]').sendVKey(8);
    await waitReady(session);
  }

  let { titles, rows, lines } = await readResult(session, /user|table|lock|time/i, () =>
    shots.snap(session, 'SM12 lock entries', true)
  );
  rows = rows.filter(
    (r) => (!f.user || like(pick(r, 'user'), f.user)) && (!f.table || like(pick(r, 'table'), f.table))
  );

  if (!rows.length) {
    return {
      healthRating: 'Green',
      findings: [{ severity: 'Green', message: 'No lock entries found.' }],
      extractedMetrics: { totalLocks: 0 },
      tables: [],
      rawTexts: [{ title: 'SM12 Screen Text', content: lines.join('\n') }],
      summaryText: 'No lock entries found.',
    };
  }

  const now = new Date();
  const old = [];
  for (const r of rows) {
    const s = secondsOfTime(pick(r, 'time'));
    const d = toDate(pick(r, 'date')) || now;
    if (s !== null) {
      const when = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60);
      if (when > now) when.setDate(when.getDate() - 1);
      const h = (now - when) / 3600000;
      if (h >= 1) old.push({ hours: h, row: r });
    }
  }
  old.sort((a, b) => b.hours - a.hours);

  const findings = [];
  for (const item of old.slice(0, 5)) {
    const sev = item.hours >= 4 ? 'Red' : 'Yellow';
    findings.push({
      severity: sev,
      message: `Lock held for ${item.hours.toFixed(1)} h by ${pick(item.row, 'user')} on ${pick(item.row, 'table')}.`,
      action: 'If the user is gone, delete it in SM12 after checking SM04/SM66.',
    });
  }

  const users = countBy(rows, (r) => pick(r, 'user'));
  const maxUserCount = Math.max(0, ...Object.values(users));
  if (maxUserCount >= 100) {
    findings.push({ severity: 'Yellow', message: `A user holds ${maxUserCount} locks - check for a runaway job.` });
  }
  if (!findings.length) {
    findings.push({ severity: 'Green', message: `${rows.length} lock entries; no old or excessive locks.` });
  }

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: { totalLocks: rows.length, oldLocks: old.length, topUsers: top(users) },
    tables: [tableOf(`${rows.length} lock entries`, rows, titles)],
    rawTexts: [{ title: 'SM12 Screen Text', content: lines.join('\n') }],
    summaryText: `Locks read: ${rows.length}\n` + findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM12',
  name: 'Lock Entries',
  description: 'SAP Enqueue Lock Entries monitoring',
  run,
};
