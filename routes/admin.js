const express = require('express');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { BLOOD_GROUPS, cleanString } = require('../middleware/validate');

const router = express.Router();

router.use(authenticateToken, requireRole('admin'));

function logAdminAction(adminId, action, targetType, targetId = null) {
  db.prepare(
    `INSERT INTO audit_log (admin_id, action, target_type, target_id)
     VALUES (?, ?, ?, ?)`
  ).run(adminId, action, targetType || null, targetId);
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '""';
  const str = String(value).replace(/"/g, '""');
  return `"${str}"`;
}

// Dashboard KPIs and Chart.js time/category series
router.get('/stats', (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  const totalDonors = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'donor'`).get().count;
  const openRequests = db.prepare(`SELECT COUNT(*) AS count FROM requests WHERE status = 'open'`).get().count;
  const fulfilledRequests = db.prepare(`SELECT COUNT(*) AS count FROM requests WHERE status = 'fulfilled'`).get().count;
  const expiredRequests = db.prepare(`SELECT COUNT(*) AS count FROM requests WHERE status = 'expired'`).get().count;
  const rejectedRequests = db.prepare(`SELECT COUNT(*) AS count FROM requests WHERE status = 'rejected'`).get().count;
  const totalRequests = db.prepare('SELECT COUNT(*) AS count FROM requests').get().count;
  const activeResponses = db
    .prepare(`SELECT COUNT(*) AS count FROM responses WHERE status IN ('accepted', 'donated')`)
    .get().count;

  const avgDonorsPerRequest =
    totalRequests > 0 ? Number((activeResponses / totalRequests).toFixed(2)) : 0;

  // Requests per blood group (all 8 groups)
  const bgRows = db
    .prepare('SELECT blood_group, COUNT(*) AS count FROM requests GROUP BY blood_group')
    .all();
  const bgMap = new Map(bgRows.map((r) => [r.blood_group, r.count]));
  const requestsByBloodGroup = BLOOD_GROUPS.map((bg) => ({
    blood_group: bg,
    count: bgMap.get(bg) || 0
  }));

  // Last 7 days (UTC date buckets ending today)
  const dailyRows = db
    .prepare(
      `SELECT DATE(created_at) AS day, COUNT(*) AS count
       FROM requests
       WHERE DATE(created_at) >= DATE('now', '-6 days')
       GROUP BY DATE(created_at)`
    )
    .all();
  const dailyMap = new Map(dailyRows.map((r) => [r.day, r.count]));

  const requestsLast7Days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const isoDay = dt.toISOString().slice(0, 10);
    requestsLast7Days.push({
      date: isoDay,
      label: dt.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      count: dailyMap.get(isoDay) || 0
    });
  }

  return res.json({
    success: true,
    data: {
      summary: {
        total_users: totalUsers,
        total_donors: totalDonors,
        open_requests: openRequests,
        fulfilled_requests: fulfilledRequests,
        expired_requests: expiredRequests,
        rejected_requests: rejectedRequests,
        avg_donors_per_request: avgDonorsPerRequest
      },
      charts: {
        requests_by_blood_group: requestsByBloodGroup,
        status_breakdown: {
          fulfilled: fulfilledRequests,
          open: openRequests,
          expired: expiredRequests,
          rejected: rejectedRequests
        },
        requests_last_7_days: requestsLast7Days
      }
    },
    error: null
  });
});

// List users with optional search and role filter (never expose password_hash)
router.get('/users', (req, res) => {
  const search = cleanString(req.query.search).toLowerCase();
  const role = cleanString(req.query.role).toLowerCase();

  let sql = `
    SELECT
      u.id, u.name, u.email, u.phone, u.role, u.is_blocked, u.created_at,
      d.blood_group, d.city, d.area, d.is_available, d.total_donations
    FROM users u
    LEFT JOIN donors d ON d.user_id = u.id
    WHERE 1=1
  `;
  const params = [];

  if (role && ['donor', 'requester', 'admin'].includes(role)) {
    sql += ' AND u.role = ?';
    params.push(role);
  }

  if (search) {
    sql += ' AND (LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.phone) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  sql += ' ORDER BY u.created_at DESC, u.id DESC';

  const users = db
    .prepare(sql)
    .all(...params)
    .map((u) => ({
      ...u,
      is_blocked: Boolean(u.is_blocked),
      is_available: u.is_available === null ? null : Boolean(u.is_available)
    }));

  return res.json({
    success: true,
    data: { users },
    error: null
  });
});

// Block or unblock a user account
router.patch('/users/:id/block', (req, res) => {
  const targetId = Number(req.params.id);
  if (Number(targetId) === Number(req.user.id)) {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'You cannot block your own admin account'
    });
  }

  const target = db
    .prepare('SELECT id, name, email, role, is_blocked FROM users WHERE id = ?')
    .get(targetId);

  if (!target) {
    return res.status(404).json({ success: false, data: null, error: 'User not found' });
  }

  const nextBlocked =
    req.body && typeof req.body.is_blocked === 'boolean'
      ? req.body.is_blocked
        ? 1
        : 0
      : target.is_blocked
        ? 0
        : 1;

  const blockTx = db.transaction(() => {
    db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(nextBlocked, targetId);
    logAdminAction(
      req.user.id,
      nextBlocked ? 'block_user' : 'unblock_user',
      'user',
      targetId
    );
  });

  blockTx();

  // Disconnect live sockets if user was blocked
  const io = req.app.get('io');
  if (io && nextBlocked) {
    io.in(`user_${targetId}`).disconnectSockets(true);
  }

  return res.json({
    success: true,
    data: {
      id: targetId,
      is_blocked: Boolean(nextBlocked)
    },
    error: null
  });
});

// List all requests with optional status and search filter
router.get('/requests', (req, res) => {
  const status = cleanString(req.query.status).toLowerCase();
  const search = cleanString(req.query.search).toLowerCase();

  let sql = `
    SELECT
      r.*,
      u.name AS requester_name,
      u.email AS requester_email,
      (SELECT COUNT(*) FROM responses resp WHERE resp.request_id = r.id AND resp.status IN ('accepted', 'donated')) AS pledged_count
    FROM requests r
    JOIN users u ON u.id = r.requester_id
    WHERE 1=1
  `;
  const params = [];

  if (status && ['open', 'fulfilled', 'rejected', 'expired'].includes(status)) {
    sql += ' AND r.status = ?';
    params.push(status);
  }

  if (search) {
    sql += ' AND (LOWER(r.patient_name) LIKE ? OR LOWER(r.hospital) LIKE ? OR LOWER(r.city) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  sql += ' ORDER BY r.created_at DESC, r.id DESC';

  const requests = db.prepare(sql).all(...params);
  return res.json({
    success: true,
    data: { requests },
    error: null
  });
});

// Reject a request (marks status = 'rejected' and removes from boards live)
router.patch('/requests/:id/reject', (req, res) => {
  const requestId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);

  if (!existing) {
    return res.status(404).json({ success: false, data: null, error: 'Request not found' });
  }
  if (existing.status === 'rejected') {
    return res.status(400).json({ success: false, data: null, error: 'Request is already rejected' });
  }

  const rejectTx = db.transaction(() => {
    db.prepare(`UPDATE requests SET status = 'rejected' WHERE id = ?`).run(requestId);
    logAdminAction(req.user.id, 'reject_request', 'request', requestId);
  });
  rejectTx();

  const io = req.app.get('io');
  if (io) {
    io.emit('request_rejected', { request_id: requestId });
  }

  const notifyHelper = req.app.get('notifyUser');
  if (typeof notifyHelper === 'function') {
    notifyHelper(
      existing.requester_id,
      'request_rejected',
      `Your request for ${existing.patient_name} (${existing.hospital}) was closed by an administrator.`,
      '/my-requests'
    );
  }

  return res.json({
    success: true,
    data: { id: requestId, status: 'rejected' },
    error: null
  });
});

// Delete a fake or spam request permanently
router.delete('/requests/:id', (req, res) => {
  const requestId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);

  if (!existing) {
    return res.status(404).json({ success: false, data: null, error: 'Request not found' });
  }

  const deleteTx = db.transaction(() => {
    db.prepare('DELETE FROM requests WHERE id = ?').run(requestId);
    logAdminAction(req.user.id, 'delete_request', 'request', requestId);
  });
  deleteTx();

  const io = req.app.get('io');
  if (io) {
    io.emit('request_rejected', { request_id: requestId });
  }

  return res.json({
    success: true,
    data: { deleted_id: requestId },
    error: null
  });
});

// View admin audit log
router.get('/audit', (req, res) => {
  const logs = db
    .prepare(
      `SELECT
         a.id, a.admin_id, a.action, a.target_type, a.target_id, a.created_at,
         u.name AS admin_name, u.email AS admin_email
       FROM audit_log a
       JOIN users u ON u.id = a.admin_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT 100`
    )
    .all();

  return res.json({
    success: true,
    data: { logs },
    error: null
  });
});

// Export users or requests as CSV
router.get('/export/:type', (req, res) => {
  const type = cleanString(req.params.type).toLowerCase();
  if (type !== 'users' && type !== 'requests') {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'Export type must be "users" or "requests"'
    });
  }

  let headers = [];
  let rows = [];

  if (type === 'users') {
    headers = ['id', 'name', 'email', 'phone', 'role', 'is_blocked', 'blood_group', 'city', 'area', 'total_donations', 'created_at'];
    const data = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.phone, u.role, u.is_blocked,
                d.blood_group, d.city, d.area, d.total_donations, u.created_at
         FROM users u
         LEFT JOIN donors d ON d.user_id = u.id
         ORDER BY u.id ASC`
      )
      .all();

    rows = data.map((r) => [
      r.id, r.name, r.email, r.phone, r.role, r.is_blocked ? 'Yes' : 'No',
      r.blood_group || '', r.city || '', r.area || '', r.total_donations ?? '', r.created_at
    ]);
    logAdminAction(req.user.id, 'export_users_csv', 'export', null);
  } else {
    headers = ['id', 'requester_id', 'patient_name', 'blood_group', 'component', 'units_needed', 'hospital', 'city', 'area', 'urgency', 'needed_by', 'contact_phone', 'status', 'created_at'];
    const data = db
      .prepare(
        `SELECT id, requester_id, patient_name, blood_group, component, units_needed,
                hospital, city, area, urgency, needed_by, contact_phone, status, created_at
         FROM requests
         ORDER BY id ASC`
      )
      .all();

    rows = data.map((r) => [
      r.id, r.requester_id, r.patient_name, r.blood_group, r.component, r.units_needed,
      r.hospital, r.city, r.area || '', r.urgency, r.needed_by, r.contact_phone, r.status, r.created_at
    ]);
    logAdminAction(req.user.id, 'export_requests_csv', 'export', null);
  }

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(','))
  ];
  const csvBody = csvLines.join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="lifeline-${type}.csv"`);
  return res.status(200).send(csvBody);
});

module.exports = router;
