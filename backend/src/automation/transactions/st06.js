const { openTcode } = require('../sapNavigation');
const { readLines, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');

const NUM = '(\\d{1,3}(?:[.,]\\d{3})+|\\d+(?:[.,]\\d+)?)';

function parseNum(s) {
  const clean = String(s || '').trim();
  if (/^\d{1,3}([.,]\d{3})+$/.test(clean)) {
    return parseFloat(clean.replace(/[.,]/g, ''));
  }
  return parseFloat(clean.replace(',', '.'));
}

function findMetric(text, ...patterns) {
  for (const p of patterns) {
    const re = new RegExp(p, 'i');
    const m = text.match(re);
    if (m && m[1]) {
      const val = parseNum(m[1]);
      if (!Number.isNaN(val)) return val;
    }
  }
  return null;
}

function parseMetrics(lines) {
  const text = lines.join('\n');
  const gap = '[^0-9\\n]{0,30}?';
  const m = {
    cpuUser: findMetric(text, `\\buser${gap}${NUM}`),
    cpuSystem: findMetric(text, `\\bsystem${gap}${NUM}`),
    cpuIdle: findMetric(text, `\\bidle${gap}${NUM}`),
    load1: findMetric(text, `load average${gap}${NUM}`, `\\bload\\b${gap}${NUM}`),
    memTotal: findMetric(text, `physical memory[^\\n]*?total${gap}${NUM}`, `total memory${gap}${NUM}`, `physical memory${gap}${NUM}`),
    memFree: findMetric(
      text,
      `free memory${gap}${NUM}`,
      `phys\\w*\\.? ?mem\\w*[^\\n]*?free${gap}${NUM}`,
      `mem\\w* free${gap}${NUM}`,
      `memory[^\\n]*?\\bfree\\b${gap}${NUM}`
    ),
    swapTotal: findMetric(text, `swap[^\\n]*?total${gap}${NUM}`, `total swap${gap}${NUM}`),
    swapFree: findMetric(
      text,
      `free swap${gap}${NUM}`,
      `swap[- ]?(?:space)?[^\\n]*?free${gap}${NUM}`,
      `swap[^\\n]*?\\bfree\\b${gap}${NUM}`
    ),
    swapUsedPct: findMetric(text, `swap[^\\n]*?(?:used|usage|in use)${gap}${NUM}\\s*%`),
    filesystems: [],
  };

  for (const l of lines) {
    const mm = l.match(/(\/[\w./-]*|[A-Z]:\\?)\S*.*?(\d{1,3}(?:[.,]\d+)?)\s*%/);
    if (mm && /fil|mount|\/|disk|free|use/i.test(l)) {
      const pct = parseFloat(mm[2].replace(',', '.'));
      if (!Number.isNaN(pct)) m.filesystems.push({ path: mm[1], usedPct: pct });
    }
  }

  if (m.cpuIdle === null && m.cpuUser !== null && m.cpuSystem !== null) {
    m.cpuIdle = Math.max(0, 100 - m.cpuUser - m.cpuSystem);
  }
  return m;
}

function analyzeMetrics(m) {
  const findings = [];

  if (m.cpuIdle !== null) {
    const used = 100 - m.cpuIdle;
    if (used >= 90) {
      findings.push({
        severity: 'Red',
        message: `CPU used ${used.toFixed(0)}% (user ${m.cpuUser}, system ${m.cpuSystem}, idle ${m.cpuIdle.toFixed(0)}). CPU is almost saturated.`,
        action: 'Find the top consumers in SM50 / ST03N.',
      });
    } else if (used >= 75) {
      findings.push({
        severity: 'Yellow',
        message: `CPU used ${used.toFixed(0)}% (user ${m.cpuUser}, system ${m.cpuSystem}, idle ${m.cpuIdle.toFixed(0)}). CPU is busy.`,
        action: 'Watch the trend and check SM50 for long-running work processes.',
      });
    } else {
      findings.push({
        severity: 'Green',
        message: `CPU used ${used.toFixed(0)}% (user ${m.cpuUser}, system ${m.cpuSystem}, idle ${m.cpuIdle.toFixed(0)}). CPU has plenty of headroom.`,
      });
    }
  }

  if (m.memTotal && m.memFree !== null && m.memTotal > 0) {
    const pct = (100 * m.memFree) / m.memTotal;
    if (pct < 5) {
      findings.push({
        severity: 'Red',
        message: `Free memory ${pct.toFixed(0)}% of physical (${m.memFree.toLocaleString()} of ${m.memTotal.toLocaleString()}). Physical memory nearly exhausted.`,
        action: 'Check memory-hungry processes / ST02.',
      });
    } else if (pct < 15) {
      findings.push({
        severity: 'Yellow',
        message: `Free memory ${pct.toFixed(0)}% of physical (${m.memFree.toLocaleString()} of ${m.memTotal.toLocaleString()}). Free memory is low.`,
      });
    } else {
      findings.push({
        severity: 'Green',
        message: `Free memory ${pct.toFixed(0)}% of physical (${m.memFree.toLocaleString()} of ${m.memTotal.toLocaleString()}). Enough free memory.`,
      });
    }
  }

  let swapPct = m.swapUsedPct;
  if (swapPct === null && m.swapTotal && m.swapFree !== null && m.swapTotal > 0) {
    swapPct = (100 * (m.swapTotal - m.swapFree)) / m.swapTotal;
  }
  if (swapPct !== null) {
    if (swapPct >= 50) {
      findings.push({
        severity: 'Red',
        message: `Swap used ${swapPct.toFixed(0)}%. Heavy swapping hurts performance badly.`,
        action: 'Add memory or reduce SAP buffers/processes.',
      });
    } else if (swapPct >= 20) {
      findings.push({
        severity: 'Yellow',
        message: `Swap used ${swapPct.toFixed(0)}%. Some swap in use; keep an eye on it.`,
      });
    } else {
      findings.push({
        severity: 'Green',
        message: `Swap used ${swapPct.toFixed(0)}%. Swap usage is normal.`,
      });
    }
  }

  for (const fsItem of m.filesystems) {
    if (fsItem.usedPct >= 90) {
      findings.push({
        severity: 'Red',
        message: `File system ${fsItem.path} is ${fsItem.usedPct.toFixed(0)}% full.`,
        action: 'Clean up or extend it before it blocks SAP.',
      });
    } else if (fsItem.usedPct >= 80) {
      findings.push({
        severity: 'Yellow',
        message: `File system ${fsItem.path} is ${fsItem.usedPct.toFixed(0)}% full.`,
      });
    }
  }

  const overall = evaluateOverall(findings);
  return { overall, findings };
}

async function run({ session, shots, log }) {
  log('Opening ST06 (Operating System Monitor)...');
  await openTcode(session, 'ST06');
  const lines = await readLines(session);
  await shots.snap(session, 'operating system screen', true);
  await shots.snapTree(session, 'operating system', ['CPU', 'Memory', 'Disk', 'Filesystem', 'Top 40 CPU processes'], true);

  if (lines.length < 5) {
    await dumpTree(session);
  }

  const metrics = parseMetrics(lines);
  const { overall, findings } = analyzeMetrics(metrics);

  const metricRows = Object.entries(metrics)
    .filter(([k, v]) => k !== 'filesystems' && v !== null)
    .map(([k, v]) => [k, v]);
  for (const fsItem of metrics.filesystems) {
    metricRows.push([`file system ${fsItem.path}`, `${fsItem.usedPct.toFixed(0)} %`]);
  }

  const tables = metricRows.length
    ? [{ title: 'OS Metrics (ST06)', headers: ['Metric', 'Value'], rows: metricRows, rowCount: metricRows.length }]
    : [];

  const summaryText =
    findings.length > 0
      ? findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n')
      : 'Screen read, no CPU/Memory/Swap numbers matched.';

  return {
    healthRating: overall,
    findings,
    extractedMetrics: metrics,
    tables,
    rawTexts: [{ title: 'ST06 Screen Text', content: lines.join('\n') }],
    summaryText,
  };
}

module.exports = {
  tcode: 'ST06',
  name: 'Operating System Monitor',
  description: 'OS Monitor (CPU, memory, swap, file systems)',
  run,
};
