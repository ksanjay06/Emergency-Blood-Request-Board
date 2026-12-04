(function () {
  const MUTE_KEY = 'lifeline_sound_muted';
  const URGENCY_RANK = { critical: 1, within_24h: 2, planned: 3 };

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
    if (!ts) return 'Just now';
    const dt = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`);
    if (Number.isNaN(dt.getTime())) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const min = Math.floor(diffSec / 60);
    if (min < 60) return `${min} min ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.floor(hr / 24)}d ago`;
  }

  function formatCountdown(neededByIso) {
    const target = Date.parse(neededByIso);
    if (!Number.isFinite(target)) return '';
    const diffMs = target - Date.now();
    if (diffMs <= 0) return 'Expiring soon';
    const totalMin = Math.floor(diffMs / 60000);
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (hrs >= 24) return `${Math.floor(hrs / 24)}d ${hrs % 24}h left`;
    return `${hrs}h ${mins}m left`;
  }

  function createPinSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z');
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '10');
    c.setAttribute('r', '3');
    svg.append(p, c);
    return svg;
  }

  function createEmptyDropSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '26');
    svg.setAttribute('height', '26');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z');
    svg.appendChild(p);
    return svg;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await window.LifeLineAuth.requireAuthPage(['donor']);
    if (!user) return;

    const main = document.getElementById('page-content');
    const summary = document.getElementById('donor-welcome-summary');
    if (summary && user.donor) {
      summary.textContent = `Signed in as ${user.name} (${user.donor.blood_group}, ${user.donor.city})`;
    }
    main.classList.remove('hidden');

    const searchInput = document.getElementById('filter-search');
    const urgencySelect = document.getElementById('filter-urgency');
    const componentSelect = document.getElementById('filter-component');
    const refreshBtn = document.getElementById('board-refresh-btn');
    const soundBtn = document.getElementById('sound-toggle-btn');
    const skeleton = document.getElementById('board-skeleton');
    const boardList = document.getElementById('board-list');

    let currentRequests = [];
    let donorAvailable = user.donor ? Boolean(user.donor.is_available) : true;

    function updateSoundBtn() {
      const muted = localStorage.getItem(MUTE_KEY) === 'true';
      soundBtn.textContent = muted ? 'Sound: OFF' : 'Sound: ON';
      soundBtn.setAttribute('aria-pressed', String(muted));
    }
    updateSoundBtn();

    soundBtn.addEventListener('click', () => {
      const muted = localStorage.getItem(MUTE_KEY) === 'true';
      localStorage.setItem(MUTE_KEY, String(!muted));
      updateSoundBtn();
      window.showToast(!muted ? 'Alert sound muted' : 'Alert sound enabled', 'info');
    });

    function buildCard(item, isLiveNew = false) {
      const card = document.createElement('article');
      card.className = `request-card urgency-${item.urgency}${isLiveNew ? ' just-arrived' : ''}`;
      card.dataset.requestId = String(item.id);

      const top = document.createElement('div');
      top.className = 'request-card-top';

      const mainInfo = document.createElement('div');
      mainInfo.className = 'request-main-info';

      const drop = document.createElement('div');
      drop.className = 'blood-drop-badge';
      const dropSpan = document.createElement('span');
      dropSpan.textContent = item.blood_group;
      drop.appendChild(dropSpan);

      const textWrap = document.createElement('div');
      const title = document.createElement('h2');
      title.style.fontSize = '1.15rem';
      title.textContent = item.hospital;

      const pinRow = document.createElement('p');
      pinRow.style.display = 'flex';
      pinRow.style.alignItems = 'center';
      pinRow.style.gap = '6px';
      pinRow.style.color = 'var(--muted)';
      pinRow.style.fontSize = '0.88rem';
      pinRow.style.marginTop = '4px';

      const locSpan = document.createElement('span');
      locSpan.textContent = `${item.area ? `${item.area}, ` : ''}${item.city} • Patient: ${item.patient_name}`;
      pinRow.append(createPinSvg(), locSpan);

      const timeP = document.createElement('p');
      timeP.className = 'rel-time';
      timeP.dataset.createdAt = item.created_at;
      timeP.style.fontSize = '0.8rem';
      timeP.style.color = 'var(--muted)';
      timeP.style.marginTop = '2px';
      timeP.textContent = formatRelativeTime(item.created_at);

      textWrap.append(title, pinRow, timeP);
      mainInfo.append(drop, textWrap);

      const urgPill = document.createElement('span');
      urgPill.className = `meta-pill urgency-pill-${item.urgency}`;
      urgPill.textContent = formatUrgency(item.urgency);

      top.append(mainInfo, urgPill);
      card.appendChild(top);

      // Meta pills
      const pills = document.createElement('div');
      pills.className = 'request-meta-pills';

      const compPill = document.createElement('span');
      compPill.className = 'meta-pill';
      compPill.textContent = formatComponent(item.component);

      const unitPill = document.createElement('span');
      unitPill.className = 'meta-pill';
      unitPill.textContent = `${item.units_needed} ${item.units_needed === 1 ? 'unit' : 'units'} needed`;

      const countdownPill = document.createElement('span');
      countdownPill.className = 'meta-pill countdown-pill';
      countdownPill.dataset.neededBy = item.needed_by;
      countdownPill.textContent = formatCountdown(item.needed_by);

      pills.append(compPill, unitPill, countdownPill);
      card.appendChild(pills);

      if (item.reason) {
        const reasonP = document.createElement('p');
        reasonP.style.fontSize = '0.88rem';
        reasonP.style.color = 'var(--muted)';
        reasonP.style.marginTop = '10px';
        reasonP.textContent = item.reason;
        card.appendChild(reasonP);
      }

      // Progress bar
      const progressWrap = document.createElement('div');
      progressWrap.className = 'progress-wrap';

      const labelRow = document.createElement('div');
      labelRow.className = 'progress-label-row';
      const labelLeft = document.createElement('span');
      labelLeft.textContent = `Pledged ${item.pledged_count}/${item.units_needed}`;
      const labelRight = document.createElement('span');
      labelRight.textContent = `${Math.min(100, Math.round((item.pledged_count / Math.max(1, item.units_needed)) * 100))}%`;
      labelRow.append(labelLeft, labelRight);

      const track = document.createElement('div');
      track.className = 'progress-track';
      const fill = document.createElement('div');
      const pct = Math.min(100, Math.round((item.pledged_count / Math.max(1, item.units_needed)) * 100));
      fill.className = `progress-fill ${pct >= 100 ? 'complete' : ''}`;
      fill.style.width = `${pct}%`;
      track.appendChild(fill);

      progressWrap.append(labelRow, track);
      card.appendChild(progressWrap);

      // Privacy & Response block
      if (item.my_response_status === 'accepted' && item.contact_phone) {
        const contactBox = document.createElement('div');
        contactBox.className = 'contact-reveal-box';

        const contactLeft = document.createElement('div');
        const contactTitle = document.createElement('strong');
        contactTitle.style.display = 'block';
        contactTitle.style.fontSize = '0.9rem';
        contactTitle.textContent = 'Contact details unlocked';
        const contactNum = document.createElement('span');
        contactNum.style.fontSize = '0.88rem';
        contactNum.textContent = `${item.requester_name || 'Attender'}: ${item.contact_phone}`;
        contactLeft.append(contactTitle, contactNum);

        const contactActions = document.createElement('div');
        contactActions.className = 'contact-actions';

        const telLink = document.createElement('a');
        telLink.href = `tel:${toTelDigits(item.contact_phone)}`;
        telLink.className = 'btn btn-outline btn-sm';
        telLink.textContent = 'Tap to Call';

        const waLink = document.createElement('a');
        waLink.href = `https://wa.me/${toWaDigits(item.contact_phone)}`;
        waLink.target = '_blank';
        waLink.rel = 'noopener noreferrer';
        waLink.className = 'btn btn-whatsapp btn-sm';
        waLink.textContent = 'WhatsApp';

        contactActions.append(telLink, waLink);
        contactBox.append(contactLeft, contactActions);
        card.appendChild(contactBox);
      }

      const actionsRow = document.createElement('div');
      actionsRow.className = 'card-actions-row';

      if (item.my_response_status === 'accepted') {
        const pledgedBadge = document.createElement('span');
        pledgedBadge.className = 'badge badge-green';
        pledgedBadge.textContent = 'You pledged to donate';

        const withdrawBtn = document.createElement('button');
        withdrawBtn.type = 'button';
        withdrawBtn.className = 'btn btn-outline btn-sm';
        withdrawBtn.textContent = 'Withdraw';
        withdrawBtn.addEventListener('click', () => handleWithdraw(item.id, withdrawBtn));

        actionsRow.append(pledgedBadge, withdrawBtn);
      } else {
        const privacyNote = document.createElement('span');
        privacyNote.style.fontSize = '0.82rem';
        privacyNote.style.color = 'var(--muted)';
        privacyNote.textContent = 'Contact number unlocks after you accept';

        const acceptBtn = document.createElement('button');
        acceptBtn.type = 'button';
        acceptBtn.className = 'btn btn-primary btn-sm';
        acceptBtn.textContent = 'I can donate';
        acceptBtn.addEventListener('click', () => handleAccept(item.id, acceptBtn));

        actionsRow.append(privacyNote, acceptBtn);
      }

      card.appendChild(actionsRow);
      return card;
    }

    function renderBoard(requests, highlightId = null) {
      skeleton.classList.add('hidden');
      boardList.classList.remove('hidden');
      boardList.replaceChildren();

      if (!requests || requests.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'card empty-state';

        const iconWrap = document.createElement('div');
        iconWrap.className = 'empty-state-icon';
        iconWrap.appendChild(createEmptyDropSvg());

        const heading = document.createElement('strong');
        heading.style.display = 'block';
        heading.style.fontSize = '1.05rem';
        heading.textContent = donorAvailable
          ? "No requests match you right now. We'll alert you the moment one does."
          : 'Your donor availability is currently paused.';

        const sub = document.createElement('p');
        sub.style.color = 'var(--muted)';
        sub.style.marginTop = '6px';
        sub.style.fontSize = '0.9rem';
        sub.textContent = donorAvailable
          ? 'Only requests matching your blood compatibility, city, and 90-day eligibility are displayed.'
          : 'Turn availability back ON in your Donor Profile to receive live emergency alerts.';

        empty.append(iconWrap, heading, sub);

        if (!donorAvailable) {
          const profLink = document.createElement('a');
          profLink.href = '/profile';
          profLink.className = 'btn btn-primary btn-sm';
          profLink.style.marginTop = '14px';
          profLink.textContent = 'Update Profile Availability';
          empty.appendChild(profLink);
        }

        boardList.appendChild(empty);
        return;
      }

      requests.forEach((reqItem) => {
        boardList.appendChild(buildCard(reqItem, highlightId === reqItem.id));
      });
    }

    async function loadBoard() {
      const params = new URLSearchParams();
      if (urgencySelect.value) params.set('urgency', urgencySelect.value);
      if (componentSelect.value) params.set('component', componentSelect.value);
      if (searchInput.value.trim()) params.set('search', searchInput.value.trim());

      const qs = params.toString();
      try {
        const data = await window.LifeLineApi.request(`/api/requests${qs ? `?${qs}` : ''}`);
        currentRequests = data.requests || [];
        donorAvailable = Boolean(data.donor_available);
        renderBoard(currentRequests);
      } catch (err) {
        skeleton.classList.add('hidden');
        window.showToast(err.message || 'Failed to load live board', 'error');
      }
    }

    async function handleAccept(requestId, btn) {
      btn.disabled = true;
      btn.textContent = 'Accepting...';
      try {
        await window.LifeLineApi.request(`/api/requests/${requestId}/respond`, { method: 'POST' });
        window.showToast('Thank you! Contact details are now unlocked.', 'success');
        await loadBoard();
      } catch (err) {
        window.showToast(err.message || 'Could not accept request', 'error');
        btn.disabled = false;
        btn.textContent = 'I can donate';
      }
    }

    async function handleWithdraw(requestId, btn) {
      btn.disabled = true;
      btn.textContent = 'Withdrawing...';
      try {
        await window.LifeLineApi.request(`/api/requests/${requestId}/respond`, { method: 'DELETE' });
        window.showToast('You have withdrawn your pledge.', 'info');
        await loadBoard();
      } catch (err) {
        window.showToast(err.message || 'Could not withdraw pledge', 'error');
        btn.disabled = false;
        btn.textContent = 'Withdraw';
      }
    }

    // Update relative timestamps and countdowns live every 30s
    window.setInterval(() => {
      document.querySelectorAll('.rel-time').forEach((el) => {
        el.textContent = formatRelativeTime(el.dataset.createdAt);
      });
      document.querySelectorAll('.countdown-pill').forEach((el) => {
        el.textContent = formatCountdown(el.dataset.neededBy);
      });
    }, 30000);

    let searchTimer = null;
    searchInput.addEventListener('input', () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(loadBoard, 250);
    });
    urgencySelect.addEventListener('change', loadBoard);
    componentSelect.addEventListener('change', loadBoard);
    refreshBtn.addEventListener('click', loadBoard);

    // Expose helpers for Socket.IO in Stage 2(d)
    window.LifeLineBoard = {
      reload: loadBoard,
      insertLiveRequest(reqItem) {
        const urgencyFilter = urgencySelect.value;
        const componentFilter = componentSelect.value;
        const q = searchInput.value.trim().toLowerCase();
        if (urgencyFilter && reqItem.urgency !== urgencyFilter) return;
        if (componentFilter && reqItem.component !== componentFilter) return;
        if (q && !`${reqItem.hospital} ${reqItem.area || ''} ${reqItem.city}`.toLowerCase().includes(q)) {
          return;
        }

        const existingIdx = currentRequests.findIndex((r) => r.id === reqItem.id);
        if (existingIdx >= 0) {
          currentRequests[existingIdx] = reqItem;
        } else {
          currentRequests.push(reqItem);
        }
        currentRequests.sort((a, b) => {
          const diff = (URGENCY_RANK[a.urgency] || 9) - (URGENCY_RANK[b.urgency] || 9);
          return diff !== 0 ? diff : b.id - a.id;
        });
        renderBoard(currentRequests, reqItem.id);
      },
      removeRequest(requestId) {
        currentRequests = currentRequests.filter((r) => Number(r.id) !== Number(requestId));
        renderBoard(currentRequests);
      }
    };

    await loadBoard();
  });
})();
