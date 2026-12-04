const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { authenticateToken, getJwtSecret } = require('../middleware/auth');
const {
  cleanString,
  normalizeEmail,
  isValidEmail,
  normalizeIndianPhone,
  validatePassword,
  validateDonorFields
} = require('../middleware/validate');

const router = express.Router();
const BCRYPT_ROUNDS = 10;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      data: null,
      error: 'Too many login attempts. Please try again in 15 minutes.'
    });
  }
});

function buildSafeUser(userRow) {
  const safeUser = {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    phone: userRow.phone,
    role: userRow.role,
    is_blocked: Boolean(userRow.is_blocked),
    created_at: userRow.created_at
  };

  if (userRow.role === 'donor') {
    const donor = db
      .prepare(
        `SELECT user_id, blood_group, city, area, dob, weight_kg, last_donated, is_available, total_donations
         FROM donors
         WHERE user_id = ?`
      )
      .get(userRow.id);
    if (donor) {
      safeUser.donor = {
        ...donor,
        is_available: Boolean(donor.is_available)
      };
    }
  }

  return safeUser;
}

function signAuthToken(user) {
  return jwt.sign(
    { userId: user.id, role: user.role },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

router.post('/register', async (req, res, next) => {
  try {
    const body = req.body || {};
    const fieldErrors = {};

    const name = cleanString(body.name);
    if (name.length < 2 || name.length > 100) {
      fieldErrors.name = 'Full name must be between 2 and 100 characters';
    }

    const email = normalizeEmail(body.email);
    if (!email || !isValidEmail(email)) {
      fieldErrors.email = 'Please enter a valid email address';
    }

    const phone = normalizeIndianPhone(body.phone);
    if (!phone) {
      fieldErrors.phone = 'Enter a valid 10-digit Indian mobile number starting with 6-9';
    }

    const passwordError = validatePassword(body.password);
    if (passwordError) {
      fieldErrors.password = passwordError;
    }

    if (
      body.confirm_password !== undefined &&
      body.confirm_password !== body.password
    ) {
      fieldErrors.confirm_password = 'Passwords do not match';
    }

    const role = cleanString(body.role).toLowerCase();
    if (role !== 'donor' && role !== 'requester') {
      fieldErrors.role = 'Please choose either Donor or Requester';
    }

    let donorData = null;
    if (role === 'donor') {
      const donorValidation = validateDonorFields(body, { requireConsent: true });
      Object.assign(fieldErrors, donorValidation.errors);
      donorData = donorValidation.data;
    }

    if (Object.keys(fieldErrors).length > 0) {
      const firstMessage = Object.values(fieldErrors)[0];
      return res.status(400).json({
        success: false,
        data: { fieldErrors },
        error: firstMessage
      });
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email);
    if (existing) {
      return res.status(409).json({
        success: false,
        data: { fieldErrors: { email: 'Email already registered' } },
        error: 'Email already registered'
      });
    }

    const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);

    const createAccountTx = db.transaction(() => {
      const userResult = db
        .prepare(
          `INSERT INTO users (name, email, phone, password_hash, role)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(name, email, phone, passwordHash, role);

      const userId = userResult.lastInsertRowid;

      if (role === 'donor') {
        db.prepare(
          `INSERT INTO donors (
             user_id, blood_group, city, area, dob, weight_kg, last_donated, is_available
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          userId,
          donorData.blood_group,
          donorData.city,
          donorData.area,
          donorData.dob,
          donorData.weight_kg,
          donorData.last_donated,
          donorData.is_available
        );
      }

      return db
        .prepare(
          `SELECT id, name, email, phone, role, is_blocked, created_at
           FROM users
           WHERE id = ?`
        )
        .get(userId);
    });

    const createdUser = createAccountTx();
    const safeUser = buildSafeUser(createdUser);
    const token = signAuthToken(safeUser);

    return res.status(201).json({
      success: true,
      data: {
        token,
        user: safeUser
      },
      error: null
    });
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({
        success: false,
        data: { fieldErrors: { email: 'Email already registered' } },
        error: 'Email already registered'
      });
    }
    return next(err);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const body = req.body || {};
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        data: null,
        error: 'Email and password are required'
      });
    }

    const userRow = db
      .prepare(
        `SELECT id, name, email, phone, password_hash, role, is_blocked, created_at
         FROM users
         WHERE email = ?`
      )
      .get(email);

    if (!userRow) {
      return res.status(401).json({
        success: false,
        data: null,
        error: 'Invalid email or password'
      });
    }

    const passwordMatches = await bcrypt.compare(password, userRow.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        data: null,
        error: 'Invalid email or password'
      });
    }

    if (userRow.is_blocked) {
      return res.status(403).json({
        success: false,
        data: null,
        error: 'Your account has been blocked. Contact admin.'
      });
    }

    const safeUser = buildSafeUser(userRow);
    const token = signAuthToken(safeUser);

    return res.json({
      success: true,
      data: {
        token,
        user: safeUser
      },
      error: null
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticateToken, (req, res) => {
  const safeUser = buildSafeUser(req.user);
  return res.json({
    success: true,
    data: { user: safeUser },
    error: null
  });
});

module.exports = router;
