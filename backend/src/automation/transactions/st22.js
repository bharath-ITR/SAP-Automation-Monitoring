const { openTcode, findButton, waitReady, walk, windowTitle } = require('../sapNavigation');
const { readGrids, readLines, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');
const { parseCommon, fmtDate, pick, countBy, top } = require('./helpers');

const DB_DUMPS = new Set([
  'DBSQL_SQL_ERROR',
  'DBSQL_DUPLICATE_KEY_ERROR',
  'DBIF_RSQL_SQL_ERROR',
  'DBSQL_CONNECTION_NO_CONNECT',
  'DBSQL_INVALID_CURSOR',
]);

const MEMORY_DUMPS = new Set([
  'TSV_TNEW_PAGE_ALLOC_FAILED',
  'SYSTEM_NO_ROLL',
  'SYSTEM_NO_TASK_STORAGE',
  'MEMORY_NO_MORE_PAGING',
  'LOAD_NO_ROLL',
  'STORAGE_PARAMETERS_WRONG_SET',
]);

const KNOWLEDGE = {
  SYNTAX_ERROR: ['A program or include has a syntax error, so it could not be generated or run.', 'Run syntax check (SE38/SE80), check transports (STMS), regenerate (SGEN).'],
  TIME_OUT: ['Program ran longer than allowed dialog time (rdisp/max_wprun_time).', 'Run as background job or optimize SELECT/loop with SAT/ST05.'],
  DBSQL_SQL_ERROR: ['Database SQL error occurred during query execution.', 'Check ST22 SQL error text, DBACOCKPIT/DB02, and database alert logs.'],
  DBSQL_DUPLICATE_KEY_ERROR: ['Database insert/update failed due to duplicate primary or unique key.', 'Check calling program logic for duplicate key handling (MODIFY/INSERT).'],
  DBIF_RSQL_SQL_ERROR: ['The database rejected an SQL statement.', 'Check ST22 SQL error text and DB02/DBACOCKPIT.'],
  DBSQL_CONNECTION_NO_CONNECT: ['SAP could not establish or maintain a connection to the database.', 'Check database availability, R3trans -d, network, and DBACOCKPIT.'],
  DBSQL_INVALID_CURSOR: ['Invalid database cursor (often caused by COMMIT WORK inside SELECT...ENDSELECT).', 'Review program cursor handling and avoid COMMIT inside open SELECT loops.'],
  DBIF_RSQL_INVALID_RSQL: ['Invalid or too-large SQL statement (huge IN list or FOR ALL ENTRIES).', 'Split selection into smaller packages.'],
  SAPSQL_ARRAY_INSERT_DUPREC: ['An insert tried to add a row whose key already exists.', 'Use MODIFY or remove duplicates before INSERT.'],
  TSV_TNEW_PAGE_ALLOC_FAILED: ['Program ran out of memory (internal table too big).', 'Process data in smaller packages; check ST02/ST03 and ztta/roll_extension / abap/heap_area_*.'],
  SYSTEM_NO_ROLL: ['Work process ran out of roll/extended memory.', 'Reduce data volume; check ST02/SM50 and em/initial_size_MB.'],
  SYSTEM_NO_TASK_STORAGE: ['No more task/session storage available in the work process.', 'Check memory parameters (ztta/roll_area, em/initial_size_MB) and concurrent sessions in SM04/SM50.'],
  MEMORY_NO_MORE_PAGING: ['SAP paging area exhausted.', 'Check ST02 paging usage and rdisp/PG_MAXFS / rdisp/PG_SHM parameters.'],
  LOAD_NO_ROLL: ['Insufficient roll memory to load program/screen.', 'Check ST02 buffers and roll area parameters; reduce concurrent load.'],
  STORAGE_PARAMETERS_WRONG_SET: ['SAP memory/storage profile parameters are misconfigured or inconsistent.', 'Check RZ10/RZ11 memory parameters (em/*, abap/heap_area_*, ztta/*) and sappfpar check.'],
  COMPUTE_INT_ZERODIVIDE: ['Division by zero in the program.', 'Add check for zero before dividing.'],
  CONVT_NO_NUMBER: ['A non-numeric text value was converted into a number.', 'Check input data and conversion logic.'],
  CONVT_OVERFLOW: ['A number was too big for the target field.', 'Use a larger data type.'],
  OBJECTS_OBJREF_NOT_ASSIGNED: ['Program used an object reference that was never created.', 'Check IS BOUND before using object.'],
  GETWA_NOT_ASSIGNED: ['A field symbol was used before pointing to any data.', 'Check IS ASSIGNED before using field symbol.'],
  MESSAGE_TYPE_X: ['Program raised an X-type message (deliberate abort).', 'Read message text in dump details.'],
  UNCAUGHT_EXCEPTION: ['Class-based exception raised and never caught with TRY/CATCH.', 'Catch the exception or fix the cause.'],
  RAISE_EXCEPTION: ['Function module or method raised an unhandled exception.', 'Handle the exception in caller.'],
  CALL_FUNCTION_NOT_FOUND: ['Program called a function module that does not exist.', 'Check missing transport or RFC destination.'],
  LOAD_PROGRAM_NOT_FOUND: ['A program or include could not be loaded.', 'Check missing transport or run SGEN.'],
  DYNPRO_SEND_IN_BACKGROUND: ['A dialog screen was called in a background job.', 'Avoid dialog screens/popups in background jobs.'],
  STRING_OFFSET_TOO_LARGE: ['Program read text beyond end of string.', 'Check string length before offset.'],
  ITAB_DUPLICATE_KEY: ['Duplicate key in sorted/hashed internal table.', 'Remove duplicates or use non-unique key.'],
};

function getDumpCategory(errName) {
  if (DB_DUMPS.has(errName)) return 'Database';
  if (MEMORY_DUMPS.has(errName)) return 'Memory';
  return null;
}

function findErrorName(row) {
  const val = pick(row, 'runtime error').toUpperCase();
  if (val) return val;
  for (const v of Object.values(row)) {
    const u = String(v || '').toUpperCase();
    if (KNOWLEDGE[u]) return u;
    if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(u)) return u;
  }
  return 'UNKNOWN';
}

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  log('Opening ST22 (ABAP Runtime Errors)...');
  await openTcode(session, 'ST22');
  await waitReady(session);

  // Clear pre-filled boxes
  try {
    const usr = session.findById('wnd[0]/usr');
    for (const o of await walk(usr)) {
      if (['GuiTextField', 'GuiCTextField'].includes(o.Type) && o.Changeable) {
        o.text = '';
      }
    }
  } catch {
    // ignore
  }

  // Click Today or Start
  const todayBtn = await findButton(session, 'today');
  await shots.snap(session, 'ST22 selection screen');
  if (todayBtn && !f.user) {
    todayBtn.press();
  } else {
    const startBtn = await findButton(session, 'start');
    if (startBtn) startBtn.press();
    else session.findById('wnd[0]').sendVKey(8);
  }
  await waitReady(session);

  const grids = await readGrids(session);
  const lines = await readLines(session);
  await shots.snap(session, 'ST22 dump list', true);

  const rows = grids.length ? grids[0].rows : [];
  const titles = grids.length ? grids[0].titles : [];

  if (!rows.length) {
    return {
      healthRating: 'Green',
      findings: [{ severity: 'Green', message: 'No ABAP runtime errors (short dumps) found.' }],
      extractedMetrics: { totalDumps: 0, byError: {} },
      tables: [],
      rawTexts: [{ title: 'ST22 Screen Text', content: lines.join('\n') }],
      summaryText: 'No runtime errors were found, so everything is working correctly.',
    };
  }

  const byError = countBy(rows, findErrorName);
  const findings = [];
  const criticalRows = [];

  for (const r of rows) {
    const errName = findErrorName(r);
    const cat = getDumpCategory(errName);
    if (cat) {
      criticalRows.push({
        Category: `${cat} (RED)`,
        'Runtime Error': errName,
        Date: pick(r, 'date'),
        Time: pick(r, 'time'),
        User: pick(r, 'user'),
        Program: pick(r, 'program', 'terminated program', 'abap program'),
        Client: pick(r, 'client', 'clt'),
      });
    }
  }

  for (const [errName, count] of Object.entries(byError).sort((a, b) => b[1] - a[1])) {
    const kb = KNOWLEDGE[errName];
    const cat = getDumpCategory(errName);
    // Database and Memory dumps are ALWAYS critical (Red)
    const sev = cat || count >= 10 ? 'Red' : 'Yellow';
    const matching = rows.filter((r) => findErrorName(r) === errName);
    const users = top(countBy(matching, (r) => pick(r, 'user')));
    const progs = top(countBy(matching, (r) => pick(r, 'program', 'terminated program', 'abap program')));
    const detailSuffix = [users ? `users: ${users}` : '', progs ? `programs: ${progs}` : ''].filter(Boolean).join('; ');
    const catTag = cat ? `[CRITICAL ${cat.toUpperCase()} DUMP] ` : '';
    const sampleErrText = matching
      .map((r) => pick(r, 'exception', 'short text', 'text', 'what happened'))
      .find(Boolean);
    const sapErrMsg = [
      errName,
      sampleErrText || '',
      progs ? `Program(s): ${progs}` : '',
      users ? `User(s): ${users}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    const rootCause = kb ? kb[0] : `ABAP runtime error ${errName} occurred ${count} time(s).`;
    const correctiveAction = kb ? kb[1] : 'Open dump details in ST22 (What happened / Error analysis) and debug/correct the calling program.';

    findings.push({
      severity: sev,
      message: `${catTag}${errName}: ${count} dump(s)` + (kb ? ` — ${kb[0]}` : '') + (detailSuffix ? ` (${detailSuffix})` : ''),
      errorMessage: sapErrMsg,
      rootCause,
      correctiveAction,
      action: correctiveAction,
    });
  }

  // Sort Red findings before Yellow
  findings.sort((a, b) => (a.severity === 'Red' ? 0 : 1) - (b.severity === 'Red' ? 0 : 1));

  const dbDumpCount = criticalRows.filter((r) => r.Category.startsWith('Database')).length;
  const memDumpCount = criticalRows.filter((r) => r.Category.startsWith('Memory')).length;

  const heads = titles.length ? titles : Object.keys(rows[0]);
  const tables = [];
  if (criticalRows.length) {
    const critHeads = ['Category', 'Runtime Error', 'Date', 'Time', 'User', 'Program', 'Client'];
    tables.push({
      title: `CRITICAL Database & Memory Dumps (${criticalRows.length})`,
      headers: critHeads,
      rows: criticalRows.map((r) => critHeads.map((h) => r[h] || '')),
      rowCount: criticalRows.length,
    });
  }
  tables.push({
    title: `${rows.length} ABAP runtime errors`,
    headers: heads,
    rows: rows.map((r) => heads.map((h) => r[h] || '')),
    rowCount: rows.length,
  });

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      totalDumps: rows.length,
      criticalDatabaseDumps: dbDumpCount,
      criticalMemoryDumps: memDumpCount,
      byError,
      topUsers: top(countBy(rows, (r) => pick(r, 'user'))),
      topPrograms: top(countBy(rows, (r) => pick(r, 'program'))),
    },
    tables,
    rawTexts: [{ title: 'ST22 Screen Text', content: lines.join('\n') }],
    summaryText:
      `Total dumps: ${rows.length} (Critical DB: ${dbDumpCount}, Critical Memory: ${memDumpCount})\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'ST22',
  name: 'ABAP Runtime Errors (Short Dumps)',
  description: 'ABAP short dumps analysis and knowledge-base mapping',
  run,
};
