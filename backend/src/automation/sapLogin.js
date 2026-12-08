const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const env = require('../config/env');
const logger = require('../utils/logger');
const { winax, getEngine, sleep } = require('./sapConnection');
const { minimizeSapLogonWindow, sendSessionToBackground } = require('./windowHelper');

let popupWatcherInterval = null;

/**
 * Disable SAP GUI scripting warnings in Windows Registry (WarnOnAttach, WarnOnConnection, UserScripting)
 * Uses in-process WScript.Shell COM via winax to avoid spawning cmd.exe / reg.exe (which triggers AV/EDR).
 */
function disableScriptWarnings() {
  if (!winax) return;
  try {
    const shell = new winax.Object('WScript.Shell');
    const regPath = 'HKCU\\Software\\SAP\\SAPGUI Front\\SAP Frontend Server\\Security\\';
    shell.RegWrite(`${regPath}WarnOnAttach`, 0, 'REG_DWORD');
    shell.RegWrite(`${regPath}WarnOnConnection`, 0, 'REG_DWORD');
    shell.RegWrite(`${regPath}UserScripting`, 1, 'REG_DWORD');
    logger.info('SAP GUI scripting warnings switched off (registry via COM).');
  } catch (err) {
    logger.warn('Could not update SAP scripting registry settings via COM.', {
      error: err.message,
    });
  }
}

/**
 * Background safety net: only runs if SAP_POPUP_WATCHER=true (disabled by default to avoid spawning powershell.exe repeatedly).
 */
function startPopupWatcher() {
  if (process.env.SAP_POPUP_WATCHER !== 'true') return;
  if (popupWatcherInterval) return;
  const psScript = `
    Add-Type @"
      using System;
      using System.Runtime.InteropServices;
      using System.Text;
      public class Win32Pop {
        public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWndParent, EnumProc lpEnumFunc, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
        [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
      }
"@
    [Win32Pop]::EnumWindows({
      param($hwnd, $lp)
      if (-not [Win32Pop]::IsWindowVisible($hwnd)) { return $true }
      $sb = New-Object System.Text.StringBuilder 256
      [void][Win32Pop]::GetWindowText($hwnd, $sb, 256)
      if ($sb.ToString().ToLower().Contains("sap gui security")) {
        [Win32Pop]::EnumChildWindows($hwnd, {
          param($ch, $lp2)
          $cls = New-Object System.Text.StringBuilder 64
          $txt = New-Object System.Text.StringBuilder 128
          [void][Win32Pop]::GetClassName($ch, $cls, 64)
          [void][Win32Pop]::GetWindowText($ch, $txt, 128)
          $t = $txt.ToString().Replace("&","").Trim().ToLower()
          if ($cls.ToString() -eq "Button" -and @("allow","permit","ok","yes") -contains $t) {
            [void][Win32Pop]::SendMessage($ch, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
          }
          return $true
        }, [IntPtr]::Zero)
      }
      return $true
    }, [IntPtr]::Zero)
  `;

  popupWatcherInterval = setInterval(() => {
    try {
      const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    } catch {
      // ignore watcher errors
    }
  }, 1500);
}

function stopPopupWatcher() {
  if (popupWatcherInterval) {
    clearInterval(popupWatcherInterval);
    popupWatcherInterval = null;
  }
}

async function waitSession(session, seconds = 30) {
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
    await sleep(250);
  }
}

function exists(session, sid) {
  try {
    session.findById(sid);
    return true;
  } catch {
    return false;
  }
}

function statusBarText(session) {
  try {
    return String(session.findById('wnd[0]/sbar').Text || '').trim();
  } catch {
    return '';
  }
}

/**
 * Read SAP Logon connection entries and direct server host:port mappings from SAPUILandscape.xml
 * (ported from IDS.py).
 */
