const { openTcode, setField, setCheck, fillDates, pressExecute, findButton, waitReady, walk, statusMessage, clearPopups } = require('../sapNavigation');
const { readResult, readLines, readGrids, dumpTree } = require('../screenReader');
const { ga, sleep, comToArray } = require('../sapConnection');
const { evaluateOverall } = require('../healthEvaluator');
const { detectDataCancellations } = require('../cancellationDetector');
const { parseCommon, fmtDate, inRange, like, pick, countBy, top, tableOf } = require('./helpers');

const MAX_JOB_LOGS = Math.max(1, Number(process.env.SAP_SM37_MAX_JOB_LOGS || 5));

/**
 * Smaller element cap for SM37 to prevent SAP GUI freeze.
 * SM37 Job Overview is a classic ABAP list with hundreds of GuiLabel/GuiCheckBox
 * elements per page; walking all of them causes "Not Responding".
 */
const SM37_MAX_ELEMENTS = Math.max(100, Number(process.env.SAP_SM37_MAX_ELEMENTS || 400));

const STATUS_BOXES = {
  scheduled: [['PRELIM'], /^scheduled/i],
  released: [['SCHEDUL'], /^released/i],
  ready: [['READY'], /^ready/i],
  active: [['RUNNING'], /^active|^running/i],
  finished: [['FINISHED'], /^finished/i],
  canceled: [['ABORTED'], /cancel|abort/i],
};

/**
 * Read SM37 result with a lower element cap to avoid GUI freeze.
 * Falls back to grid-based reading if available, then ABAP list parsing.
 */
async function readSM37Result(session, headerHint, onSnap) {
  let lines = [];
  let grids = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // Use lower walk limits for SM37 grids
      grids = await readSM37Grids(session);
      if (grids.length && grids[0].rows.length) {
        // Grid found — use it directly (no need to walk labels)
        lines = grids[0].titles.join('   ');
        for (const r of grids[0].rows) {
          lines += '\n' + Object.values(r).join('   ');
        }
        lines = lines.split('\n');
        break;
      }
      // No grid — read the ABAP list screen with limited walk
      lines = await readSM37Lines(session);
      break;
    } catch {
      await sleep(1500);
    }
  }
  if (onSnap) await onSnap();

  if (grids.length) {
    const best = grids.reduce((a, b) => (b.rows.length > a.rows.length ? b : a), grids[0]);
    if (best.rows.length) return { titles: best.titles, rows: best.rows, lines: Array.isArray(lines) ? lines : [] };
  }

  // Parse from text lines (ABAP list)
  const linesArr = Array.isArray(lines) ? lines : [];
  const { titles, rows } = parseTableFromLines(linesArr, headerHint);
  return { titles, rows, lines: linesArr };
}

/**
 * Read grids from SM37 with restricted walk depth
 */
async function readSM37Grids(session) {
  const out = [];
  const { roots } = require('../sapNavigation');
  const winRoots = roots(session).reverse();
  for (const root of winRoots) {
    // Limited walk: maxDepth 4, only looking for GuiShell
    const els = await walk(root, 4, 0, { count: 0, maxElements: SM37_MAX_ELEMENTS });
    for (const el of els) {
      const typ = await ga(el, 'Type', '');
      const sub = await ga(el, 'SubType', '');
      if (typ !== 'GuiShell' || !['GridView', 'ALVTree', 'GridView2'].includes(sub)) continue;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const cols = comToArray(el.ColumnOrder);
          const titles = cols.map((c) => {
            try {
              const tArr = comToArray(el.GetColumnTitles(c));
              if (tArr.length) return String(tArr[0] || c).trim();
            } catch {
              // ignore
            }
            return String(c).trim();
          });
          const MAX_ROWS = 300;
          const n = Math.min(Number(el.RowCount || 0), MAX_ROWS);
          const vis = Math.max(1, Number(ga(el, 'VisibleRowCount', 20)) || 20);
          const rows = [];
          for (let r = 0; r < n; r++) {
            try {
              if (r % vis === 0) el.firstVisibleRow = r;
            } catch {
              // ignore
            }
            const rowObj = {};
            for (let i = 0; i < cols.length; i++) {
              rowObj[titles[i]] = String(el.GetCellValue(r, cols[i]) || '').trim();
            }
            rows.push(rowObj);
          }
          // Icon columns: read tooltip if cell value is empty
          for (let i = 0; i < cols.length; i++) {
            const t = titles[i];
            const c = cols[i];
            if (rows.length && rows.slice(0, 5).every((r) => !r[t])) {
              for (let r = 0; r < rows.length; r++) {
                try {
                  rows[r][t] = String(el.GetCellTooltip(r, c) || '').trim();
                } catch {
                  break;
                }
              }
            }
          }
          out.push({ titles, rows });
          break;
        } catch {
          await sleep(1000);
        }
      }
    }
  }
  return out;
}

