const fs = require('fs');
const { sleep, ga, comToArray, isSessionDeadError } = require('./sapConnection');
const { walk, roots, statusMessage } = require('./sapNavigation');

const MAX_ROWS = Math.max(50, Number(process.env.SAP_MAX_ROWS || 300));

function htmlText(shell) {
  const doc = shell.BrowserHandle.Document;
  const parts = [];
  try {
    if (doc.body && doc.body.innerText) parts.push(doc.body.innerText);
  } catch {
    // ignore
  }
  try {
    const len = doc.frames.length;
    for (let i = 0; i < len; i++) {
      try {
        const t = doc.frames.item(i).document.body.innerText;
        if (t) parts.push(t);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return parts.filter(Boolean).join('\n');
}

async function readGrids(session) {
  const out = [];
  const winRoots = roots(session).reverse();
  for (const root of winRoots) {
    const els = await walk(root, 6);
    for (const el of els) {
      const typ = await ga(el, 'Type', '');
      const sub = await ga(el, 'SubType', '');
      if (typ !== 'GuiShell' || !['GridView', 'ALVTree', 'GridView2'].includes(sub)) continue;

      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const cols = comToArray(el.ColumnOrder);
          const titles = cols.map((c) => {
            try {
              const tArr = comToArray(el.GetColumnTitles(c));
              if (tArr.length) return String(tArr[0] || c).trim();
            } catch {
              // ignore
            }
            try {
              return String(el.GetColumnTitles(c)(0) || c).trim();
            } catch {
              return String(c).trim();
            }
          });
          const n = Math.min(Number(el.RowCount || 0), MAX_ROWS);
          const vis = Math.max(1, Number(await ga(el, 'VisibleRowCount', 20)) || 20);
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

async function readLines(session, preReadGrids = null) {
  const items = [];
  const extra = [];
  const textTypes = new Set(['GuiLabel', 'GuiTextField', 'GuiCTextField', 'GuiComboBox', 'GuiStatusbar', 'GuiTab']);

  for (const root of roots(session)) {
    const els = await walk(root);
    for (const el of els) {
      const typ = await ga(el, 'Type', '');
      try {
        if (textTypes.has(typ)) {
          const t = String(el.Text || '').trim();
          if (t) items.push([el.Top, el.Left, t]);
        } else if (typ === 'GuiTableControl') {
          const maxR = Math.min(Number(el.RowCount || 0), MAX_ROWS);
          const colCount = Number(el.Columns.Count || 0);
          for (let r = 0; r < maxR; r++) {
            const row = [];
            for (let c = 0; c < colCount; c++) {
              try {
                row.push(el.GetCell(r, c).Text);
              } catch {
                // ignore
              }
            }
            if (row.some(Boolean)) extra.push(row.filter(Boolean).join('   '));
          }
        } else if (typ === 'GuiShell') {
          const sub = await ga(el, 'SubType', '');
          if (sub === 'HTMLViewer') {
            try {
              extra.push(...htmlText(el).split(/\r?\n/));
            } catch {
              // ignore
            }
          } else if (sub === 'TextEdit') {
            extra.push(...String(el.Text || '').split(/\r?\n/));
          } else if (['Tree', 'SimpleTree', 'ColumnTree', 'ListTree'].includes(sub)) {
            for (const key of comToArray(el.GetAllNodeKeys())) {
              extra.push(String(el.GetNodeTextByKey(key) || ''));
            }
          }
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

  const lines = rows.map((r) => r.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('   '));
  const grids = preReadGrids !== null ? preReadGrids : await readGrids(session);
  for (const g of grids) {
    lines.push(g.titles.join('   '));
    for (const r of g.rows) lines.push(Object.values(r).join('   '));
  }
  for (const l of extra) {
    if (l && l.trim()) lines.push(l.trim().replace(/[ \t]+/g, '   '));
  }
  return lines;
}

function parseTable(lines, headerHint) {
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

async function readResult(session, headerHint, onSnap = null) {
  let lines = [];
  let grids = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      grids = await readGrids(session);
      lines = await readLines(session, grids);
      if (grids.length || lines.length || attempt === 2) break;
      await sleep(1500);
    } catch (err) {
      if (isSessionDeadError(err)) throw err;
      await sleep(1500);
    }
  }
  if (onSnap) await onSnap();

  if (grids.length) {
    const best = grids.reduce((a, b) => (b.rows.length > a.rows.length ? b : a), grids[0]);
    if (best.rows.length) return { titles: best.titles, rows: best.rows, lines };
  }
  const { titles, rows } = parseTable(lines, headerHint);
  return { titles, rows, lines };
}

async function dumpTree(session, filePath) {
  const out = [];
  for (const root of roots(session)) {
    for (const el of await walk(root)) {
      try {
        const txt = String(await ga(el, 'Text', '')).slice(0, 70);
        const sub = String(await ga(el, 'SubType', ''));
        out.push(`${el.Id}  |  ${el.Type} ${sub}  |  ${JSON.stringify(txt)}`);
      } catch {
        // ignore
      }
    }
  }
  if (filePath) {
    fs.writeFileSync(filePath, out.join('\n'), 'utf-8');
  }
  return out.length;
}

function noEntries(session, lines = []) {
  const txt = (statusMessage(session) + ' ' + lines.slice(0, 40).join(' ')).toLowerCase();
  return /no (entries|data|objects|requests|idocs|spool requests|queues?) (found|selected|exist)|no entries|list contains no data|nothing found/.test(
    txt
  );
}

module.exports = {
  MAX_ROWS,
  htmlText,
  readGrids,
  readLines,
  parseTable,
  readResult,
  dumpTree,
  noEntries,
};