function readLandscapeInfo() {
  const entries = [];
  const servers = {};
  const candidates = [
    path.join(process.env.APPDATA || '', 'SAP', 'Common', 'SAPUILandscape.xml'),
    path.join(process.env.ProgramData || '', 'SAP', 'Common', 'SAPUILandscape.xml'),
  ];
  for (const filePath of candidates) {
    try {
      if (!filePath || !fs.existsSync(filePath)) continue;
      const xml = fs.readFileSync(filePath, 'utf-8');
      const serviceRe = /<Service\b([^>]*)/gi;
      let m;
      while ((m = serviceRe.exec(xml)) !== null) {
        const attrs = m[1];
        const nameMatch = attrs.match(/\bname="([^"]+)"/i);
        const srvMatch = attrs.match(/\bserver="([^"]+)"/i);
        const name = nameMatch ? nameMatch[1].trim() : '';
        if (name && !entries.includes(name)) entries.push(name);
        if (name && srvMatch && srvMatch[1].includes(':') && !servers[name]) {
          servers[name] = srvMatch[1].trim();
        }
      }
    } catch {
      // ignore unreadable landscape XML
    }
  }
  return { entries, servers };
}

/**
 * Safely wait up to timeoutSec for a session on the opened SAP connection (ported from IDS.py _wait_for_session).
 */
async function waitForConnectionSession(conn, label, timeoutSec = 120) {
  const end = Date.now() + timeoutSec * 1000;
  let lastError = '';
  let tick = 0;

  while (Date.now() < end) {
    try {
      const count = Number(conn.Children.Count || 0);
      if (count > 0) {
        const session = conn.Children(0);
        if (session) return session;
      }
    } catch (err) {
      lastError = String(err.message || err);
    }
    tick++;
    if (tick % 15 === 0) {
      logger.info(`Still waiting for SAP session: ${label}...`, lastError ? { lastError } : undefined);
    }
    await sleep(1000);
  }

  throw new Error(
    `Timeout waiting ${timeoutSec}s for SAP session '${label}'.` +
      (lastError ? ` Last COM error: ${lastError}` : '')
  );
}

/**
 * Log in to SAP GUI using configured credentials (never logged/exposed)
 * @param {object} sapCfg - Optional override { systemId, logonEntry, connectionString, client, user, password, language, saplogonPath }
 * @returns {Promise<{ session: any, openedByUs: boolean, systemInfo: object }>}
 */
