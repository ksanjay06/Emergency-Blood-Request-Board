const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  BLOOD_GROUPS,
  COMPONENTS,
  URGENCIES,
  cleanString,
  normalizeIndianPhone
} = require('../middleware/validate');
const { isEligible, getEligibleDonors } = require('../utils/compatibility');

const router = express.Router();

const URGENCY_RANK = {
  critical: 1,
  within_24h: 2,
  planned: 3
};

// Rate limit request creation to 5 requests per hour per authenticated user
const createRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `user_${req.user.id}`,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      data: null,
      error: 'Request limit reached: you can create up to 5 requests per hour.'
    });
  }
});

function markExpiredRequestsSync(io) {
  const openRows = db
    .prepare(`SELECT id, requester_id, blood_group, hospital, needed_by FROM requests WHERE status = 'open'`)
    .all();

  const nowMs = Date.now();
  const expiredRows = openRows.filter((r) => {
    const t = Date.parse(r.needed_by);
    return Number.isFinite(t) && t <= nowMs;
  });

  if (expiredRows.length === 0) return [];

  const updateStmt = db.prepare(`UPDATE requests SET status = 'expired' WHERE id = ? AND status = 'open'`);
  const expireTx = db.transaction((rows) => {
    const expiredIds = [];
    for (const row of rows) {
      const info = updateStmt.run(row.id);
      if (info.changes > 0) expiredIds.push(row);
    }
    return expiredIds;
  });

  const expired = expireTx(expiredRows);
  if (io && expired.length > 0) {
    for (const item of expired) {
      io.emit('request_expired', { request_id: item.id });
    }
  }
  return expired;
}

