const TransactionExecution = require('../models/TransactionExecution');
const TransactionResult = require('../models/TransactionResult');
const Screenshot = require('../models/Screenshot');
const Report = require('../models/Report');

async function listTransactions(req, res, next) {
  try {
    const { executionId, systemId, tcode, status, health, cancelledOnly, search, page = 1, limit = 30 } = req.query;
    const filter = {};
    if (executionId) filter.executionId = executionId;
    if (systemId) filter.systemId = systemId.toUpperCase();
    if (tcode) filter.tcode = tcode.toUpperCase();
    if (status) filter.status = status;
    if (health) filter.healthRating = health;
    const andFilters = [];
    if (cancelledOnly === 'true') {
      andFilters.push({
        $or: [{ status: 'Cancelled' }, { 'cancellationInfo.isCancelled': true }, { 'cancellationInfo.cancelledItemsCount': { $gt: 0 } }],
      });
    }
    if (search) {
      const re = new RegExp(search, 'i');
      andFilters.push({ $or: [{ tcode: re }, { tcodeName: re }, { summaryText: re }, { errorMessage: re }] });
    }
    if (andFilters.length === 1) {
      Object.assign(filter, andFilters[0]);
    } else if (andFilters.length > 1) {
      filter.$and = andFilters;
    }

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [transactions, total] = await Promise.all([
      TransactionExecution.find(filter).sort({ startedAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      TransactionExecution.countDocuments(filter),
    ]);

    res.json({ transactions, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
  } catch (err) {
    next(err);
  }
}

async function getTransactionDetail(req, res, next) {
  try {
    const transaction = await TransactionExecution.findById(req.params.id).lean();
    if (!transaction) return res.status(404).json({ error: 'Transaction execution not found' });

    const [result, screenshots, csvReports] = await Promise.all([
      TransactionResult.findOne({ transactionExecutionId: transaction._id }).lean(),
      Screenshot.find({ transactionExecutionId: transaction._id }).sort({ sequence: 1 }).lean(),
      Report.find({ transactionExecutionId: transaction._id }).lean(),
    ]);

    res.json({ transaction, result, screenshots, csvReports });
  } catch (err) {
    next(err);
  }
}

module.exports = { listTransactions, getTransactionDetail };
