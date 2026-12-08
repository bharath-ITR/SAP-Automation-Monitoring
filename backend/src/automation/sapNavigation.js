const { sleep, ga, comToArray, isSessionDeadError } = require('./sapConnection');
const logger = require('../utils/logger');

const INPUT_TYPES = new Set(['GuiTextField', 'GuiCTextField']);
const ALL_INPUT_TYPES = new Set(['GuiTextField', 'GuiCTextField', 'GuiComboBox']);

const DEFAULT_MAX_ELEMENTS = Math.max(400, Number(process.env.SAP_MAX_ELEMENTS || 1200));
const LEAF_TYPES = new Set([
  'GuiLabel',
  'GuiTextField',
  'GuiCTextField',
  'GuiPasswordField',
  'GuiButton',
  'GuiCheckBox',
  'GuiRadioButton',
  'GuiComboBox',
  'GuiStatusbar',
  'GuiOkCodeField',
  'GuiShell',
  'GuiTableControl',
]);

/**
 * Walk every child element under obj (breadth/depth-first with retry on E_PENDING)
 * Skips recursing into leaf controls, caps total elements, and yields periodically so large ABAP lists (e.g. SM37) don't freeze SAP GUI.
 */
async function walk(obj, maxDepth = 15, depth = 0, state = null) {
  const results = [];
  if (!obj || depth > maxDepth) return results;
  const st = state || { count: 0, maxElements: DEFAULT_MAX_ELEMENTS };
  if (st.count >= st.maxElements) return results;

  let count = 0;
  try {
    count = obj.Children.Count;
  } catch {
    return results;
  }

  for (let i = 0; i < count; i++) {
    if (st.count >= st.maxElements) break;
    let child = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        child = obj.Children(i);
        break;
      } catch {
        await sleep(400);
      }
    }
    if (!child) continue;
    results.push(child);
    st.count++;
    if (st.count % 100 === 0) await sleep(0);
    if (st.count < st.maxElements && depth < maxDepth) {
      const typ = await ga(child, 'Type', '');
      if (!LEAF_TYPES.has(typ)) {
        const sub = await walk(child, maxDepth, depth + 1, st);
        for (const s of sub) results.push(s);
      }
    }
  }
  return results;
}

/**
 * Wait until SAP GUI session is no longer busy
 */
async function waitReady(session, seconds = 20) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    try {
      if (!session.Busy) {
        await sleep(400);
        return;
      }
    } catch {
      return;
    }
    await sleep(200);
  }
}

/**
 * Return available window roots (wnd[1] popup first if present, then wnd[0])
 */
function roots(session) {
  const out = [];
  for (const w of ['wnd[1]', 'wnd[0]']) {
    try {
      out.push(session.findById(w));
    } catch (err) {
      if (isSessionDeadError(err)) {
        throw err;
      }
      // not open
    }
  }
  return out;
}

/**
 * Open a SAP transaction code via okcd
 */
async function openTcode(session, tcode) {
  session.findById('wnd[0]/tbar[0]/okcd').text = '/n' + tcode;
  session.findById('wnd[0]').sendVKey(0);
  await waitReady(session);
  // Accept start-up popup if one appears (never confirm a Log Off dialog)
  try {
    const pop = session.findById('wnd[1]');
    const popTitle = String(await ga(pop, 'Text', ''));
    if (/log\s*off|exit/i.test(popTitle)) {
      pop.sendVKey(12);
    } else {
      pop.sendVKey(0);
    }
    await waitReady(session);
  } catch (err) {
    if (isSessionDeadError(err)) throw err;
    // no popup
  }
}

function statusMessage(session) {
  try {
    return String(session.findById('wnd[0]/sbar').Text || '').trim();
  } catch {
    return '';
  }
}

function windowTitle(session) {
  try {
    return String(session.findById('wnd[0]').Text || '').trim();
  } catch {
    return '';
  }
}

async function clearPopups(session) {
  for (let i = 0; i < 3; i++) {
    try {
      session.findById('wnd[1]');
      session.findById('wnd[1]').sendVKey(12); // F12 = Cancel
      await sleep(300);
    } catch {
      return;
    }
  }
}

async function recover(session) {
  await clearPopups(session);
  try {
    session.findById('wnd[0]/tbar[0]/okcd').text = '/n';
    session.findById('wnd[0]').sendVKey(0);
  } catch {
    // ignore
  }
  await sleep(2000);
}

async function findButton(session, pattern) {
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern, 'i');
  for (const root of roots(session)) {
    const els = await walk(root);
    for (const b of els) {
      if ((await ga(b, 'Type', '')) === 'GuiButton') {
        const label = `${await ga(b, 'Text', '')} ${await ga(b, 'Tooltip', '')}`;
        if (re.test(label)) return b;
      }
    }
  }
  return null;
}

