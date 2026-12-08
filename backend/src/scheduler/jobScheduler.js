const cron = require('node-cron');
const AutomationConfig = require('../models/AutomationConfig');
const { runAutomationForSystems, isAutomationRunning } = require('../services/automationRunner');
const logger = require('../utils/logger');

let activeTasks = [];

function computeNextRunDate(cfg) {
  if (!cfg || !cfg.enabled || !cfg.executionTimes?.length) return null;
  const now = new Date();
  const candidates = [];

  for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    if (cfg.daysOfWeek?.length && !cfg.daysOfWeek.includes(d.getDay())) continue;
    if (cfg.startDate && d < new Date(new Date(cfg.startDate).setHours(0, 0, 0, 0))) continue;
    if (cfg.endDate && d > new Date(new Date(cfg.endDate).setHours(23, 59, 59, 999))) continue;

    for (const hhmm of cfg.executionTimes) {
      const [hh, mm] = hhmm.split(':').map(Number);
      if (Number.isNaN(hh) || Number.isNaN(mm)) continue;
      const candidate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
      if (candidate > now) candidates.push(candidate);
    }
  }
  candidates.sort((a, b) => a - b);
  return candidates[0] || null;
}

async function getOrCreateConfig() {
  let cfg = await AutomationConfig.findOne({ name: 'default' });
  if (!cfg) {
    cfg = await AutomationConfig.create({
      name: 'default',
      enabled: false,
      frequencyType: 'once_daily',
      executionTimes: ['09:00'],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    });
  }
  return cfg;
}

async function reloadScheduler() {
  for (const t of activeTasks) {
    t.stop();
  }
  activeTasks = [];

  const cfg = await getOrCreateConfig();
  cfg.nextScheduledAt = computeNextRunDate(cfg);
  await cfg.save();

  if (!cfg.enabled) {
    logger.info('Automation scheduler is disabled.');
    return cfg;
  }

  const dow = cfg.daysOfWeek?.length ? cfg.daysOfWeek.join(',') : '*';
  for (const hhmm of cfg.executionTimes) {
    const [hh, mm] = hhmm.split(':').map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) continue;
    const expr = `${mm} ${hh} * * ${dow}`;
    const task = cron.schedule(expr, async () => {
      const freshCfg = await AutomationConfig.findOne({ name: 'default' });
      if (!freshCfg || !freshCfg.enabled) return;

      const now = new Date();
      if (freshCfg.startDate && now < new Date(freshCfg.startDate)) return;
      if (freshCfg.endDate && now > new Date(freshCfg.endDate)) return;

      if (isAutomationRunning()) {
        logger.warn('Scheduled execution skipped because an automation run is already in progress.');
        return;
      }

      const targets = freshCfg.systemIds?.length ? freshCfg.systemIds : [null];
      logger.info(`Triggering scheduled automation (${hhmm})`, {
        systems: targets.map((s) => s || 'default'),
      });
      freshCfg.lastTriggeredAt = now;
      freshCfg.nextScheduledAt = computeNextRunDate(freshCfg);
      await freshCfg.save();

      runAutomationForSystems({
        triggerType: 'scheduled',
        triggeredBy: `scheduler (${hhmm})`,
        systemIds: freshCfg.systemIds,
        tcodes: freshCfg.selectedTcodes,
      }).catch((err) => logger.error('Scheduled automation error', { error: err.message }));
    });
    activeTasks.push(task);
  }

  logger.info(`Scheduler loaded with ${activeTasks.length} cron job(s). Next run: ${cfg.nextScheduledAt}`);
  return cfg;
}

module.exports = {
  getOrCreateConfig,
  reloadScheduler,
  computeNextRunDate,
};
