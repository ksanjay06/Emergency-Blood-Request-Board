const express = require('express');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.use(authenticateToken);

// List notifications for the logged-in user (newest first) + unread count
router.get('/', (req, res) => {
  const notifications = db
    .prepare(
      `SELECT id, user_id, type, message, link, is_read, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`
    )
    .all(req.user.id)
    .map((n) => ({
      ...n,
      is_read: Boolean(n.is_read)
    }));

  const unreadRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM notifications
       WHERE user_id = ? AND is_read = 0`
    )
    .get(req.user.id);

  return res.json({
    success: true,
    data: {
      notifications,
      unread_count: unreadRow ? unreadRow.count : 0
    },
    error: null
  });
});

// Mark all notifications for the current user as read
router.patch('/read-all', (req, res) => {
  db.prepare(
    `UPDATE notifications
     SET is_read = 1
     WHERE user_id = ? AND is_read = 0`
  ).run(req.user.id);

  return res.json({
    success: true,
    data: { unread_count: 0 },
    error: null
  });
});

// Mark a single notification as read
router.patch('/:id/read', (req, res) => {
  const notifId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, user_id, is_read FROM notifications WHERE id = ?')
    .get(notifId);

  if (!existing || Number(existing.user_id) !== Number(req.user.id)) {
    return res.status(404).json({
      success: false,
      data: null,
      error: 'Notification not found'
    });
  }

  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(notifId);

  const unreadRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM notifications
       WHERE user_id = ? AND is_read = 0`
    )
    .get(req.user.id);

  return res.json({
    success: true,
    data: {
      id: notifId,
      is_read: true,
      unread_count: unreadRow ? unreadRow.count : 0
    },
    error: null
  });
});

module.exports = router;
