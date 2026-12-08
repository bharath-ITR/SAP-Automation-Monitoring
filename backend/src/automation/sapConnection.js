const { execFileSync, spawn } = require('child_process');
const logger = require('../utils/logger');
const { minimizeSapLogonWindow } = require('./windowHelper');

let winax = null;
try {
  winax = require('winax');
} catch {
  try {
    winax = require('./comBridge');
    logger.info('Loaded built-in koffi COM bridge (comBridge) for SAP GUI automation.');
  } catch (err) {
    logger.warn('Neither winax nor koffi COM bridge could be loaded; SAP COM calls will be unavailable.', {
      error: err.message,
    });
  }
}

/**
 * Sleep helper
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Determine whether an error or message indicates a disconnected/crashed SAP GUI COM session.
 * @param {any} err
 * @returns {boolean}
 */
function isSessionDeadError(err) {
  const msg = err && typeof err === 'object' && 'message' in err ? err.message : err;
  return /0x800706ba|0x80010108|0x800706be|RPC server|remote procedure call failed|disconnected|Unknown name: findById/i.test(
    String(msg || '')
  );
}

/**
 * Check whether the SAP GUI session still responds to findById('wnd[0]').
 * @param {any} session
 * @returns {boolean}
 */
function isSessionAlive(session) {
  if (!session) return false;
  try {
    session.findById('wnd[0]');
    return true;
  } catch {
    return false;
  }
}

const typeCache = new WeakMap();

/**
 * Safely read a COM property, surviving SAP's "data not yet available" (E_PENDING) errors.
 * Caches 'Type' in a WeakMap to avoid redundant cross-process COM calls.
 * @param {any} obj
 * @param {string} prop
 * @param {any} fallback
 * @returns {Promise<any>}
 */
async function ga(obj, prop, fallback = '') {
  if (!obj) return fallback;
  if (prop === 'Type' && typeCache.has(obj)) {
    return typeCache.get(obj);
  }
  for (let i = 0; i < 3; i++) {
    try {
      const val = obj[prop];
      const res = val === undefined || val === null ? fallback : val;
      if (prop === 'Type' && res) {
        typeCache.set(obj, res);
      }
      return res;
    } catch (err) {
      const msg = String(err.message || '');
      if (msg.includes('Unknown name') || msg.includes('DISP_E_UNKNOWNNAME')) {
        return fallback;
      }
      await sleep(300);
    }
  }
  return fallback;
}

/**
 * Get SAP GUI Scripting Engine via winax COM
 */
function getSapGuiScriptingEngine() {
  if (!winax) {
    throw new Error(
      'winax COM bridge is not available. Ensure Visual C++ Build Tools / winax is installed on Windows to automate SAP GUI.'
    );
  }
  const sapGuiAuto = winax.Object('SAPGUI');
  if (!sapGuiAuto) {
    throw new Error('Could not obtain SAPGUI COM object. Is SAP Logon running?');
  }
  const engine = sapGuiAuto.GetScriptingEngine;
  return engine && engine.__comPtr ? engine : typeof engine === 'function' ? engine() : engine;
}

/**
 * Connect to an already open SAP GUI session
 */
function connectExistingSap() {
  const application = getSapGuiScriptingEngine();
  if (!application || application.Children.Count === 0) {
    throw new Error('No SAP connection open. Open SAP GUI and log in first.');
  }
  const connection = application.Children(0);
  if (!connection || connection.Children.Count === 0) {
    throw new Error('No SAP session open. Log in to SAP first.');
  }
  return connection.Children(0);
}

/**
 * Check if a Windows process is running
 * @param {string} exeName
 * @returns {boolean}
 */
function isProcessRunning(exeName = 'saplogon.exe') {
  try {
    const out = execFileSync('tasklist.exe', ['/FI', `IMAGENAME eq ${exeName}`], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    return out.toLowerCase().includes(exeName.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Start SAP Logon if not running and wait for scripting engine
 * @param {string} saplogonPath
 * @param {number} timeoutSec
 */
async function getEngine(saplogonPath, timeoutSec = 90) {
  if (!winax) {
    throw new Error(
      'winax COM bridge is not available. Ensure Visual C++ Build Tools / winax is installed on Windows to automate SAP GUI.'
    );
  }

  // Try connecting to an already-running SAP Logon first (avoids spawning any child process)
  try {
    return getSapGuiScriptingEngine();
  } catch {
    // Not running or not ready yet
  }

  if (!isProcessRunning('saplogon.exe')) {
    logger.info('Starting SAP Logon...');
    const child = spawn(saplogonPath, [], {
      detached: true,
      stdio: 'ignore',
      shell: false,
      windowsHide: true,
    });
    child.unref();
  }

  const end = Date.now() + timeoutSec * 1000;
  let lastErr = null;
  while (Date.now() < end) {
    minimizeSapLogonWindow();
    try {
      const engine = getSapGuiScriptingEngine();
      minimizeSapLogonWindow();
      return engine;
    } catch (err) {
      lastErr = err;
      await sleep(1500);
    }
  }
  throw new Error(
    `SAP GUI scripting engine not reachable (${lastErr ? lastErr.message : 'timeout'}). ` +
      'Is scripting enabled on the server (sapgui/user_scripting = TRUE) and in SAP GUI Options > Accessibility & Scripting?'
  );
}

/**
 * Convert a SAP GuiCollection / SAFEARRAY / iterable COM object into a JS array.
 * @param {any} col
 * @returns {any[]}
 */
function comToArray(col) {
  if (!col) return [];
  if (Array.isArray(col)) return col;
  try {
    const arr = Array.from(col);
    if (arr.length > 0) return arr;
  } catch {
    // not iterable
  }
  const out = [];
  try {
    const count = Number(col.Count !== undefined ? col.Count : col.Length || 0);
    for (let i = 0; i < count; i++) {
      try {
        out.push(col.Item(i));
      } catch {
        out.push(col(i));
      }
    }
  } catch {
    // ignore
  }
  return out;
}

module.exports = {
  winax,
  sleep,
  ga,
  comToArray,
  isSessionDeadError,
  isSessionAlive,
  getSapGuiScriptingEngine,
  connectExistingSap,
  isProcessRunning,
  getEngine,
};
