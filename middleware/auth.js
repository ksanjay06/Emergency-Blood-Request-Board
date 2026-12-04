const jwt = require('jsonwebtoken');
const db = require('../db');

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is not configured');
  }
  return secret;
};

/**
 * Verifies the Bearer JWT, loads the user (excluding password_hash),
 * and rejects requests from deleted or blocked accounts.
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({
      success: false,
      data: null,
      error: 'Authentication required'
    });
  }

  let payload;
  try {
    payload = jwt.verify(match[1], getJwtSecret());
  } catch (err) {
    return res.status(401).json({
      success: false,
      data: null,
      error: 'Invalid or expired session token'
    });
  }

  const user = db
    .prepare(
      `SELECT id, name, email, phone, role, is_blocked, created_at
       FROM users
       WHERE id = ?`
    )
    .get(payload.userId);

  if (!user) {
    return res.status(401).json({
      success: false,
      data: null,
      error: 'User account no longer exists'
    });
  }

  if (user.is_blocked) {
    return res.status(403).json({
      success: false,
      data: null,
      error: 'Your account has been blocked. Contact admin.'
    });
  }

  req.user = user;
  return next();
}

module.exports = {
  authenticateToken,
  getJwtSecret
};
