/**
 * Shared helpers for all 17 SAP transaction modules (ported from SRC_BASE in sap.py)
 */

function pick(row, ...words) {
  if (!row) return '';
  for (const w of words) {
    const wl = w.toLowerCase();
    for (const [k, v] of Object.entries(row)) {
      if (k.toLowerCase().includes(wl)) return v === undefined || v === null ? '' : String(v);
    }
  }
  return '';
}

function num(v) {
  const s = String(v || '').replace(/[^0-9.,-]/g, '');
  if (!/\d/.test(s)) return null;
  let cleaned = s;
  if (s.includes(',') && s.includes('.')) {
    cleaned = s.lastIndexOf('.') > s.lastIndexOf(',') ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    const parts = s.split(',');
    if (parts[parts.length - 1].length === 3 && parts[0].length <= 3 && s.length > 4) {
      cleaned = s.replace(/,/g, '');
    } else {
      cleaned = s.replace(',', '.');
    }
  }
  const n = parseFloat(cleaned);
  return Number.isNaN(n) ? null : n;
}

function like(value, pattern) {
  if (!pattern) return true;
  const escaped = String(pattern)
    .toUpperCase()
    .replace(/%/g, '*')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i').test(String(value || ''));
}

function countBy(rows, keyFn) {
  const out = {};
  for (const r of rows) {
    const k = keyFn(r);
    if (k) out[k] = (out[k] || 0) + 1;
  }
  return out;
}

function top(dict, n = 3) {
  return Object.entries(dict)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `${k} (${v})`)
    .join(', ');
}

function secondsOfTime(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function toDate(str) {
  if (!str) return null;
  if (str instanceof Date) return str;
  const s = String(str).trim().slice(0, 10);
  // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) {
    const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // YYYY-MM-DD
  m = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // YYYYMMDD
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function fmtDate(d, fmt = '%d.%m.%Y') {
  const dt = d instanceof Date ? d : new Date();
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = String(dt.getFullYear());
  if (fmt === '%m/%d/%Y') return `${mm}/${dd}/${yyyy}`;
  if (fmt === '%Y-%m-%d') return `${yyyy}-${mm}-${dd}`;
  if (fmt === '%Y.%m.%d') return `${yyyy}.${mm}.${dd}`;
  if (fmt === '%Y/%m/%d') return `${yyyy}/${mm}/${dd}`;
  return `${dd}.${mm}.${yyyy}`;
}

function inRange(dateText, f) {
  if (!f.dateFrom) return true;
  const d = toDate(dateText);
  if (!d) return true;
  const d1 = new Date(f.dateFrom.getFullYear(), f.dateFrom.getMonth(), f.dateFrom.getDate());
  const d2 = new Date((f.dateTo || f.dateFrom).getFullYear(), (f.dateTo || f.dateFrom).getMonth(), (f.dateTo || f.dateFrom).getDate());
  return d >= d1 && d <= d2;
}

function ageHours(dateText, timeText = '') {
  const d = toDate(dateText);
  if (!d) return null;
  const s = secondsOfTime(timeText) || 0;
  const when = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60);
  return Math.max(0, (Date.now() - when.getTime()) / 3600000);
}

function tableOf(title, rows, titles = null) {
  const headers = titles && titles.length ? titles : rows.length ? Object.keys(rows[0]) : [];
  return {
    title,
    headers,
    rows: rows.map((r) => headers.map((h) => (r[h] === undefined ? '' : r[h]))),
    rowCount: rows.length,
  };
}

function parseCommon(text = '', now = new Date()) {
  const t = String(text || '').toLowerCase();
  const f = { statuses: [] };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (t.includes('yesterday')) {
    const y = new Date(today);
    y.setDate(y.getDate() - 1);
    f.dateFrom = y;
    f.dateTo = y;
  } else {
    f.dateFrom = today;
    f.dateTo = today;
  }

  const mHours = t.match(/(?:last|past)\s+(\d+)\s*(hour|hr|h|minute|min|day)s?/);
  if (mHours) {
    const n = Number(mHours[1]);
    const u = mHours[2];
    const start = new Date(now);
    if (u.startsWith('min')) start.setMinutes(start.getMinutes() - n);
    else if (u === 'day') start.setDate(start.getDate() - n);
    else start.setHours(start.getHours() - n);
    f.dateFrom = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    f.dateTo = today;
  }

  const userM = text.match(/\buser\s+([A-Za-z0-9_$.\-*]+)/i);
  if (userM) f.user = userM[1].toUpperCase();

  const clientM = text.match(/\bclient\s+(\d{1,3})\b/i);
  if (clientM) f.client = clientM[1];

  const jobM = text.match(/\bjobs?(?:\s*name)?\s+([A-Za-z0-9_$.\-*/]+)/i);
  if (jobM) f.job = jobM[1].toUpperCase();

  const tableM = text.match(/\btable\s+([A-Za-z0-9_/*]+)/i);
  if (tableM) f.table = tableM[1].toUpperCase();

  const statusPatterns = [
    ['canceled', /cancel+ed|aborted|failed|failing|terminated/],
    ['finished', /finished|completed|successful/],
    ['active', /\bactive\b|running/],
    ['released', /released/],
    ['scheduled', /scheduled/],
    ['ready', /\bready\b/],
  ];
  for (const [name, pat] of statusPatterns) {
    if (pat.test(t)) f.statuses.push(name);
  }
  return f;
}

module.exports = {
  pick,
  num,
  like,
  countBy,
  top,
  secondsOfTime,
  toDate,
  fmtDate,
  inRange,
  ageHours,
  tableOf,
  parseCommon,
};
