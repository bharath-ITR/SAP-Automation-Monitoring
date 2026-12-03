const { statusMessage, windowTitle } = require('./sapNavigation');

/**
 * Detects whether a SAP transaction execution was cancelled, aborted, or terminated,
 * or whether SAP transaction data itself contains cancelled items (e.g. SM37 cancelled jobs, SM13 cancelled updates).
 */
function detectGuiCancellation(session, error = null) {
  const sbar = session ? statusMessage(session) : '';
  const title = session ? windowTitle(session) : '';
  const errMsg = error ? String(error.message || error) : '';
  const combined = `${sbar} ${title} ${errMsg}`.toLowerCase();

  const cancelPatterns = [
    /transaction .* cancel+ed/,
    /action cancel+ed/,
    /user cancel+ed/,
    /aborted by user/,
    /session terminated/,
    /cancelled by user/,
    /canceled by user/,
    /execution cancelled/,
    /screen cancelled/,
    /f12.*cancel/,
  ];

  const matched = cancelPatterns.some((p) => p.test(combined));
  if (matched) {
    return {
      isCancelled: true,
      reason: sbar || errMsg || 'SAP transaction cancelled during execution',
      source: 'SAP_GUI_CANCELLED',
      cancelledAt: new Date(),
    };
  }
  return { isCancelled: false };
}

/**
 * Inspects parsed transaction output for cancelled SAP items (e.g. SM37 cancelled jobs, SM13 cancelled updates, DBACOCKPIT cancelled backups)
 */
function detectDataCancellations(tcode, rows = []) {
  const upper = String(tcode).toUpperCase();
  const cancelledItems = [];

  for (const r of rows) {
    const vals = Object.entries(r);
    const statusEntry = vals.find(([k]) => /status|state|result/i.test(k));
    const statusVal = statusEntry ? String(statusEntry[1] || '').toLowerCase() : '';

    if (upper === 'SM37' && /cancel|abort/.test(statusVal)) {
      cancelledItems.push({
        type: 'Background Job',
        name: r['Job Name'] || r['JobName'] || Object.values(r)[0] || 'Unknown Job',
        user: r['Created by'] || r['User'] || '',
        date: r['Start Date'] || r['Date'] || '',
        time: r['Start Time'] || r['Time'] || '',
        status: statusEntry[1],
      });
    } else if (upper === 'SM13' && /cancel|termin|err/.test(statusVal)) {
      cancelledItems.push({
        type: 'Update Request',
        name: r['Module'] || r['Function'] || r['TCode'] || 'Update Task',
        user: r['User'] || '',
        date: r['Date'] || '',
        time: r['Time'] || '',
        status: statusEntry[1],
      });
    } else if (upper === 'DBACOCKPIT' && /cancel|abort/.test(statusVal)) {
      cancelledItems.push({
        type: 'Database Backup',
        name: 'DB Backup',
        date: r['Start Date'] || r['Date'] || '',
        status: statusEntry[1],
      });
    }
  }

  return cancelledItems;
}

module.exports = {
  detectGuiCancellation,
  detectDataCancellations,
};
