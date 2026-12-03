const mongoose = require('mongoose');

const transactionResultSchema = new mongoose.Schema(
  {
    transactionExecutionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransactionExecution',
      required: true,
      unique: true,
      index: true,
    },
    executionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', required: true, index: true },
    tcode: { type: String, required: true, uppercase: true },
    extractedMetrics: { type: mongoose.Schema.Types.Mixed, default: {} },
    findings: [
      {
        severity: { type: String, enum: ['Green', 'Yellow', 'Red'] },
        message: String,
        action: String,
        errorMessage: { type: String, default: '' },
        rootCause: { type: String, default: '' },
        correctiveAction: { type: String, default: '' },
        recurring: { type: Boolean, default: false },
        recurringDays: { type: Number, default: 0 },
      },
    ],
    warnings: { type: [String], default: [] },
    errors: { type: [String], default: [] },
    validationResults: {
      passed: { type: Boolean, default: true },
      checks: { type: [mongoose.Schema.Types.Mixed], default: [] },
    },
    tables: [
      {
        title: String,
        headers: [String],
        rows: [[mongoose.Schema.Types.Mixed]],
        rowCount: Number,
      },
    ],
    rawTexts: [
      {
        title: String,
        content: String,
      },
    ],
    beforeState: { type: mongoose.Schema.Types.Mixed, default: null },
    afterState: { type: mongoose.Schema.Types.Mixed, default: null },
    diagnostics: { type: mongoose.Schema.Types.Mixed, default: {} },
    executionLogs: { type: [String], default: [] },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

module.exports = mongoose.model('TransactionResult', transactionResultSchema);
