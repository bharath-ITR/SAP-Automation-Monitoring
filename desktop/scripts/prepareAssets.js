const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const desktopDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopDir, '..');
const backendDir = path.join(repoRoot, 'backend');
const frontendDir = path.join(repoRoot, 'frontend');
const frontendDist = path.join(frontendDir, 'dist');
const runtimeDir = path.join(desktopDir, 'runtime');
const assetsDir = path.join(desktopDir, 'assets');

function resolveEsbuild() {
  for (const candidate of [
    path.join(backendDir, 'node_modules', 'esbuild'),
    path.join(frontendDir, 'node_modules', 'esbuild'),
  ]) {
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('esbuild');
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

// Pure-JS 256x256 PNG + ICO generator for app & tray icon (brand #f05a28 with pulse glyph)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(tag, body) {
  const t = Buffer.from(tag, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length, 0);
  const combined = Buffer.concat([t, body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crc]);
}

function generateIconPng(size = 256) {
  const rowSize = 1 + size * 4;
  const raw = Buffer.alloc(size * rowSize);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.44;
  const corner = size * 0.22;

  const distToLine = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  const segments = [
    [0.2, 0.54, 0.34, 0.54],
    [0.34, 0.54, 0.42, 0.30],
    [0.42, 0.30, 0.52, 0.72],
    [0.52, 0.72, 0.62, 0.42],
    [0.62, 0.42, 0.69, 0.54],
    [0.69, 0.54, 0.80, 0.54],
  ].map((s) => s.map((v) => v * size));

  const stroke = size * 0.042;

  for (let y = 0; y < size; y++) {
    const rowOff = y * rowSize;
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowOff + 1 + x * 4;
      const dx = Math.max(Math.abs(x - cx) - (r - corner), 0);
      const dy = Math.max(Math.abs(y - cy) - (r - corner), 0);
      const sd = Math.hypot(dx, dy) - corner;

      if (sd > 1.0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const alpha = sd > 0 ? Math.round((1 - sd) * 255) : 255;
      let onPulse = false;
      for (const [x1, y1, x2, y2] of segments) {
        if (distToLine(x, y, x1, y1, x2, y2) <= stroke) {
          onPulse = true;
          break;
        }
      }

      if (onPulse) {
        raw[idx] = 255;
        raw[idx + 1] = 255;
        raw[idx + 2] = 255;
        raw[idx + 3] = alpha;
      } else {
        const grad = (x + y) / (2 * size);
        raw[idx] = Math.round(240 - grad * 22);
        raw[idx + 1] = Math.round(90 - grad * 20);
        raw[idx + 2] = Math.round(40 - grad * 12);
        raw[idx + 3] = alpha;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function wrapPngInIco(pngBuf) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(1, 4); // 1 image

  const dir = Buffer.alloc(16);
  dir[0] = 0; // 256px width
  dir[1] = 0; // 256px height
  dir[2] = 0;
  dir[3] = 0;
  dir.writeUInt16LE(1, 4);
  dir.writeUInt16LE(32, 6);
  dir.writeUInt32LE(pngBuf.length, 8);
  dir.writeUInt32LE(22, 12);

  return Buffer.concat([header, dir, pngBuf]);
}

async function main() {
  if (!fs.existsSync(path.join(frontendDist, 'index.html'))) {
    console.log('Building frontend production bundle...');
    execFileSync('npm.cmd', ['run', 'build'], { cwd: frontendDir, stdio: 'inherit' });
  }

  fs.rmSync(runtimeDir, { recursive: true, force: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  // 1. Bundle backend into runtime/server.bundle.cjs
  console.log('Bundling backend for Electron runtime...');
  const esbuild = resolveEsbuild();
  await esbuild.build({
    entryPoints: [path.join(backendDir, 'src', 'server.js')],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: path.join(runtimeDir, 'server.bundle.cjs'),
    external: ['winax', '@koromix/koffi-*'],
    logLevel: 'info',
  });

  // 2. Copy frontend/dist -> runtime/frontend-dist
  copyDirRecursive(frontendDist, path.join(runtimeDir, 'frontend-dist'));

  // 3. Copy native koffi.node -> runtime/koffi/win32_x64/koffi.node
  const koffiSrc = path.join(
    backendDir,
    'node_modules',
    '@koromix',
    'koffi-win32-x64',
    'win32_x64',
    'koffi.node'
  );
  if (!fs.existsSync(koffiSrc)) {
    throw new Error(`Missing koffi.node at ${koffiSrc}`);
  }
  const koffiDstDir = path.join(runtimeDir, 'koffi', 'win32_x64');
  fs.mkdirSync(koffiDstDir, { recursive: true });
  fs.copyFileSync(koffiSrc, path.join(koffiDstDir, 'koffi.node'));

  // 4. Copy backend/.env -> runtime/embedded.env (fallback when no external .env exists)
  const envSrc = path.join(backendDir, '.env');
  if (fs.existsSync(envSrc)) {
    fs.copyFileSync(envSrc, path.join(runtimeDir, 'embedded.env'));
  }

  // 5. Generate PNG + ICO icons
  const png = generateIconPng(256);
  fs.writeFileSync(path.join(assetsDir, 'icon.png'), png);
  fs.writeFileSync(path.join(assetsDir, 'icon.ico'), wrapPngInIco(png));

  console.log('Desktop runtime assets prepared cleanly.');
}

main().catch((err) => {
  console.error('Failed to prepare desktop assets:', err);
  process.exit(1);
});
