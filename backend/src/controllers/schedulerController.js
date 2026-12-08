const AutomationConfig = require('../models/AutomationConfig');
const EmailNotification = require('../models/EmailNotification');
const { getOrCreateConfig, reloadScheduler } = require('../scheduler/jobScheduler');
const env = require('../config/env');

async function getScheduleConfig(req, res, next) {
  try {
    const config = await getOrCreateConfig();
    res.json({ config });
  } catch (err) {
    next(err);
  }
}

async function updateScheduleConfig(req, res, next) {
  try {
    const {
      enabled,
      frequencyType,
      executionTimes,
      daysOfWeek,
      startDate,
      endDate,
      systemIds,
      systemId,
      selectedTcodes,
      screenshotsEnabled,
      shotPages,
      mailEnabled,
      mailMode,
      mailRecipients,
    } = req.body || {};

    const cfg = await getOrCreateConfig();
    if (enabled !== undefined) cfg.enabled = Boolean(enabled);
    if (frequencyType) cfg.frequencyType = frequencyType;
    if (Array.isArray(executionTimes)) cfg.executionTimes = executionTimes;
    if (Array.isArray(daysOfWeek)) cfg.daysOfWeek = daysOfWeek;
    if (startDate !== undefined) cfg.startDate = startDate ? new Date(startDate) : null;
    if (endDate !== undefined) cfg.endDate = endDate ? new Date(endDate) : null;
    if (Array.isArray(systemIds)) {
      cfg.systemIds = [...new Set(systemIds.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))];
    } else if (systemId !== undefined) {
      const clean = String(systemId || '').trim().toUpperCase();
      cfg.systemIds = clean ? [clean] : [];
    }
    if (Array.isArray(selectedTcodes) && selectedTcodes.length) cfg.selectedTcodes = selectedTcodes;
    if (screenshotsEnabled !== undefined) cfg.screenshotsEnabled = Boolean(screenshotsEnabled);
    if (shotPages !== undefined) cfg.shotPages = Math.max(1, Number(shotPages));
    if (mailEnabled !== undefined) cfg.mailEnabled = Boolean(mailEnabled);
    if (mailMode) cfg.mailMode = mailMode;
    if (Array.isArray(mailRecipients)) cfg.mailRecipients = mailRecipients;

    await cfg.save();
    const reloaded = await reloadScheduler();
    res.json({ config: reloaded });
  } catch (err) {
    next(err);
  }
}

async function getSettings(req, res, next) {
  try {
    const config = await getOrCreateConfig();
    const emailHistory = await EmailNotification.find().sort({ sentAt: -1 }).limit(30).lean();
    res.json({
      config,
      emailHistory,
      sapConfigSummary: {
        logonEntry: env.sap.logonEntry,
        client: env.sap.client,
        language: env.sap.language,
        autoLogin: env.sap.autoLogin,
        // Never expose SAP_USER or SAP_PASSWORD or SMTP_PASSWORD
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getScheduleConfig, updateScheduleConfig, getSettings };
