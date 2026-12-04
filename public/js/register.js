(function () {
  document.addEventListener('DOMContentLoaded', () => {
    window.LifeLineAuth.redirectIfAuthenticated();

    const form = document.getElementById('register-form');
    const step1Panel = document.getElementById('step-1-panel');
    const step2Panel = document.getElementById('step-2-panel');
    const indicator1 = document.getElementById('indicator-step-1');
    const indicator2 = document.getElementById('indicator-step-2');
    const indicatorDivider = document.getElementById('indicator-divider');

    const roleInput = document.getElementById('role-input');
    const roleCards = document.querySelectorAll('.role-card');
    const step1NextBtn = document.getElementById('step-1-next-btn');
    const step2BackBtn = document.getElementById('step-2-back-btn');
    const submitBtn = document.getElementById('register-submit-btn');
    const errorBanner = document.getElementById('form-error-banner');

    const nameInput = document.getElementById('reg-name');
    const emailInput = document.getElementById('reg-email');
    const phoneInput = document.getElementById('reg-phone');
    const phonePreview = document.getElementById('phone-preview');
    const passwordInput = document.getElementById('reg-password');
    const confirmInput = document.getElementById('reg-confirm-password');

    const bloodChips = document.querySelectorAll('.blood-chip');
    const bloodInput = document.getElementById('reg-blood-group');
    const cityInput = document.getElementById('reg-city');
    const areaInput = document.getElementById('reg-area');
    const dobInput = document.getElementById('reg-dob');
    const weightInput = document.getElementById('reg-weight');
    const lastDonatedInput = document.getElementById('reg-last-donated');
    const availableInput = document.getElementById('reg-available');
    const consentInput = document.getElementById('reg-consent');

    function setFieldError(id, inputEl, message) {
      const errEl = document.getElementById(id);
      if (errEl) errEl.textContent = message || '';
      if (inputEl) {
        if (message) inputEl.classList.add('has-error');
        else inputEl.classList.remove('has-error');
      }
    }

    function clearAllErrors() {
      errorBanner.classList.add('hidden');
      errorBanner.textContent = '';
      document.querySelectorAll('.field-error').forEach((el) => {
        el.textContent = '';
      });
      document.querySelectorAll('.form-control.has-error').forEach((el) => {
        el.classList.remove('has-error');
      });
    }

    function formatIndianPhone(raw) {
      const digits = String(raw || '').replace(/\D/g, '');
      let local = digits;
      if (digits.length === 12 && digits.startsWith('91')) local = digits.slice(2);
      else if (digits.length === 11 && digits.startsWith('0')) local = digits.slice(1);
      if (!/^[6-9]\d{9}$/.test(local)) return null;
      return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
    }

    function updatePhonePreview() {
      const formatted = formatIndianPhone(phoneInput.value);
      if (formatted) {
        phonePreview.textContent = formatted;
        phonePreview.classList.remove('hidden');
      } else {
        phonePreview.textContent = '';
        phonePreview.classList.add('hidden');
      }
    }

    phoneInput.addEventListener('input', updatePhonePreview);

    function setupEyeToggle(btnId, inputId) {
      const btn = document.getElementById(btnId);
      const input = document.getElementById(inputId);
      if (!btn || !input) return;
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    }
    setupEyeToggle('toggle-reg-password', 'reg-password');
    setupEyeToggle('toggle-reg-confirm', 'reg-confirm-password');

    function updatePasswordStrength() {
      const pwd = passwordInput.value;
      const bars = [
        document.getElementById('str-bar-1'),
        document.getElementById('str-bar-2'),
        document.getElementById('str-bar-3'),
        document.getElementById('str-bar-4')
      ];
      const label = document.getElementById('strength-label');

      bars.forEach((b) => {
        b.className = 'strength-bar';
      });

      if (!pwd) {
        label.textContent = 'Enter at least 8 characters with letters & numbers';
        return;
      }

      let score = 0;
      if (pwd.length >= 8) score += 1;
      if (/[A-Za-z]/.test(pwd) && /\d/.test(pwd)) score += 1;
      if (pwd.length >= 10 && /[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
      if (/[^A-Za-z0-9]/.test(pwd)) score += 1;

      const levels = [
        { cls: 'active-weak', text: 'Weak — use 8+ chars with letters and numbers' },
        { cls: 'active-fair', text: 'Fair — meets basic requirement' },
        { cls: 'active-good', text: 'Good password' },
        { cls: 'active-strong', text: 'Strong password' }
      ];
      const idx = Math.max(0, Math.min(score - 1, 3));
      for (let i = 0; i <= idx; i += 1) {
        bars[i].classList.add(levels[idx].cls);
      }
      label.textContent = levels[idx].text;
    }

    passwordInput.addEventListener('input', updatePasswordStrength);

    function selectRole(role) {
      roleInput.value = role;
      roleCards.forEach((card) => {
        const active = card.dataset.role === role;
        card.classList.toggle('selected', active);
        card.setAttribute('aria-pressed', String(active));
      });

      if (role === 'donor') {
        indicator2.classList.remove('hidden');
        indicatorDivider.classList.remove('hidden');
        step1NextBtn.textContent = 'Next: Donor Details →';
      } else {
        indicator2.classList.add('hidden');
        indicatorDivider.classList.add('hidden');
        step1NextBtn.textContent = 'Create Account';
      }
    }

    roleCards.forEach((card) => {
      card.addEventListener('click', () => selectRole(card.dataset.role));
    });

    const initialRole = new URLSearchParams(window.location.search).get('role');
    if (initialRole === 'requester' || initialRole === 'donor') {
      selectRole(initialRole);
    }

    bloodChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        bloodChips.forEach((c) => c.classList.remove('selected'));
        chip.classList.add('selected');
        bloodInput.value = chip.dataset.bg;
        setFieldError('err-blood-group', null, '');
      });
    });

    function validateStep1() {
      let valid = true;

      const name = nameInput.value.trim();
      if (name.length < 2) {
        setFieldError('err-name', nameInput, 'Please enter your full name (at least 2 characters)');
        valid = false;
      } else {
        setFieldError('err-name', nameInput, '');
      }

      const email = emailInput.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        setFieldError('err-email', emailInput, 'Please enter a valid email address');
        valid = false;
      } else {
        setFieldError('err-email', emailInput, '');
      }

      const formattedPhone = formatIndianPhone(phoneInput.value);
      if (!formattedPhone) {
        setFieldError('err-phone', phoneInput, 'Enter a valid 10-digit Indian mobile starting with 6–9');
        valid = false;
      } else {
        setFieldError('err-phone', phoneInput, '');
      }

      const pwd = passwordInput.value;
      if (pwd.length < 8 || !/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) {
        setFieldError('err-password', passwordInput, 'Password must be 8+ chars with at least 1 letter and 1 number');
        valid = false;
      } else {
        setFieldError('err-password', passwordInput, '');
      }

      if (confirmInput.value !== pwd || !confirmInput.value) {
        setFieldError('err-confirm-password', confirmInput, 'Passwords do not match');
        valid = false;
      } else {
        setFieldError('err-confirm-password', confirmInput, '');
      }

      return valid;
    }

    function calculateAge(dobStr) {
      const m = dobStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return null;
      const y = Number(m[1]);
      const mo = Number(m[2]) - 1;
      const d = Number(m[3]);
      const dt = new Date(y, mo, d);
      if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;

      const now = new Date();
      let age = now.getFullYear() - y;
      const md = now.getMonth() - mo;
      if (md < 0 || (md === 0 && now.getDate() < d)) age -= 1;
      return age;
    }

    function validateStep2() {
      let valid = true;

      if (!bloodInput.value) {
        setFieldError('err-blood-group', null, 'Please select your blood group');
        valid = false;
      } else {
        setFieldError('err-blood-group', null, '');
      }

      if (cityInput.value.trim().length < 2) {
        setFieldError('err-city', cityInput, 'Please enter your city');
        valid = false;
      } else {
        setFieldError('err-city', cityInput, '');
      }

      const age = calculateAge(dobInput.value);
      if (age === null) {
        setFieldError('err-dob', dobInput, 'Please enter a valid date of birth');
        valid = false;
      } else if (age < 18 || age > 65) {
        setFieldError('err-dob', dobInput, 'Donors must be between 18 and 65 years old');
        valid = false;
      } else {
        setFieldError('err-dob', dobInput, '');
      }

      const weight = Number(weightInput.value);
      if (!Number.isFinite(weight) || weight < 45) {
        setFieldError('err-weight', weightInput, 'Minimum weight required to donate blood is 45 kg');
        valid = false;
      } else {
        setFieldError('err-weight', weightInput, '');
      }

      if (lastDonatedInput.value) {
        const lastDate = new Date(lastDonatedInput.value);
        const today = new Date();
        today.setHours(23, 59, 59, 999);
        if (Number.isNaN(lastDate.getTime()) || lastDate > today) {
          setFieldError('err-last-donated', lastDonatedInput, 'Last donation date cannot be in the future');
          valid = false;
        } else {
          setFieldError('err-last-donated', lastDonatedInput, '');
        }
      } else {
        setFieldError('err-last-donated', lastDonatedInput, '');
      }

      if (!consentInput.checked) {
        setFieldError('err-consent', null, 'Please accept the contact-sharing consent to register as a donor');
        valid = false;
      } else {
        setFieldError('err-consent', null, '');
      }

      return valid;
    }

    function showStep(stepNumber) {
      if (stepNumber === 1) {
        step1Panel.classList.remove('hidden');
        step2Panel.classList.add('hidden');
        indicator1.classList.add('active');
        indicator1.classList.remove('completed');
        indicator2.classList.remove('active');
      } else {
        step1Panel.classList.add('hidden');
        step2Panel.classList.remove('hidden');
        indicator1.classList.remove('active');
        indicator1.classList.add('completed');
        indicator2.classList.add('active');
      }
    }

    async function submitRegistration() {
      clearAllErrors();

      const role = roleInput.value;
      const step1Valid = validateStep1();
      if (!step1Valid) {
        showStep(1);
        return;
      }

      if (role === 'donor' && !validateStep2()) {
        showStep(2);
        return;
      }

      const activeBtn = role === 'donor' ? submitBtn : step1NextBtn;
      const originalText = activeBtn.textContent;
      activeBtn.disabled = true;
      activeBtn.textContent = 'Creating account...';

      const payload = {
        name: nameInput.value.trim(),
        email: emailInput.value.trim().toLowerCase(),
        phone: phoneInput.value.trim(),
        password: passwordInput.value,
        confirm_password: confirmInput.value,
        role
      };

      if (role === 'donor') {
        payload.blood_group = bloodInput.value;
        payload.city = cityInput.value.trim();
        payload.area = areaInput.value.trim();
        payload.dob = dobInput.value;
        payload.weight_kg = Number(weightInput.value);
        payload.last_donated = lastDonatedInput.value || null;
        payload.is_available = availableInput.checked;
        payload.consent = consentInput.checked;
      }

      try {
        const data = await window.LifeLineApi.request('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        window.LifeLineApi.setSession(data.token, data.user);
        window.showToast('Account created! Welcome to LifeLine.', 'success');
        window.location.href = window.LifeLineAuth.getHomeForRole(data.user.role);
      } catch (err) {
        errorBanner.textContent = err.message || 'Registration failed. Please check your details.';
        errorBanner.classList.remove('hidden');
        if (err.data && err.data.fieldErrors) {
          const fe = err.data.fieldErrors;
          if (fe.name) setFieldError('err-name', nameInput, fe.name);
          if (fe.email) setFieldError('err-email', emailInput, fe.email);
          if (fe.phone) setFieldError('err-phone', phoneInput, fe.phone);
          if (fe.password) setFieldError('err-password', passwordInput, fe.password);
          if (fe.confirm_password) setFieldError('err-confirm-password', confirmInput, fe.confirm_password);
          if (fe.blood_group) setFieldError('err-blood-group', null, fe.blood_group);
          if (fe.city) setFieldError('err-city', cityInput, fe.city);
          if (fe.dob) setFieldError('err-dob', dobInput, fe.dob);
          if (fe.weight_kg) setFieldError('err-weight', weightInput, fe.weight_kg);
          if (fe.last_donated) setFieldError('err-last-donated', lastDonatedInput, fe.last_donated);
          if (fe.consent) setFieldError('err-consent', null, fe.consent);

          if (fe.name || fe.email || fe.phone || fe.password || fe.confirm_password || fe.role) {
            showStep(1);
          }
        }
        window.showToast(err.message || 'Could not complete registration', 'error');
      } finally {
        activeBtn.disabled = false;
        activeBtn.textContent = originalText;
      }
    }

    step1NextBtn.addEventListener('click', () => {
      clearAllErrors();
      if (!validateStep1()) return;

      if (roleInput.value === 'donor') {
        showStep(2);
      } else {
        submitRegistration();
      }
    });

    step2BackBtn.addEventListener('click', () => {
      showStep(1);
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitRegistration();
    });
  });
})();