async function sapLogin(sapCfg = {}) {
  const cfg = {
    systemId: sapCfg.systemId || '',
    logonEntry: sapCfg.logonEntry || env.sap.logonEntry,
    connectionString: sapCfg.connectionString || env.sap.connectionString,
    saplogonPath: sapCfg.saplogonPath || env.sap.saplogonPath,
    client: sapCfg.client || env.sap.client,
    user: sapCfg.user || env.sap.user,
    password: sapCfg.password || env.sap.password,
    language: sapCfg.language || env.sap.language,
  };

  if (!cfg.user || !cfg.password) {
    throw new Error(
      `Missing SAP user or password for ${cfg.systemId || cfg.logonEntry || 'system'}. Set credentials on the SAP Systems page or in backend .env.`
    );
  }

  disableScriptWarnings();
  startPopupWatcher();

  const app = await getEngine(cfg.saplogonPath);

  // Clean up half-open connections with 0 sessions (ported from IDS.py)
  try {
    const connCount = Number(app.Children.Count || 0);
    for (let i = connCount - 1; i >= 0; i--) {
      const c = app.Children(i);
      if (c && Number(c.Children.Count || 0) === 0) {
        try {
          c.CloseConnection();
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  // Fuzzy-match SAP Logon entry name against SAPUILandscape.xml if needed
  const { entries: landscapeNames, servers: landscapeServers } = readLandscapeInfo();
  const normEntry = (s) => String(s || '').toLowerCase().replace(/[\s_-]+/g, '');
  let targetEntry = cfg.logonEntry;
  if (!cfg.connectionString && landscapeNames.length && !landscapeNames.includes(targetEntry)) {
    const exactCI = landscapeNames.filter((n) => n.toLowerCase() === targetEntry.toLowerCase());
    const exactNorm = landscapeNames.filter((n) => normEntry(n) === normEntry(targetEntry));
    const partial = landscapeNames.filter(
      (n) =>
        n.toLowerCase().includes(targetEntry.toLowerCase()) ||
        targetEntry.toLowerCase().includes(n.toLowerCase()) ||
        normEntry(n).includes(normEntry(targetEntry))
    );
    const near = exactCI.length ? exactCI : exactNorm.length ? exactNorm : partial;
    if (near.length === 1) {
      logger.info(`SAP Logon entry '${targetEntry}' matched landscape entry '${near[0]}'.`);
      targetEntry = near[0];
    }
  }

  // Reuse already logged-in session ONLY if user, client, and system match
  try {
    const connCount = Number(app.Children.Count || 0);
    for (let i = 0; i < connCount; i++) {
      const c = app.Children(i);
      if (c && Number(c.Children.Count || 0) > 0) {
        const existing = c.Children(0);
        const exUser = String(existing.Info.User || '').toUpperCase();
        const exClient = String(existing.Info.Client || '').trim();
        const exSys = String(existing.Info.SystemName || '').toUpperCase();
        const cDesc = String(c.Description || '').trim().toLowerCase();
        const sameUser = exUser === cfg.user.toUpperCase();
        const sameClient = !cfg.client || exClient === String(cfg.client).trim();
        const sameSystem =
          Boolean(cfg.connectionString) ||
          (targetEntry && cDesc === targetEntry.trim().toLowerCase()) ||
          (exSys && (targetEntry.toUpperCase().includes(exSys) || exSys === String(cfg.systemId || '').toUpperCase()));
        if (sameUser && sameClient && sameSystem) {
          logger.info(`Already logged in to SAP (${exSys || targetEntry}) as ${cfg.user}. Reusing session.`);
          return {
            session: existing,
            openedByUs: false,
            systemInfo: extractSystemInfo(existing),
            _refs: [app, c],
          };
        }
      }
    }
  } catch {
    // ignore
  }

  // Build connection attempts: entry first, then direct /H/host/S/port fallback from SAPUILandscape.xml
  const attempts = [];
  if (cfg.connectionString) {
    attempts.push({ label: cfg.connectionString, how: 'string', target: cfg.connectionString });
  } else {
    attempts.push({ label: targetEntry, how: 'entry', target: targetEntry });
    const srv = landscapeServers[targetEntry];
    if (srv) {
      const idx = srv.lastIndexOf(':');
      if (idx > 0) {
        const host = srv.slice(0, idx);
        const port = srv.slice(idx + 1);
        const connStr = `/H/${host}/S/${port}`;
        attempts.push({ label: `${targetEntry} (direct ${connStr})`, how: 'string', target: connStr });
      }
    }
  }

  let conn = null;
  let session = null;
  let lastErr = null;
  for (const att of attempts) {
    logger.info('Opening SAP connection...', { entry: att.label });
    try {
      conn =
        att.how === 'string'
          ? app.OpenConnectionByConnectionString(att.target, true)
          : app.OpenConnection(att.target, true);
      session = await waitForConnectionSession(conn, att.label, 120);
      break;
    } catch (err) {
      lastErr = err;
      logger.warn(`SAP connection attempt failed for '${att.label}': ${err.message}`);
      try {
        if (conn) conn.CloseConnection();
      } catch {
        // ignore
      }
      conn = null;
      session = null;
    }
  }

  if (!session) {
    const hint = landscapeNames.length ? ` Entries found in SAP Logon: ${landscapeNames.join(', ')}` : '';
    const extra =
      lastErr && String(lastErr.message || '').includes('Sapgui Component')
        ? ' Check that the SAP Logon entry name matches SAP GUI on this PC, SAP GUI Scripting is enabled (Options > Accessibility & Scripting), and local.exe & saplogon.exe run at the same privilege level (not one as Admin).'
        : '';
    throw new Error(
      (lastErr ? `Failed opening '${targetEntry}': ${lastErr.message}` : `Could not open SAP connection '${targetEntry}'.`) +
        extra +
        hint
    );
  }

  await waitSession(session);

  if (!exists(session, 'wnd[0]/usr/pwdRSYST-BCODE')) {
    logger.info('No login screen shown (SSO?). Continuing.');
    return {
      session,
      openedByUs: true,
      systemInfo: extractSystemInfo(session),
      _refs: [app, conn],
    };
  }

  try {
    logger.info(`Logging in to SAP client ${cfg.client} as ${cfg.user}...`);
    session.findById('wnd[0]/usr/txtRSYST-MANDT').text = cfg.client;
    session.findById('wnd[0]/usr/txtRSYST-BNAME').text = cfg.user;
    session.findById('wnd[0]/usr/pwdRSYST-BCODE').text = cfg.password;
    session.findById('wnd[0]/usr/txtRSYST-LANGU').text = cfg.language;
    session.findById('wnd[0]').sendVKey(0);
    await waitSession(session);

    // Handle multi-logon or info popups after login
    for (let i = 0; i < 6; i++) {
      if (exists(session, 'wnd[1]/usr/radMULTI_LOGON_OPT2')) {
        logger.info('User already logged in elsewhere: continuing without ending other session.');
        session.findById('wnd[1]/usr/radMULTI_LOGON_OPT2').select();
        session.findById('wnd[1]/tbar[0]/btn[0]').press();
        await waitSession(session);
      } else if (exists(session, 'wnd[1]')) {
        try {
          session.findById('wnd[1]').sendVKey(0);
        } catch {
          break;
        }
        await waitSession(session);
      } else {
        break;
      }
    }

    if (exists(session, 'wnd[0]/usr/pwdRSYST-BCODE')) {
      throw new Error(`SAP login failed: ${statusBarText(session) || 'still on the login screen'}`);
    }
    if (exists(session, 'wnd[1]/usr/pwdRSYST-NCODE') || exists(session, 'wnd[0]/usr/pwdRSYST-NCODE')) {
      throw new Error('SAP asks for a NEW password (expired/initial). Log in manually and change it.');
    }

    const info = extractSystemInfo(session);
    logger.info('SAP login successful', info);
    sendSessionToBackground(session);
    return { session, openedByUs: true, systemInfo: info, _refs: [app, conn] };
  } catch (err) {
    try {
      conn.CloseConnection();
    } catch {
      // ignore
    }
    throw err;
  }
}

function extractSystemInfo(session) {
  try {
    const info = session.Info;
    return {
      systemName: String(info.SystemName || ''),
      client: String(info.Client || ''),
      user: String(info.User || ''),
      host: String(info.ApplicationServer || ''),
      language: String(info.Language || ''),
    };
  } catch {
    return {};
  }
}

/**
 * Safely log off from SAP without hanging
 * @param {any} session
 * @param {boolean} openedByUs
 */
async function sapLogoff(session, openedByUs) {
  stopPopupWatcher();
  if (!session) return;

  if (!openedByUs) {
    try {
      session.findById('wnd[0]/tbar[0]/okcd').text = '/n';
      session.findById('wnd[0]').sendVKey(0);
      logger.info('SAP session was already open before - left logged in (returned to main menu).');
    } catch {
      // ignore
    }
    return;
  }

  try {
    session.Parent.CloseConnection();
    logger.info('Logged off from SAP cleanly.');
  } catch (err) {
    logger.warn('Could not close SAP connection cleanly; it will time out on its own.', { error: err.message });
  }
  minimizeSapLogonWindow();
}

module.exports = {
  sapLogin,
  sapLogoff,
  disableScriptWarnings,
  startPopupWatcher,
  stopPopupWatcher,
  extractSystemInfo,
};