/**
 * Read text lines from SM37 ABAP list screen with limited walk to prevent freeze.
 * Only reads text-bearing elements (labels, text fields) with a small cap.
 */
async function readSM37Lines(session) {
  const items = [];
  const textTypes = new Set(['GuiLabel', 'GuiTextField', 'GuiCTextField', 'GuiStatusbar']);
  const { roots } = require('../sapNavigation');

  for (const root of roots(session)) {
    // Use very limited walk for ABAP list (SM37 Job Overview)
    const els = await walk(root, 5, 0, { count: 0, maxElements: SM37_MAX_ELEMENTS });
    for (const el of els) {
      const typ = await ga(el, 'Type', '');
      try {
        if (textTypes.has(typ)) {
          const t = String(el.Text || '').trim();
          if (t) items.push([el.Top, el.Left, t]);
        }
      } catch {
        // ignore element
      }
    }
  }

  items.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const rows = [];
  let cur = [];
  let curTop = null;
  for (const [top, left, text] of items) {
    if (curTop === null || Math.abs(top - curTop) > 6) {
      if (cur.length) rows.push(cur);
      cur = [];
      curTop = top;
    }
    cur.push([left, text]);
  }
  if (cur.length) rows.push(cur);

  return rows.map((r) => r.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('   '));
}

/**
 * Parse a structured table from text lines
 */
function parseTableFromLines(lines, headerHint) {
  const re = headerHint instanceof RegExp ? headerHint : new RegExp(headerHint, 'i');
  let heads = null;
  const rows = [];
  for (const l of lines) {
    const parts = l.trim().split(/\s{3,}/).filter(Boolean);
    if (!heads) {
      if (parts.length >= 3 && re.test(l)) heads = parts;
      continue;
    }
    if (parts.length === heads.length) {
      const obj = {};
      heads.forEach((h, i) => (obj[h] = parts[i]));
      rows.push(obj);
    } else if (parts.length >= 3 && !re.test(l)) {
      const obj = {};
      heads.forEach((h, i) => (obj[h] = i < parts.length ? parts[i] : ''));
      rows.push(obj);
    }
  }
  return { titles: heads || [], rows };
}

/**
 * Fetch job log for a specific canceled job by selecting it in the grid
 * and pressing the "Job log" toolbar button.
 * Uses grid API when available (no walk needed), falls back to limited walk.
 */
