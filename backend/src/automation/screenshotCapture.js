const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { sleep, ga, comToArray, isSessionDeadError } = require('./sapConnection');
const { walk } = require('./sapNavigation');
const logger = require('../utils/logger');

function sniffExt(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return '.png';
    if (buf.subarray(0, 2).toString('ascii') === 'BM') return '.bmp';
    if (buf[0] === 0xff && buf[1] === 0xd8) return '.jpg';
    if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return '.gif';
  } catch {
    // ignore
  }
  return '.png';
}

// CRC32 table for pure-JS PNG encoder
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(tag, body) {
  const tagBuf = Buffer.from(tag, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(body.length, 0);
  const combined = Buffer.concat([tagBuf, body]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

/**
 * Pure Node.js uncompressed 24/32-bit BMP to PNG converter (ported from sap.py)
 */
function bmpToPngBuffer(data) {
  if (data.subarray(0, 2).toString('ascii') !== 'BM') {
    throw new Error('Not a BMP file');
  }
  const off = data.readUInt32LE(10);
  const w = data.readInt32LE(18);
  let h = data.readInt32LE(22);
  const bpp = data.readUInt16LE(28);
  const comp = data.readUInt32LE(30);
  if (![24, 32].includes(bpp) || ![0, 3].includes(comp)) {
    throw new Error(`Unsupported BMP format (${bpp} bit, compression ${comp})`);
  }
  const topDown = h < 0;
  h = Math.abs(h);
  const step = bpp / 8;
  const stride = Math.floor((bpp * w + 31) / 32) * 4;
  const rowSize = 1 + w * 3;
  const raw = Buffer.alloc(h * rowSize);

  for (let y = 0; y < h; y++) {
    const srcY = topDown ? y : h - 1 - y;
    const srcStart = off + srcY * stride;
    const dstStart = y * rowSize;
    raw[dstStart] = 0; // filter type 0
    for (let x = 0; x < w; x++) {
      const s = srcStart + x * step;
      const d = dstStart + 1 + x * 3;
      raw[d] = data[s + 2];     // R
      raw[d + 1] = data[s + 1]; // G
      raw[d + 2] = data[s];     // B
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function compressShot(filePath) {
  if (!filePath.toLowerCase().endsWith('.bmp')) return filePath;
  try {
    const bmpData = fs.readFileSync(filePath);
    const pngData = bmpToPngBuffer(bmpData);
    const newPath = filePath.replace(/\.bmp$/i, '.png');
    fs.writeFileSync(newPath, pngData);
    fs.unlinkSync(filePath);
    return newPath;
  } catch {
    return filePath;
  }
}

function topWindow(session) {
  for (const n of [3, 2, 1]) {
    try {
      return session.findById(`wnd[${n}]`);
    } catch (err) {
      if (isSessionDeadError(err)) throw err;
      // not open
    }
  }
  return session.findById('wnd[0]');
}

function grabHardCopy(wnd, filePath) {
  const attempts = [
    [filePath, 'image/png'],
    [filePath, 'PNG'],
    [filePath, 'png'],
    [filePath],
  ];
  for (const args of attempts) {
    try {
      wnd.HardCopy(...args);
    } catch {
      continue;
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 500) {
      return true;
    }
  }
  return false;
}

function positions(last, step) {
  const s = Math.max(step, 1);
  const pos = [];
  for (let p = 0; p <= last; p += s) pos.push(p);
  if (!pos.length || pos[pos.length - 1] !== last) pos.push(last);
  return pos;
}

class ScreenshotSession {
  constructor({ enabled = true, dir, prefix = '', maxShots = 40, pages = 5 }) {
    this.enabled = enabled;
    this.dir = dir;
    this.prefix = prefix;
    this.maxShots = maxShots;
    this.pages = pages;
    this.notes = [];
    this.currentKey = '';
    this.items = []; // { label, path, tcode, sequence }
    this.labels = new Set();
    this.dumpsCount = 0;
  }

  startTcode(key) {
    this.currentKey = key.toLowerCase();
    this.labels = new Set();
    this.dumpsCount = 0;
  }

  getItemsForTcode(key) {
    const k = key.toLowerCase();
    return this.items.filter((i) => i.tcode === k);
  }

  async grabOne(session, key, label) {
    if (!this.enabled || !this.dir) return false;
    if (this.items.length >= this.maxShots) {
      logger.warn('Screenshot limit reached; skipping capture', { key, label, maxShots: this.maxShots });
      return false;
    }
    if (this.labels.has(label)) return false;
    this.labels.add(label);

    try {
      await sleep(500);
      const wnd = topWindow(session);
      try {
        if (wnd.Iconic) wnd.Restore();
      } catch {
        // ignore restore errors
      }
      fs.mkdirSync(this.dir, { recursive: true });
      const seq = this.items.length + 1;
      let filePath = path.join(this.dir, `${this.prefix}${key}_${String(seq).padStart(2, '0')}.png`);
      const ok = grabHardCopy(wnd, filePath);
      if (!ok) {
        logger.warn('HardCopy unavailable for screenshot', { key, label });
        this.notes.push(`HardCopy unavailable for ${key}: ${label}`);
        return false;
      }
      const ext = sniffExt(filePath);
      const realPath = filePath.replace(/\.png$/i, ext);
      if (realPath !== filePath) {
        fs.renameSync(filePath, realPath);
        filePath = realPath;
      }
      filePath = compressShot(filePath);
      this.items.push({
        tcode: key.toLowerCase(),
        label,
        path: filePath,
        filename: path.basename(filePath),
        sequence: seq,
      });
      return true;
    } catch (err) {
      if (isSessionDeadError(err)) throw err;
      logger.warn('Screenshot capture error', { key, label, error: err.message });
      return false;
    }
  }

  async scrollPlan(wnd) {
    const els = await walk(wnd);
    let bestGrid = null;
    for (const g of els) {
      const t = await ga(g, 'Type', '');
      const sub = await ga(g, 'SubType', '');
      if (t === 'GuiShell' && sub === 'GridView') {
        try {
          const n = Number(g.RowCount);
          const v = Number(g.VisibleRowCount);
          if (n > v && v > 0 && (!bestGrid || n > bestGrid.n)) {
            bestGrid = { n, g, v };
          }
        } catch {
          // ignore
        }
      }
    }
    if (bestGrid) {
      let orig = 0;
      try {
        orig = Number(bestGrid.g.firstVisibleRow);
      } catch {
        // ignore
      }
      return {
        kind: 'grid',
        obj: bestGrid.g,
        pos: positions(bestGrid.n - bestGrid.v, bestGrid.v - 1),
        orig,
      };
    }

    let bestList = null;
    const containerTypes = new Set(['GuiUserArea', 'GuiScrollContainer', 'GuiCustomControl', 'GuiSimpleContainer']);
    for (const u of els) {
      if (containerTypes.has(await ga(u, 'Type', ''))) {
        try {
          const sb = u.VerticalScrollbar;
          const mx = Number(sb.Maximum);
          const ps = Number(sb.PageSize);
          if (mx > 0 && (!bestList || mx > bestList.mx)) {
            bestList = { mx, u, ps };
          }
        } catch {
          // ignore
        }
      }
    }
    if (bestList) {
      let orig = 0;
      try {
        orig = Number(bestList.u.VerticalScrollbar.Position);
      } catch {
        // ignore
      }
      return {
        kind: 'list',
        obj: bestList.u,
        pos: positions(bestList.mx, bestList.ps - 1),
        orig,
      };
    }
    return null;
  }

  scrollTo(kind, obj, p) {
    if (kind === 'grid') obj.firstVisibleRow = p;
    else obj.VerticalScrollbar.Position = p;
  }

  async snap(session, label, full = false) {
    if (!this.enabled || !this.dir) return;
    const key = this.currentKey;
    let plan = null;
    if (full) {
      try {
        plan = await this.scrollPlan(topWindow(session));
      } catch (err) {
        if (isSessionDeadError(err)) throw err;
        plan = null;
      }
    }
    if (!plan) {
      await this.grabOne(session, key, label);
      return;
    }
    const shown = plan.pos.slice(0, Math.max(1, this.pages));
    const more = shown.length < plan.pos.length;
    for (let i = 0; i < shown.length; i++) {
      try {
        this.scrollTo(plan.kind, plan.obj, shown[i]);
      } catch {
        break;
      }
      const name =
        shown.length === 1 && !more
          ? label
          : `${label} - part ${i + 1} of ${shown.length}${more && i === shown.length - 1 ? ' (more rows exist: see CSV)' : ''}`;
      await this.grabOne(session, key, name);
    }
    try {
      this.scrollTo(plan.kind, plan.obj, plan.orig);
    } catch {
      // ignore
    }
  }

  async snapTree(session, label, texts, full = false) {
    if (!this.enabled || !this.dir) return false;
    const wnd = topWindow(session);
    const els = await walk(wnd);
    const treeEls = [];
    for (const o of els) {
      if ((await ga(o, 'Type', '')) === 'GuiShell' && (await ga(o, 'SubType', '')) === 'Tree') {
        treeEls.push(o);
      }
    }
    for (const tr of treeEls) {
      const names = new Map();
      try {
        for (const k of comToArray(tr.GetAllNodeKeys())) {
          try {
            const txt = String(tr.GetNodeTextByKey(k) || '').trim().toLowerCase();
            if (!names.has(txt)) names.set(txt, k);
          } catch {
            // ignore
          }
        }
      } catch {
        continue;
      }
      let hits = 0;
      for (const want of texts) {
        const w = want.toLowerCase();
        let k = names.get(w);
        if (!k) {
          for (const [t, kk] of names.entries()) {
            if (t.startsWith(w)) {
              k = kk;
              break;
            }
          }
        }
        if (!k) continue;
        try {
          tr.selectNode(k);
          try {
            tr.doubleClickNode(k);
          } catch {
            // ignore
          }
          await sleep(1000);
          await this.snap(session, `${label} - ${want}`, full);
          hits++;
        } catch {
          continue;
        }
      }
      if (hits) return true;
    }
    return false;
  }
}

module.exports = {
  ScreenshotSession,
  bmpToPngBuffer,
  compressShot,
};
