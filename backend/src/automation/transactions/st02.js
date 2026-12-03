const { openTcode } = require('../sapNavigation');
const { readLines, dumpTree } = require('../screenReader');
const { evaluateOverall } = require('../healthEvaluator');

const DEFAULT_COLS = ['hit', 'alloc', 'free', 'freepct', 'dir', 'freedir', 'freedirpct', 'swaps', 'dbacc'];
const NUMTOK = /^-?\d{1,3}(?:[.,]\d{3})+$|^-?\d+(?:[.,]\d+)?$/;

function parseNum(s) {
  const clean = String(s || '').trim().replace('%', '').trim();
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(clean)) {
    return parseFloat(clean.replace(/[.,]/g, ''));
  }
  return parseFloat(clean.replace(',', '.'));
}

function colKey(title) {
  const t = title.toLowerCase();
  if (t.includes('hit')) return 'hit';
  if (t.includes('alloc')) return 'alloc';
  if (t.includes('freesp') || (t.includes('free') && t.includes('sp') && !t.includes('%'))) return 'free';
  if (t.includes('% free sp') || t.includes('%free sp')) return 'freepct';
  if (t.includes('dir') && t.includes('size')) return 'dir';
  if (t.includes('freedir') || (t.includes('free') && t.includes('dir') && !t.includes('%'))) return 'freedir';
  if (t.includes('% free dir') || t.includes('%free dir')) return 'freedirpct';
  if (t.includes('swap')) return 'swaps';
  if (t.includes('acc')) return 'dbacc';
  return null;
}

function parseBuffers(lines) {
  let headerKeys = null;
  for (const l of lines) {
    const parts = l.trim().split(/\s{3,}/).filter(Boolean);
    if (parts.length >= 5 && /hit/i.test(l) && /alloc/i.test(l)) {
      headerKeys = parts.map(colKey);
      break;
    }
  }

  const out = {};
  for (const l of lines) {
    const parts = l.trim().split(/\s{3,}/).filter(Boolean);
    if (parts.length < 4) continue;
    const name = parts[0];
    const vals = parts.slice(1);
    if (NUMTOK.test(name.replace('%', ''))) continue;
    const nums = vals.filter((v) => NUMTOK.test(v.replace('%', '').trim()));
    if (nums.length < 4) continue;

    const row = {};
    if (headerKeys && headerKeys.length === parts.length) {
      for (let i = 0; i < vals.length; i++) {
        const k = headerKeys[i + 1];
        if (k && NUMTOK.test(vals[i].replace('%', '').trim())) {
          row[k] = parseNum(vals[i]);
        }
      }
    } else {
      for (let i = 0; i < Math.min(DEFAULT_COLS.length, nums.length); i++) {
        row[DEFAULT_COLS[i]] = parseNum(nums[i]);
      }
    }
    if (Object.keys(row).length > 0) out[name] = row;
  }
  return out;
}

function parseMemory(lines) {
  const out = [];
  for (const l of lines) {
    if (/extended|heap|roll|paging|page area|private|em |memory/i.test(l)) {
      const m = [...l.matchAll(/(\d{1,3}(?:[.,]\d+)?)\s*%/g)];
      if (m.length) {
        const area = l.trim().split(/\s{3,}/)[0];
        out.push({ area, usedPct: parseFloat(m[m.length - 1][1].replace(',', '.')) });
      }
    }
  }
  return out;
}

