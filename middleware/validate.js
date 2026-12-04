const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const COMPONENTS = ['whole_blood', 'platelets', 'plasma'];
const URGENCIES = ['critical', 'within_24h', 'planned'];

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeEmail(value) {
  return cleanString(value).toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Validates Indian 10-digit mobile numbers starting with 6-9.
 * Accepts optional +91 / 91 / 0 prefix and formatting spaces/hyphens.
 * Returns canonical "+91 XXXXX XXXXX" display format, or null if invalid.
 */
function normalizeIndianPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  let local = digits;

  if (digits.length === 12 && digits.startsWith('91')) {
    local = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    local = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(local)) {
    return null;
  }

  return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
}

function validatePassword(password) {
  if (typeof password !== 'string') {
    return 'Password is required';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters long';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include at least 1 letter and 1 number';
  }
  return null;
}

function parseStrictDate(dateStr) {
  const cleaned = cleanString(dateStr);
  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return { cleaned, date };
}

function calculateAgeFromUtc(dobDate, now = new Date()) {
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth();
  const todayDay = now.getDate();

  let age = todayYear - dobDate.getUTCFullYear();
  const monthDiff = todayMonth - dobDate.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && todayDay < dobDate.getUTCDate())) {
    age -= 1;
  }
  return age;
}

function validateDonorFields(input, { requireConsent = false } = {}) {
  const errors = {};

  const bloodGroup = cleanString(input.blood_group).toUpperCase();
  if (!BLOOD_GROUPS.includes(bloodGroup)) {
    errors.blood_group = 'Please select a valid blood group';
  }

  const city = cleanString(input.city);
  if (city.length < 2 || city.length > 80) {
    errors.city = 'City must be between 2 and 80 characters';
  }

  const areaRaw = cleanString(input.area);
  if (areaRaw.length > 100) {
    errors.area = 'Area must be 100 characters or fewer';
  }
  const area = areaRaw ? areaRaw : null;

  const parsedDob = parseStrictDate(input.dob);
  if (!parsedDob) {
    errors.dob = 'Please enter a valid date of birth';
  } else {
    const age = calculateAgeFromUtc(parsedDob.date);
    if (age < 18 || age > 65) {
      errors.dob = 'Donors must be between 18 and 65 years old';
    }
  }

  const weight = Number(input.weight_kg);
  if (!Number.isFinite(weight) || !Number.isInteger(weight) || weight < 45 || weight > 250) {
    if (Number.isFinite(weight) && weight > 0 && weight < 45) {
      errors.weight_kg = 'Minimum weight required to donate blood is 45 kg';
    } else if (Number.isFinite(weight) && !Number.isInteger(weight) && weight >= 45 && weight <= 250) {
      // Allow rounding to integer if a decimal >= 45 was sent, otherwise flag invalid
    } else {
      errors.weight_kg = 'Please enter a valid weight in kg (minimum 45 kg)';
    }
  }

  let parsedWeight = Number(input.weight_kg);
  if (!Number.isFinite(parsedWeight) || parsedWeight < 45 || parsedWeight > 250) {
    if (!errors.weight_kg) {
      errors.weight_kg =
        Number.isFinite(parsedWeight) && parsedWeight > 0 && parsedWeight < 45
          ? 'Minimum weight required to donate blood is 45 kg'
          : 'Please enter a valid weight in kg (minimum 45 kg)';
    }
  } else {
    delete errors.weight_kg;
    parsedWeight = Math.round(parsedWeight);
  }

  let lastDonated = null;
  if (input.last_donated !== undefined && input.last_donated !== null && cleanString(input.last_donated) !== '') {
    const parsedLast = parseStrictDate(input.last_donated);
    if (!parsedLast) {
      errors.last_donated = 'Please enter a valid last donation date';
    } else {
      const todayUtc = new Date();
      const todayOnly = new Date(
        Date.UTC(todayUtc.getFullYear(), todayUtc.getMonth(), todayUtc.getDate())
      );
      if (parsedLast.date > todayOnly) {
        errors.last_donated = 'Last donation date cannot be in the future';
      } else if (parsedDob && parsedLast.date <= parsedDob.date) {
        errors.last_donated = 'Last donation date must be after date of birth';
      } else {
        lastDonated = parsedLast.cleaned;
      }
    }
  }

  const isAvailable =
    input.is_available === undefined
      ? 1
      : input.is_available === true || input.is_available === 1 || input.is_available === '1'
        ? 1
        : 0;

  if (requireConsent && input.consent !== true) {
    errors.consent = 'Please confirm the contact-sharing consent to register as a donor';
  }

  return {
    errors,
    data: {
      blood_group: bloodGroup,
      city,
      area,
      dob: parsedDob ? parsedDob.cleaned : null,
      weight_kg: parsedWeight,
      last_donated: lastDonated,
      is_available: isAvailable
    }
  };
}

module.exports = {
  BLOOD_GROUPS,
  COMPONENTS,
  URGENCIES,
  cleanString,
  normalizeEmail,
  isValidEmail,
  normalizeIndianPhone,
  validatePassword,
  parseStrictDate,
  calculateAgeFromUtc,
  validateDonorFields
};
