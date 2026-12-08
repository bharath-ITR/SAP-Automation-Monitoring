const mongoose = require('mongoose');

const automationConfigSchema = new mongoose.Schema(
  {
    name: { type: String, default: 'default', unique: true },
    enabled: { type: Boolean, default: false },
    frequencyType: {
      type: String,
      enum: ['once_daily', 'three_times_daily', 'custom'],
      default: 'once_daily',
    },
    executionTimes: {
      type: [String], // HH:MM 24h format, e.g. ["09:00"] or ["09:00","13:00","18:00"]
      default: ['09:00'],
    },
    daysOfWeek: {
      type: [Number], // 0=Sun .. 6=Sat
      default: [0, 1, 2, 3, 4, 5, 6],
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    systemIds: {
      type: [String], // Target SAP System IDs (empty = default system)
      default: [],
    },
    selectedTcodes: {
      type: [String],
      default: [
        'st06', 'st02', 'sm21', 'st22', 'sm12', 'sm13', 'sm37', 'sm50',
        'sm51', 'sm66', 'sick', 'sp01', 'smq1', 'smq2', 'sm58', 'we02', 'dbacockpit',
      ],
    },
    screenshotsEnabled: { type: Boolean, default: true },
    shotPages: { type: Number, default: 5 },
    mailEnabled: { type: Boolean, default: true },
    mailMode: { type: String, enum: ['graph', 'outlook', 'smtp'], default: 'graph' },
    mailRecipients: { type: [String], default: [] },
    nextScheduledAt: { type: Date, default: null },
    lastTriggeredAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AutomationConfig', automationConfigSchema);
