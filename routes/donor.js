const express = require('express');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  cleanString,
  normalizeIndianPhone,
  parseStrictDate,
  calculateAgeFromUtc,
  validateDonorFields
} = require('../middleware/validate');
const { nextEligibleDate } = require('../utils/compatibility');

const router = express.Router();

function computeDonorBadges(totalDonations) {
  const count = Number(totalDonations || 0);
  return [
    {
      id: 'first_drop',
      title: 'First Drop',
      description: 'Completed your first confirmed blood donation',
      threshold: 1,
      unlocked: count >= 1
    },
    {
      id: 'life_saver',
      title: 'Life Saver',
      description: 'Reached 3 confirmed blood donations',
      threshold: 3,
      unlocked: count >= 3
    },
    {
      id: 'hero',
      title: 'Hero',
      description: '5 or more confirmed blood donations',
      threshold: 5,
      unlocked: count >= 5
    }
  ];
}

function getDonorProfilePayload(userId) {
  const row = db
    .prepare(
      `SELECT
         u.id, u.name, u.email, u.phone, u.role, u.created_at,
         d.blood_group, d.city, d.area, d.dob, d.weight_kg,
         d.last_donated, d.is_available, d.total_donations
       FROM users u
       JOIN donors d ON d.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId);

  if (!row) return null;

  const gap = nextEligibleDate(row.last_donated);
  const parsedDob = parseStrictDate(row.dob);
  const age = parsedDob ? calculateAgeFromUtc(parsedDob.date) : null;
  const ageEligible = age !== null && age >= 18 && age <= 65;
  const weightEligible = Number(row.weight_kg) >= 45;

  const history = db
    .prepare(
      `SELECT
         r.id AS response_id,
         r.status AS response_status,
         r.responded_at,
         req.id AS request_id,
         req.patient_name,
         req.blood_group,
         req.component,
         req.units_needed,
         req.hospital,
         req.city,
         req.area,
         req.urgency,
         req.status AS request_status,
         req.needed_by
       FROM responses r
       JOIN requests req ON req.id = r.request_id
       WHERE r.donor_id = ?
       ORDER BY r.responded_at DESC`
    )
    .all(userId);

  return {
    user: {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      role: row.role,
      created_at: row.created_at
    },
    donor: {
      user_id: row.id,
      blood_group: row.blood_group,
      city: row.city,
      area: row.area,
      dob: row.dob,
      weight_kg: row.weight_kg,
      last_donated: row.last_donated,
      is_available: Boolean(row.is_available),
      total_donations: row.total_donations
    },
    eligibility: {
      eligible_now: gap.eligibleNow && Boolean(row.is_available) && ageEligible && weightEligible,
      gap_eligible: gap.eligibleNow,
      next_eligible_date: gap.nextDate,
      days_elapsed: gap.daysElapsed,
      days_remaining: gap.daysRemaining,
      gap_days: gap.gapDays,
      age,
      age_eligible: ageEligible,
      weight_eligible: weightEligible
    },
    badges: computeDonorBadges(row.total_donations),
    history
  };
}

router.use(authenticateToken, requireRole('donor'));

router.get('/profile', (req, res) => {
  const profile = getDonorProfilePayload(req.user.id);
  if (!profile) {
    return res.status(404).json({
      success: false,
      data: null,
      error: 'Donor profile not found'
    });
  }

  return res.json({
    success: true,
    data: profile,
    error: null
  });
});

router.put('/profile', (req, res, next) => {
  try {
    const body = req.body || {};

    // Support instant single-field availability toggle from profile card
    const keys = Object.keys(body);
    if (keys.length === 1 && keys[0] === 'is_available') {
      const nextAvail =
        body.is_available === true || body.is_available === 1 || body.is_available === '1' ? 1 : 0;

      db.prepare('UPDATE donors SET is_available = ? WHERE user_id = ?').run(nextAvail, req.user.id);
      const updated = getDonorProfilePayload(req.user.id);
      return res.json({
        success: true,
        data: updated,
        error: null
      });
    }

    const fieldErrors = {};
    const name = cleanString(body.name);
    if (name.length < 2 || name.length > 100) {
      fieldErrors.name = 'Full name must be between 2 and 100 characters';
    }

    const phone = normalizeIndianPhone(body.phone);
    if (!phone) {
      fieldErrors.phone = 'Enter a valid 10-digit Indian mobile number starting with 6-9';
    }

    const donorValidation = validateDonorFields(body, { requireConsent: false });
    Object.assign(fieldErrors, donorValidation.errors);

    if (Object.keys(fieldErrors).length > 0) {
      const firstMessage = Object.values(fieldErrors)[0];
      return res.status(400).json({
        success: false,
        data: { fieldErrors },
        error: firstMessage
      });
    }

    const d = donorValidation.data;
    const updateTx = db.transaction(() => {
      db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone, req.user.id);
      db.prepare(
        `UPDATE donors
         SET blood_group = ?, city = ?, area = ?, dob = ?, weight_kg = ?, last_donated = ?, is_available = ?
         WHERE user_id = ?`
      ).run(
        d.blood_group,
        d.city,
        d.area,
        d.dob,
        d.weight_kg,
        d.last_donated,
        d.is_available,
        req.user.id
      );
    });

    updateTx();

    const updatedProfile = getDonorProfilePayload(req.user.id);
    return res.json({
      success: true,
      data: updatedProfile,
      error: null
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
