const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const logger = require('./utils/logger');
const apiRoutes = require('./routes/api');
const { errorHandler } = require('./middleware/errorHandler');
const { initWebSocket } = require('./services/realtimeService');
const { ensureAdminSeed } = require('./controllers/authController');
const { ensureDefaultSystem } = require('./services/automationRunner');
const { reloadScheduler } = require('./scheduler/jobScheduler');

async function bootstrap() {
  await connectDB();
  await ensureAdminSeed();
  await ensureDefaultSystem();
  await reloadScheduler();

  const app = express();
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.frontendUrl, credentials: true }));
  app.use(express.json({ limit: '2mb' }));

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', limiter);

  app.use('/api', apiRoutes);
  app.use(errorHandler);

  const server = http.createServer(app);
  initWebSocket(server);

  server.listen(env.port, () => {
    logger.info(`SAP Monitoring Backend listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  logger.error('Failed to start backend server', { error: err.message });
  process.exit(1);
});