async function pressExecute(session, onBeforeExecute = null) {
  if (onBeforeExecute) await onBeforeExecute();
  const b = await findButton(session, /^\s*execute|\bexecute\b|^\s*display\s*$|^\s*get\b|^\s*continue/i);
  if (b) {
    b.press();
  } else {
    session.findById('wnd[0]').sendVKey(8); // F8
  }
  await waitReady(session);
  await sleep(1000);
}

async function getInputs(root) {
  const els = await walk(root);
  const out = [];
  for (const e of els) {
    const t = await ga(e, 'Type', '');
    const chg = await ga(e, 'Changeable', true);
    if (INPUT_TYPES.has(t) && chg !== false) out.push(e);
  }
  return out;
}

function setElementText(el, value) {
  try {
    el.text = String(value);
    return true;
  } catch (err) {
    if (isSessionDeadError(err)) throw err;
    logger.warn('Could not set SAP field text', { error: err.message });
    return false;
  }
}

async function byId(session, frags, types = INPUT_TYPES) {
  if (!frags || !frags.length) return null;
  for (const root of roots(session)) {
    const els = await walk(root);
    for (const e of els) {
      const t = await ga(e, 'Type', '');
      if (types.has(t)) {
        if (INPUT_TYPES.has(t) && (await ga(e, 'Changeable', true)) === false) continue;
        const eid = String(await ga(e, 'Id', '')).toLowerCase();
        if (frags.some((f) => eid.includes(f.toLowerCase()))) return e;
      }
    }
  }
  return null;
}

async function rowInputs(session, labelPat) {
  const re = labelPat instanceof RegExp ? labelPat : new RegExp(labelPat, 'i');
  for (const root of roots(session)) {
    const els = await walk(root);
    const labels = [];
    const boxes = [];
    for (const e of els) {
      const t = await ga(e, 'Type', '');
      if (t === 'GuiLabel') {
        const txt = String(await ga(e, 'Text', '')).trim();
        if (re.test(txt)) labels.push(e);
      } else if (INPUT_TYPES.has(t) && (await ga(e, 'Changeable', true)) !== false) {
        boxes.push(e);
      }
    }
    labels.sort((a, b) => a.Top - b.Top || a.Left - b.Left);
    for (const lab of labels) {
      const row = boxes
        .filter((b) => Math.abs(b.Top - lab.Top) <= 8 && b.Left > lab.Left)
        .sort((a, b) => a.Left - b.Left);
      if (row.length) return row;
    }
  }
  return [];
}

async function setField(session, idFrags, labelPat, value, index = 0) {
  const el = idFrags ? await byId(session, idFrags) : null;
  if (el && setElementText(el, value)) return true;
  if (labelPat) {
    const row = await rowInputs(session, labelPat);
    const rowEl = row.length > index ? row[index] : null;
    if (rowEl && rowEl !== el && setElementText(rowEl, value)) return true;
  }
  return false;
}

async function setCheck(session, idFrags, labelPat, on) {
  const re = labelPat ? (labelPat instanceof RegExp ? labelPat : new RegExp(labelPat, 'i')) : null;
  for (const root of roots(session)) {
    const els = await walk(root);
    for (const e of els) {
      const t = await ga(e, 'Type', '');
      if (t === 'GuiCheckBox' || t === 'GuiRadioButton') {
        const eid = String(await ga(e, 'Id', '')).toLowerCase();
        const txt = String(await ga(e, 'Text', ''));
        const idMatch = idFrags && idFrags.some((f) => eid.includes(f.toLowerCase()));
        const txtMatch = re && re.test(txt);
        if (idMatch || txtMatch) {
          if (t === 'GuiRadioButton') {
            if (on) e.select();
          } else {
            e.selected = Boolean(on);
          }
          return true;
        }
      }
    }
  }
  return false;
}

async function hasFields(session, n = 2) {
  for (const r of roots(session)) {
    const ins = await getInputs(r);
    if (ins.length >= n) return true;
  }
  return false;
}

async function fillDates(session, f, idFromDate, idFromTime, idToDate, idToTime, dateFmtFn) {
  if (!f.dateFrom) return true;
  const dFrom = dateFmtFn(f.dateFrom);
  const dTo = dateFmtFn(f.dateTo || f.dateFrom);
  const tFrom = f.timeFrom || '00:00:00';
  const tTo = f.timeTo || '23:59:59';

  const a = await setField(session, idFromDate ? [idFromDate] : null, /^from|^start|date/i, dFrom);
  const b = await setField(session, idToDate ? [idToDate] : null, /^to\b|^until|^end/i, dTo);
  await setField(session, idFromTime ? [idFromTime] : null, null, tFrom);
  await setField(session, idToTime ? [idToTime] : null, null, tTo);

  if (!(a && b)) {
    const r0 = roots(session)[0];
    if (r0) {
      const boxes = (await getInputs(r0)).sort(
        (x, y) => Math.round(x.Top / 8) - Math.round(y.Top / 8) || x.Left - y.Left
      );
      if (boxes.length >= 4) {
        const vals = [dFrom, tFrom, dTo, tTo];
        for (let i = 0; i < 4; i++) {
          try {
            boxes[i].text = vals[i];
          } catch {
            // ignore incompatible field length/format (e.g. SM21 non-time boxes)
          }
        }
        return true;
      }
    }
    return false;
  }
  return true;
}

