const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const backendDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendDir, '..');
const frontendDir = path.join(repoRoot, 'frontend');
const frontendDist = path.join(frontendDir, 'dist');
const buildDir = path.join(backendDir, 'build');
const outDir = path.join(repoRoot, 'dist-exe');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

function walkFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      results.push({ full, rel });
    }
  }
  return results;
}

function resolveEsbuild() {
  for (const candidate of [
    path.join(backendDir, 'node_modules', 'esbuild'),
    path.join(frontendDir, 'node_modules', 'esbuild'),
  ]) {
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('esbuild');
}

async function main() {
  if (!fs.existsSync(path.join(frontendDist, 'index.html'))) {
    console.log('Building frontend production bundle...');
    execFileSync('npm.cmd', ['run', 'build'], { cwd: frontendDir, stdio: 'inherit' });
  }

  fs.mkdirSync(buildDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Bundle backend + all JS dependencies into a single CommonJS file
  console.log('Bundling backend with esbuild...');
  const esbuild = resolveEsbuild();
  const bundlePath = path.join(buildDir, 'server.bundle.cjs');
  await esbuild.build({
    entryPoints: [path.join(backendDir, 'src', 'server.js')],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    outfile: bundlePath,
    external: ['winax', '@koromix/koffi-*'],
    logLevel: 'info',
  });

  // 2. Prepare embedded assets (koffi.node + frontend/dist)
  const koffiNodePath = path.join(
    backendDir,
    'node_modules',
    '@koromix',
    'koffi-win32-x64',
    'win32_x64',
    'koffi.node'
  );
  if (!fs.existsSync(koffiNodePath)) {
    throw new Error(`Missing native koffi binary at ${koffiNodePath}`);
  }

  const assets = {
    'koffi.node': koffiNodePath,
  };
  const envSrc = path.join(backendDir, '.env');
  if (fs.existsSync(envSrc)) {
    assets['embedded.env'] = envSrc;
  }
  const manifest = {};

  for (const { full, rel } of walkFiles(frontendDist)) {
    const urlPath = `/${rel}`;
    const assetKey = `frontend/${rel}`;
    const ext = path.extname(rel).toLowerCase();
    assets[assetKey] = full;
    manifest[urlPath] = {
      assetKey,
      contentType: MIME_TYPES[ext] || 'application/octet-stream',
    };
  }
  if (manifest['/index.html']) {
    manifest['/'] = manifest['/index.html'];
  }

  const manifestPath = path.join(buildDir, 'frontend-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  assets['frontend/manifest.json'] = manifestPath;

  const seaConfigPath = path.join(buildDir, 'sea-config.json');
  const seaBlobPath = path.join(buildDir, 'sea-prep.blob');
  fs.writeFileSync(
    seaConfigPath,
    JSON.stringify(
      {
        main: bundlePath,
        output: seaBlobPath,
        disableExperimentalSEAWarning: true,
        useCodeCache: false,
        assets,
      },
      null,
      2
    )
  );

  // 3. Generate SEA blob
  console.log('Generating Node SEA blob...');
  execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], {
    cwd: backendDir,
    stdio: 'inherit',
  });

  // 4. Copy node.exe -> dist-exe/local.exe and inject blob with postject
  const exePath = path.join(outDir, 'local.exe');
  fs.copyFileSync(process.execPath, exePath);

  console.log('Injecting SEA blob into local.exe...');
  const { inject } = require('postject');
  const blob = fs.readFileSync(seaBlobPath);
  await inject(exePath, 'NODE_SEA_BLOB', blob, {
    sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  });

  // 5. Copy .env.example (and .env if present) into dist-exe for ready-to-run folder
  const envExampleSrc = path.join(backendDir, '.env.example');
  if (fs.existsSync(envExampleSrc)) {
    fs.copyFileSync(envExampleSrc, path.join(outDir, '.env.example'));
  }
  const envDest = path.join(outDir, '.env');
  if (fs.existsSync(envSrc) && !fs.existsSync(envDest)) {
    fs.copyFileSync(envSrc, envDest);
  }

  console.log(`Successfully built ${exePath}`);
}

main().catch((err) => {
  console.error('Failed to build local.exe:', err);
  process.exit(1);
});
