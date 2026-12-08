const { recover, clearPopups } = require('./sapNavigation');
const { isSessionAlive } = require('./sapConnection');
const { detectGuiCancellation } = require('./cancellationDetector');
const { TRANSACTION_REGISTRY } = require('./transactions');
const { enrichFindings } = require('./errorKnowledge');
const logger = require('../utils/logger');

/**
 * Execute a single SAP transaction with retry on CNTL_ERROR and full cancellation/error detection.
 */
async function executeTransaction({ key, session, phrase, dateFmt, shots, onLog }) {
  const mod = TRANSACTION_REGISTRY[key.toLowerCase()];
  if (!mod) {
    throw new Error(`Unknown SAP transaction key: ${key}`);
  }

  const logs = [];
  const log = (msg) => {
    const line = `[${new Date().toISOString()}] [${mod.tcode}] ${msg}`;
    logs.push(line);
    if (onLog) onLog(mod.tcode, 'info', msg);
  };

  let retryCount = 0;
  const maxAttempts = 2;
  let lastError = null;
  let result = null;
  let cancellationInfo = { isCancelled: false };

  const startedAt = new Date();

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    shots.startTcode(key);
    await clearPopups(session);
    try {
      result = await mod.run({ session, phrase, dateFmt, shots, log });
      if (!isSessionAlive(session)) {
        throw new Error('SAP GUI session disconnected during transaction (Unknown name: findById)');
      }
      const guiCancel = detectGuiCancellation(session);
      if (guiCancel.isCancelled) {
        cancellationInfo = guiCancel;
      }
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      const errMsg = String(err.message || err);
      const guiCancel = detectGuiCancellation(session, err);
      if (guiCancel.isCancelled) {
        cancellationInfo = guiCancel;
        log(`Transaction cancelled: ${guiCancel.reason}`);
        break;
      }

      if (attempt < maxAttempts && /CNTL_ERROR|CL_GUI_CUSTOM_CONTAINER|E_PENDING/i.test(errMsg)) {
        retryCount++;
        log(`SAP control error encountered (${errMsg}); recovering and retrying...`);
        await recover(session);
        continue;
      }
      log(`Transaction failed: ${errMsg}`);
      logger.error(`[${mod.tcode}] Transaction failed`, { error: errMsg, stack: err.stack });
      break;
    }
  }

  const endedAt = new Date();
  const durationMs = endedAt.getTime() - startedAt.getTime();
  const capturedShots = shots.getItemsForTcode(key);

  if (cancellationInfo.isCancelled) {
    return {
      tcode: mod.tcode,
      tcodeName: mod.name,
      description: mod.description,
      status: 'Cancelled',
      healthRating: 'Red',
      startedAt,
      endedAt,
      durationMs,
      retryCount,
      cancellationInfo: {
        ...cancellationInfo,
        cancelledItemsCount: result?.cancelledItems?.length || 0,
        cancelledItems: result?.cancelledItems || [],
      },
      errorMessage: cancellationInfo.reason,
      possibleExplanation: 'The SAP transaction was cancelled or aborted during GUI execution.',
      summaryText: `CANCELLED: ${cancellationInfo.reason}`,
      findings: enrichFindings(
        [
          {
            severity: 'Red',
            message: `Transaction cancelled: ${cancellationInfo.reason}`,
            errorMessage: cancellationInfo.reason,
            rootCause: 'SAP GUI transaction or underlying ABAP program cancelled/aborted during execution.',
            correctiveAction: 'Inspect SAP GUI status message, check ST22 for runtime dumps and SM21 for system log errors at the same timestamp.',
          },
        ],
        mod.tcode
      ),
      extractedMetrics: result?.extractedMetrics || {},
      tables: result?.tables || [],
      rawTexts: result?.rawTexts || [],
      screenshots: capturedShots,
      logs,
    };
  }

  if (lastError || !result) {
    const errText = lastError ? lastError.message : 'No result returned by transaction module';
    return {
      tcode: mod.tcode,
      tcodeName: mod.name,
      description: mod.description,
      status: 'Failed',
      healthRating: 'Red',
      startedAt,
      endedAt,
      durationMs,
      retryCount,
      cancellationInfo: { isCancelled: false, cancelledItemsCount: 0, cancelledItems: [] },
      errorMessage: errText,
      possibleExplanation: 'Check SAP GUI connection, authorization (SU53), or screen layout changes.',
      summaryText: `FAILED: ${errText}`,
      findings: enrichFindings(
        [
          {
            severity: 'Red',
            message: `Execution failed: ${errText}`,
            errorMessage: errText,
            rootCause: 'SAP transaction execution encountered an error or unexpected SAP GUI screen state.',
            correctiveAction: 'Check SAP GUI connection, user authorizations (SU53), and SM21/ST22 around the execution timestamp.',
          },
        ],
        mod.tcode
      ),
      extractedMetrics: {},
      tables: [],
      rawTexts: [],
      screenshots: capturedShots,
      logs,
    };
  }

  const enrichedFindings = enrichFindings(result.findings || [], mod.tcode);
  const warnings = enrichedFindings.filter((f) => f.severity === 'Yellow').map((f) => f.message);
  const errors = enrichedFindings.filter((f) => f.severity === 'Red').map((f) => f.message);
  const cancelledItems = result.cancelledItems || [];

  return {
    tcode: mod.tcode,
    tcodeName: mod.name,
    description: mod.description,
    status: 'Completed',
    healthRating: result.healthRating || 'Green',
    startedAt,
    endedAt,
    durationMs,
    retryCount,
    warningsCount: warnings.length,
    errorsCount: errors.length,
    warnings,
    errors,
    cancellationInfo: {
      isCancelled: false,
      cancelledItemsCount: cancelledItems.length,
      cancelledItems,
    },
    errorMessage: '',
    possibleExplanation: '',
    summaryText: result.summaryText || '',
    findings: enrichedFindings,
    extractedMetrics: result.extractedMetrics || {},
    tables: result.tables || [],
    rawTexts: result.rawTexts || [],
    screenshots: capturedShots,
    logs,
  };
}

module.exports = {
  executeTransaction,
};
