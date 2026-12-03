const mongoose = require('mongoose');

const automationExecutionSchema = new mongoose.Schema(
  {
    executionCode: { type: String, required: true, unique: true }, // e.g. EXEC-20261125-120000
    triggerType: { type: String, enum: ['manual', 'scheduled', 'cli'], default: 'manual' },
    triggeredBy: { type: String, default: 'system' },
    sapSystem: { type: mongoose.Schema.Types.ObjectId, ref: 'SapSystem' },
    systemId: { type: String, default: 'SANDBOX' },
    systemName: { type: String, default: 'SANDBOX' },
    environment: { type: String, default: 'Sandbox' },
    sapInfo: {
      systemName: String,
      client: String,
      user: String,
      host: String,
      kernel: String,
    },
    status: {
      type: String,
      enum: ['Running', 'Completed', 'Failed', 'Cancelled', 'Partial'],
      default: 'Running',
      index: true,
    },
    overallHealth: {
      type: String,
      enum: ['Green', 'Yellow', 'Red', 'Unknown'],
      default: 'Unknown',
    },
    startedAt: { type: Date, default: Date.now, index: true },
    endedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0 },
    totalTransactions: { type: Number, default: 0 },
    completedTransactions: { type: Number, default: 0 },
    successfulTransactions: { type: Number, default: 0 },
    failedTransactions: { type: Number, default: 0 },
    cancelledTransactions: { type: Number, default: 0 },
    skippedTransactions: { type: Number, default: 0 },
    warningsCount: { type: Number, default: 0 },
    criticalErrorsCount: { type: Number, default: 0 },
    healthScorePercent: { type: Number, default: 0 },
    currentTcode: { type: String, default: '' },
    errorMessage: { type: String, default: '' },
    outputFolderStamp: { type: String, default: '' },
    cancellationDetails: [
      {
        tcode: String,
        reason: String,
        source: String, // e.g., 'SAP_GUI', 'SM37_JOB', 'SM13_UPDATE', 'EXECUTION_ABORTED'
        cancelledAt: Date,
      },
    ],
    topRecurringIssues: [
      {
        tcode: String,
        message: String,
        errorMessage: String,
        rootCause: String,
        correctiveAction: String,
        severity: String,
        distinctDays: Number,
        totalOccurrences: Number,
        dates: [String],
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('AutomationExecution', automationExecutionSchema);
