const { openTcode, findButton, waitReady, roots, walk, fillDates } = require('../sapNavigation');
const { readLines, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, fmtDate, top } = require('./helpers');

const KB = [
  [/work ?process.*(terminated|died|killed|restart)|sigsegv|core dump|signal \d+|dp_.*error/i, 'Work process crash', 'Red', 'A work process died or was restarted.', 'Check dev_w* trace (ST11) and SM50.'],
  [/run-?time error|runtime error|short dump|abap\/4 processor/i, 'ABAP short dump', 'Red', 'A program terminated with a runtime error.', 'Open ST22 for the same time and analyse the dump.'],
  [/database|db error|ora-\d+|sql error|sqlcode|connection to database|dbsl/i, 'Database problem', 'Red', 'A database or DB-connection error was logged.', 'Check DB02 / DBACOCKPIT and DB alert log.'],
  [/no more memory|roll area|out of memory|heap|storage|pxa|memory/i, 'Memory', 'Red', 'SAP ran short of memory.', 'Check ST02, ST06 and em/heap parameters.'],
  [/update.*(terminated|error|deactivated)|update task/i, 'Update failure', 'Red', 'An update was terminated or update task has trouble.', 'Check SM13 and matching ST22 dump.'],
  [/file system|no space|device full|disk full|errno|cannot (open|write)/i, 'File system / disk', 'Red', 'A file or disk problem occurred.', 'Check free space (ST06) and file permissions.'],
  [/logon (failed|error|attempt)|password check|invalid password|incorrect password|user .*locked|locked by|authentication/i, 'Logon / security', 'Yellow', 'Failed logons or locked users.', 'Check SU01/SUIM and SM20.'],
  [/authori[sz]ation|no authority|auth check/i, 'Authorization', 'Yellow', 'An authorization check failed.', 'Run SU53 / ST01 for the user.'],
  [/rfc|trfc|qrfc|cpic|communication (error|failure)|gateway|partner|destination/i, 'RFC / communication', 'Yellow', 'An RFC or gateway communication problem.', 'Test destination in SM59; check SM58 / SMQ1.'],
  [/enqueue|lock table|enq/i, 'Locks / enqueue', 'Yellow', 'A lock or enqueue problem.', 'Check SM12 and enqueue server.'],
  [/spool|print|output device|tsp/i, 'Spool / print', 'Yellow', 'A spool or print problem.', 'Check SP01 and output device in SPAD.'],
  [/job .*(cancel|abort|terminat)|background|btc/i, 'Background job', 'Yellow', 'A background job problem.', 'Check SM37 for cancelled job and its log.'],
  [/license|licence/i, 'License', 'Yellow', 'A license message.', 'Check SLICENSE.'],
  [/ssl|certificate|strust|tls/i, 'SSL / certificate', 'Yellow', 'A certificate or SSL problem.', 'Check STRUST and certificate expiry dates.'],
  [/dispatcher|message server|msg ?server|logon group|ms_/i, 'Dispatcher / message server', 'Yellow', 'Dispatcher or message-server trouble.', 'Check SMMS and dispatcher trace.'],
  [/buffer|swap|nametab|table buffer/i, 'Buffers', 'Yellow', 'A buffer message.', 'Check ST02 for swaps and free space.'],
];

const TIME_RE = /^\d{1,2}:\d{2}:\d{2}$/;
const DATE_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
const HEADER_KEYS = { time: 'time', ty: 'ty', typ: 'ty', nr: 'nr', clt: 'clt', client: 'clt', user: 'user', tcode: 'tcode', mno: 'mno', text: 'text', date: 'date' };

