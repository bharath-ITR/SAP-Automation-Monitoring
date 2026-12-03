const mongoose = require('mongoose');

const reportSchema = new mongoose.Schema(
  {
    executionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', required: true, index: true },
    transactionExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'TransactionExecution', default: null, index: true },
    systemId: { type: String, required: true },
    tcode: { type: String, default: 'ALL', uppercase: true },
    reportType: {
      type: String,
      enum: ['docx', 'docx_mail', 'html', 'txt', 'csv', 'csv_summary', 'zip'],
      required: true,
    },
    title: { type: String, required: true },
    filename: { type: String, required: true },
    filePath: { type: String, required: true },
    mimeType: { type: String, default: 'application/octet-stream' },
    sizeBytes: { type: Number, default: 0 },
    generatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Report', reportSchema);
