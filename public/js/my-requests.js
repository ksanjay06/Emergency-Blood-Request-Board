(function () {
  function formatIndianPhone(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    let local = digits;
    if (digits.length === 12 && digits.startsWith('91')) local = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) local = digits.slice(1);
    if (!/^[6-9]\d{9}$/.test(local)) return null;
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  }

  function toTelDigits(phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  }

  function toWaDigits(phone) {
    return String(phone || '').replace(/\D/g, '');
  }

  function formatComponent(c) {
    if (c === 'platelets') return 'Platelets';
    if (c === 'plasma') return 'Plasma';
    return 'Whole Blood';
  }

  function formatUrgency(u) {
    if (u === 'critical') return 'Critical';
    if (u === 'within_24h') return 'Within 24h';
    return 'Planned';
  }

  function formatRelativeTime(ts) {
    const dt = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`);
    if (Number.isNaN(dt.getTime())) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const min = Math.floor(diffSec / 60);
    if (min < 60) return `${min} min ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const days = Math.floor(hr / 24);
    return `${days}d ago`;
  }

  function formatCountdown(neededByIso) {
    const target = Date.parse(neededByIso);
    if (!Number.isFinite(target)) return '';
    const diffMs = target - Date.now();
    if (diffMs <= 0) return 'Time elapsed';
    const totalMin = Math.floor(diffMs / 60000);
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (hrs >= 24) {
      const days = Math.floor(hrs / 24);
      return `${days}d ${hrs % 24}h left`;
    }
    return `${hrs}h ${mins}m left`;
  }

  function setDefaultNeededBy(input) {
    const dt = new Date(Date.now() + 6 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    input.value = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await window.LifeLineAuth.requireAuthPage(['requester']);
    if (!user) return;

    const main = document.getElementById('page-content');
    const summary = document.getElementById('requester-welcome-summary');
    if (summary) {
      summary.textContent = `Signed in as ${user.name} • ${user.phone}`;
    }
    main.classList.remove('hidden');

    const form = document.getElementById('create-request-form');
    const patientInput = document.getElementById('req-patient');
    const bloodChips = document.querySelectorAll('#req-blood-chips .blood-chip');
    const bloodInput = document.getElementById('req-blood-group');
    const componentInput = document.getElementById('req-component');
    const unitsInput = document.getElementById('req-units');
    const hospitalInput = document.getElementById('req-hospital');
    const cityInput = document.getElementById('req-city');
    const areaInput = document.getElementById('req-area');
    const urgencyInput = document.getElementById('req-urgency');
    const neededByInput = document.getElementById('req-needed-by');
    const phoneInput = document.getElementById('req-phone');
    const phonePreview = document.getElementById('req-phone-preview');
    const reasonInput = document.getElementById('req-reason');
    const submitBtn = document.getElementById('req-submit-btn');
    const errorBanner = document.getElementById('req-error-banner');
    const previewText = document.getElementById('eligible-preview-text');
    const skeleton = document.getElementById('mine-skeleton');
    const mineList = document.getElementById('mine-list');
    const refreshBtn = document.getElementById('refresh-mine-btn');

    // Prefill attender phone from user profile for convenience
    if (user.phone) {
      phoneInput.value = user.phone;
    }
    setDefaultNeededBy(neededByInput);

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
    updatePhonePreview();
    phoneInput.addEventListener('input', updatePhonePreview);

    let previewTimer = null;
    async function refreshEligibleCountPreview() {
      const bg = bloodInput.value;
      const city = cityInput.value.trim();
      if (!bg || city.length < 2) {
        previewText.textContent = 'Select blood group & city to check matching donors nearby';
        return;
      }

      try {
        const res = await window.LifeLineApi.request(
          `/api/requests/eligible-count?blood_group=${encodeURIComponent(bg)}&city=${encodeURIComponent(city)}`
        );
        const count = Number(res.count || 0);
        previewText.textContent = `${count} eligible ${count === 1 ? 'donor' : 'donors'} found nearby in ${city} for ${bg}`;
      } catch (e) {
        // Keep current text silently
      }
    }

    function schedulePreview() {
      window.clearTimeout(previewTimer);
      previewTimer = window.setTimeout(refreshEligibleCountPreview, 220);
    }

    bloodChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        bloodChips.forEach((c) => c.classList.remove('selected'));
        chip.classList.add('selected');
        bloodInput.value = chip.dataset.bg;
        document.getElementById('err-req-blood').textContent = '';
        schedulePreview();
      });
    });

    cityInput.addEventListener('input', schedulePreview);

    function setFieldError(id, inputEl, msg) {
      const el = document.getElementById(id);
      if (el) el.textContent = msg || '';
      if (inputEl) inputEl.classList.toggle('has-error', Boolean(msg));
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

    function renderMyRequests(requests) {
      skeleton.classList.add('hidden');
      mineList.classList.remove('hidden');
      mineList.replaceChildren();

      if (!requests || requests.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'card empty-state';

        const h = document.createElement('strong');
        h.style.display = 'block';
        h.textContent = 'No requests posted yet';

        const p = document.createElement('p');
        p.style.color = 'var(--muted)';
        p.style.marginTop = '6px';
        p.textContent = 'Fill out the form to alert compatible donors in your city immediately.';

        empty.append(h, p);
        mineList.appendChild(empty);
        return;
      }

      requests.forEach((reqItem) => {
        const card = document.createElement('article');
        card.className = `request-card urgency-${reqItem.urgency}`;
        card.dataset.requestId = String(reqItem.id);

        // Top row
        const top = document.createElement('div');
        top.className = 'request-card-top';

        const mainInfo = document.createElement('div');
        mainInfo.className = 'request-main-info';

        const drop = document.createElement('div');
        drop.className = 'blood-drop-badge';
        const dropSpan = document.createElement('span');
        dropSpan.textContent = reqItem.blood_group;
        drop.appendChild(dropSpan);

        const textWrap = document.createElement('div');
        const title = document.createElement('h3');
        title.style.fontSize = '1.1rem';
        title.textContent = `${reqItem.patient_name} — ${reqItem.hospital}`;

        const loc = document.createElement('p');
        loc.style.color = 'var(--muted)';
        loc.style.fontSize = '0.88rem';
        loc.style.marginTop = '2px';
        loc.textContent = `${reqItem.area ? `${reqItem.area}, ` : ''}${reqItem.city} • ${formatRelativeTime(reqItem.created_at)}`;

        textWrap.append(title, loc);
        mainInfo.append(drop, textWrap);

        const statusBadge = document.createElement('span');
        if (reqItem.status === 'fulfilled') {
          statusBadge.className = 'badge badge-green';
          statusBadge.textContent = 'Fulfilled';
        } else if (reqItem.status === 'open') {
          statusBadge.className = 'badge badge-red';
          statusBadge.textContent = 'Open';
        } else {
          statusBadge.className = 'badge';
          statusBadge.textContent = reqItem.status.charAt(0).toUpperCase() + reqItem.status.slice(1);
        }

        top.append(mainInfo, statusBadge);
        card.appendChild(top);

        // Meta pills
        const pills = document.createElement('div');
        pills.className = 'request-meta-pills';

        const urgPill = document.createElement('span');
        urgPill.className = `meta-pill urgency-pill-${reqItem.urgency}`;
        urgPill.textContent = formatUrgency(reqItem.urgency);

        const compPill = document.createElement('span');
        compPill.className = 'meta-pill';
        compPill.textContent = formatComponent(reqItem.component);

        const unitPill = document.createElement('span');
        unitPill.className = 'meta-pill';
        unitPill.textContent = `${reqItem.units_needed} ${reqItem.units_needed === 1 ? 'unit' : 'units'}`;

        const countdownPill = document.createElement('span');
        countdownPill.className = 'meta-pill';
        countdownPill.textContent = formatCountdown(reqItem.needed_by);

        pills.append(urgPill, compPill, unitPill, countdownPill);
        card.appendChild(pills);

        if (reqItem.reason) {
          const reasonP = document.createElement('p');
          reasonP.style.fontSize = '0.88rem';
          reasonP.style.color = 'var(--muted)';
          reasonP.style.marginTop = '10px';
          reasonP.textContent = reqItem.reason;
          card.appendChild(reasonP);
        }

        // Progress bar: X of Y donors pledged
        const progressWrap = document.createElement('div');
        progressWrap.className = 'progress-wrap';

        const progLabels = document.createElement('div');
        progLabels.className = 'progress-label-row';

        const progLeft = document.createElement('span');
        progLeft.textContent = `${reqItem.pledged_count} of ${reqItem.units_needed} donors pledged`;

        const progRight = document.createElement('span');
        progRight.textContent = `${reqItem.donated_count} confirmed donated`;

        progLabels.append(progLeft, progRight);

        const track = document.createElement('div');
        track.className = 'progress-track';
        const fill = document.createElement('div');
        const pct = Math.min(100, Math.round((reqItem.pledged_count / Math.max(1, reqItem.units_needed)) * 100));
        fill.className = `progress-fill ${pct >= 100 ? 'complete' : ''}`;
        fill.style.width = `${pct}%`;
        track.appendChild(fill);

        progressWrap.append(progLabels, track);
        card.appendChild(progressWrap);

        // Responses list (donor phone ONLY visible when status === accepted or donated)
        const respBox = document.createElement('div');
        respBox.className = 'responses-sublist';

        const respHeading = document.createElement('strong');
        respHeading.style.fontSize = '0.88rem';
        respHeading.textContent = `Donor Responses (${reqItem.responses.length})`;
        respBox.appendChild(respHeading);

        if (reqItem.responses.length === 0) {
          const noneMsg = document.createElement('p');
          noneMsg.style.fontSize = '0.84rem';
          noneMsg.style.color = 'var(--muted)';
          noneMsg.textContent = 'Waiting for compatible donors to respond...';
          respBox.appendChild(noneMsg);
        } else {
          reqItem.responses.forEach((resp) => {
            const row = document.createElement('div');
            row.className = 'donor-response-row';

            const info = document.createElement('div');
            const nameStrong = document.createElement('strong');
            nameStrong.style.fontSize = '0.9rem';
            nameStrong.textContent = `${resp.donor_name} (${resp.donor_blood_group})`;

            const metaSub = document.createElement('p');
            metaSub.style.fontSize = '0.8rem';
            metaSub.style.color = 'var(--muted)';
            const locText = resp.donor_area ? `${resp.donor_area}, ${resp.donor_city}` : resp.donor_city;
            metaSub.textContent = resp.donor_phone ? `${locText} • ${resp.donor_phone}` : `${locText} • Contact hidden`;

            info.append(nameStrong, metaSub);

            const actions = document.createElement('div');
            actions.className = 'contact-actions';

            if (resp.status === 'accepted' && resp.donor_phone) {
              const callLink = document.createElement('a');
              callLink.href = `tel:${toTelDigits(resp.donor_phone)}`;
              callLink.className = 'btn btn-outline btn-sm';
              callLink.textContent = 'Call';

              const waLink = document.createElement('a');
              waLink.href = `https://wa.me/${toWaDigits(resp.donor_phone)}`;
              waLink.target = '_blank';
              waLink.rel = 'noopener noreferrer';
              waLink.className = 'btn btn-whatsapp btn-sm';
              waLink.textContent = 'WhatsApp';

              const confirmBtn = document.createElement('button');
              confirmBtn.type = 'button';
              confirmBtn.className = 'btn btn-primary btn-sm';
              confirmBtn.textContent = 'Confirm Donated';
              confirmBtn.addEventListener('click', () => handleConfirmDonated(reqItem.id, resp.donor_id, confirmBtn));

              actions.append(callLink, waLink, confirmBtn);
            } else if (resp.status === 'donated') {
              const badge = document.createElement('span');
              badge.className = 'badge badge-green';
              badge.textContent = 'Donated ✓';
              actions.appendChild(badge);
            } else {
              const badge = document.createElement('span');
              badge.className = 'badge';
              badge.textContent = 'Withdrawn';
              actions.appendChild(badge);
            }

            row.append(info, actions);
            respBox.appendChild(row);
          });
        }
        card.appendChild(respBox);

        // Card footer actions
        const footerRow = document.createElement('div');
        footerRow.className = 'card-actions-row';

        const shareText = `URGENT ${reqItem.blood_group} (${formatComponent(reqItem.component)}) needed for ${reqItem.patient_name} at ${reqItem.hospital}, ${reqItem.city}. Please help via LifeLine: ${window.location.origin}/board`;
        const waShare = document.createElement('a');
        waShare.href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
        waShare.target = '_blank';
        waShare.rel = 'noopener noreferrer';
        waShare.className = 'btn btn-outline btn-sm';
        waShare.textContent = 'Share on WhatsApp';

        const rightBtns = document.createElement('div');
        rightBtns.className = 'contact-actions';
        rightBtns.appendChild(waShare);

        if (reqItem.status === 'open') {
          const fulfillBtn = document.createElement('button');
          fulfillBtn.type = 'button';
          fulfillBtn.className = 'btn btn-whatsapp btn-sm';
          fulfillBtn.textContent = 'Mark Fulfilled';
          fulfillBtn.addEventListener('click', () => handleFulfill(reqItem.id, fulfillBtn));
          rightBtns.appendChild(fulfillBtn);

          if (reqItem.donated_count === 0) {
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'btn btn-ghost btn-sm';
            cancelBtn.textContent = 'Cancel / Close';
            cancelBtn.addEventListener('click', () => handleCancel(reqItem.id, cancelBtn));
            rightBtns.appendChild(cancelBtn);
          }
        }

        footerRow.append(rightBtns);
        card.appendChild(footerRow);
        mineList.appendChild(card);
      });
    }

    async function loadMyRequests() {
      try {
        const data = await window.LifeLineApi.request('/api/requests/mine');
        renderMyRequests(data.requests);
      } catch (err) {
        skeleton.classList.add('hidden');
        window.showToast(err.message || 'Failed to load your requests', 'error');
      }
    }

    async function handleFulfill(requestId, btn) {
      btn.disabled = true;
      try {
        await window.LifeLineApi.request(`/api/requests/${requestId}/fulfill`, { method: 'PATCH' });
        window.showToast('Request marked as fulfilled!', 'success');
        await loadMyRequests();
      } catch (err) {
        window.showToast(err.message || 'Could not mark request fulfilled', 'error');
        btn.disabled = false;
      }
    }

    async function handleCancel(requestId, btn) {
      btn.disabled = true;
      try {
        await window.LifeLineApi.request(`/api/requests/${requestId}`, { method: 'DELETE' });
        window.showToast('Request closed and removed from donor boards.', 'info');
        await loadMyRequests();
      } catch (err) {
        window.showToast(err.message || 'Could not cancel request', 'error');
        btn.disabled = false;
      }
    }

    async function handleConfirmDonated(requestId, donorId, btn) {
      btn.disabled = true;
      try {
        await window.LifeLineApi.request(`/api/requests/${requestId}/responses/${donorId}/confirm`, {
          method: 'PATCH'
        });
        window.showToast('Donation confirmed! Donor cooldown updated.', 'success');
        await loadMyRequests();
      } catch (err) {
        window.showToast(err.message || 'Could not confirm donation', 'error');
        btn.disabled = false;
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors();

      let valid = true;
      if (patientInput.value.trim().length < 2) {
        setFieldError('err-req-patient', patientInput, 'Patient name is required');
        valid = false;
      }
      if (!bloodInput.value) {
        setFieldError('err-req-blood', null, 'Please select the required blood group');
        valid = false;
      }
      const units = Number(unitsInput.value);
      if (!Number.isInteger(units) || units < 1 || units > 20) {
        setFieldError('err-req-units', unitsInput, 'Enter units between 1 and 20');
        valid = false;
      }
      if (hospitalInput.value.trim().length < 2) {
        setFieldError('err-req-hospital', hospitalInput, 'Hospital name is required');
        valid = false;
      }
      if (cityInput.value.trim().length < 2) {
        setFieldError('err-req-city', cityInput, 'City is required');
        valid = false;
      }

      const neededDt = new Date(neededByInput.value);
      if (!neededByInput.value || Number.isNaN(neededDt.getTime()) || neededDt.getTime() <= Date.now()) {
        setFieldError('err-req-needed', neededByInput, 'Needed-by date/time must be in the future');
        valid = false;
      }

      if (!formatIndianPhone(phoneInput.value)) {
        setFieldError('err-req-phone', phoneInput, 'Enter a valid 10-digit Indian mobile starting with 6-9');
        valid = false;
      }

      if (!valid) return;

      const origText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Posting request...';

      try {
        const res = await window.LifeLineApi.request('/api/requests', {
          method: 'POST',
          body: JSON.stringify({
            patient_name: patientInput.value.trim(),
            blood_group: bloodInput.value,
            component: componentInput.value,
            units_needed: units,
            hospital: hospitalInput.value.trim(),
            city: cityInput.value.trim(),
            area: areaInput.value.trim(),
            urgency: urgencyInput.value,
            needed_by: neededDt.toISOString(),
            contact_phone: phoneInput.value.trim(),
            reason: reasonInput.value.trim()
          })
        });

        window.showToast(
          `Request posted! ${res.eligible_donors_count} eligible ${res.eligible_donors_count === 1 ? 'donor' : 'donors'} matched.`,
          'success'
        );
        patientInput.value = '';
        reasonInput.value = '';
        setDefaultNeededBy(neededByInput);
        await loadMyRequests();
      } catch (err) {
        errorBanner.textContent = err.message || 'Could not post request';
        errorBanner.classList.remove('hidden');
        window.showToast(err.message || 'Could not post request', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    });

    refreshBtn.addEventListener('click', loadMyRequests);
    window.LifeLineMyRequests = { reload: loadMyRequests };
    await loadMyRequests();
  });
})();
