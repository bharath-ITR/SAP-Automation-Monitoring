const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const { sea, isSea, isPackaged, appBaseDir } = require('../utils/runtimePaths');

// Load external .env / config.env next to executable (highest priority), then embedded SEA .env fallback
const backendEnv = path.join(appBaseDir, '.env');
const altConfigEnv = path.join(appBaseDir, 'config.env');
const legacyEnv = isPackaged
  ? path.join(appBaseDir, 'sap_agent.env')
  : path.resolve(__dirname, '../../../../sap_agent.env');

if (fs.existsSync(backendEnv)) {
  dotenv.config({ path: backendEnv });
}
if (fs.existsSync(altConfigEnv)) {
  dotenv.config({ path: altConfigEnv, override: false });
}
if (isSea) {
  try {
    const rawEmbedded = sea.getAsset('embedded.env', 'utf8');
    const parsed = dotenv.parse(rawEmbedded);
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // no embedded.env asset present
  }
} else if (process.env.SAP_EMBEDDED_ENV_PATH && fs.existsSync(process.env.SAP_EMBEDDED_ENV_PATH)) {
  dotenv.config({ path: process.env.SAP_EMBEDDED_ENV_PATH, override: false });
}
if (fs.existsSync(legacyEnv)) {
  dotenv.config({ path: legacyEnv, override: false });
}

const rootDir = appBaseDir;
const outputDir = path.isAbsolute(process.env.OUTPUT_DIR || '')
  ? process.env.OUTPUT_DIR
  : path.resolve(rootDir, process.env.OUTPUT_DIR || 'output');

function getOutFolder(kind) {
  const map = {
    screenshots: process.env.SCREENSHOTS_FOLDER || '1_screenshots',
    csv: process.env.CSV_FOLDER || '2_csv',
    reports: process.env.REPORTS_FOLDER || '3_reports',
    logs: process.env.LOGS_FOLDER || 'logs',
  };
  const sub = map[kind] || kind;
  const full = path.isAbsolute(sub) ? sub : path.join(outputDir, sub);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

module.exports = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sap_monitoring',
  jwt: {
    secret: process.env.JWT_SECRET || 'sap_monitoring_dev_secret_change_me',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@sapmonitor.local',
    password: process.env.ADMIN_PASSWORD || 'Admin@123',
  },
  sap: {
    autoLogin: String(process.env.SAP_AUTO_LOGIN || 'true').toLowerCase() === 'true',
    logonEntry: process.env.SAP_LOGON_ENTRY || 'SANDBOX',
    connectionString: process.env.SAP_CONNECTION_STRING || '',
    saplogonPath: process.env.SAP_SAPLOGON_PATH || 'C:\\Program Files (x86)\\SAP\\FrontEnd\\SAPgui\\saplogon.exe',
    client: process.env.SAP_CLIENT || '800',
    user: process.env.SAP_USER || '',
    password: process.env.SAP_PASSWORD || '',
    language: process.env.SAP_LANGUAGE || 'EN',
    logoffWhenDone: String(process.env.SAP_LOGOFF_WHEN_DONE || 'true').toLowerCase() === 'true',
    dateFormat: process.env.SAP_DATE_FORMAT || '',
  },
  output: {
    root: outputDir,
    getOutFolder,
    screenshotsEnabled: String(process.env.SCREENSHOTS_ENABLED || 'true').toLowerCase() !== 'false',
    shotPages: Math.max(1, parseInt(process.env.SHOT_PAGES || '5', 10)),
    maxShots: Math.max(1, parseInt(process.env.MAX_SHOTS || '40', 10)),
    wordDetails: String(process.env.WORD_DETAILS || 'false').toLowerCase() === 'true',
    mailScreenshots: String(process.env.MAIL_SCREENSHOTS || 'true').toLowerCase() !== 'false',
  },
  mail: {
    sendMail: String(process.env.SEND_MAIL || 'true').toLowerCase() === 'true',
    mode: 'graph',
    to: process.env.MAIL_TO || '',
    from: process.env.EMAIL_SENDER_ADDRESS || 'noreply@itradiant.com',
    senderAddress: process.env.EMAIL_SENDER_ADDRESS || 'noreply@itradiant.com',
    graphApiBaseUrl: (process.env.GRAPH_API_BASE_URL || 'https://graph.microsoft.com/v1.0').replace(/\/+$/, ''),
    oauth: {
      clientId: process.env.OAUTH_CLIENT_ID || '',
      clientSecret: process.env.OAUTH_CLIENT_SECRET || '',
      tenantId: process.env.OAUTH_TENANT_ID || '',
    },
    azureAd: {
      tenantId: process.env.AZURE_AD_TENANT_ID || '',
      clientId: process.env.AZURE_AD_CLIENT_ID || '',
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET || '',
    },
    maxTotalMb: parseFloat(process.env.MAIL_MAX_TOTAL_MB || '3'),
    attachHtml: String(process.env.MAIL_ATTACH_HTML || 'false').toLowerCase() === 'true',
  },
  ollama: {
    host: (process.env.OLLAMA_HOST || 'http://localhost:11434').replace('0.0.0.0', 'localhost').replace(/\/+$/, ''),
    model: process.env.OLLAMA_MODEL || '',
  },
};
