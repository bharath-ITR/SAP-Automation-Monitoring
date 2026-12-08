const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { app, BrowserWindow, Tray, Menu, shell, dialog, nativeImage } = require('electron');

let mainWindow = null;
let tray = null;
let backendProc = null;
let isQuitting = false;
let shownTrayHint = false;
let activePort = 5000;
const recentLogs = [];

// Single instance lock: if user clicks the app again while running in background/tray, just reopen dashboard
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showDashboard();
  });
}

function getRuntimeDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'runtime')
    : path.join(__dirname, 'runtime');
}

function getAppBaseDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (app.isPackaged) {
    const exeDir = path.dirname(process.execPath);
    // Avoid writing into protected Program Files directories
    if (exeDir.toLowerCase().includes('program files')) {
      return app.getPath('userData');
    }
    return exeDir;
  }
  return path.resolve(__dirname, '../backend');
}

function readConfiguredPort(baseDir, runtimeDir) {
  if (process.env.PORT && /^\d+$/.test(process.env.PORT)) {
    return parseInt(process.env.PORT, 10);
  }
  const candidates = [
    path.join(baseDir, '.env'),
    path.join(baseDir, 'config.env'),
    path.join(runtimeDir, 'embedded.env'),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const m = fs.readFileSync(file, 'utf8').match(/^PORT\s*=\s*(\d+)/m);
      if (m) return parseInt(m[1], 10);
    } catch {
      // ignore
    }
  }
  return 5000;
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port);
  });
}

async function findFreePort(preferred) {
  if (await isPortAvailable(preferred)) return preferred;
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : preferred;
      srv.close(() => resolve(port));
    });
  });
}

function checkHealth(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, { timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function recordLog(chunk) {
  const text = String(chunk || '').trim();
  if (!text) return;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim()) {
      recentLogs.push(line);
      if (recentLogs.length > 80) recentLogs.shift();
    }
  }
}

function startBackend(runtimeDir, baseDir, port) {
  const bundlePath = path.join(runtimeDir, 'server.bundle.cjs');
  const embeddedEnvPath = path.join(runtimeDir, 'embedded.env');
  const frontendDistPath = path.join(runtimeDir, 'frontend-dist');
  const koffiRoot = runtimeDir;

  backendProc = spawn(process.execPath, [bundlePath], {
    cwd: baseDir,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(port),
      FRONTEND_URL: `http://localhost:${port}`,
      SAP_APP_BASE_DIR: baseDir,
      SAP_EMBEDDED_ENV_PATH: embeddedEnvPath,
      SAP_FRONTEND_DIST: frontendDistPath,
      SAP_KOFFI_ROOT: koffiRoot,
    },
  });

  backendProc.stdout.on('data', recordLog);
  backendProc.stderr.on('data', recordLog);
}

function stopBackend() {
  if (!backendProc || backendProc.killed) return;
  const pid = backendProc.pid;
  try {
    backendProc.kill();
  } catch {
    // ignore
  }
  if (process.platform === 'win32' && pid) {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      // already exited
    }
  }
  backendProc = null;
}

function getLoadingHtml() {
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>SAP Monitoring Platform</title>
<style>
  body { margin:0; height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center;
         font-family:-apple-system,Segoe UI,sans-serif; background:#0e0e10; color:#f4f4f5; }
  .spinner { width:40px; height:40px; border:3px solid #27272a; border-top-color:#f05a28;
             border-radius:50%; animation:spin 0.9s linear infinite; margin-bottom:18px; }
  h2 { margin:0 0 6px; font-size:18px; font-weight:600; }
  p { margin:0; font-size:13px; color:#a1a1aa; }
  @keyframes spin { to { transform:rotate(360deg); } }
</style></head>
<body>
  <div class="spinner"></div>
  <h2>Starting SAP Monitoring Platform...</h2>
  <p>Connecting to MongoDB &amp; initializing scheduler</p>
</body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function showDashboard() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray(baseDir, iconPath) {
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? path.join(__dirname, 'assets', 'icon.png') : icon);
  tray.setToolTip('SAP Monitoring Platform (Running in background)');

  const menu = Menu.buildFromTemplate([
    { label: 'Open Dashboard', click: () => showDashboard() },
    { type: 'separator' },
    {
      label: 'Open Output Folder',
      click: () => {
        const outDir = path.join(baseDir, 'output');
        fs.mkdirSync(outDir, { recursive: true });
        shell.openPath(outDir);
      },
    },
    {
      label: 'Open Logs Folder',
      click: () => {
        const logDir = path.join(baseDir, 'logs');
        fs.mkdirSync(logDir, { recursive: true });
        shell.openPath(logDir);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit SAP Monitoring Platform',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => showDashboard());
  tray.on('double-click', () => showDashboard());
}

async function waitForBackend(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (backendProc && backendProc.exitCode !== null) {
      throw new Error(`Backend exited with code ${backendProc.exitCode}.\n\n${recentLogs.slice(-15).join('\n')}`);
    }
    if (await checkHealth(port)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for backend on port ${port}.\n\n${recentLogs.slice(-15).join('\n')}`);
}

app.whenReady().then(async () => {
  if (!gotLock) return;

  const runtimeDir = getRuntimeDir();
  const baseDir = getAppBaseDir();
  const iconPath = path.join(__dirname, 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'SAP Monitoring Platform',
    icon: iconPath,
    autoHideMenuBar: true,
    backgroundColor: '#0e0e10',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const isLocalAppUrl =
      url.startsWith(`http://localhost:${activePort}`) ||
      url.startsWith(`http://127.0.0.1:${activePort}`);
    if (isLocalAppUrl) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1120,
          height: 780,
          title: 'SAP Report Viewer',
          icon: iconPath,
          autoHideMenuBar: true,
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (tray && !shownTrayHint) {
        shownTrayHint = true;
        tray.displayBalloon({
          title: 'SAP Monitoring Platform',
          content: 'Still running in the background. Right-click the tray icon to open or quit.',
        });
      }
    }
  });

  await mainWindow.loadURL(getLoadingHtml());
  createTray(baseDir, iconPath);

  try {
    const preferredPort = readConfiguredPort(baseDir, runtimeDir);
    activePort = await findFreePort(preferredPort);
    startBackend(runtimeDir, baseDir, activePort);
    await waitForBackend(activePort);
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://localhost:${activePort}`);
    }
  } catch (err) {
    dialog.showErrorBox('SAP Monitoring Platform Failed to Start', err.message || String(err));
    isQuitting = true;
    app.quit();
  }
});

app.on('window-all-closed', (event) => {
  // Keep alive in system tray when window is hidden/closed
  if (!isQuitting) {
    event.preventDefault();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopBackend();
});
