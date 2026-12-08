const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const logger = require('./utils/logger');
const { sea, isSea } = require('./utils/runtimePaths');
const apiRoutes = require('./routes/api');
const { errorHandler } = require('./middleware/errorHandler');
const { initWebSocket } = require('./services/realtimeService');
const { ensureAdminSeed } = require('./controllers/authController');
const { ensureDefaultSystem } = require('./services/automationRunner');
const { reloadScheduler } = require('./scheduler/jobScheduler');

function mountFrontendStatic(app) {
  if (isSea) {
    let manifest = {};
    try {
      manifest = JSON.parse(sea.getAsset('frontend/manifest.json', 'utf8'));
    } catch (err) {
      logger.warn('Embedded frontend manifest not found in executable.', { error: err.message });
      return;
    }

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      const entry = manifest[req.path] || manifest['/index.html'];
      if (!entry) return next();
      const buf = Buffer.from(sea.getRawAsset(entry.assetKey));
      res.setHeader('Content-Type', entry.contentType);
      if (req.path.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
      return res.send(buf);
    });
    return;
  }

  const distDir = process.env.SAP_FRONTEND_DIST
    ? path.resolve(process.env.SAP_FRONTEND_DIST)
    : path.resolve(__dirname, '../../frontend/dist');
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      return res.sendFile(indexHtml);
    });
  }
}

async function bootstrap() {
  await connectDB();
  await ensureAdminSeed();
  await ensureDefaultSystem();
  await reloadScheduler();

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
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
  mountFrontendStatic(app);
  app.use(errorHandler);

  const server = http.createServer(app);
  initWebSocket(server);

  server.listen(env.port, () => {
    logger.info(`SAP Monitoring Platform listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  logger.error('Failed to start backend server', { error: err.message });
  process.exit(1);
});
