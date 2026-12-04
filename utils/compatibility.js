/**
 * Blood Compatibility & Donor Eligibility Rules
 * -------------------------------------------
 * Red blood cell (RBC) compatibility table mapping each donor blood group
 * to the recipient blood groups they are permitted to donate to.
 *
 * NOTE: In clinical practice, plasma (FFP) compatibility is the inverse of RBC
 * compatibility (e.g., AB plasma is universal, O plasma goes to O only).
 * Per project specification, this module intentionally uses the standard RBC
 * donor->recipient table across whole_blood, platelets, and plasma requests
 * for simplicity and consistent board matching.
 */

const db = require('../db');
const { parseStrictDate, calculateAgeFromUtc } = require('../middleware/validate');

const DONATION_GAP_DAYS = 90;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Standard Donor -> Eligible Recipients matrix:
 * - O-  -> all 8 groups (universal RBC donor)
 * - O+  -> O+, A+, B+, AB+
 * - A-  -> A-, A+, AB-, AB+
 * - A+  -> A+, AB+
 * - B-  -> B-, B+, AB-, AB+
 * - B+  -> B+, AB+
 * - AB- -> AB-, AB+
 * - AB+ -> AB+ (universal RBC recipient)
 */
const COMPATIBILITY_MAP = Object.freeze({
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A+', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B+', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB+']
});

/**
 * Returns true if a donor with `donorGroup` can donate to `recipientGroup`.
 */
function canDonate(donorGroup, recipientGroup) {
  const donor = String(donorGroup || '').trim().toUpperCase();
  const recipient = String(recipientGroup || '').trim().toUpperCase();
  const allowedRecipients = COMPATIBILITY_MAP[donor];
  if (!allowedRecipients) return false;
  return allowedRecipients.includes(recipient);
}

/**
 * Computes the 90-day post-donation recovery status from `lastDonated` (YYYY-MM-DD or null).
 * Uses UTC midnight calendar math to avoid local timezone drift.
 */
function nextEligibleDate(lastDonated, referenceDate = new Date()) {
  if (!lastDonated) {
    return {
      eligibleNow: true,
      nextDate: null,
      daysElapsed: DONATION_GAP_DAYS,
      daysRemaining: 0,
      gapDays: DONATION_GAP_DAYS
    };
  }

  const parsed = parseStrictDate(String(lastDonated).slice(0, 10));
  if (!parsed) {
    return {
      eligibleNow: true,
      nextDate: null,
      daysElapsed: DONATION_GAP_DAYS,
      daysRemaining: 0,
      gapDays: DONATION_GAP_DAYS
    };
  }

  const todayUtc = new Date(
    Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
  );
  const diffDays = Math.floor((todayUtc.getTime() - parsed.date.getTime()) / MS_PER_DAY);
  const daysElapsed = Math.max(0, Math.min(DONATION_GAP_DAYS, diffDays));
  const daysRemaining = Math.max(0, DONATION_GAP_DAYS - diffDays);

  const eligibleUtc = new Date(parsed.date.getTime() + DONATION_GAP_DAYS * MS_PER_DAY);
  const nextDateIso = eligibleUtc.toISOString().slice(0, 10);

  return {
    eligibleNow: diffDays >= DONATION_GAP_DAYS,
    nextDate: nextDateIso,
    daysElapsed,
    daysRemaining,
    gapDays: DONATION_GAP_DAYS
  };
}

/**
 * Checks whether a single donor profile + user row is eligible for a request.
 * All 7 conditions must hold:
 *  1. Blood group compatibility (donorGroup -> request.blood_group)
 *  2. Same city (case-insensitive, trimmed)
 *  3. Donor availability toggle is ON (is_available === 1 / true)
 *  4. last_donated is NULL or at least 90 days ago
 *  5. Donor age is 18-65 inclusive and weight >= 45 kg
 *  6. Donor account is not blocked (is_blocked === 0 / false)
 *  7. Donor is not the requester themselves (donorUserId !== request.requester_id)
 */
function isEligible(donor, request, referenceDate = new Date()) {
  if (!donor || !request) return false;

  const donorUserId = donor.user_id ?? donor.id;

  // Rule 7: Donor cannot fulfill their own request
  if (
    donorUserId !== undefined &&
    request.requester_id !== undefined &&
    Number(donorUserId) === Number(request.requester_id)
  ) {
    return false;
  }

  // Rule 6: Blocked users cannot receive or respond to requests
  if (Number(donor.is_blocked) === 1 || donor.is_blocked === true) {
    return false;
  }

  // Rule 3: Availability toggle must be active
  if (!(Number(donor.is_available) === 1 || donor.is_available === true)) {
    return false;
  }

  // Rule 1: Blood compatibility (simplified RBC matrix for all components)
  if (!canDonate(donor.blood_group, request.blood_group)) {
    return false;
  }

  // Rule 2: Same city (case-insensitive, trimmed)
  const donorCity = String(donor.city || '').trim().toLowerCase();
  const reqCity = String(request.city || '').trim().toLowerCase();
  if (!donorCity || donorCity !== reqCity) {
    return false;
  }

  // Rule 5: Age 18-65 and weight >= 45 kg
  const parsedDob = parseStrictDate(String(donor.dob || '').slice(0, 10));
  if (!parsedDob) return false;
  const age = calculateAgeFromUtc(parsedDob.date, referenceDate);
  if (age < 18 || age > 65) return false;

  const weight = Number(donor.weight_kg);
  if (!Number.isFinite(weight) || weight < 45) return false;

  // Rule 4: At least 90 days since last donation (or never donated)
  const gapInfo = nextEligibleDate(donor.last_donated, referenceDate);
  if (!gapInfo.eligibleNow) return false;

  return true;
}

/**
 * Queries SQLite for candidate donors in the same city and filters them
 * through `isEligible(donor, request)` to return all matching donor rows.
 */
function getEligibleDonors(request) {
  if (!request || !request.city || !request.blood_group) return [];

  const targetCity = String(request.city).trim().toLowerCase();

  // Pre-filter in SQL by city (case-insensitive), availability, and unblocked status,
  // then evaluate full 7-rule eligibility in JS for guaranteed single-source accuracy.
  const candidates = db
    .prepare(
      `SELECT
         u.id AS user_id,
         u.name,
         u.email,
         u.phone,
         u.role,
         u.is_blocked,
         d.blood_group,
         d.city,
         d.area,
         d.dob,
         d.weight_kg,
         d.last_donated,
         d.is_available,
         d.total_donations
       FROM donors d
       JOIN users u ON u.id = d.user_id
       WHERE u.role = 'donor'
         AND u.is_blocked = 0
         AND d.is_available = 1
         AND LOWER(TRIM(d.city)) = ?`
    )
    .all(targetCity);

  return candidates.filter((donor) => isEligible(donor, request));
}

module.exports = {
  COMPATIBILITY_MAP,
  DONATION_GAP_DAYS,
  canDonate,
  nextEligibleDate,
  isEligible,
  getEligibleDonors
};
