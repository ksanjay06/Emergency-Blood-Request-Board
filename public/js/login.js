(function () {
  document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const isUnauthorized = params.get('unauthorized') === '1';
    if (!isUnauthorized) {
      window.LifeLineAuth.redirectIfAuthenticated();
    }

    const counterEl = document.getElementById('lives-helped-counter');
    const subtextEl = document.getElementById('donors-count-subtext');
    try {
      const stats = await window.LifeLineApi.request('/api/public/stats');
      const helped = Number(stats.requests_fulfilled || 0);
      const donors = Number(stats.registered_donors || 0);
      counterEl.textContent = `${helped} ${helped === 1 ? 'life' : 'lives'} helped so far`;
      if (donors > 0) {
        subtextEl.textContent = `${donors} registered ${donors === 1 ? 'donor' : 'donors'} across ${stats.cities_covered || 1} ${(stats.cities_covered || 1) === 1 ? 'city' : 'cities'}`;
      }
    } catch (e) {
      // Keep default text on public stats failure
    }

    const form = document.getElementById('login-form');
    const emailInput = document.getElementById('login-email');
    const passwordInput = document.getElementById('login-password');
    const toggleBtn = document.getElementById('toggle-login-password');
    const errorBanner = document.getElementById('login-error-banner');
    const submitBtn = document.getElementById('login-submit-btn');

    if (isUnauthorized && errorBanner) {
      errorBanner.textContent = 'You do not have permission for that page. Sign in with an authorized account.';
      errorBanner.classList.remove('hidden');
    }

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const show = passwordInput.type === 'password';
        passwordInput.type = show ? 'text' : 'password';
        toggleBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBanner.classList.add('hidden');
      errorBanner.textContent = '';

      const emailErr = document.getElementById('err-login-email');
      const pwdErr = document.getElementById('err-login-password');
      emailErr.textContent = '';
      pwdErr.textContent = '';
      emailInput.classList.remove('has-error');
      passwordInput.classList.remove('has-error');

      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;

      let valid = true;
      if (!email) {
        emailErr.textContent = 'Please enter your email address';
        emailInput.classList.add('has-error');
        valid = false;
      }
      if (!password) {
        pwdErr.textContent = 'Please enter your password';
        passwordInput.classList.add('has-error');
        valid = false;
      }
      if (!valid) return;

      const origText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';

      try {
        const data = await window.LifeLineApi.request('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });
        window.LifeLineApi.setSession(data.token, data.user);
        window.showToast(`Welcome back, ${data.user.name}!`, 'success');
        window.location.href = window.LifeLineAuth.getHomeForRole(data.user.role);
      } catch (err) {
        errorBanner.textContent = err.message || 'Invalid email or password';
        errorBanner.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    });
  });
})();
