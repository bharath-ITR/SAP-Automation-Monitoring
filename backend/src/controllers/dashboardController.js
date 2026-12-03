const SapSystem = require('../models/SapSystem');
const AutomationExecution = require('../models/AutomationExecution');
const TransactionExecution = require('../models/TransactionExecution');
const AutomationConfig = require('../models/AutomationConfig');
const { getLiveState } = require('../services/realtimeService');
const { detectRecurringIssues } = require('../services/recurringIssueDetector');

async function getOverview(req, res, next) {
  try {
    const [systems, latestExecution, totalExecutions, txStats, config, recentExecutions, recentTransactions, recurringData] = await Promise.all([
      SapSystem.find().sort({ systemId: 1 }).lean(),
      AutomationExecution.findOne().sort({ startedAt: -1 }).lean(),
      AutomationExecution.countDocuments(),
      TransactionExecution.aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0] } },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'Failed'] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
            warnings: { $sum: { $ifNull: ['$warningsCount', 0] } },
          },
        },
      ]),
      AutomationConfig.findOne({ name: 'default' }).lean(),
      AutomationExecution.find()
        .sort({ startedAt: -1 })
        .limit(150)
        .select('executionCode startedAt durationMs overallHealth healthScorePercent successfulTransactions failedTransactions cancelledTransactions totalTransactions warningsCount criticalErrorsCount status')
        .lean(),
      TransactionExecution.find()
        .sort({ startedAt: -1 })
        .limit(120)
        .select('_id executionId executionCode systemId tcode tcodeName status healthRating durationMs warningsCount errorsCount startedAt')
        .lean(),
      detectRecurringIssues({ lookbackDays: 7 }),
    ]);

    const greenSystems = systems.filter((s) => s.overallHealth === 'Green').length;
    const yellowSystems = systems.filter((s) => s.overallHealth === 'Yellow').length;
    const redSystems = systems.filter((s) => s.overallHealth === 'Red').length;

    const agg = txStats[0] || { total: 0, completed: 0, failed: 0, cancelled: 0, warnings: 0 };

    // Latest transactions for quick inspection
    const latestTransactions = latestExecution
      ? await TransactionExecution.find({ executionId: latestExecution._id }).sort({ startedAt: 1 }).lean()
      : [];

    // Health distribution by TCode across recent executions
    const tcodeHealth = await TransactionExecution.aggregate([
      {
        $group: {
          _id: '$tcode',
          total: { $sum: 1 },
          green: { $sum: { $cond: [{ $eq: ['$healthRating', 'Green'] }, 1, 0] } },
          yellow: { $sum: { $cond: [{ $eq: ['$healthRating', 'Yellow'] }, 1, 0] } },
          red: { $sum: { $cond: [{ $eq: ['$healthRating', 'Red'] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    res.json({
      kpis: {
        totalSystems: systems.length,
        totalExecutions,
        totalTransactions: agg.total,
        successfulTransactions: agg.completed,
        failedTransactions: agg.failed,
        cancelledTransactions: agg.cancelled,
        totalWarnings: agg.warnings || 0,
        greenSystems,
        yellowSystems,
        redSystems,
        lastExecutionAt: latestExecution?.startedAt || null,
        lastExecutionStatus: latestExecution?.status || 'Never Run',
        lastExecutionDurationMs: latestExecution?.durationMs || 0,
        nextScheduledAt: config?.enabled ? config.nextScheduledAt : null,
        overallHealthPercent: latestExecution?.healthScorePercent ?? 0,
      },
      liveState: getLiveState(),
      systems,
      latestExecution,
      latestTransactions,
      recentExecutions: recentExecutions.reverse(),
      recentTransactions: recentTransactions.reverse(),
      tcodeHealth,
      topRecurringIssues: recurringData.top5 || [],
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getOverview };