function formatDonorBoardCard(reqRow, donorId) {
  const pledgedRow = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM responses
       WHERE request_id = ? AND status IN ('accepted', 'donated')`
    )
    .get(reqRow.id);

  const myResponse = db
    .prepare(
      `SELECT id, status, responded_at
       FROM responses
       WHERE request_id = ? AND donor_id = ?`
    )
    .get(reqRow.id, donorId);

  const myStatus = myResponse ? myResponse.status : null;
  const contactRevealed = myStatus === 'accepted' || myStatus === 'donated';

  return {
    id: reqRow.id,
    requester_id: reqRow.requester_id,
    requester_name: reqRow.requester_name,
    patient_name: reqRow.patient_name,
    blood_group: reqRow.blood_group,
    component: reqRow.component,
    units_needed: reqRow.units_needed,
    hospital: reqRow.hospital,
    city: reqRow.city,
    area: reqRow.area,
    urgency: reqRow.urgency,
    needed_by: reqRow.needed_by,
    reason: reqRow.reason,
    status: reqRow.status,
    created_at: reqRow.created_at,
    pledged_count: pledgedRow ? pledgedRow.count : 0,
    my_response_status: myStatus,
    // Privacy rule: reveal requester phone ONLY after donor accepts
    contact_phone: contactRevealed ? reqRow.contact_phone : null
  };
}

function fetchRequestResponsesForOwner(requestId) {
  const rows = db
    .prepare(
      `SELECT
         r.id,
         r.request_id,
         r.donor_id,
         r.status,
         r.responded_at,
         u.name AS donor_name,
         u.phone AS donor_phone,
         d.blood_group AS donor_blood_group,
         d.city AS donor_city,
         d.area AS donor_area
       FROM responses r
       JOIN users u ON u.id = r.donor_id
       JOIN donors d ON d.user_id = r.donor_id
       WHERE r.request_id = ?
       ORDER BY
         CASE r.status WHEN 'accepted' THEN 1 WHEN 'donated' THEN 2 ELSE 3 END,
         r.responded_at DESC`
    )
    .all(requestId);

  return rows.map((row) => {
    // Privacy rule: reveal donor phone ONLY when accepted or donated (not withdrawn)
    const phoneRevealed = row.status === 'accepted' || row.status === 'donated';
    return {
      id: row.id,
      request_id: row.request_id,
      donor_id: row.donor_id,
      status: row.status,
      responded_at: row.responded_at,
      donor_name: row.donor_name,
      donor_blood_group: row.donor_blood_group,
      donor_city: row.donor_city,
      donor_area: row.donor_area,
      donor_phone: phoneRevealed ? row.donor_phone : null
    };
  });
}

// Live preview count of eligible donors for a blood group & city (count only, no PII)
router.get('/eligible-count', authenticateToken, requireRole('requester', 'admin'), (req, res) => {
  const bloodGroup = cleanString(req.query.blood_group).toUpperCase();
  const city = cleanString(req.query.city);

  if (!BLOOD_GROUPS.includes(bloodGroup) || city.length < 2) {
    return res.json({
      success: true,
      data: { count: 0 },
      error: null
    });
  }

  const eligible = getEligibleDonors({
    requester_id: req.user.id,
    blood_group: bloodGroup,
    city
  });

  return res.json({
    success: true,
    data: { count: eligible.length },
    error: null
  });
});

// Requester creates an emergency blood request
router.post('/', authenticateToken, requireRole('requester'), createRequestLimiter, (req, res, next) => {
  try {
    const body = req.body || {};
    const fieldErrors = {};

    const patientName = cleanString(body.patient_name);
    if (patientName.length < 2 || patientName.length > 100) {
      fieldErrors.patient_name = 'Patient name must be between 2 and 100 characters';
    }

    const bloodGroup = cleanString(body.blood_group).toUpperCase();
    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      fieldErrors.blood_group = 'Please select a valid blood group';
    }

    const component = cleanString(body.component || 'whole_blood').toLowerCase();
    if (!COMPONENTS.includes(component)) {
      fieldErrors.component = 'Invalid blood component selected';
    }

    const unitsNeeded = Number(body.units_needed);
    if (!Number.isInteger(unitsNeeded) || unitsNeeded < 1 || unitsNeeded > 20) {
      fieldErrors.units_needed = 'Units needed must be a whole number between 1 and 20';
    }

    const hospital = cleanString(body.hospital);
    if (hospital.length < 2 || hospital.length > 120) {
      fieldErrors.hospital = 'Hospital name must be between 2 and 120 characters';
    }

    const city = cleanString(body.city);
    if (city.length < 2 || city.length > 80) {
      fieldErrors.city = 'City must be between 2 and 80 characters';
    }

    const areaRaw = cleanString(body.area);
    if (areaRaw.length > 100) {
      fieldErrors.area = 'Area must be 100 characters or fewer';
    }
    const area = areaRaw ? areaRaw : null;

    const urgency = cleanString(body.urgency).toLowerCase();
    if (!URGENCIES.includes(urgency)) {
      fieldErrors.urgency = 'Please select an urgency level';
    }

    const neededByDate = new Date(body.needed_by);
    if (!body.needed_by || Number.isNaN(neededByDate.getTime())) {
      fieldErrors.needed_by = 'Please select a valid needed-by date and time';
    } else if (neededByDate.getTime() <= Date.now()) {
      fieldErrors.needed_by = 'Needed-by date and time must be in the future';
    }

    const reasonRaw = cleanString(body.reason);
    if (reasonRaw.length > 300) {
      fieldErrors.reason = 'Reason must be 300 characters or fewer';
    }
    const reason = reasonRaw ? reasonRaw : null;

    const contactPhone = normalizeIndianPhone(body.contact_phone);
    if (!contactPhone) {
      fieldErrors.contact_phone = 'Enter a valid 10-digit Indian mobile number starting with 6-9';
    }

    if (Object.keys(fieldErrors).length > 0) {
      return res.status(400).json({
        success: false,
        data: { fieldErrors },
        error: Object.values(fieldErrors)[0]
      });
    }

    const neededByIso = neededByDate.toISOString();

    const insertResult = db
      .prepare(
        `INSERT INTO requests (
           requester_id, patient_name, blood_group, component, units_needed,
           hospital, city, area, urgency, needed_by, reason, contact_phone, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
      )
      .run(
        req.user.id,
        patientName,
        bloodGroup,
        component,
        unitsNeeded,
        hospital,
        city,
        area,
        urgency,
        neededByIso,
        reason,
        contactPhone
      );

    const createdRequest = db
      .prepare(
        `SELECT r.*, u.name AS requester_name
         FROM requests r
         JOIN users u ON u.id = r.requester_id
         WHERE r.id = ?`
      )
      .get(insertResult.lastInsertRowid);

    const eligibleDonors = getEligibleDonors(createdRequest);

    // Emit real-time alert & store notifications when Socket.IO is attached (Stage 2d/2e)
    const io = req.app.get('io');
    const notifyHelper = req.app.get('notifyUser');
    for (const donor of eligibleDonors) {
      if (io) {
        io.to(`user_${donor.user_id}`).emit('new_request', {
          request: {
            ...createdRequest,
            pledged_count: 0,
            my_response_status: null,
            contact_phone: null
          }
        });
      }
      if (typeof notifyHelper === 'function') {
        notifyHelper(
          donor.user_id,
          'new_request',
          `Urgent ${createdRequest.blood_group} request at ${createdRequest.hospital}, ${createdRequest.city}`,
          '/board'
        );
      }
    }

    return res.status(201).json({
      success: true,
      data: {
        request: {
          ...createdRequest,
          pledged_count: 0,
          donated_count: 0,
          responses: []
        },
        eligible_donors_count: eligibleDonors.length
      },
      error: null
    });
  } catch (err) {
    return next(err);
  }
});

