(function () {
  const RING_CIRCUMFERENCE = 2 * Math.PI * 44; // ~276.46

  function formatIndianPhone(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    let local = digits;
    if (digits.length === 12 && digits.startsWith('91')) local = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) local = digits.slice(1);
    if (!/^[6-9]\d{9}$/.test(local)) return null;
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  }

  function formatReadableDate(isoDate) {
    if (!isoDate) return '';
    const dt = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return isoDate;
    return dt.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }

  function formatComponent(comp) {
    if (comp === 'platelets') return 'Platelets';
    if (comp === 'plasma') return 'Plasma';
    return 'Whole Blood';
  }

  function createCheckPill(label, passed) {
    const pill = document.createElement('span');
    pill.className = `check-pill ${passed ? 'pass' : 'fail'}`;
    pill.textContent = `${passed ? '✓' : '✕'} ${label}`;
    return pill;
  }

  function createBadgeSvg(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    if (id === 'first_drop') {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', 'M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z');
      svg.appendChild(p);
    } else if (id === 'life_saver') {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z');
      svg.appendChild(p);
    } else {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '8');
      c.setAttribute('r', '7');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      p.setAttribute('points', '8.21 13.89 7 23 12 20 17 23 15.79 13.88');
      svg.append(c, p);
    }
    return svg;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const authUser = await window.LifeLineAuth.requireAuthPage(['donor']);
    if (!authUser) return;

    const main = document.getElementById('page-content');
    const skeleton = document.getElementById('profile-skeleton');
    const mainGrid = document.getElementById('profile-main-grid');
    main.classList.remove('hidden');

    const form = document.getElementById('profile-form');
    const nameInput = document.getElementById('prof-name');
    const phoneInput = document.getElementById('prof-phone');
    const phonePreview = document.getElementById('prof-phone-preview');
    const bloodChips = document.querySelectorAll('#prof-blood-chips .blood-chip');
    const bloodInput = document.getElementById('prof-blood-group');
    const cityInput = document.getElementById('prof-city');
    const areaInput = document.getElementById('prof-area');
    const dobInput = document.getElementById('prof-dob');
    const weightInput = document.getElementById('prof-weight');
    const lastDonatedInput = document.getElementById('prof-last-donated');
    const availInput = document.getElementById('prof-available');
    const quickAvailToggle = document.getElementById('quick-avail-toggle');
    const quickAvailStatus = document.getElementById('quick-avail-status');
    const saveBtn = document.getElementById('prof-save-btn');
    const errorBanner = document.getElementById('profile-error-banner');

    function setFieldError(id, inputEl, message) {
      const el = document.getElementById(id);
      if (el) el.textContent = message || '';
      if (inputEl) inputEl.classList.toggle('has-error', Boolean(message));
    }

    function clearErrors() {
      errorBanner.classList.add('hidden');
      errorBanner.textContent = '';
      document.querySelectorAll('.field-error').forEach((el) => {
        el.textContent = '';
      });
      document.querySelectorAll('.form-control.has-error').forEach((el) => {
        el.classList.remove('has-error');
      });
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

    function selectBloodChip(bg) {
      bloodInput.value = bg;
      bloodChips.forEach((c) => c.classList.toggle('selected', c.dataset.bg === bg));
    }

    bloodChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        selectBloodChip(chip.dataset.bg);
        setFieldError('err-prof-blood-group', null, '');
      });
    });

    function renderProfile(profile) {
      const { user, donor, eligibility, badges, history } = profile;

      // Update stored session user so navbar stays fresh
      const token = window.LifeLineApi.getToken();
      if (token) {
        window.LifeLineApi.setSession(token, { ...user, donor });
        window.LifeLineAuth.renderNavbar({ ...user, donor });
      }

      document.getElementById('profile-blood-badge').textContent = donor.blood_group;
      document.getElementById('profile-hero-name').textContent = user.name;
      const areaCity = donor.area ? `${donor.area}, ${donor.city}` : donor.city;
      document.getElementById('profile-hero-meta').textContent = `${areaCity} • ${user.phone} • ${user.email}`;

      // Availability sync
      availInput.checked = donor.is_available;
      quickAvailToggle.checked = donor.is_available;
      quickAvailStatus.textContent = donor.is_available ? 'Active — receiving alerts' : 'Paused — hidden from board';

      // Form fields
      nameInput.value = user.name;
      phoneInput.value = user.phone;
      updatePhonePreview();
      selectBloodChip(donor.blood_group);
      cityInput.value = donor.city;
      areaInput.value = donor.area || '';
      dobInput.value = donor.dob;
      weightInput.value = donor.weight_kg;
      lastDonatedInput.value = donor.last_donated || '';

      // 90-day progress ring
      const ringEl = document.getElementById('eligibility-ring');
      const daysNumEl = document.getElementById('ring-days-num');
      const daysSubEl = document.getElementById('ring-days-sub');
      const titleEl = document.getElementById('eligibility-title');
      const subtitleEl = document.getElementById('eligibility-subtitle');

      const ratio = Math.max(0, Math.min(1, eligibility.days_elapsed / eligibility.gap_days));
      const offset = RING_CIRCUMFERENCE * (1 - ratio);
      ringEl.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      ringEl.style.strokeDashoffset = String(offset);

      if (eligibility.gap_eligible) {
        ringEl.classList.add('is-ready');
        daysNumEl.textContent = 'Ready';
        daysSubEl.textContent = '90/90 days';
        if (eligibility.eligible_now) {
          titleEl.textContent = 'Eligible to donate today';
          subtitleEl.textContent = donor.last_donated
            ? `Last donated on ${formatReadableDate(donor.last_donated)}. Thank you for saving lives!`
            : 'No recent donation cooldown on record. You can respond to matching requests.';
        } else {
          titleEl.textContent = '90-day recovery complete';
          subtitleEl.textContent = 'Turn on availability and ensure age (18–65) & weight (45+ kg) criteria are met.';
        }
      } else {
        ringEl.classList.remove('is-ready');
        daysNumEl.textContent = String(eligibility.days_remaining);
        daysSubEl.textContent = eligibility.days_remaining === 1 ? 'day left' : 'days left';
        titleEl.textContent = `Next eligible to donate on ${formatReadableDate(eligibility.next_eligible_date)}`;
        subtitleEl.textContent = `Last donated on ${formatReadableDate(donor.last_donated)} (${eligibility.days_elapsed} of ${eligibility.gap_days} days elapsed).`;
      }

      const checksEl = document.getElementById('eligibility-checks');
      checksEl.replaceChildren(
        createCheckPill('Available ON', donor.is_available),
        createCheckPill('90-day gap', eligibility.gap_eligible),
        createCheckPill('Age 18–65', eligibility.age_eligible),
        createCheckPill('Weight ≥ 45 kg', eligibility.weight_eligible)
      );

      // Badges
      const totalDonations = Number(donor.total_donations || 0);
      document.getElementById('total-donations-pill').textContent =
        `${totalDonations} ${totalDonations === 1 ? 'donation' : 'donations'}`;

      const badgesGrid = document.getElementById('badges-grid');
      badgesGrid.replaceChildren();
      badges.forEach((b) => {
        const tier = document.createElement('div');
        tier.className = `badge-tier ${b.unlocked ? 'unlocked' : ''}`;

        const iconWrap = document.createElement('div');
        iconWrap.className = 'badge-tier-icon';
        iconWrap.appendChild(createBadgeSvg(b.id));

        const info = document.createElement('div');
        info.style.flex = '1';

        const titleRow = document.createElement('div');
        titleRow.style.display = 'flex';
        titleRow.style.alignItems = 'center';
        titleRow.style.justifyContent = 'space-between';
        titleRow.style.gap = '8px';

        const title = document.createElement('strong');
        title.textContent = b.title;

        const status = document.createElement('span');
        status.className = `badge ${b.unlocked ? 'badge-green' : ''}`;
        status.textContent = b.unlocked ? 'Unlocked' : `${b.threshold} needed`;

        titleRow.append(title, status);

        const desc = document.createElement('p');
        desc.style.fontSize = '0.82rem';
        desc.style.color = 'var(--muted)';
        desc.style.marginTop = '2px';
        desc.textContent = b.description;

        info.append(titleRow, desc);
        tier.append(iconWrap, info);
        badgesGrid.appendChild(tier);
      });

      // Donation History
      const historyList = document.getElementById('history-list');
      historyList.replaceChildren();

      if (!history || history.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';

        const iconBox = document.createElement('div');
        iconBox.className = 'empty-state-icon';
        iconBox.appendChild(createBadgeSvg('first_drop'));

        const heading = document.createElement('strong');
        heading.style.display = 'block';
        heading.textContent = 'No donation history yet';

        const msg = document.createElement('p');
        msg.style.color = 'var(--muted)';
        msg.style.fontSize = '0.9rem';
        msg.style.marginTop = '4px';
        msg.textContent = 'When you accept and complete requests from the Live Board, they will appear here.';

        const boardLink = document.createElement('a');
        boardLink.href = '/board';
        boardLink.className = 'btn btn-outline btn-sm';
        boardLink.style.marginTop = '12px';
        boardLink.textContent = 'View Live Board';

        empty.append(iconBox, heading, msg, boardLink);
        historyList.appendChild(empty);
      } else {
        history.forEach((item) => {
          const row = document.createElement('div');
          row.className = 'history-item';

          const left = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = `${item.hospital} (${item.blood_group} • ${formatComponent(item.component)})`;

          const sub = document.createElement('p');
          sub.style.fontSize = '0.84rem';
          sub.style.color = 'var(--muted)';
          const loc = item.area ? `${item.area}, ${item.city}` : item.city;
          sub.textContent = `Patient: ${item.patient_name} • ${loc} • Responded ${new Date(item.responded_at).toLocaleDateString('en-IN')}`;
          left.append(title, sub);

          const statusPill = document.createElement('span');
          if (item.response_status === 'donated') {
            statusPill.className = 'badge badge-green';
            statusPill.textContent = 'Donated ✓';
          } else if (item.response_status === 'accepted') {
            statusPill.className = 'badge badge-red';
            statusPill.textContent = 'Pledged';
          } else {
            statusPill.className = 'badge';
            statusPill.textContent = 'Withdrawn';
          }

          row.append(left, statusPill);
          historyList.appendChild(row);
        });
      }
    }

    async function loadProfile() {
      try {
        const profile = await window.LifeLineApi.request('/api/donor/profile');
        skeleton.classList.add('hidden');
        mainGrid.classList.remove('hidden');
        renderProfile(profile);
      } catch (err) {
        skeleton.classList.add('hidden');
        window.showToast(err.message || 'Failed to load donor profile', 'error');
      }
    }

    quickAvailToggle.addEventListener('change', async () => {
      const nextValue = quickAvailToggle.checked;
      quickAvailToggle.disabled = true;
      try {
        const updated = await window.LifeLineApi.request('/api/donor/profile', {
          method: 'PUT',
          body: JSON.stringify({ is_available: nextValue })
        });
        renderProfile(updated);
        window.showToast(
          nextValue ? 'Availability turned ON — you will see matching requests.' : 'Availability paused.',
          'info'
        );
      } catch (err) {
        quickAvailToggle.checked = !nextValue;
        window.showToast(err.message || 'Could not update availability', 'error');
      } finally {
        quickAvailToggle.disabled = false;
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors();

      let valid = true;
      if (nameInput.value.trim().length < 2) {
        setFieldError('err-prof-name', nameInput, 'Full name must be at least 2 characters');
        valid = false;
      }
      if (!formatIndianPhone(phoneInput.value)) {
        setFieldError('err-prof-phone', phoneInput, 'Enter a valid 10-digit Indian mobile starting with 6–9');
        valid = false;
      }
      if (!bloodInput.value) {
        setFieldError('err-prof-blood-group', null, 'Please select a blood group');
        valid = false;
      }
      if (cityInput.value.trim().length < 2) {
        setFieldError('err-prof-city', cityInput, 'City is required');
        valid = false;
      }
      const weight = Number(weightInput.value);
      if (!Number.isFinite(weight) || weight < 45) {
        setFieldError('err-prof-weight', weightInput, 'Minimum weight required is 45 kg');
        valid = false;
      }
      if (!dobInput.value) {
        setFieldError('err-prof-dob', dobInput, 'Date of birth is required');
        valid = false;
      }

      if (!valid) return;

      const origText = saveBtn.textContent;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        const updated = await window.LifeLineApi.request('/api/donor/profile', {
          method: 'PUT',
          body: JSON.stringify({
            name: nameInput.value.trim(),
            phone: phoneInput.value.trim(),
            blood_group: bloodInput.value,
            city: cityInput.value.trim(),
            area: areaInput.value.trim(),
            dob: dobInput.value,
            weight_kg: Number(weightInput.value),
            last_donated: lastDonatedInput.value || null,
            is_available: availInput.checked
          })
        });
        renderProfile(updated);
        window.showToast('Donor profile updated successfully.', 'success');
      } catch (err) {
        errorBanner.textContent = err.message || 'Could not save changes';
        errorBanner.classList.remove('hidden');
        if (err.data && err.data.fieldErrors) {
          const fe = err.data.fieldErrors;
          if (fe.name) setFieldError('err-prof-name', nameInput, fe.name);
          if (fe.phone) setFieldError('err-prof-phone', phoneInput, fe.phone);
          if (fe.blood_group) setFieldError('err-prof-blood-group', null, fe.blood_group);
          if (fe.city) setFieldError('err-prof-city', cityInput, fe.city);
          if (fe.dob) setFieldError('err-prof-dob', dobInput, fe.dob);
          if (fe.weight_kg) setFieldError('err-prof-weight', weightInput, fe.weight_kg);
          if (fe.last_donated) setFieldError('err-prof-last-donated', lastDonatedInput, fe.last_donated);
        }
        window.showToast(err.message || 'Update failed', 'error');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = origText;
      }
    });

    await loadProfile();
  });
})();
