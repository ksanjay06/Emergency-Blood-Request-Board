(function () {
  const chartInstances = {};
  let latestStats = null;

  function animateValue(el, target, decimals = 0) {
    if (!el) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      el.textContent = decimals > 0 ? Number(target).toFixed(decimals) : String(target);
      return;
    }

    const duration = 450;
    const start = performance.now();
    const from = 0;
    const to = Number(target || 0);

    function step(now) {
      const progress = Math.min(1, (now - start) / duration);
      const current = from + (to - from) * progress;
      el.textContent = decimals > 0 ? current.toFixed(decimals) : String(Math.round(current));
      if (progress < 1) {
        requestAnimationFrame(step);
      }
    }
    requestAnimationFrame(step);
  }

  function getThemeColors() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      text: isDark ? '#E5E7EB' : '#1F2430',
      muted: isDark ? '#9CA3AF' : '#6B7280',
      grid: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(31,36,48,0.08)'
    };
  }

  function renderCharts(chartsData) {
    if (typeof window.Chart !== 'function' || !chartsData) return;
    const colors = getThemeColors();

    ['bloodGroups', 'status', 'daily'].forEach((key) => {
      if (chartInstances[key]) {
        chartInstances[key].destroy();
        chartInstances[key] = null;
      }
    });

    const bgCtx = document.getElementById('chart-blood-groups');
    if (bgCtx) {
      chartInstances.bloodGroups = new window.Chart(bgCtx, {
        type: 'bar',
        data: {
          labels: chartsData.requests_by_blood_group.map((d) => d.blood_group),
          datasets: [
            {
              label: 'Requests',
              data: chartsData.requests_by_blood_group.map((d) => d.count),
              backgroundColor: '#D7263D',
              borderRadius: 8
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: colors.muted }, grid: { display: false } },
            y: {
              beginAtZero: true,
              ticks: { precision: 0, color: colors.muted },
              grid: { color: colors.grid }
            }
          }
        }
      });
    }

    const statusCtx = document.getElementById('chart-status');
    if (statusCtx) {
      const sb = chartsData.status_breakdown;
      chartInstances.status = new window.Chart(statusCtx, {
        type: 'doughnut',
        data: {
          labels: ['Fulfilled', 'Open', 'Expired'],
          datasets: [
            {
              data: [sb.fulfilled || 0, sb.open || 0, sb.expired || 0],
              backgroundColor: ['#16A34A', '#D7263D', '#F59E0B'],
              borderWidth: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: { color: colors.text, padding: 16 }
            }
          }
        }
      });
    }

    const dailyCtx = document.getElementById('chart-daily');
    if (dailyCtx) {
      chartInstances.daily = new window.Chart(dailyCtx, {
        type: 'line',
        data: {
          labels: chartsData.requests_last_7_days.map((d) => d.label),
          datasets: [
            {
              label: 'Requests',
              data: chartsData.requests_last_7_days.map((d) => d.count),
              borderColor: '#D7263D',
              backgroundColor: 'rgba(215, 38, 61, 0.14)',
              fill: true,
              tension: 0.32,
              pointRadius: 4
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: colors.muted }, grid: { display: false } },
            y: {
              beginAtZero: true,
              ticks: { precision: 0, color: colors.muted },
              grid: { color: colors.grid }
            }
          }
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const authUser = await window.LifeLineAuth.requireAuthPage(['admin']);
    if (!authUser) return;

    const main = document.getElementById('page-content');
    const summary = document.getElementById('admin-welcome-summary');
    if (summary) {
      summary.textContent = `Signed in as ${authUser.name} (${authUser.email})`;
    }
    main.classList.remove('hidden');

    const tabBtns = document.querySelectorAll('.tab-btn');
    const panels = {
      dashboard: document.getElementById('tab-dashboard'),
      users: document.getElementById('tab-users'),
      requests: document.getElementById('tab-requests'),
      audit: document.getElementById('tab-audit')
    };

    const userSearchInput = document.getElementById('admin-user-search');
    const userRoleSelect = document.getElementById('admin-user-role');
    const usersTbody = document.getElementById('admin-users-tbody');

    const reqSearchInput = document.getElementById('admin-req-search');
    const reqStatusSelect = document.getElementById('admin-req-status');
    const requestsTbody = document.getElementById('admin-requests-tbody');

    const auditTbody = document.getElementById('admin-audit-tbody');

    async function loadStats() {
      try {
        const data = await window.LifeLineApi.request('/api/admin/stats');
        latestStats = data;
        const s = data.summary;
        animateValue(document.getElementById('stat-total-users'), s.total_users);
        animateValue(document.getElementById('stat-total-donors'), s.total_donors);
        animateValue(document.getElementById('stat-open-requests'), s.open_requests);
        animateValue(document.getElementById('stat-fulfilled-requests'), s.fulfilled_requests);
        animateValue(document.getElementById('stat-avg-donors'), s.avg_donors_per_request, 1);
        renderCharts(data.charts);
      } catch (err) {
        window.showToast(err.message || 'Failed to load dashboard stats', 'error');
      }
    }

    async function loadUsers() {
      const params = new URLSearchParams();
      if (userSearchInput.value.trim()) params.set('search', userSearchInput.value.trim());
      if (userRoleSelect.value) params.set('role', userRoleSelect.value);
      const qs = params.toString();

      try {
        const data = await window.LifeLineApi.request(`/api/admin/users${qs ? `?${qs}` : ''}`);
        usersTbody.replaceChildren();

        if (!data.users || data.users.length === 0) {
          const tr = document.createElement('tr');
          const td = document.createElement('td');
          td.colSpan = 6;
          td.style.textAlign = 'center';
          td.style.color = 'var(--muted)';
          td.textContent = 'No users match your filter.';
          tr.appendChild(td);
          usersTbody.appendChild(tr);
          return;
        }

        data.users.forEach((u) => {
          const tr = document.createElement('tr');

          const tdName = document.createElement('td');
          const strongName = document.createElement('strong');
          strongName.textContent = u.name;
          tdName.appendChild(strongName);

          const tdContact = document.createElement('td');
          const emailDiv = document.createElement('div');
          emailDiv.textContent = u.email;
          const phoneDiv = document.createElement('div');
          phoneDiv.style.fontSize = '0.8rem';
          phoneDiv.style.color = 'var(--muted)';
          phoneDiv.textContent = u.phone;
          tdContact.append(emailDiv, phoneDiv);

          const tdRole = document.createElement('td');
          const roleBadge = document.createElement('span');
          roleBadge.className = 'badge';
          roleBadge.textContent = u.role;
          tdRole.appendChild(roleBadge);

          const tdDetails = document.createElement('td');
          if (u.role === 'donor') {
            tdDetails.textContent = `${u.blood_group || '-'} • ${u.city || '-'}${u.area ? `, ${u.area}` : ''} (${u.total_donations || 0} donations)`;
          } else {
            tdDetails.style.color = 'var(--muted)';
            tdDetails.textContent = '—';
          }

          const tdStatus = document.createElement('td');
          const statusBadge = document.createElement('span');
          statusBadge.className = `badge ${u.is_blocked ? 'badge-red' : 'badge-green'}`;
          statusBadge.textContent = u.is_blocked ? 'Blocked' : 'Active';
          tdStatus.appendChild(statusBadge);

          const tdAction = document.createElement('td');
          if (Number(u.id) === Number(authUser.id)) {
            const selfNote = document.createElement('span');
            selfNote.style.fontSize = '0.8rem';
            selfNote.style.color = 'var(--muted)';
            selfNote.textContent = 'Current Admin';
            tdAction.appendChild(selfNote);
          } else {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `btn btn-sm ${u.is_blocked ? 'btn-outline' : 'btn-primary'}`;
            btn.textContent = u.is_blocked ? 'Unblock' : 'Block';
            btn.addEventListener('click', async () => {
              btn.disabled = true;
              try {
                await window.LifeLineApi.request(`/api/admin/users/${u.id}/block`, {
                  method: 'PATCH'
                });
                window.showToast(u.is_blocked ? `${u.name} unblocked.` : `${u.name} blocked.`, 'info');
                await loadUsers();
                await loadAudit();
              } catch (err) {
                window.showToast(err.message || 'Could not update user status', 'error');
                btn.disabled = false;
              }
            });
            tdAction.appendChild(btn);
          }

          tr.append(tdName, tdContact, tdRole, tdDetails, tdStatus, tdAction);
          usersTbody.appendChild(tr);
        });
      } catch (err) {
        window.showToast(err.message || 'Failed to load users', 'error');
      }
    }

    async function loadRequests() {
      const params = new URLSearchParams();
      if (reqStatusSelect.value) params.set('status', reqStatusSelect.value);
      if (reqSearchInput.value.trim()) params.set('search', reqSearchInput.value.trim());
      const qs = params.toString();

      try {
        const data = await window.LifeLineApi.request(`/api/admin/requests${qs ? `?${qs}` : ''}`);
        requestsTbody.replaceChildren();

        if (!data.requests || data.requests.length === 0) {
          const tr = document.createElement('tr');
          const td = document.createElement('td');
          td.colSpan = 6;
          td.style.textAlign = 'center';
          td.style.color = 'var(--muted)';
          td.textContent = 'No requests match your filter.';
          tr.appendChild(td);
          requestsTbody.appendChild(tr);
          return;
        }

        data.requests.forEach((r) => {
          const tr = document.createElement('tr');

          const tdPat = document.createElement('td');
          const patStrong = document.createElement('strong');
          patStrong.textContent = `${r.patient_name} — ${r.hospital}`;
          const locDiv = document.createElement('div');
          locDiv.style.fontSize = '0.8rem';
          locDiv.style.color = 'var(--muted)';
          locDiv.textContent = `${r.area ? `${r.area}, ` : ''}${r.city} • By ${r.requester_name}`;
          tdPat.append(patStrong, locDiv);

          const tdGroup = document.createElement('td');
          tdGroup.textContent = `${r.blood_group} • ${r.units_needed}u (${r.component.replace('_', ' ')})`;

          const tdUrg = document.createElement('td');
          const urgBadge = document.createElement('span');
          urgBadge.className = `meta-pill urgency-pill-${r.urgency}`;
          urgBadge.textContent = r.urgency.replace('_', ' ');
          tdUrg.appendChild(urgBadge);

          const tdStatus = document.createElement('td');
          const stBadge = document.createElement('span');
          stBadge.className = `badge ${
            r.status === 'fulfilled' ? 'badge-green' : r.status === 'open' ? 'badge-red' : ''
          }`;
          stBadge.textContent = r.status;
          tdStatus.appendChild(stBadge);

          const tdPledged = document.createElement('td');
          tdPledged.textContent = `${r.pledged_count || 0}/${r.units_needed}`;

          const tdActions = document.createElement('td');
          const actWrap = document.createElement('div');
          actWrap.className = 'contact-actions';

          if (r.status !== 'rejected') {
            const rejectBtn = document.createElement('button');
            rejectBtn.type = 'button';
            rejectBtn.className = 'btn btn-outline btn-sm';
            rejectBtn.textContent = 'Reject';
            rejectBtn.addEventListener('click', async () => {
              rejectBtn.disabled = true;
              try {
                await window.LifeLineApi.request(`/api/admin/requests/${r.id}/reject`, {
                  method: 'PATCH'
                });
                window.showToast('Request rejected and removed from boards.', 'info');
                await Promise.all([loadRequests(), loadStats(), loadAudit()]);
              } catch (err) {
                window.showToast(err.message || 'Could not reject request', 'error');
                rejectBtn.disabled = false;
              }
            });
            actWrap.appendChild(rejectBtn);
          }

          const deleteBtn = document.createElement('button');
          deleteBtn.type = 'button';
          deleteBtn.className = 'btn btn-ghost btn-sm';
          deleteBtn.style.color = 'var(--red-600)';
          deleteBtn.textContent = 'Delete';
          deleteBtn.addEventListener('click', async () => {
            deleteBtn.disabled = true;
            try {
              await window.LifeLineApi.request(`/api/admin/requests/${r.id}`, {
                method: 'DELETE'
              });
              window.showToast('Fake/unwanted request deleted.', 'info');
              await Promise.all([loadRequests(), loadStats(), loadAudit()]);
            } catch (err) {
              window.showToast(err.message || 'Could not delete request', 'error');
              deleteBtn.disabled = false;
            }
          });
          actWrap.appendChild(deleteBtn);
          tdActions.appendChild(actWrap);

          tr.append(tdPat, tdGroup, tdUrg, tdStatus, tdPledged, tdActions);
          requestsTbody.appendChild(tr);
        });
      } catch (err) {
        window.showToast(err.message || 'Failed to load requests', 'error');
      }
    }

    async function loadAudit() {
      try {
        const data = await window.LifeLineApi.request('/api/admin/audit');
        auditTbody.replaceChildren();

        if (!data.logs || data.logs.length === 0) {
          const tr = document.createElement('tr');
          const td = document.createElement('td');
          td.colSpan = 4;
          td.style.textAlign = 'center';
          td.style.color = 'var(--muted)';
          td.textContent = 'No admin actions recorded yet.';
          tr.appendChild(td);
          auditTbody.appendChild(tr);
          return;
        }

        data.logs.forEach((log) => {
          const tr = document.createElement('tr');

          const tdTime = document.createElement('td');
          const dt = new Date(log.created_at.includes('T') ? log.created_at : `${log.created_at.replace(' ', 'T')}Z`);
          tdTime.textContent = Number.isNaN(dt.getTime()) ? log.created_at : dt.toLocaleString('en-IN');

          const tdAdmin = document.createElement('td');
          tdAdmin.textContent = `${log.admin_name} (${log.admin_email})`;

          const tdAction = document.createElement('td');
          const actBadge = document.createElement('span');
          actBadge.className = 'badge badge-red';
          actBadge.textContent = log.action;
          tdAction.appendChild(actBadge);

          const tdTarget = document.createElement('td');
          tdTarget.textContent = log.target_id ? `${log.target_type} #${log.target_id}` : log.target_type || '—';

          tr.append(tdTime, tdAdmin, tdAction, tdTarget);
          auditTbody.appendChild(tr);
        });
      } catch (err) {
        window.showToast(err.message || 'Failed to load audit log', 'error');
      }
    }

    async function exportCsv(type) {
      const token = window.LifeLineApi.getToken();
      try {
        const resp = await fetch(`/api/admin/export/${type}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!resp.ok) throw new Error('Export failed');
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lifeline-${type}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        window.showToast(`Exported ${type} CSV.`, 'success');
        loadAudit();
      } catch (err) {
        window.showToast(err.message || 'Could not export CSV', 'error');
      }
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const selected = btn.dataset.tab;
        tabBtns.forEach((b) => {
          const isMatch = b === btn;
          b.classList.toggle('active', isMatch);
          b.setAttribute('aria-selected', String(isMatch));
        });
        Object.entries(panels).forEach(([key, panel]) => {
          panel.classList.toggle('hidden', key !== selected);
        });
        if (selected === 'dashboard') loadStats();
        if (selected === 'users') loadUsers();
        if (selected === 'requests') loadRequests();
        if (selected === 'audit') loadAudit();
      });
    });

    let userTimer = null;
    userSearchInput.addEventListener('input', () => {
      window.clearTimeout(userTimer);
      userTimer = window.setTimeout(loadUsers, 220);
    });
    userRoleSelect.addEventListener('change', loadUsers);

    let reqTimer = null;
    reqSearchInput.addEventListener('input', () => {
      window.clearTimeout(reqTimer);
      reqTimer = window.setTimeout(loadRequests, 220);
    });
    reqStatusSelect.addEventListener('change', loadRequests);

    document.getElementById('export-users-btn').addEventListener('click', () => exportCsv('users'));
    document.getElementById('export-requests-btn').addEventListener('click', () => exportCsv('requests'));
    document.getElementById('refresh-audit-btn').addEventListener('click', loadAudit);

    const themeBtn = document.getElementById('theme-toggle-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        if (latestStats && latestStats.charts) {
          window.setTimeout(() => renderCharts(latestStats.charts), 50);
        }
      });
    }

    await Promise.all([loadStats(), loadUsers(), loadRequests(), loadAudit()]);
  });
})();
