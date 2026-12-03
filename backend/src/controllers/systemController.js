const SapSystem = require('../models/SapSystem');
const AutomationExecution = require('../models/AutomationExecution');
const { encryptSecret, maskIdentifier } = require('../utils/secretCrypto');

/**
 * Strip raw SAP credentials before returning system metadata to frontend.
 */
function sanitizeSystem(sys) {
  const obj = typeof sys.toObject === 'function' ? sys.toObject() : { ...sys };
  const hasCustomUser = Boolean(obj.sapUser);
  const hasCustomPassword = Boolean(obj.sapPasswordEncrypted);
  const sapUserMasked = obj.sapUser ? maskIdentifier(obj.sapUser) : '';

  delete obj.sapUser;
  delete obj.sapPasswordEncrypted;

  return {
    ...obj,
    hasCredentials: hasCustomUser && hasCustomPassword,
    hasCustomUser,
    sapUserMasked,
  };
}

async function listSystems(req, res, next) {
  try {
    const systems = await SapSystem.find()
      .select('+sapUser +sapPasswordEncrypted')
      .sort({ systemId: 1 })
      .lean();
    res.json({ systems: systems.map(sanitizeSystem) });
  } catch (err) {
    next(err);
  }
}

async function getSystemDetail(req, res, next) {
  try {
    const system = await SapSystem.findById(req.params.id)
      .select('+sapUser +sapPasswordEncrypted')
      .lean();
    if (!system) return res.status(404).json({ error: 'SAP System not found' });

    const history = await AutomationExecution.find({ sapSystem: system._id })
      .sort({ startedAt: -1 })
      .limit(50)
      .lean();

    res.json({ system: sanitizeSystem(system), history });
  } catch (err) {
    next(err);
  }
}

async function createOrUpdateSystem(req, res, next) {
  try {
    const {
      systemId,
      name,
      environment,
      logonEntry,
      connectionString,
      client,
      language,
      sapUser,
      sapPassword,
      clearCredentials,
      isEnabled,
    } = req.body || {};

    const cleanId = String(systemId || '').trim().toUpperCase();
    const cleanName = String(name || '').trim();
    if (!cleanId || !cleanName) {
      return res.status(400).json({ error: 'System ID and Display Name are required.' });
    }

    const updateFields = {
      systemId: cleanId,
      name: cleanName,
      environment: environment || 'Sandbox',
      logonEntry: String(logonEntry || '').trim(),
      connectionString: String(connectionString || '').trim(),
      client: String(client || '800').trim() || '800',
      language: String(language || 'EN').trim().toUpperCase() || 'EN',
      isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
    };

    if (clearCredentials) {
      updateFields.sapUser = '';
      updateFields.sapPasswordEncrypted = '';
    } else {
      if (typeof sapUser === 'string' && sapUser.trim()) {
        updateFields.sapUser = sapUser.trim();
      }
      if (typeof sapPassword === 'string' && sapPassword.length > 0) {
        updateFields.sapPasswordEncrypted = encryptSecret(sapPassword);
      }
    }

    const sys = await SapSystem.findOneAndUpdate(
      { systemId: cleanId },
      { $set: updateFields },
      { upsert: true, new: true, runValidators: true }
    ).select('+sapUser +sapPasswordEncrypted');

    res.json({ system: sanitizeSystem(sys) });
  } catch (err) {
    next(err);
  }
}

async function deleteSystem(req, res, next) {
  try {
    const deleted = await SapSystem.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'SAP System not found' });
    res.json({ message: 'SAP System deleted', systemId: deleted.systemId });
  } catch (err) {
    next(err);
  }
}

module.exports = { listSystems, getSystemDetail, createOrUpdateSystem, deleteSystem };
