const mongoose = require('mongoose');

const executionLogSchema = new mongoose.Schema(
  {
    executionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', required: true, index: true },
    transactionExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'TransactionExecution', default: null },
    tcode: { type: String, default: '' },
    level: { type: String, enum: ['info', 'warn', 'error', 'debug'], default: 'info' },
    message: { type: String, required: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

module.exports = mongoose.model('ExecutionLog', executionLogSchema);
