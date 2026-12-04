(function () {
  const COMPATIBILITY = [
    { group: 'O-', donateTo: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'], receiveFrom: ['O-'] },
    { group: 'O+', donateTo: ['O+', 'A+', 'B+', 'AB+'], receiveFrom: ['O-', 'O+'] },
    { group: 'A-', donateTo: ['A-', 'A+', 'AB-', 'AB+'], receiveFrom: ['O-', 'A-'] },
    { group: 'A+', donateTo: ['A+', 'AB+'], receiveFrom: ['O-', 'O+', 'A-', 'A+'] },
    { group: 'B-', donateTo: ['B-', 'B+', 'AB-', 'AB+'], receiveFrom: ['O-', 'B-'] },
    { group: 'B+', donateTo: ['B+', 'AB+'], receiveFrom: ['O-', 'O+', 'B-', 'B+'] },
    { group: 'AB-', donateTo: ['AB-', 'AB+'], receiveFrom: ['O-', 'A-', 'B-', 'AB-'] },
    { group: 'AB+', donateTo: ['AB+'], receiveFrom: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] }
  ];

  function countUp(el, target) {
    if (!el) return;
    const to = Number(target || 0);
    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || to === 0) {
      el.textContent = String(to);
      return;
    }

    const duration = 550;
    const start = performance.now();
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      el.textContent = String(Math.round(p * to));
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function renderCompatibilityTable(selectedGroup) {
    const tbody = document.getElementById('landing-compat-tbody');
    if (!tbody) return;
    tbody.replaceChildren();

    COMPATIBILITY.forEach((row) => {
      const isSelected = selectedGroup === row.group;
      const tr = document.createElement('tr');
      if (isSelected) tr.className = 'compat-row-highlight';

      const tdGroup = document.createElement('td');
      const groupBadge = document.createElement('span');
      groupBadge.className = 'badge badge-red';
      groupBadge.style.fontFamily = 'var(--font-heading)';
      groupBadge.style.fontSize = '0.92rem';
      groupBadge.textContent = row.group;
      tdGroup.appendChild(groupBadge);

      const tdDonate = document.createElement('td');
      const donateList = document.createElement('div');
      donateList.className = 'compat-pill-list';
      row.donateTo.forEach((g) => {
        const pill = document.createElement('span');
        pill.className = `compat-pill ${isSelected ? 'match' : ''}`;
        pill.textContent = g;
        donateList.appendChild(pill);
      });
      tdDonate.appendChild(donateList);

      const tdReceive = document.createElement('td');
      const receiveList = document.createElement('div');
      receiveList.className = 'compat-pill-list';
      row.receiveFrom.forEach((g) => {
        const pill = document.createElement('span');
        pill.className = 'compat-pill';
        pill.textContent = g;
        receiveList.appendChild(pill);
      });
      tdReceive.appendChild(receiveList);

      tr.append(tdGroup, tdDonate, tdReceive);
      tbody.appendChild(tr);
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    renderCompatibilityTable('ALL');

    const chipBtns = document.querySelectorAll('#landing-compat-chips .compat-chip-btn');
    chipBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        chipBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderCompatibilityTable(btn.dataset.group);
      });
    });

    try {
      const stats = await window.LifeLineApi.request('/api/public/stats');
      countUp(document.getElementById('landing-donors-count'), stats.registered_donors);
      countUp(document.getElementById('landing-fulfilled-count'), stats.requests_fulfilled);
      countUp(document.getElementById('landing-cities-count'), stats.cities_covered);
    } catch (e) {
      // Leave default zeros if unreachable
    }
  });
})();
