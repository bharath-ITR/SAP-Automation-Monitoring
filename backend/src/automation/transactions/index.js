const st06 = require('./st06');
const st02 = require('./st02');
const sm21 = require('./sm21');
const st22 = require('./st22');
const sm12 = require('./sm12');
const sm13 = require('./sm13');
const sm37 = require('./sm37');
const sm50 = require('./sm50');
const sm51 = require('./sm51');
const sm66 = require('./sm66');
const sick = require('./sick');
const sp01 = require('./sp01');
const smq1 = require('./smq1');
const smq2 = require('./smq2');
const sm58 = require('./sm58');
const we02 = require('./we02');
const dbacockpit = require('./dbacockpit');

const TRANSACTION_ORDER = [
  'st06', 'st02', 'sm21', 'st22', 'sm12', 'sm13', 'sm37', 'sm50',
  'sm51', 'sm66', 'sick', 'sp01', 'smq1', 'smq2', 'sm58', 'we02', 'dbacockpit',
];

const TRANSACTION_REGISTRY = {
  st06,
  st02,
  sm21,
  st22,
  sm12,
  sm13,
  sm37,
  sm50,
  sm51,
  sm66,
  sick,
  sp01,
  smq1,
  smq2,
  sm58,
  we02,
  dbacockpit,
};

module.exports = {
  TRANSACTION_ORDER,
  TRANSACTION_REGISTRY,
};
