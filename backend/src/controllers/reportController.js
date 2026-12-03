const fs = require('fs');
const path = require('path');
const Report = require('../models/Report');
const Screenshot = require('../models/Screenshot');
const AutomationExecution = require('../models/AutomationExecution');
const { createZipArchive } = require('../automation/reportGenerator');
const env = require('../config/env');

async function listReports(req, res, next) {
  try {
    const { executionId, systemId, tcode, reportType, page = 1, limit = 50 } = req.query;
    const filter = {};
    if (executionId) filter.executionId = executionId;
    if (systemId) filter.systemId = systemId.toUpperCase();
    if (tcode) filter.tcode = tcode.toUpperCase();
    if (reportType) filter.reportType = reportType;

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [reports, total] = await Promise.all([
      Report.find(filter).sort({ generatedAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Report.countDocuments(filter),
    ]);
    res.json({ reports, total });
  } catch (err) {
    next(err);
  }
}

async function downloadReport(req, res, next) {
  try {
    const rep = await Report.findById(req.params.id).lean();
    if (!rep || !fs.existsSync(rep.filePath)) {
      return res.status(404).json({ error: 'Report file not found on disk' });
    }
    res.download(rep.filePath, rep.filename);
  } catch (err) {
    next(err);
  }
}

async function viewReportInline(req, res, next) {
  try {
    const rep = await Report.findById(req.params.id).lean();
    if (!rep || !fs.existsSync(rep.filePath)) {
      return res.status(404).json({ error: 'Report file not found on disk' });
    }
    res.setHeader('Content-Type', rep.mimeType || 'application/octet-stream');
    fs.createReadStream(rep.filePath).pipe(res);
  } catch (err) {
    next(err);
  }
}

async function downloadExecutionZip(req, res, next) {
  try {
    const execution = await AutomationExecution.findById(req.params.executionId).lean();
    if (!execution) return res.status(404).json({ error: 'Execution not found' });

    const [reports, screenshots] = await Promise.all([
      Report.find({ executionId: execution._id, reportType: { $ne: 'zip' } }).lean(),
      Screenshot.find({ executionId: execution._id }).lean(),
    ]);

    const files = [...reports.map((r) => r.filePath), ...screenshots.map((s) => s.filePath)].filter((p) =>
      fs.existsSync(p)
    );
    if (!files.length) return res.status(404).json({ error: 'No files found for this execution' });

    const zipPath = path.join(env.output.getOutFolder('reports'), `${execution.executionCode}_bundle.zip`);
    await createZipArchive(zipPath, files);
    res.download(zipPath, `${execution.executionCode}_all_reports.zip`);
  } catch (err) {
    next(err);
  }
}

async function serveScreenshot(req, res, next) {
  try {
    const shot = await Screenshot.findById(req.params.id).lean();
    if (!shot || !fs.existsSync(shot.filePath)) {
      return res.status(404).json({ error: 'Screenshot not found on disk' });
    }
    if (req.query.download === '1') {
      return res.download(shot.filePath, shot.filename);
    }
    res.setHeader('Content-Type', shot.mimeType || 'image/png');
    fs.createReadStream(shot.filePath).pipe(res);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listReports,
  downloadReport,
  viewReportInline,
  downloadExecutionZip,
  serveScreenshot,
};
