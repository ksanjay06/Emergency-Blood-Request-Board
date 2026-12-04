const { markExpiredRequestsSync } = require('../routes/requests');

let expiryInterval = null;

/**
 * Starts background jobs:
 * - Every 60 seconds, marks any open request whose `needed_by` has passed
 *   as `expired` and emits `request_expired` via Socket.IO.
 */
function startJobs(io) {
  if (expiryInterval) return;

  // Sweep immediately on startup so stale requests from offline time expire at once
  try {
    markExpiredRequestsSync(io);
  } catch (err) {
    console.error('[Jobs] Initial expiry sweep error:', err);
  }

  expiryInterval = setInterval(() => {
    try {
      const expired = markExpiredRequestsSync(io);
      if (expired.length > 0) {
        console.log(`[Jobs] Auto-expired ${expired.length} overdue request(s)`);
      }
    } catch (err) {
      console.error('[Jobs] Expiry job error:', err);
    }
  }, 60 * 1000);
}

function stopJobs() {
  if (expiryInterval) {
    clearInterval(expiryInterval);
    expiryInterval = null;
  }
}

module.exports = {
  startJobs,
  stopJobs
};