async function fetchJobLogForName(session, targetJobName, shots, log) {
  try {
    const wnd0 = session.findById('wnd[0]');
    let selected = false;

    // 1. Try GridView directly by walking with tight limits
    const els = await walk(wnd0, 4, 0, { count: 0, maxElements: SM37_MAX_ELEMENTS });
    for (const el of els) {
      const typ = await ga(el, 'Type', '');
      const sub = await ga(el, 'SubType', '');
      if (typ === 'GuiShell' && ['GridView', 'GridView2'].includes(sub)) {
        const rowCount = Math.min(Number(el.RowCount || 0), 300);
        for (let r = 0; r < rowCount; r++) {
          try {
            const val = String(el.GetCellValue(r, 'JOBNAME') || '').trim();
            if (val.toUpperCase() === targetJobName.toUpperCase()) {
              el.CurrentCellRow = r;
              el.SelectedRows = String(r);
              selected = true;
              break;
            }
          } catch {
            // try next
          }
        }
        if (selected) break;
      }
    }

    // 2. For classic ABAP list: DON'T walk looking for checkboxes — it freezes the GUI.
    //    Instead, skip job log fetching on ABAP list screens.
    if (!selected) {
      log(`SM37 is showing ABAP list (not GridView) — skipping job log fetch for ${targetJobName} to avoid GUI freeze.`);
      return null;
    }

    // Press Job Log button
    const jobLogBtn = await findButton(session, /job log/i);
    if (!jobLogBtn) {
      return null;
    }

    jobLogBtn.press();
    await waitReady(session);

    // Read job log entries (job log screen is usually a small grid/list)
    const grids = await readSM37Grids(session);
    const lines = await readSM37Lines(session);
    await shots.snap(session, `SM37 job log ${targetJobName}`);

    // Extract meaningful log lines (skip header boilerplate)
    const logLines = lines.filter(
      (l) => l && !/^job log entries for|^date\s+time\s+message/i.test(l.trim())
    );
    const errorLines = logLines.filter((l) =>
      /\b(E|A)\b|cancel|abort|error|exception|failed|terminated|dump|not possible|cannot/i.test(l)
    );
    const highlightLines = (errorLines.length ? errorLines : logLines).slice(-5);

    // Navigate back to Job Overview (F3)
    await clearPopups(session);
    try {
      session.findById('wnd[0]').sendVKey(3);
      await waitReady(session);
    } catch {
      // ignore
    }

    return {
      jobName: targetJobName,
      fullText: logLines.join('\n'),
      errorLines: highlightLines,
      summary: highlightLines.join(' | ').slice(0, 400),
      lineCount: logLines.length,
    };
  } catch (err) {
    log(`Could not fetch job log for ${targetJobName}: ${err.message}`);
    await clearPopups(session);
    try {
      session.findById('wnd[0]').sendVKey(3);
      await waitReady(session);
    } catch {
      // ignore
    }
    return null;
  }
}

