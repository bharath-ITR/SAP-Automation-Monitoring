const { WebSocketServer } = require('ws');
const logger = require('../utils/logger');

let wss = null;
let currentState = {
  isRunning: false,
  executionId: null,
  executionCode: null,
  systemId: null,
  status: 'Idle',
  currentTcode: '',
  completedCount: 0,
  totalCount: 0,
  progressPercent: 0,
  logs: [],
  errors: [],
};

function initWebSocket(server) {
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    // Send current state immediately on connect
    ws.send(JSON.stringify({ type: 'state', payload: currentState }));
  });
  logger.info('WebSocket server initialized on /ws');
}

function broadcast(type, payload) {
  if (!wss) return;
  const msg = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

function updateState(patch) {
  currentState = { ...currentState, ...patch };
  broadcast('state', currentState);
}

function pushLog(tcode, level, message) {
  const entry = { tcode, level, message, timestamp: new Date().toISOString() };
  currentState.logs = [...currentState.logs.slice(-199), entry];
  if (level === 'error') {
    currentState.errors = [...currentState.errors.slice(-49), entry];
  }
  broadcast('log', entry);
}

function getLiveState() {
  return currentState;
}

module.exports = {
  initWebSocket,
  broadcast,
  updateState,
  pushLog,
  getLiveState,
};
