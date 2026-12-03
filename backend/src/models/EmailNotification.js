const mongoose = require('mongoose');

const emailNotificationSchema = new mongoose.Schema(
  {
    executionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', default: null, index: true },
    mode: { type: String, enum: ['graph', 'outlook', 'smtp'], default: 'graph', required: true },
    recipients: { type: [String], required: true },
    subject: { type: String, required: true },
    status: { type: String, enum: ['Sent', 'Failed', 'Skipped'], default: 'Sent' },
    attachments: [{ filename: String, sizeBytes: Number }],
    errorMessage: { type: String, default: '' },
    sentAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('EmailNotification', emailNotificationSchema);