async function run({ session, phrase, dateFmt, shots, log }) {
  const f = parseCommon(phrase);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (!f.dateFrom) {
    f.dateFrom = today;
    f.dateTo = today;
  }
  if (!f.statuses.length) {
    // Default to canceled jobs only (matching sap 1.py) unless "all statuses"/"all jobs" is requested
    f.statuses = /\ball (status|jobs)|every status/i.test(phrase || '')
      ? Object.keys(STATUS_BOXES)
      : ['canceled'];
  }
  const onlyCanceled = f.statuses.length === 1 && f.statuses[0] === 'canceled';

  log(`Opening SM37 (Background Jobs, statuses: ${f.statuses.join(', ')})...`);
  await openTcode(session, 'SM37');

  const missing = [];
  await setField(session, ['JOBNAME'], /job name/i, f.job || '*');
  if (!(await setField(session, ['USERNAME'], /user name|created by/i, f.user || '*'))) missing.push('user');
  if (!(await fillDates(session, f, 'FROM_DATE', 'FROM_TIME', 'TO_DATE', 'TO_TIME', (d) => fmtDate(d, dateFmt)))) {
    missing.push('dates');
  }
  const wanted = f.statuses;
  for (const [name, [ids, pat]] of Object.entries(STATUS_BOXES)) {
    if (!(await setCheck(session, ids, pat, wanted.includes(name)))) missing.push(`status ${name}`);
  }
  if (missing.length) await dumpTree(session);

  log('Pressing Execute on SM37...');
  await pressExecute(session, () => shots.snap(session, 'SM37 selection screen'));

  // Wait extra for SM37 to render (the ABAP list can be slow)
  await sleep(2000);

  log('Reading SM37 job list...');
  let { titles, rows, lines } = await readSM37Result(session, /job name|status/i, () =>
    shots.snap(session, 'SM37 job list', true)
  );
  rows = rows.filter(
    (r) => inRange(pick(r, 'start date', 'date'), f) && (!f.user || like(pick(r, 'created by', 'user'), f.user))
  );
  if (onlyCanceled) {
    // Safety: keep canceled rows only, even if a checkbox could not be cleared
    rows = rows.filter((r) => !pick(r, 'status').trim() || /cancel|abort/i.test(pick(r, 'status')));
  }

  if (!rows.length) {
    return {
      healthRating: 'Green',
      findings: [
        {
          severity: 'Green',
          message: `No ${onlyCanceled ? 'canceled ' : ''}background jobs found. ${statusMessage(session)}`.trim(),
        },
      ],
      extractedMetrics: { totalJobs: 0, cancelledJobs: 0, activeJobs: 0, onlyCanceled },
      tables: [],
      rawTexts: [{ title: 'SM37 Screen Text', content: lines.join('\n') }],
      summaryText: `No ${onlyCanceled ? 'canceled ' : ''}jobs found.`,
    };
  }

  const stat = (r) => pick(r, 'status').trim().toLowerCase();
  const jobName = (r) => pick(r, 'job name', 'jobname');
  const secsOf = (v) => parseFloat(String(v || '0').replace(/[.,]/g, '')) || 0;
  const cnt = countBy(rows, (r) => pick(r, 'status') || '?');
  const bad = onlyCanceled ? [...rows] : rows.filter((r) => /cancel|abort/.test(stat(r)));
  const active = rows.filter((r) => stat(r).includes('active') || stat(r).includes('running'));

  const findings = [];
  const groups = new Map();
  for (const r of bad) {
    const n = jobName(r) || 'UNKNOWN_JOB';
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(r);
  }
  const sortedGroups = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);

  // Fetch job logs for top unique canceled job names (only if GridView is present)
  const jobLogsMap = new Map();
  const jobLogsTableRows = [];
  const jobLogRawTexts = [];
  for (const [name, rs] of sortedGroups.slice(0, MAX_JOB_LOGS)) {
    if (!name || name === 'UNKNOWN_JOB') continue;
    log(`Fetching SM37 job log for canceled job ${name}...`);
    const jl = await fetchJobLogForName(session, name, shots, log);
    if (jl) {
      jobLogsMap.set(name, jl);
      const sample = rs[0] || {};
      jobLogsTableRows.push({
        'Job Name': name,
        'Occurrences': rs.length,
        'User': pick(sample, 'created by', 'user'),
        'Start Date': pick(sample, 'start date', 'date'),
        'Start Time': pick(sample, 'start time', 'time'),
        'Job Log Summary': jl.summary || jl.fullText.slice(0, 300),
      });
      jobLogRawTexts.push({
        title: `SM37 Job Log: ${name}`,
        content: jl.fullText || '(Empty job log)',
      });
    }
  }

  for (const [name, rs] of sortedGroups) {
    const times = rs.map((r) => `${pick(r, 'start date')} ${pick(r, 'start time')}`.trim()).sort();
    const users = countBy(rs, (r) => pick(r, 'created by', 'user'));
    const jl = jobLogsMap.get(name);
    const logSnippet = jl && jl.summary ? ` | Log: ${jl.summary}` : '';
    const sapErrMsg = jl && jl.errorLines.length
      ? jl.errorLines.join(' ; ')
      : `Background job ${name} terminated with status Canceled (${rs.length}x, user ${top(users)}, last ${times[times.length - 1] || '-'})`;
    const correctiveAction = jl && jl.errorLines.length
      ? `Job Log Error: ${jl.errorLines.join(' ; ')} — Open SM37 > Job log (and ST22/SM21 around ${times[times.length - 1] || 'failure time'}) to resolve.`
      : 'Open SM37 > Job log and check ST22/SM21 at the job cancellation timestamp to identify the ABAP error or dump.';
    findings.push({
      severity: 'Red',
      message: `Job ${name} was canceled ${rs.length}x (user ${top(users)}; first ${times[0] || '-'}, last ${times[times.length - 1] || '-'}).${logSnippet}`,
      errorMessage: sapErrMsg,
      rootCause: jl && jl.errorLines.length
        ? `Job aborted due to error logged in job log: ${jl.errorLines[0]}`
        : `Background job ${name} aborted abnormally during execution.`,
      correctiveAction,
      action: correctiveAction,
    });
  }

  const longest = [...rows].sort((a, b) => secsOf(pick(b, 'duration')) - secsOf(pick(a, 'duration'))).slice(0, 3);
  for (const r of longest) {
    const dur = secsOf(pick(r, 'duration'));
    if (dur >= 7200) {
      findings.push({
        severity: 'Yellow',
        message: `Job ${jobName(r)} ran ${(dur / 3600).toFixed(1)} h (started ${pick(r, 'start date')} ${pick(r, 'start time')}).`,
      });
    }
  }

  const delayed = rows.filter((r) => /^\d+$/.test(String(pick(r, 'delay') || '').replace(/[.,]/g, '')) && secsOf(pick(r, 'delay')) >= 600);
  if (delayed.length) {
    findings.push({
      severity: 'Yellow',
      message: `${delayed.length} job(s) started 10+ minutes late (e.g. ${jobName(delayed[0])}). Check free background work processes (SM50/SM66).`,
    });
  }

  if (active.length) {
    const activeNames = [...new Set(active.map((r) => jobName(r)).filter(Boolean))].sort().slice(0, 5);
    findings.push({
      severity: 'Green',
      message: `${active.length} job(s) are running now${activeNames.length ? ': ' + activeNames.join(', ') : ''}.`,
    });
  }

  const cntKeys = Object.keys(cnt);
  if (cntKeys.length && cntKeys.every((k) => k === '?') && !onlyCanceled) {
    findings.push({
      severity: 'Yellow',
      message: 'The Status column could not be read (icon column). Filter SM37 to Canceled only to isolate failed jobs.',
    });
  }

  if (!findings.length) {
    findings.push({ severity: 'Green', message: `${rows.length} background job(s) checked; none cancelled or delayed.` });
  }

  const cancelledItems = detectDataCancellations('SM37', rows).map((item) => {
    const jl = jobLogsMap.get(item.itemName);
    return jl ? { ...item, reason: `${item.reason} | Log: ${jl.summary}` } : item;
  });

  const tables = [];
  if (jobLogsTableRows.length) {
    tables.push(tableOf(`Canceled Job Logs (${jobLogsTableRows.length})`, jobLogsTableRows));
  }
  tables.push(tableOf(`${rows.length} background jobs`, rows, titles));

  return {
    healthRating: evaluateOverall(findings),
    findings,
    extractedMetrics: {
      totalJobs: rows.length,
      cancelledJobs: bad.length,
      activeJobs: active.length,
      delayedJobs: delayed.length,
      jobLogsFetched: jobLogsMap.size,
      onlyCanceled,
      byStatus: cnt,
    },
    cancelledItems,
    tables,
    rawTexts: [{ title: 'SM37 Screen Text', content: lines.join('\n') }, ...jobLogRawTexts],
    summaryText: `Jobs read: ${rows.length} (Cancelled: ${bad.length}, Job Logs Fetched: ${jobLogsMap.size}, Active: ${active.length}, Delayed: ${delayed.length})\n` +
      findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'SM37',
  name: 'Background Jobs',
  description: 'Background Job Overview and cancelled job detection',
  run,
};
