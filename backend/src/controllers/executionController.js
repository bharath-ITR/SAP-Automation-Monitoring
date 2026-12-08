const AutomationExecution = require('../models/AutomationExecution');
const TransactionExecution = require('../models/TransactionExecution');
const ExecutionLog = require('../models/ExecutionLog');
const Report = require('../models/Report');
const Screenshot = require('../models/Screenshot');
const { runAutomationForSystems, isAutomationRunning } = require('../services/automationRunner');
const { getLiveState } = require('../services/realtimeService');

async function listExecutions(req, res, next) {
  try {
    const { systemId, status, health, from, to, tcode, page = 1, limit = 20 } = req.query;
    const filter = {};
    if (systemId) filter.systemId = systemId.toUpperCase();
    if (status) filter.status = status;
    if (health) filter.overallHealth = health;
    if (from || to) {
      filter.startedAt = {};
      if (from) filter.startedAt.$gte = new Date(from);
      if (to) filter.startedAt.$lte = new Date(to);
    }

    if (tcode) {
      const txIds = await TransactionExecution.distinct('executionId', { tcode: tcode.toUpperCase() });
      filter._id = { $in: txIds };
    }

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [executions, total] = await Promise.all([
      AutomationExecution.find(filter).sort({ startedAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      AutomationExecution.countDocuments(filter),
    ]);

    res.json({ executions, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
  } catch (err) {
    next(err);
  }
}

async function getExecutionDetail(req, res, next) {
  try {
    const execution = await AutomationExecution.findById(req.params.id).lean();
    if (!execution) return res.status(404).json({ error: 'Execution not found' });

    const [transactions, reports, screenshots, logs] = await Promise.all([
      TransactionExecution.find({ executionId: execution._id }).sort({ startedAt: 1 }).lean(),
      Report.find({ executionId: execution._id }).sort({ reportType: 1 }).lean(),
      Screenshot.find({ executionId: execution._id }).sort({ sequence: 1 }).lean(),
      ExecutionLog.find({ executionId: execution._id }).sort({ timestamp: 1 }).limit(500).lean(),
    ]);

    res.json({ execution, transactions, reports, screenshots, logs });
  } catch (err) {
    next(err);
  }
}

async function triggerRunNow(req, res, next) {
  try {
    if (isAutomationRunning()) {
      return res.status(409).json({ error: 'Automation is already running' });
    }
    const { systemId, systemIds, tcodes, phrase } = req.body || {};

    // Run asynchronously so HTTP request returns immediately while WebSocket streams progress
    runAutomationForSystems({
      triggerType: 'manual',
      triggeredBy: req.user?.email || 'admin',
      systemId,
      systemIds,
      tcodes,
      phrase: phrase || 'today',
    }).catch(() => {});

    res.status(202).json({ message: 'Automation execution started', liveState: getLiveState() });
  } catch (err) {
    next(err);
  }
}

async function getLiveExecution(req, res) {
  res.json({ liveState: getLiveState(), isRunning: isAutomationRunning() });
}

module.exports = {
  listExecutions,
  getExecutionDetail,
  triggerRunNow,
  getLiveExecution,
};
