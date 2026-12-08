const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const logger = require('../utils/logger');
const SapSystem = require('../models/SapSystem');
const AutomationConfig = require('../models/AutomationConfig');
const AutomationExecution = require('../models/AutomationExecution');
const TransactionExecution = require('../models/TransactionExecution');
const TransactionResult = require('../models/TransactionResult');
const Screenshot = require('../models/Screenshot');
const Report = require('../models/Report');
const ExecutionLog = require('../models/ExecutionLog');
const { sapLogin, sapLogoff } = require('../automation/sapLogin');
const { connectExistingSap, isSessionDeadError, isSessionAlive } = require('../automation/sapConnection');
const { sendSessionToBackground } = require('../automation/windowHelper');
const { recover, walk } = require('../automation/sapNavigation');
const { ScreenshotSession } = require('../automation/screenshotCapture');
const { executeTransaction } = require('../automation/transactionExecutor');
const { TRANSACTION_ORDER } = require('../automation/transactions');
const { evaluateOverall, computeHealthScore } = require('../automation/healthEvaluator');
const { generateAllReports } = require('../automation/reportGenerator');
const { sendExecutionEmail } = require('../notifications/emailService');
const { detectRecurringIssues, invalidateRecurringCache, enrichFindingsWithRecurrence } = require('./recurringIssueDetector');
const { decryptSecret } = require('../utils/secretCrypto');
const realtime = require('./realtimeService');

let activeLock = false;

function formatStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function isAutomationRunning() {
  return activeLock;
}

async function ensureDefaultSystem() {
  let sys = await SapSystem.findOne({ systemId: (env.sap.logonEntry || 'SANDBOX').toUpperCase() }).select(
    '+sapUser +sapPasswordEncrypted'
  );
  if (!sys) {
    sys = await SapSystem.create({
      systemId: (env.sap.logonEntry || 'SANDBOX').toUpperCase(),
      name: env.sap.logonEntry || 'SANDBOX',
      environment: 'Sandbox',
      logonEntry: env.sap.logonEntry,
      connectionString: env.sap.connectionString,
      client: env.sap.client,
      language: env.sap.language,
    });
  }
  return sys;
}

/**
 * Run a full SAP automation execution, persisting every transaction, screenshot, report, and log to MongoDB.
 */
