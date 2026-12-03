/**
 * Centralized SAP Error Knowledge Base & Finding Enricher.
 * Ensures non-Green findings carry structured:
 *   - errorMessage: actual SAP error text / code / message
 *   - rootCause: likely technical or functional root cause
 *   - correctiveAction: recommended corrective action (also copied to `action` for compatibility)
 */

const PATTERN_KB = [
  {
    re: /TSV_TNEW_PAGE_ALLOC_FAILED|SYSTEM_NO_ROLL|SYSTEM_NO_TASK_STORAGE|MEMORY_NO_MORE_PAGING|LOAD_NO_ROLL|STORAGE_PARAMETERS_WRONG_SET|no more memory|out of memory|heap|roll area|priv mode/i,
    rootCause: 'SAP work process or application server exhausted extended, roll, paging, or heap memory.',
    correctiveAction: 'Check ST02 buffers/memory usage and SM04/SM50 active users; process data in smaller batches or tune em/initial_size_MB, abap/heap_area_*, and ztta/roll_extension in RZ10.',
  },
  {
    re: /DBSQL_|DBIF_RSQL|SQL error|ORA-\d+|SQLCODE|database|tablespace|backup.*fail/i,
    rootCause: 'Database SQL execution, key constraint, space, or connectivity error reported by the DB layer.',
    correctiveAction: 'Inspect ST22 SQL error text and DBACOCKPIT/DB02 for tablespace usage, locks, or DB alert logs.',
  },
  {
    re: /TIME_OUT|rdisp\/max_wprun_time|running \d+ min/i,
    rootCause: 'Program exceeded the dialog work process runtime limit or is executing an unindexed/unbounded loop.',
    correctiveAction: 'Schedule long-running reports as background jobs (SM36/SM37) or trace slow SQL/ABAP via ST05/SAT.',
  },
  {
    re: /update.*deactivated|update.*(fail|terminat|error)|SM13|V1 error|V2 error/i,
    rootCause: 'SAP asynchronous update (V1/V2) failed or stopped, commonly due to a lock conflict, duplicate key, or ABAP dump.',
    correctiveAction: 'Open SM13 to read the exact module error text, correlate with ST22/SM21 at the same timestamp, and reprocess or reactivate updating.',
  },
  {
    re: /SYSFAIL|CPICERR|tRFC|qRFC|RFC|destination|SM58|SMQ1|SMQ2|gateway|partner|communication/i,
    rootCause: 'RFC/qRFC/tRFC communication or remote function execution failed (unreachable host, authorization error, or remote dump).',
    correctiveAction: 'Test the RFC destination in SM59, inspect LUW/queue error text in SM58/SMQ1/SMQ2, unlock queue if needed, and re-execute.',
  },
  {
    re: /IDoc|WE02|status \d{2}/i,
    rootCause: 'Inbound or outbound IDoc processing failed due to missing master data, partner profile mismatch, or application error.',
    correctiveAction: 'Open the IDoc status record in WE02 for detailed message text, verify partner profile in WE20, fix data, and reprocess via BD87.',
  },
  {
    re: /enqueue|lock held|lock table|SM12/i,
    rootCause: 'Database/enqueue lock was held too long by an active process or orphaned by an aborted session.',
    correctiveAction: 'Verify user/process activity in SM04/SM66; if the holding session no longer exists, delete the stale lock in SM12.',
  },
  {
    re: /spool|SP01|printer|output device|SPAD/i,
    rootCause: 'Spool output request failed due to offline output device, incorrect device type, or spool server bottleneck.',
    correctiveAction: 'Check device definition and host spool status in SPAD, inspect spool work processes in SM50, and reprint from SP01.',
  },
  {
    re: /authori[sz]ation|no authority|SU53|logon.*fail|locked/i,
    rootCause: 'User lacks required SAP authorization objects or account is locked/has invalid credentials.',
    correctiveAction: 'Run SU53 for the affected user to identify missing authorization objects, or check user lock status in SU01/SM20.',
  },
  {
    re: /file system|disk full|no space|cannot (open|write)|%\s*full/i,
    rootCause: 'Operating system filesystem or database storage volume is near or at full capacity or lacks write permissions.',
    correctiveAction: 'Free disk space or extend the filesystem/tablespace immediately before SAP processes halt.',
  },
  {
    re: /canceled|aborted|SM37/i,
    rootCause: 'Background job terminated abnormally (exception, short dump, missing variant/input, or cancelled manually).',
    correctiveAction: 'Open SM37 > Job Log for the exact error message and check ST22/SM21 around the job end timestamp.',
  },
  {
    re: /CNTL_ERROR|0x800|COM |not reachable|failed/i,
    rootCause: 'SAP GUI / COM automation or transaction screen execution encountered an unexpected screen or control error.',
    correctiveAction: 'Verify SAP GUI scripting settings, connection stability, and user authorization (SU53) for the transaction.',
  },
  {
    re: /hit ratio|free space|free directory|swaps|buffer/i,
    rootCause: 'SAP table/program buffer is undersized or experiencing excessive object swaps, degrading response times.',
    correctiveAction: 'Review ST02 buffer history and increase corresponding buffer size/directory profile parameters in RZ10.',
  },
  {
    re: /server .* is '|application server/i,
    rootCause: 'An SAP application server instance is inactive, stopped, or unreachable by the message server.',
    correctiveAction: 'Check SM51, dispatcher/work process traces (ST11), and OS process status; restart the application server instance if needed.',
  },
  {
    re: /CPU used|physical memory|swap used|busy|on hold|restarted \d+ time/i,
    rootCause: 'High OS/SAP work process utilization, memory pressure, or repeated work process restarts.',
    correctiveAction: 'Check SM50/SM66/ST06 for resource-intensive jobs or users and review dev_w* / dev_disp traces in ST11.',
  },
  {
    re: /SICK|inconsisten|mismatch|not (compatible|supported)/i,
    rootCause: 'SAP installation check (SICK) detected kernel, database, or environment configuration inconsistencies.',
    correctiveAction: 'Review full SICK output and SAP Notes for kernel/DB patch compatibility.',
  },
];

function inferFromKnowledgeBase(text) {
  const s = String(text || '');
  for (const entry of PATTERN_KB) {
    if (entry.re.test(s)) {
      return { rootCause: entry.rootCause, correctiveAction: entry.correctiveAction };
    }
  }
  return { rootCause: '', correctiveAction: '' };
}

/**
 * Enrich a single finding object in place / return normalized copy.
 */
function enrichFinding(f, tcode = '') {
  if (!f || f.severity === 'Green') return f;

  const combined = `${tcode} ${f.errorMessage || ''} ${f.message || ''} ${f.action || ''}`;
  const kb = inferFromKnowledgeBase(combined);

  const errorMessage = f.errorMessage || f.message || '';
  const rootCause = f.rootCause || kb.rootCause || '';
  const correctiveAction = f.correctiveAction || f.action || kb.correctiveAction || '';
  const action = f.action || correctiveAction;

  return {
    ...f,
    errorMessage,
    rootCause,
    correctiveAction,
    action,
  };
}

function enrichFindings(findings = [], tcode = '') {
  return (findings || []).map((f) => enrichFinding(f, tcode));
}

module.exports = {
  inferFromKnowledgeBase,
  enrichFinding,
  enrichFindings,
};