function analyzeData(buffers, mem) {
  const findings = [];

  for (const [name, r] of Object.entries(buffers)) {
    if (r.hit !== undefined && r.dbacc !== 0) {
      if (r.hit < 80) {
        findings.push({
          severity: 'Red',
          message: `${name}: hit ratio only ${r.hit.toFixed(1)}%.`,
          action: 'Check profile parameters and ST02 details.',
        });
      } else if (r.hit < 90) {
        findings.push({
          severity: 'Yellow',
          message: `${name}: hit ratio ${r.hit.toFixed(1)}% (below 90%).`,
          action: 'Check profile parameters and ST02 details.',
        });
      }
    }
    if (r.freepct !== undefined) {
      if (r.freepct < 5) {
        findings.push({
          severity: 'Red',
          message: `${name}: only ${r.freepct.toFixed(0)}% free space.`,
          action: 'Increase buffer size parameter in RZ10 and restart instance.',
        });
      } else if (r.freepct < 10) {
        findings.push({
          severity: 'Yellow',
          message: `${name}: ${r.freepct.toFixed(0)}% free space.`,
        });
      }
    }
    if (r.freedirpct !== undefined) {
      if (r.freedirpct < 5) {
        findings.push({
          severity: 'Red',
          message: `${name}: only ${r.freedirpct.toFixed(0)}% free directory entries.`,
          action: 'Increase matching directory-size parameter.',
        });
      } else if (r.freedirpct < 10) {
        findings.push({
          severity: 'Yellow',
          message: `${name}: ${r.freedirpct.toFixed(0)}% free directory entries.`,
        });
      }
    }
    if (r.swaps) {
      if (r.swaps >= 10000) {
        findings.push({
          severity: 'Red',
          message: `${name}: ${r.swaps.toLocaleString()} swaps.`,
          action: 'Increase buffer size or directory entries.',
        });
      } else if (r.swaps >= 1000) {
        findings.push({
          severity: 'Yellow',
          message: `${name}: ${r.swaps.toLocaleString()} swaps.`,
        });
      }
    }
  }

  for (const m of mem) {
    if (m.usedPct >= 90) {
      findings.push({
        severity: 'Red',
        message: `${m.area} is ${m.usedPct.toFixed(0)}% used.`,
        action: 'Check SM04/ST06 and memory parameters.',
      });
    } else if (m.usedPct >= 80) {
      findings.push({
        severity: 'Yellow',
        message: `${m.area} is ${m.usedPct.toFixed(0)}% used.`,
      });
    }
  }

  if (!findings.length && (Object.keys(buffers).length || mem.length)) {
    findings.push({ severity: 'Green', message: 'All SAP buffers and memory areas look healthy.' });
  }

  return { overall: evaluateOverall(findings), findings };
}

async function run({ session, shots, log }) {
  log('Opening ST02 (Tune Summary)...');
  await openTcode(session, 'ST02');
  const lines = await readLines(session);
  await shots.snap(session, 'buffers and memory screen', true);
  if (lines.length < 5) await dumpTree(session);

  const buffers = parseBuffers(lines);
  const memory = parseMemory(lines);
  const { overall, findings } = analyzeData(buffers, memory);

  const bufHeaders = ['Buffer', 'Hit ratio %', 'Alloc. KB', 'Free KB', '% Free', 'Dir. size', 'Free dir', '% Free dir', 'Swaps', 'DB acc'];
  const bufRows = Object.entries(buffers).map(([name, r]) => [
    name,
    r.hit ?? '',
    r.alloc ?? '',
    r.free ?? '',
    r.freepct ?? '',
    r.dir ?? '',
    r.freedir ?? '',
    r.freedirpct ?? '',
    r.swaps ?? '',
    r.dbacc ?? '',
  ]);

  const tables = [];
  if (bufRows.length) {
    tables.push({ title: 'All buffers (tune summary)', headers: bufHeaders, rows: bufRows, rowCount: bufRows.length });
  }
  if (memory.length) {
    tables.push({
      title: 'Memory areas',
      headers: ['Area', '% used'],
      rows: memory.map((m) => [m.area, m.usedPct]),
      rowCount: memory.length,
    });
  }

  return {
    healthRating: overall,
    findings,
    extractedMetrics: { bufferCount: Object.keys(buffers).length, buffers, memory },
    tables,
    rawTexts: [{ title: 'ST02 Screen Text', content: lines.join('\n') }],
    summaryText: findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n'),
  };
}

module.exports = {
  tcode: 'ST02',
  name: 'Tune Summary / SAP Buffers',
  description: 'SAP buffers and memory (tune summary)',
  run,
};