// Donor live board: open requests filtered strictly by donor eligibility
router.get('/', authenticateToken, requireRole('donor'), (req, res) => {
  const io = req.app.get('io');
  markExpiredRequestsSync(io);

  const donorRow = db
    .prepare(
      `SELECT u.id AS user_id, u.is_blocked, d.blood_group, d.city, d.area,
              d.dob, d.weight_kg, d.last_donated, d.is_available, d.total_donations
       FROM users u
       JOIN donors d ON d.user_id = u.id
       WHERE u.id = ?`
    )
    .get(req.user.id);

  if (!donorRow) {
    return res.status(404).json({
      success: false,
      data: null,
      error: 'Donor profile not found'
    });
  }

  const urgencyFilter = cleanString(req.query.urgency).toLowerCase();
  const componentFilter = cleanString(req.query.component).toLowerCase();
  const searchFilter = cleanString(req.query.search).toLowerCase();

  const openRequests = db
    .prepare(
      `SELECT r.*, u.name AS requester_name
       FROM requests r
       JOIN users u ON u.id = r.requester_id
       WHERE r.status = 'open'
       ORDER BY r.created_at DESC, r.id DESC`
    )
    .all();

  const nowMs = Date.now();
  const matching = openRequests
    .filter((reqRow) => {
      const neededTime = Date.parse(reqRow.needed_by);
      if (Number.isFinite(neededTime) && neededTime <= nowMs) return false;
      if (!isEligible(donorRow, reqRow)) return false;

      if (urgencyFilter && URGENCIES.includes(urgencyFilter) && reqRow.urgency !== urgencyFilter) {
        return false;
      }
      if (componentFilter && COMPONENTS.includes(componentFilter) && reqRow.component !== componentFilter) {
        return false;
      }
      if (searchFilter) {
        const hay = `${reqRow.hospital} ${reqRow.area || ''} ${reqRow.city}`.toLowerCase();
        if (!hay.includes(searchFilter)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const rankDiff = (URGENCY_RANK[a.urgency] || 9) - (URGENCY_RANK[b.urgency] || 9);
      if (rankDiff !== 0) return rankDiff;
      return b.id - a.id;
    })
    .map((reqRow) => formatDonorBoardCard(reqRow, req.user.id));

  return res.json({
    success: true,
    data: {
      requests: matching,
      donor_available: Boolean(donorRow.is_available)
    },
    error: null
  });
});

// Requester's own requests with pledged counts & responses
router.get('/mine', authenticateToken, requireRole('requester'), (req, res) => {
  const io = req.app.get('io');
  markExpiredRequestsSync(io);

  const rows = db
    .prepare(
      `SELECT *
       FROM requests
       WHERE requester_id = ?
       ORDER BY created_at DESC, id DESC`
    )
    .all(req.user.id);

  const enriched = rows.map((row) => {
    const responses = fetchRequestResponsesForOwner(row.id);
    const pledgedCount = responses.filter((r) => r.status === 'accepted' || r.status === 'donated').length;
    const donatedCount = responses.filter((r) => r.status === 'donated').length;
    return {
      ...row,
      pledged_count: pledgedCount,
      donated_count: donatedCount,
      responses
    };
  });

  return res.json({
    success: true,
    data: { requests: enriched },
    error: null
  });
});

// Requester marks own open request as fulfilled
router.patch('/:id/fulfill', authenticateToken, requireRole('requester'), (req, res) => {
  const requestId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);

  if (!existing) {
    return res.status(404).json({ success: false, data: null, error: 'Request not found' });
  }
  if (Number(existing.requester_id) !== Number(req.user.id)) {
    return res.status(403).json({ success: false, data: null, error: 'Not authorized to modify this request' });
  }
  if (existing.status !== 'open') {
    return res.status(400).json({ success: false, data: null, error: `Cannot fulfill a ${existing.status} request` });
  }

  db.prepare(`UPDATE requests SET status = 'fulfilled' WHERE id = ?`).run(requestId);
  const updated = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);

  const io = req.app.get('io');
  if (io) {
    io.emit('request_fulfilled', { request_id: requestId });
  }

  const notifyHelper = req.app.get('notifyUser');
  if (typeof notifyHelper === 'function') {
    const pledgedDonors = db
      .prepare(`SELECT donor_id FROM responses WHERE request_id = ? AND status = 'accepted'`)
      .all(requestId);
    for (const row of pledgedDonors) {
      notifyHelper(
        row.donor_id,
        'request_fulfilled',
        `Request for ${existing.patient_name} at ${existing.hospital} has been marked fulfilled. Thank you!`,
        '/board'
      );
    }
  }

  return res.json({
    success: true,
    data: { request: updated },
    error: null
  });
});

