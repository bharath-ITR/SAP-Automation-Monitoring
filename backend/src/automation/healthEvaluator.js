const LEVEL = { Green: 0, Yellow: 1, Red: 2, Unknown: -1 };

/**
 * Determine worst health rating from an array of findings
 * @param {Array<{severity: string, message: string, action?: string}>} findings
 * @returns {'Green'|'Yellow'|'Red'}
 */
function evaluateOverall(findings = []) {
  let worst = 'Green';
  for (const f of findings) {
    const sev = f.severity || 'Green';
    if ((LEVEL[sev] || 0) > (LEVEL[worst] || 0)) {
      worst = sev;
    }
  }
  return worst;
}

/**
 * Sort findings Red -> Yellow -> Green
 */
function sortFindings(findings = []) {
  return [...findings].sort((a, b) => (LEVEL[b.severity] || 0) - (LEVEL[a.severity] || 0));
}

/**
 * Compute overall health percentage across a list of transaction ratings
 */
function computeHealthScore(transactions = []) {
  if (!transactions.length) return 100;
  let score = 0;
  for (const t of transactions) {
    if (t.status === 'Cancelled' || t.status === 'Failed' || t.healthRating === 'Red') {
      score += 0;
    } else if (t.healthRating === 'Yellow') {
      score += 60;
    } else if (t.healthRating === 'Green') {
      score += 100;
    } else {
      score += 50;
    }
  }
  return Math.round(score / transactions.length);
}

module.exports = {
  LEVEL,
  evaluateOverall,
  sortFindings,
  computeHealthScore,
};
