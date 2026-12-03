const logger = require('../utils/logger');

function errorHandler(err, req, res, next) {
  logger.error('API Error', {
    method: req.method,
    url: req.originalUrl,
    error: err.message,
  });
  const status = err.statusCode || 500;
  res.status(status).json({
    error: err.message || 'Internal Server Error',
  });
}

module.exports = { errorHandler };
