const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

let isConnected = false;

async function connectDB() {
  if (isConnected) return mongoose.connection;

  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(env.mongodbUri, {
      serverSelectionTimeoutMS: 5000,
    });
    isConnected = true;
    logger.info('Connected to MongoDB', { uri: env.mongodbUri.replace(/\/\/[^:]+:[^@]+@/, '//***:***@') });
    return mongoose.connection;
  } catch (err) {
    logger.error('MongoDB connection failed', { error: err.message });
    throw err;
  }
}

module.exports = { connectDB, isDbConnected: () => mongoose.connection.readyState === 1 };