function parseLog(lines) {
  let keys = null;
  for (const l of lines) {
    const parts = l.trim().split(/\s{3,}/).filter(Boolean);
    const low = parts.map((p) => p.toLowerCase());
    if (low.includes('time') && low.includes('text')) {
      keys = low.map((p) => HEADER_KEYS[p] || null);
      break;
    }
  }

  const out = [];
  for (const l of lines) {
    let parts = l.trim().split(/\s{3,}/).filter(Boolean);
    if (!parts.length) continue;
    let date = '';
    if (DATE_RE.test(parts[0])) {
      date = parts[0];
      parts = parts.slice(1);
    }
    if (!parts.length || !TIME_RE.test(parts[0]) || parts.length < 3) continue;
    const e = { date, time: parts[0] };
    if (keys && keys.length === parts.length + (date ? 1 : 0) && !date) {
      keys.forEach((k, i) => {
        if (k) e[k] = parts[i];
      });
    } else {
      const rest = parts.slice(1);
      e.text = rest[rest.length - 1];
      let mid = rest.slice(0, -1);
      if (mid.length && /^[A-Z0-9]{2,4}$/.test(mid[mid.length - 1])) {
        e.mno = mid[mid.length - 1];
        mid = mid.slice(0, -1);
      }
      const labels = ['ty', 'nr', 'clt', 'user', 'tcode'];
      labels.forEach((k, i) => {
        if (mid[i]) e[k] = mid[i];
      });
    }
    if ((e.text || '').length >= 3) out.push(e);
  }
  return out;
}

function classify(text) {
  for (const [pat, area, sev, meaning, action] of KB) {
    if (pat.test(text)) return { area, sev, meaning, action };
  }
  return { area: 'Other', sev: 'Green', meaning: '', action: '' };
}

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening SM21 (System Log)...');
  await openTcode(session, 'SM21');

  // Try to open Reread selection if needed
  const b = await findButton(session, /re-?read|read system log|selection|select/i);
  if (b) {
    b.press();
    await waitReady(session);
  }
  await fillDates(session, f, null, null, null, null, (d) => fmtDate(d, dateFmt));
  await shots.snap(session, 'SM21 selection screen');

  const execBtn = await findButton(session, /re-?read|read system log|^execute|continue|^ok$/i);
  if (execBtn) {
    execBtn.press();
  } else {
    try {
      session.findById('wnd[0]').sendVKey(8);
    } catch {
      // ignore
    }
  }
  await waitReady(session);

  const lines = await readLines(session);
  await shots.snap(session, 'system log result', true);
  if (lines.length < 5) await dumpTree(session);

  const entries = parseLog(lines);
  const groups = new Map();
  for (const e of entries) {
    const { area, sev, meaning, action } = classify(e.text || '');
    const norm = String(e.text || '').replace(/\d+/g, '#').trim().slice(0, 90);
    const key = `${area}|${norm}|${e.mno || ''}`;
    if (!groups.has(key)) {
      groups.set(key, { area, sev, meaning, action, text: e.text, mno: e.mno || '', n: 0, users: {}, tcodes: {} });
    }
    const g = groups.get(key);
    g.n++;
    if (e.user) g.users[e.user] = (g.users[e.user] || 0) + 1;
    if (e.tcode) g.tcodes[e.tcode] = (g.tcodes[e.tcode] || 0) + 1;
  }

  const findings = [];
  for (const g of groups.values()) {
    if (g.sev !== 'Green') {
      const sapErrMsg = g.mno ? `[MNo ${g.mno}] ${g.text}` : g.text;
      findings.push({
        severity: g.sev,
        message: `${g.area} (${g.n}x): ${g.text.slice(0, 140)}`,
        errorMessage: sapErrMsg,
        rootCause: g.meaning || `${g.area} error logged in SAP System Log (SM21).`,
        correctiveAction: g.action || 'Inspect full SM21 entry details and correlate with ST22/SM50.',
        action: g.action,
      });
    }
  }
  if (!findings.length) {
    findings.push({
      severity: 'Green',
      message: entries.length ? `${entries.length} log entries read; no known problem patterns.` : 'No system log entries found for this window.',
    });
  }

  const overall = evaluateOverall(findings);
  const cols = ['date', 'time', 'ty', 'nr', 'clt', 'user', 'tcode', 'mno', 'text'];
  const tables = entries.length
    ? [
        {
          title: `${entries.length} system log entries`,
          headers: ['Date', 'Time', 'Ty', 'Nr', 'Clt', 'User', 'TCode', 'MNo', 'Text'],
          rows: entries.map((e) => cols.map((c) => e[c] || '')),
          rowCount: entries.length,
        },
      ]
    : [];

  return {
    healthRating: overall,
    findings,
    extractedMetrics: { entriesCount: entries.length, problemGroups: findings.length },
    tables,
    rawTexts: [{ title: 'SM21 Screen Text', content: lines.join('\n') }],
    summaryText: `Entries read: ${entries.length}\n` + findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM21',
  name: 'System Log',
  description: 'SAP System Log entries and severity classification',
  run,
};
