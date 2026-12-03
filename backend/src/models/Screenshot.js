const mongoose = require('mongoose');

const screenshotSchema = new mongoose.Schema(
  {
    executionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', required: true, index: true },
    transactionExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'TransactionExecution', index: true },
    systemId: { type: String, required: true },
    tcode: { type: String, required: true, uppercase: true },
    label: { type: String, required: true },
    filename: { type: String, required: true },
    filePath: { type: String, required: true },
    mimeType: { type: String, default: 'image/png' },
    sizeBytes: { type: Number, default: 0 },
    sequence: { type: Number, default: 1 },
    capturedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Screenshot', screenshotSchema);
