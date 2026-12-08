const { koffi } = require('./comBridge');

const SW_SHOWMINNOACTIVE = 7;
const HWND_BOTTOM = 1;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;

let api = null;

function getUser32() {
  if (api) return api;
  if (!koffi || process.platform !== 'win32') return null;
  try {
    const user32 = koffi.load('user32.dll');
    api = {
      FindWindowExW: user32.func('uintptr __stdcall FindWindowExW(uintptr hWndParent, uintptr hWndChildAfter, str16 lpszClass, str16 lpszWindow)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(uintptr hWnd, uint16 *lpString, int nMaxCount)'),
      IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(uintptr hWnd)'),
      IsIconic: user32.func('bool __stdcall IsIconic(uintptr hWnd)'),
      ShowWindow: user32.func('bool __stdcall ShowWindow(uintptr hWnd, int nCmdShow)'),
      SetWindowPos: user32.func('bool __stdcall SetWindowPos(uintptr hWnd, uintptr hWndInsertAfter, int X, int Y, int cx, int cy, uint32 uFlags)'),
    };
    return api;
  } catch {
    return null;
  }
}

function readWideText(fn, hwnd, maxChars = 256) {
  const buf = Buffer.alloc(maxChars * 2);
  const len = fn(hwnd, buf, maxChars);
  if (!len || len <= 0) return '';
  return buf.subarray(0, len * 2).toString('utf16le');
}

function toHwnd(rawHandle) {
  if (rawHandle === null || rawHandle === undefined) return 0;
  const n = Number(rawHandle);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Minimize ONLY the SAP Logon launcher pad window (not active SAP GUI session windows)
 * so the launcher doesn't block other apps while keeping SAP automation visible & screenshot-ready.
 */
function minimizeSapLogonWindow() {
  const u32 = getUser32();
  if (!u32) return;
  try {
    let hwnd = 0;
    for (let i = 0; i < 400; i++) {
      hwnd = u32.FindWindowExW(0, hwnd, null, null);
      if (!hwnd) break;
      if (!u32.IsWindowVisible(hwnd)) continue;
      const title = readWideText(u32.GetWindowTextW, hwnd, 256);
      if (/^sap logon/i.test(title) && !u32.IsIconic(hwnd)) {
        u32.ShowWindow(hwnd, SW_SHOWMINNOACTIVE);
      }
    }
  } catch {
    // non-fatal window management error
  }
}

/**
 * Place the SAP GUI session window behind the user's current active window without minimizing it,
 * so the user can keep working in other apps while keeping SAP visible & HardCopy screenshots working.
 */
function sendSessionToBackground(session) {
  const u32 = getUser32();
  if (!u32) return;
  try {
    const wnd = session && session.findById('wnd[0]');
    const hwnd = toHwnd(wnd && wnd.Handle);
    if (hwnd && !u32.IsIconic(hwnd)) {
      u32.SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    }
  } catch {
    // ignore if wnd[0] unavailable
  }
  minimizeSapLogonWindow();
}

module.exports = {
  minimizeSapLogonWindow,
  sendSessionToBackground,
};