async function fillRange(session, lowIds, highIds, labelPat, vFrom, vTo) {
  const a = lowIds ? await setField(session, lowIds, null, vFrom) : false;
  const b = highIds ? await setField(session, highIds, null, vTo) : false;
  if (a && b) return true;
  const row = labelPat ? await rowInputs(session, labelPat) : [];
  if (row.length >= 2) {
    const ok0 = setElementText(row[0], vFrom);
    const ok1 = setElementText(row[1], vTo);
    return ok0 || ok1;
  }
  if (row.length === 1) {
    return setElementText(row[0], vFrom);
  }
  return a;
}

/**
 * Walk container hierarchy specifically to find GuiShell controls (never blocked by large label lists).
 */
async function findShellControls(obj, maxDepth = 14, depth = 0, out = []) {
  if (!obj || depth > maxDepth) return out;
  let count = 0;
  try {
    count = obj.Children.Count;
  } catch {
    return out;
  }
  for (let i = 0; i < count; i++) {
    let child = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        child = obj.Children(i);
        break;
      } catch {
        await sleep(300);
      }
    }
    if (!child) continue;
    const typ = await ga(child, 'Type', '');
    if (typ === 'GuiShell') {
      out.push(child);
    } else if (!LEAF_TYPES.has(typ)) {
      await findShellControls(child, maxDepth, depth + 1, out);
    }
  }
  return out;
}

async function trees(session) {
  const out = [];
  let w;
  try {
    w = session.findById('wnd[0]');
  } catch {
    return out;
  }
  const shells = await findShellControls(w);
  for (const el of shells) {
    const sub = String(await ga(el, 'SubType', ''));
    if (['Tree', 'SimpleTree', 'ColumnTree', 'ListTree', 'ALVTree'].includes(sub) || /tree/i.test(sub)) {
      out.push(el);
    }
  }
  return out;
}

function treeItems(tree) {
  const items = [];
  let keys = [];
  try {
    keys = comToArray(tree.GetAllNodeKeys());
  } catch {
    return items;
  }
  let firstCol = '';
  try {
    const cols = comToArray(tree.GetColumnNames());
    if (cols.length) firstCol = String(cols[0] || '');
  } catch {
    // simple/list tree without columns
  }

  for (const k of keys) {
    let txt = '';
    try {
      txt = String(tree.GetNodeTextByKey(k) || '').trim();
    } catch {
      // ignore
    }
    if (!txt && firstCol) {
      try {
        txt = String(tree.GetItemText(k, firstCol) || '').trim();
      } catch {
        // ignore
      }
    }
    items.push([k, txt, firstCol]);
  }
  return items;
}

async function expandAll(tree, rounds = 2, session = null) {
  for (let r = 0; r < rounds; r++) {
    let expandedAny = false;
    for (const [k] of treeItems(tree)) {
      try {
        if (tree.IsFolderExpandable(k) && !tree.IsFolderExpanded(k)) {
          tree.expandNode(k);
          expandedAny = true;
        }
      } catch {
        // ignore node expansion errors
      }
    }
    if (expandedAny) {
      if (session) await waitReady(session, 15);
      await sleep(400);
    } else {
      break;
    }
  }
}

async function openTreeNode(session, patterns) {
  for (const tree of await trees(session)) {
    await expandAll(tree, 2, session);
    const items = treeItems(tree);
    for (const pat of patterns) {
      const re = pat instanceof RegExp ? pat : new RegExp(pat, 'i');
      for (const [k, txt, firstCol] of items) {
        if (txt && re.test(txt)) {
          try {
            tree.selectNode(k);
          } catch {
            // ignore
          }
          let opened = false;
          try {
            tree.doubleClickNode(k);
            opened = true;
          } catch {
            if (firstCol) {
              try {
                tree.doubleClickItem(k, firstCol);
                opened = true;
              } catch {
                // try next
              }
            }
            if (!opened) {
              try {
                tree.nodeContextMenu(k);
                opened = true;
              } catch {
                continue;
              }
            }
          }
          await waitReady(session, 40);
          await sleep(1800);
          return txt;
        }
      }
    }
  }
  return '';
}

module.exports = {
  INPUT_TYPES,
  ALL_INPUT_TYPES,
  walk,
  waitReady,
  roots,
  openTcode,
  statusMessage,
  windowTitle,
  clearPopups,
  recover,
  findButton,
  pressExecute,
  getInputs,
  byId,
  rowInputs,
  setField,
  setCheck,
  hasFields,
  fillDates,
  fillRange,
  trees,
  treeItems,
  expandAll,
  openTreeNode,
};
