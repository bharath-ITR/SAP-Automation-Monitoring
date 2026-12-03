const mongoose = require('mongoose');

const transactionExecutionSchema = new mongoose.Schema(
  {
    executionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', required: true, index: true },
    executionCode: { type: String, required: true },
    sapSystem: { type: mongoose.Schema.Types.ObjectId, ref: 'SapSystem' },
    systemId: { type: String, required: true, index: true },
    systemName: { type: String, required: true },
    tcode: { type: String, required: true, uppercase: true, index: true },
    tcodeName: { type: String, required: true },
    description: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Completed', 'Failed', 'Cancelled', 'In Progress', 'Skipped'],
      default: 'In Progress',
      index: true,
    },
    healthRating: {
      type: String,
      enum: ['Green', 'Yellow', 'Red', 'Unknown'],
      default: 'Unknown',
      index: true,
    },
    startedAt: { type: Date, default: Date.now, index: true },
    endedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0 },
    retryCount: { type: Number, default: 0 },
    warningsCount: { type: Number, default: 0 },
    errorsCount: { type: Number, default: 0 },
    cancellationInfo: {
      isCancelled: { type: Boolean, default: false, index: true },
      reason: { type: String, default: '' },
      cancelledBy: { type: String, default: '' },
      cancelledAt: { type: Date, default: null },
      source: { type: String, default: '' }, // 'SAP_TRANSACTION_CANCELLED' | 'JOB_CANCELLED' | 'USER_ABORT' | 'SYSTEM_TERMINATION'
      cancelledItemsCount: { type: Number, default: 0 },
      cancelledItems: { type: [mongoose.Schema.Types.Mixed], default: [] },
    },
    errorMessage: { type: String, default: '' },
    possibleExplanation: { type: String, default: '' },
    summaryText: { type: String, default: '' },
    requestPhrase: { type: String, default: '' },
    screenshotIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Screenshot' }],
    csvReportIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Report' }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('TransactionExecution', transactionExecutionSchema);
