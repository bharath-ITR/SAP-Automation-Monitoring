const { connectDB } = require('../config/db');
const { runAutomation } = require('../services/automationRunner');
const logger = require('../utils/logger');

async function main() {
  const args = process.argv.slice(2);
  const onlyArg = args.find((a) => a.startsWith('--only='));
  const tcodes = onlyArg ? onlyArg.replace('--only=', '').split(',').map((s) => s.trim()) : null;

  await connectDB();
  const execution = await runAutomation({
    triggerType: 'cli',
    triggeredBy: 'cli',
    tcodes,
  });
  logger.info('CLI run finished', {
    executionCode: execution.executionCode,
    status: execution.status,
    health: execution.overallHealth,
  });
  process.exit(0);
}

main().catch((err) => {
  logger.error('CLI run failed', { error: err.message });
  process.exit(1);
});