async function runAutomation({ triggerType = 'manual', triggeredBy = 'admin', systemId = null, tcodes = null, phrase = 'today' } = {}) {
  if (activeLock) {
    throw new Error('An automation execution is already running. Overlapping executions are prevented.');
  }

  activeLock = true;
  const startedAt = new Date();
  const stamp = formatStamp(startedAt);
  const executionCode = `EXEC-${stamp}`;

  let sapSystem = systemId
    ? await SapSystem.findOne({ systemId: systemId.toUpperCase() }).select('+sapUser +sapPasswordEncrypted')
    : await ensureDefaultSystem();
  if (!sapSystem) sapSystem = await ensureDefaultSystem();

  const config = await AutomationConfig.findOne({ name: 'default' });
  const selectedTcodes = (tcodes && tcodes.length ? tcodes : config?.selectedTcodes || TRANSACTION_ORDER).map((t) =>
    t.toLowerCase()
  );

  const execution = await AutomationExecution.create({
    executionCode,
    triggerType,
    triggeredBy,
    sapSystem: sapSystem._id,
    systemId: sapSystem.systemId,
    systemName: sapSystem.name,
    environment: sapSystem.environment,
    status: 'Running',
    startedAt,
    totalTransactions: selectedTcodes.length,
    outputFolderStamp: stamp,
  });

  realtime.updateState({
    isRunning: true,
    executionId: execution._id.toString(),
    executionCode,
    systemId: sapSystem.systemId,
    status: 'Running',
    currentTcode: 'LOGIN',
    completedCount: 0,
    totalCount: selectedTcodes.length,
    progressPercent: 0,
    logs: [],
    errors: [],
  });

  const emitLog = async (tcode, level, message, txExecId = null) => {
    realtime.pushLog(tcode, level, message);
    try {
      await ExecutionLog.create({
        executionId: execution._id,
        transactionExecutionId: txExecId,
        tcode,
        level,
        message,
      });
    } catch {
      // ignore log persistence errors
    }
  };

  let session = null;
  let sessionRefs = [];
  let openedByUs = false;
  const txResultsForReport = [];

  const acquireSession = async () => {
    if (env.sap.autoLogin) {
      const customPassword = decryptSecret(sapSystem.sapPasswordEncrypted);
      const loginRes = await sapLogin({
        systemId: sapSystem.systemId,
        logonEntry: sapSystem.logonEntry || env.sap.logonEntry,
        connectionString: sapSystem.connectionString || env.sap.connectionString,
        client: sapSystem.client || env.sap.client,
        user: sapSystem.sapUser || env.sap.user,
        password: customPassword || env.sap.password,
        language: sapSystem.language || env.sap.language,
      });
      session = loginRes.session;
      sessionRefs = loginRes._refs || [];
      openedByUs = loginRes.openedByUs;
      execution.sapInfo = loginRes.systemInfo;
      sapSystem.connectionStatus = 'Connected';
      if (loginRes.systemInfo?.host) sapSystem.host = loginRes.systemInfo.host;
      await sapSystem.save();
    } else {
      session = connectExistingSap();
      sapSystem.connectionStatus = 'Connected';
      await sapSystem.save();
    }
    await recover(session);
    sendSessionToBackground(session);
    return session;
  };

  try {
    await emitLog('SYSTEM', 'info', `Starting execution ${executionCode} for ${sapSystem.systemId}`);
    await acquireSession();

    const dateFmt = env.sap.dateFormat || '%d.%m.%Y';
    const shots = new ScreenshotSession({
      enabled: config?.screenshotsEnabled ?? env.output.screenshotsEnabled,
      dir: env.output.getOutFolder('screenshots'),
      prefix: `sap_health_report_${stamp}_`,
      maxShots: env.output.maxShots,
      pages: config?.shotPages || env.output.shotPages,
    });

    let completedCount = 0;
    let successCount = 0;
    let failCount = 0;
    let cancelCount = 0;
    let warningsTotal = 0;
    let criticalTotal = 0;
    const allFindings = [];
    const cancellations = [];

    for (const key of selectedTcodes) {
      const upper = key.toUpperCase();
      execution.currentTcode = upper;
      await execution.save();

      realtime.updateState({
        currentTcode: upper,
        completedCount,
        progressPercent: Math.round((completedCount / Math.max(1, selectedTcodes.length)) * 100),
      });

      const txExec = await TransactionExecution.create({
        executionId: execution._id,
        executionCode,
        sapSystem: sapSystem._id,
        systemId: sapSystem.systemId,
        systemName: sapSystem.name,
        tcode: upper,
        tcodeName: upper,
        status: 'In Progress',
        healthRating: 'Unknown',
        requestPhrase: phrase,
      });

      if (!isSessionAlive(session)) {
        await emitLog(upper, 'warn', 'SAP GUI session disconnected; reconnecting before transaction...');
        await acquireSession();
      }

      let txOut = await executeTransaction({
        key,
        session,
        phrase,
        dateFmt,
        shots,
        onLog: (tc, lvl, msg) => emitLog(tc, lvl, msg, txExec._id),
      });

      if (txOut.status === 'Failed' && isSessionDeadError(txOut.errorMessage)) {
        await emitLog(upper, 'warn', `SAP GUI RPC disconnected (${txOut.errorMessage}); reconnecting and retrying ${upper}...`);
        await acquireSession();
        txOut = await executeTransaction({
          key,
          session,
          phrase,
          dateFmt,
          shots,
          onLog: (tc, lvl, msg) => emitLog(tc, lvl, msg, txExec._id),
        });
      }

      // Persist screenshots
      const savedShotIds = [];
      const savedShotsMeta = [];
      for (const s of txOut.screenshots || []) {
        let sizeBytes = 0;
        try {
          sizeBytes = fs.statSync(s.path).size;
        } catch {
          // ignore
        }
        const shotDoc = await Screenshot.create({
          executionId: execution._id,
          transactionExecutionId: txExec._id,
          systemId: sapSystem.systemId,
          tcode: upper,
          label: s.label,
          filename: s.filename,
          filePath: s.path,
          sizeBytes,
          sequence: s.sequence,
        });
        savedShotIds.push(shotDoc._id);
        savedShotsMeta.push(shotDoc);
      }

      txExec.tcodeName = txOut.tcodeName;
      txExec.description = txOut.description;
      txExec.status = txOut.status;
      txExec.healthRating = txOut.healthRating;
      txExec.startedAt = txOut.startedAt;
      txExec.endedAt = txOut.endedAt;
      txExec.durationMs = txOut.durationMs;
      txExec.retryCount = txOut.retryCount;
      txExec.warningsCount = txOut.warningsCount || 0;
      txExec.errorsCount = txOut.errorsCount || 0;
      txExec.cancellationInfo = txOut.cancellationInfo;
      txExec.errorMessage = txOut.errorMessage;
      txExec.possibleExplanation = txOut.possibleExplanation;
      txExec.summaryText = txOut.summaryText;
      txExec.screenshotIds = savedShotIds;
      await txExec.save();

      const txResultDoc = await TransactionResult.create({
        transactionExecutionId: txExec._id,
        executionId: execution._id,
        tcode: upper,
        extractedMetrics: txOut.extractedMetrics,
        findings: txOut.findings,
        warnings: txOut.warnings || [],
        errors: txOut.errors || [],
        tables: txOut.tables || [],
        rawTexts: txOut.rawTexts || [],
        executionLogs: txOut.logs || [],
      });

      completedCount++;
      if (txOut.status === 'Cancelled') {
        cancelCount++;
        cancellations.push({
          tcode: upper,
          reason: txOut.cancellationInfo?.reason || 'Cancelled',
          source: txOut.cancellationInfo?.source || 'SAP_GUI_CANCELLED',
          cancelledAt: new Date(),
        });
      } else if (txOut.status === 'Failed') {
        failCount++;
      } else {
        successCount++;
      }

      if (txOut.cancellationInfo?.cancelledItemsCount > 0) {
        for (const item of txOut.cancellationInfo.cancelledItems) {
          cancellations.push({
            tcode: upper,
            reason: `${item.type}: ${item.name} (${item.status})`,
            source: `${upper}_DATA`,
            cancelledAt: new Date(),
          });
        }
      }

      warningsTotal += txOut.warningsCount || 0;
      criticalTotal += txOut.errorsCount || 0;
      allFindings.push(...(txOut.findings || []));

      txResultsForReport.push({
        _id: txExec._id,
        _txExecDoc: txExec,
        _txResultDoc: txResultDoc,
        tcode: upper,
        tcodeName: txOut.tcodeName,
        status: txOut.status,
        healthRating: txOut.healthRating,
        durationMs: txOut.durationMs,
        cancellationInfo: txOut.cancellationInfo,
        errorMessage: txOut.errorMessage,
        summaryText: txOut.summaryText,
        findings: txOut.findings || [],
        tables: txOut.tables,
        screenshots: savedShotsMeta,
      });

      realtime.broadcast('transaction_complete', {
        executionId: execution._id,
        tcode: upper,
        status: txOut.status,
        healthRating: txOut.healthRating,
      });
    }

    // Detect recurring issues appearing on 3+ different days in the last 7 days
    await emitLog('SYSTEM', 'info', 'Analyzing recurring issues across the last 7 days...');
    const { recurringMap, top5: topRecurringIssues } = await detectRecurringIssues({
      systemId: sapSystem.systemId,
      lookbackDays: 7,
      forceRefresh: true,
    });

    if (recurringMap.size > 0) {
      allFindings.length = 0;
      warningsTotal = 0;
      criticalTotal = 0;

      for (const item of txResultsForReport) {
        enrichFindingsWithRecurrence(item.findings, item.tcode, recurringMap);
        const warnings = item.findings.filter((f) => f.severity === 'Yellow').map((f) => f.message);
        const errors = item.findings.filter((f) => f.severity === 'Red').map((f) => f.message);
        const newHealth =
          item.status === 'Failed' || item.status === 'Cancelled'
            ? 'Red'
            : evaluateOverall(item.findings);

        const hasRecurring = item.findings.some((f) => f.recurring);
        if (hasRecurring) {
          item.healthRating = newHealth;
          if (item.summaryText) {
            // Reflect [RECURRING] tags in summaryText lines
            item.summaryText = item.findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n');
          }
          if (item._txResultDoc) {
            item._txResultDoc.findings = item.findings;
            item._txResultDoc.warnings = warnings;
            item._txResultDoc.errors = errors;
            await item._txResultDoc.save();
          }
          if (item._txExecDoc) {
            item._txExecDoc.healthRating = newHealth;
            item._txExecDoc.warningsCount = warnings.length;
            item._txExecDoc.errorsCount = errors.length;
            item._txExecDoc.summaryText = item.summaryText;
            await item._txExecDoc.save();
          }
        }

        warningsTotal += warnings.length;
        criticalTotal += errors.length;
        allFindings.push(...item.findings);
      }
    }

    const endedAt = new Date();
    execution.endedAt = endedAt;
    execution.durationMs = endedAt.getTime() - startedAt.getTime();
    execution.completedTransactions = completedCount;
    execution.successfulTransactions = successCount;
    execution.failedTransactions = failCount;
    execution.cancelledTransactions = cancelCount;
    execution.warningsCount = warningsTotal;
    execution.criticalErrorsCount = criticalTotal;
    execution.overallHealth = evaluateOverall(allFindings);
    execution.healthScorePercent = computeHealthScore(txResultsForReport);
    execution.status = failCount === selectedTcodes.length ? 'Failed' : 'Completed';
    execution.currentTcode = '';
    execution.cancellationDetails = cancellations;
    execution.topRecurringIssues = topRecurringIssues;
    await execution.save();

    // Update SapSystem summary
    sapSystem.overallHealth = execution.overallHealth;
    sapSystem.lastExecutionId = execution._id;
    sapSystem.lastExecutionAt = endedAt;
    sapSystem.lastExecutionDurationMs = execution.durationMs;
    sapSystem.lastStats = {
      totalTransactions: selectedTcodes.length,
      successfulTransactions: successCount,
      failedTransactions: failCount,
      cancelledTransactions: cancelCount,
      warningsCount: warningsTotal,
      criticalIssuesCount: criticalTotal,
    };
    await sapSystem.save();

    // Generate reports
    await emitLog('REPORTS', 'info', 'Generating CSV, HTML, TXT, Word (DOCX), and ZIP reports...');
    const reportMetaList = await generateAllReports({
      stamp,
      execution,
      results: txResultsForReport,
      topRecurringIssues,
    });

    const savedReports = [];
    for (const r of reportMetaList) {
      const repDoc = await Report.create({
        executionId: execution._id,
        transactionExecutionId: r.transactionExecutionId || null,
        systemId: sapSystem.systemId,
        tcode: r.tcode,
        reportType: r.reportType,
        title: r.title,
        filename: r.filename,
        filePath: r.filePath,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
      });
      savedReports.push(repDoc);
      if (r.transactionExecutionId && r.reportType === 'csv') {
        await TransactionExecution.findByIdAndUpdate(r.transactionExecutionId, {
          $push: { csvReportIds: repDoc._id },
        });
      }
    }

    // Send email notification
    await sendExecutionEmail({
      execution,
      transactions: txResultsForReport,
      reports: savedReports,
      config,
      topRecurringIssues,
    });

    await emitLog('SYSTEM', 'info', `Execution ${executionCode} completed (${execution.overallHealth}).`);
    realtime.updateState({
      isRunning: false,
      status: execution.status,
      currentTcode: '',
      completedCount,
      progressPercent: 100,
    });

    return execution;
  } catch (err) {
    logger.error('Automation execution failed', { executionCode, error: err.message });
    await emitLog('SYSTEM', 'error', `Execution failed: ${err.message}`);
    execution.status = 'Failed';
    execution.overallHealth = 'Red';
    execution.errorMessage = err.message;
    execution.endedAt = new Date();
    execution.durationMs = execution.endedAt.getTime() - startedAt.getTime();
    await execution.save();

    sapSystem.connectionStatus = 'Error';
    await sapSystem.save();

    realtime.updateState({
      isRunning: false,
      status: 'Failed',
      currentTcode: '',
    });
    throw err;
  } finally {
    if (env.sap.logoffWhenDone && session) {
      await sapLogoff(session, openedByUs);
    }
    sessionRefs = [];
    activeLock = false;
    invalidateRecurringCache();
  }
}

/**
 * Execute automation sequentially across one or more SAP systems (or the default system if none specified).
 */
async function runAutomationForSystems({
  triggerType = 'manual',
  triggeredBy = 'admin',
  systemId = null,
  systemIds = null,
  tcodes = null,
  phrase = 'today',
} = {}) {
  const targets =
    Array.isArray(systemIds) && systemIds.length
      ? [...new Set(systemIds.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))]
      : [systemId || null];

  const results = [];
  for (const targetId of targets) {
    try {
      const exec = await runAutomation({
        triggerType,
        triggeredBy,
        systemId: targetId,
        tcodes,
        phrase,
      });
      results.push(exec);
    } catch (err) {
      logger.error('System automation failed in multi-system run', {
        systemId: targetId || 'DEFAULT',
        error: err.message,
      });
      if (targets.length === 1) throw err;
    }
  }
  return results;
}

module.exports = {
  runAutomation,
  runAutomationForSystems,
  isAutomationRunning,
  ensureDefaultSystem,
};
