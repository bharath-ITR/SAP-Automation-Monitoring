const mongoose = require('mongoose');

const sapSystemSchema = new mongoose.Schema(
  {
    systemId: { type: String, required: true, unique: true, uppercase: true, trim: true }, // e.g. SANDBOX, PRD, QAS
    name: { type: String, required: true, trim: true },
    environment: { type: String, enum: ['Production', 'QA', 'Development', 'Sandbox'], default: 'Sandbox' },
    logonEntry: { type: String, default: '' },
    connectionString: { type: String, default: '' },
    client: { type: String, default: '800' },
    language: { type: String, default: 'EN' },
    sapUser: { type: String, default: '', trim: true, select: false },
    sapPasswordEncrypted: { type: String, default: '', select: false },
    host: { type: String, default: '' },
    instanceNumber: { type: String, default: '' },
    isEnabled: { type: Boolean, default: true },
    connectionStatus: { type: String, enum: ['Connected', 'Disconnected', 'Unknown', 'Error'], default: 'Unknown' },
    overallHealth: { type: String, enum: ['Green', 'Yellow', 'Red', 'Unknown'], default: 'Unknown' },
    lastExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationExecution', default: null },
    lastExecutionAt: { type: Date, default: null },
    lastExecutionDurationMs: { type: Number, default: 0 },
    lastStats: {
      totalTransactions: { type: Number, default: 0 },
      successfulTransactions: { type: Number, default: 0 },
      failedTransactions: { type: Number, default: 0 },
      cancelledTransactions: { type: Number, default: 0 },
      warningsCount: { type: Number, default: 0 },
      criticalIssuesCount: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SapSystem', sapSystemSchema);
