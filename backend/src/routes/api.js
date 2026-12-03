const express = require('express');
const { authenticate } = require('../middleware/auth');
const authCtrl = require('../controllers/authController');
const dashCtrl = require('../controllers/dashboardController');
const sysCtrl = require('../controllers/systemController');
const execCtrl = require('../controllers/executionController');
const txCtrl = require('../controllers/transactionController');
const schedCtrl = require('../controllers/schedulerController');
const repCtrl = require('../controllers/reportController');

const router = express.Router();

// Health check (public)
router.get('/health', (req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

// Auth
router.post('/auth/login', authCtrl.login);
router.get('/auth/me', authenticate, authCtrl.me);

// Protected API endpoints
router.use(authenticate);

// Dashboard
router.get('/dashboard/overview', dashCtrl.getOverview);

// SAP Systems
router.get('/systems', sysCtrl.listSystems);
router.post('/systems', sysCtrl.createOrUpdateSystem);
router.get('/systems/:id', sysCtrl.getSystemDetail);
router.delete('/systems/:id', sysCtrl.deleteSystem);

// Executions
router.get('/executions', execCtrl.listExecutions);
router.get('/executions/live', execCtrl.getLiveExecution);
router.post('/executions/run', execCtrl.triggerRunNow);
router.get('/executions/:id', execCtrl.getExecutionDetail);

// Transactions
router.get('/transactions', txCtrl.listTransactions);
router.get('/transactions/:id', txCtrl.getTransactionDetail);

// Scheduler & Settings
router.get('/scheduler', schedCtrl.getScheduleConfig);
router.put('/scheduler', schedCtrl.updateScheduleConfig);
router.get('/settings', schedCtrl.getSettings);

// Reports & Screenshots
router.get('/reports', repCtrl.listReports);
router.get('/reports/:id/download', repCtrl.downloadReport);
router.get('/reports/:id/view', repCtrl.viewReportInline);
router.get('/reports/execution/:executionId/zip', repCtrl.downloadExecutionZip);
router.get('/screenshots/:id', repCtrl.serveScreenshot);

module.exports = router;
