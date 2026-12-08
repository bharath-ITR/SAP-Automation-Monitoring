const path = require('path');

let sea = null;
try {
  sea = require('node:sea');
} catch {
  sea = null;
}

const isSea = Boolean(sea && typeof sea.isSea === 'function' && sea.isSea());
const isPkg = Boolean(process.pkg);
const isPackaged = isSea || isPkg || Boolean(process.env.SAP_APP_BASE_DIR);

// In packaged mode (Node SEA, pkg, or Electron host), writable folders (.env, output/, logs/)
// resolve from SAP_APP_BASE_DIR (if provided by Electron) or alongside process.execPath.
const appBaseDir = process.env.SAP_APP_BASE_DIR
  ? path.resolve(process.env.SAP_APP_BASE_DIR)
  : isSea || isPkg
    ? path.dirname(process.execPath)
    : path.resolve(__dirname, '../..');

module.exports = {
  sea,
  isSea,
  isPkg,
  isPackaged,
  appBaseDir,
};