// Requester cancels/closes an open request (only when no confirmed donations exist)
router.delete('/:id', authenticateToken, requireRole('requester'), (req, res) => {
  const requestId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);

  if (!existing) {
    return res.status(404).json({ success: false, data: null, error: 'Request not found' });
  }
  if (Number(existing.requester_id) !== Number(req.user.id)) {
    return res.status(403).json({ success: false, data: null, error: 'Not authorized to cancel this request' });
  }

  const donatedCount = db
    .prepare(`SELECT COUNT(*) AS count FROM responses WHERE request_id = ? AND status = 'donated'`)
    .get(requestId).count;

  if (donatedCount > 0) {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'This request already has confirmed donations. Please mark it as Fulfilled instead.'
    });
  }

  db.prepare('DELETE FROM requests WHERE id = ?').run(requestId);

  const io = req.app.get('io');
  if (io) {
    io.emit('request_expired', { request_id: requestId });
  }

  return res.json({
    success: true,
    data: { deleted_id: requestId },
    error: null
  });
});

// Donor accepts an eligible request
router.post('/:id/respond', authenticateToken, requireRole('donor'), (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    const io = req.app.get('io');
    markExpiredRequestsSync(io);

    const requestRow = db
      .prepare(
        `SELECT r.*, u.name AS requester_name
         FROM requests r
         JOIN users u ON u.id = r.requester_id
         WHERE r.id = ?`
      )
      .get(requestId);

    if (!requestRow) {
      return res.status(404).json({ success: false, data: null, error: 'Request not found' });
    }
    if (requestRow.status !== 'open') {
      return res.status(400).json({ success: false, data: null, error: 'This request is no longer open' });
    }

    const donorRow = db
      .prepare(
        `SELECT u.id AS user_id, u.name, u.phone, u.is_blocked,
                d.blood_group, d.city, d.area, d.dob, d.weight_kg, d.last_donated, d.is_available
         FROM users u
         JOIN donors d ON d.user_id = u.id
         WHERE u.id = ?`
      )
      .get(req.user.id);

    if (!isEligible(donorRow, requestRow)) {
      return res.status(403).json({
        success: false,
        data: null,
        error: 'You are not currently eligible for this request'
      });
    }

    const existingResponse = db
      .prepare('SELECT * FROM responses WHERE request_id = ? AND donor_id = ?')
      .get(requestId, req.user.id);

    if (existingResponse) {
      if (existingResponse.status === 'donated') {
        return res.status(400).json({ success: false, data: null, error: 'Donation already confirmed' });
      }
      if (existingResponse.status === 'accepted') {
        return res.status(409).json({ success: false, data: null, error: 'You have already accepted this request' });
      }
      db.prepare(
        `UPDATE responses
         SET status = 'accepted', responded_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(existingResponse.id);
    } else {
      db.prepare(
        `INSERT INTO responses (request_id, donor_id, status)
         VALUES (?, ?, 'accepted')`
      ).run(requestId, req.user.id);
    }

    const updatedCard = formatDonorBoardCard(requestRow, req.user.id);

    if (io) {
      io.to(`user_${requestRow.requester_id}`).emit('donor_responded', {
        request_id: requestId,
        donor_id: req.user.id,
        status: 'accepted'
      });
    }

    const notifyHelper = req.app.get('notifyUser');
    if (typeof notifyHelper === 'function') {
      notifyHelper(
        requestRow.requester_id,
        'donor_responded',
        `${donorRow.name} (${donorRow.blood_group}) pledged to donate for ${requestRow.patient_name}`,
        '/my-requests'
      );
    }

    return res.json({
      success: true,
      data: { request: updatedCard },
      error: null
    });
  } catch (err) {
    return next(err);
  }
});

// Donor withdraws from an accepted request
router.delete('/:id/respond', authenticateToken, requireRole('donor'), (req, res) => {
  const requestId = Number(req.params.id);
  const existingResponse = db
    .prepare('SELECT * FROM responses WHERE request_id = ? AND donor_id = ?')
    .get(requestId, req.user.id);

  if (!existingResponse || existingResponse.status === 'withdrawn') {
    return res.status(404).json({
      success: false,
      data: null,
      error: 'No active pledge found to withdraw'
    });
  }

  if (existingResponse.status === 'donated') {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'Cannot withdraw after donation has been confirmed'
    });
  }

  db.prepare(`UPDATE responses SET status = 'withdrawn' WHERE id = ?`).run(existingResponse.id);

  const requestRow = db.prepare('SELECT requester_id, patient_name FROM requests WHERE id = ?').get(requestId);
  const io = req.app.get('io');
  if (io && requestRow) {
    io.to(`user_${requestRow.requester_id}`).emit('donor_responded', {
      request_id: requestId,
      donor_id: req.user.id,
      status: 'withdrawn'
    });
  }

  const notifyHelper = req.app.get('notifyUser');
  if (typeof notifyHelper === 'function' && requestRow) {
    notifyHelper(
      requestRow.requester_id,
      'donor_withdrawn',
      `${req.user.name} withdrew their pledge for ${requestRow.patient_name}`,
      '/my-requests'
    );
  }

  return res.json({
    success: true,
    data: { request_id: requestId, status: 'withdrawn' },
    error: null
  });
});

// Requester views responses for own request
router.get('/:id/responses', authenticateToken, requireRole('requester'), (req, res) => {
  const requestId = Number(req.params.id);
  const requestRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);

  if (!requestRow) {
    return res.status(404).json({ success: false, data: null, error: 'Request not found' });
  }
  if (Number(requestRow.requester_id) !== Number(req.user.id)) {
    return res.status(403).json({ success: false, data: null, error: 'Not authorized' });
  }

  const responses = fetchRequestResponsesForOwner(requestId);
  return res.json({
    success: true,
    data: { responses },
    error: null
  });
});

// Requester confirms a donor actually donated
router.patch('/:id/responses/:donorId/confirm', authenticateToken, requireRole('requester'), (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    const donorId = Number(req.params.donorId);

    const requestRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
    if (!requestRow) {
      return res.status(404).json({ success: false, data: null, error: 'Request not found' });
    }
    if (Number(requestRow.requester_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, data: null, error: 'Not authorized' });
    }

    const responseRow = db
      .prepare('SELECT * FROM responses WHERE request_id = ? AND donor_id = ?')
      .get(requestId, donorId);

    if (!responseRow) {
      return res.status(404).json({ success: false, data: null, error: 'Donor response not found' });
    }
    if (responseRow.status === 'donated') {
      return res.status(409).json({ success: false, data: null, error: 'Donation already confirmed' });
    }
    if (responseRow.status !== 'accepted') {
      return res.status(400).json({ success: false, data: null, error: 'Only accepted pledges can be confirmed as donated' });
    }

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;

    const confirmTx = db.transaction(() => {
      db.prepare(`UPDATE responses SET status = 'donated' WHERE id = ?`).run(responseRow.id);
      db.prepare(
        `UPDATE donors
         SET total_donations = total_donations + 1,
             last_donated = ?
         WHERE user_id = ?`
      ).run(todayIso, donorId);
    });

    confirmTx();

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${requestRow.requester_id}`).emit('donor_responded', {
        request_id: requestId,
        donor_id: donorId,
        status: 'donated'
      });
      io.to(`user_${donorId}`).emit('donor_responded', {
        request_id: requestId,
        donor_id: donorId,
        status: 'donated'
      });
    }

    const notifyHelper = req.app.get('notifyUser');
    if (typeof notifyHelper === 'function') {
      notifyHelper(
        donorId,
        'donation_confirmed',
        `Your donation at ${requestRow.hospital} was confirmed! Thank you for saving a life.`,
        '/profile'
      );
    }

    return res.json({
      success: true,
      data: {
        request_id: requestId,
        donor_id: donorId,
        status: 'donated',
        last_donated: todayIso
      },
      error: null
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = {
  router,
  markExpiredRequestsSync
};
