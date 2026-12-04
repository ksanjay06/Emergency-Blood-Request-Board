(function () {
  const THEME_KEY = 'lifeline_theme';

  const notifState = {
    items: [],
    unreadCount: 0,
    loadedOnce: false
  };

  function createThemeIcon(theme) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    if (theme === 'dark') {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', '5');
      svg.appendChild(c);
      [
        [12, 1, 12, 3], [12, 21, 12, 23],
        [4.22, 4.22, 5.64, 5.64], [18.36, 18.36, 19.78, 19.78],
        [1, 12, 3, 12], [21, 12, 23, 12],
        [4.22, 19.78, 5.64, 18.36], [18.36, 5.64, 19.78, 4.22]
      ].forEach(([x1, y1, x2, y2]) => {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(x1));
        line.setAttribute('y1', String(y1));
        line.setAttribute('x2', String(x2));
        line.setAttribute('y2', String(y2));
        svg.appendChild(line);
      });
    } else {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z');
      svg.appendChild(p);
    }
    return svg;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('title', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      btn.replaceChildren(createThemeIcon(theme));
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const preferred =
      saved ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(preferred);
  }

  function getHomeForRole(role) {
    if (role === 'donor') return '/board';
    if (role === 'requester') return '/my-requests';
    if (role === 'admin') return '/admin';
    return '/';
  }

  function logout() {
    if (window.LifeLineSocket && typeof window.LifeLineSocket.disconnect === 'function') {
      window.LifeLineSocket.disconnect();
    }
    window.LifeLineApi.clearSession();
    window.location.href = '/login';
  }

  function formatNotifTime(ts) {
    if (!ts) return 'Just now';
    const dt = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`);
    if (Number.isNaN(dt.getTime())) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const min = Math.floor(diffSec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.floor(hr / 24)}d ago`;
  }

  function closeAllDropdowns() {
    document.querySelectorAll('.dropdown-menu').forEach((menu) => {
      menu.classList.add('hidden');
    });
    document.querySelectorAll('[data-dropdown-trigger]').forEach((btn) => {
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  function renderNotificationsDom() {
    const badge = document.getElementById('notif-unread-badge');
    const list = document.getElementById('notif-dropdown-list');
    if (badge) {
      if (notifState.unreadCount > 0) {
        badge.textContent = notifState.unreadCount > 9 ? '9+' : String(notifState.unreadCount);
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '0';
        badge.classList.add('hidden');
      }
    }

    if (!list) return;
    list.replaceChildren();

    if (!notifState.items || notifState.items.length === 0) {
      const empty = document.createElement('p');
      empty.style.padding = '18px 14px';
      empty.style.fontSize = '0.86rem';
      empty.style.color = 'var(--muted)';
      empty.style.textAlign = 'center';
      empty.textContent = "You're all caught up!";
      list.appendChild(empty);
      return;
    }

    notifState.items.forEach((n) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `notif-item ${n.is_read ? '' : 'unread'}`;

      const dot = document.createElement('span');
      dot.className = `notif-dot ${n.is_read ? 'read' : ''}`;

      const body = document.createElement('div');
      body.style.flex = '1';

      const msg = document.createElement('p');
      msg.style.fontSize = '0.85rem';
      msg.style.fontWeight = n.is_read ? '400' : '600';
      msg.textContent = n.message;

      const time = document.createElement('span');
      time.style.fontSize = '0.75rem';
      time.style.color = 'var(--muted)';
      time.textContent = formatNotifTime(n.created_at);

      body.append(msg, time);
      btn.append(dot, body);

      btn.addEventListener('click', async () => {
        if (!n.is_read) {
          try {
            const res = await window.LifeLineApi.request(`/api/notifications/${n.id}/read`, {
              method: 'PATCH'
            });
            n.is_read = true;
            notifState.unreadCount = Number(res.unread_count || 0);
            renderNotificationsDom();
          } catch (e) {
            // Continue navigation even if mark-read fails
          }
        }
        closeAllDropdowns();
        if (n.link && window.location.pathname !== n.link) {
          window.location.href = n.link;
        }
      });

      list.appendChild(btn);
    });
  }

  async function loadNotifications() {
    if (!window.LifeLineApi.getToken()) return;
    try {
      const data = await window.LifeLineApi.request('/api/notifications');
      notifState.items = data.notifications || [];
      notifState.unreadCount = Number(data.unread_count || 0);
      notifState.loadedOnce = true;
      renderNotificationsDom();
    } catch (e) {
      // Ignore silent failure on background notification fetch
    }
  }

  async function markAllNotificationsRead() {
    try {
      await window.LifeLineApi.request('/api/notifications/read-all', { method: 'PATCH' });
      notifState.items = notifState.items.map((n) => ({ ...n, is_read: true }));
      notifState.unreadCount = 0;
      renderNotificationsDom();
    } catch (err) {
      window.showToast(err.message || 'Could not mark notifications as read', 'error');
    }
  }

  function createBellSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p1.setAttribute('d', 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9');
    const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p2.setAttribute('d', 'M13.73 21a2 2 0 0 1-3.46 0');
    svg.append(p1, p2);
    return svg;
  }

  function buildNavLink(href, label) {
    const link = document.createElement('a');
    link.href = href;
    link.className = 'nav-link';
    if (window.location.pathname === href) {
      link.classList.add('active');
    }
    link.textContent = label;
    return link;
  }

  function buildBellControl() {
    const wrap = document.createElement('div');
    wrap.className = 'dropdown-wrap';
    wrap.setAttribute('data-auth-control', 'true');

    const bellBtn = document.createElement('button');
    bellBtn.type = 'button';
    bellBtn.className = 'icon-btn notif-bell-btn';
    bellBtn.setAttribute('aria-label', 'Notifications');
    bellBtn.setAttribute('aria-expanded', 'false');
    bellBtn.setAttribute('data-dropdown-trigger', 'notif');

    const badge = document.createElement('span');
    badge.id = 'notif-unread-badge';
    badge.className = 'notif-badge hidden';
    badge.textContent = '0';

    bellBtn.append(createBellSvg(), badge);

    const panel = document.createElement('div');
    panel.className = 'dropdown-menu notif-dropdown hidden';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Notifications list');

    const header = document.createElement('div');
    header.className = 'dropdown-header';

    const title = document.createElement('strong');
    title.style.fontSize = '0.9rem';
    title.textContent = 'Notifications';

    const markAllBtn = document.createElement('button');
    markAllBtn.type = 'button';
    markAllBtn.className = 'btn btn-ghost btn-sm';
    markAllBtn.style.padding = '4px 8px';
    markAllBtn.style.fontSize = '0.78rem';
    markAllBtn.textContent = 'Mark all read';
    markAllBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      markAllNotificationsRead();
    });

    header.append(title, markAllBtn);

    const list = document.createElement('div');
    list.id = 'notif-dropdown-list';
    list.className = 'notif-list';

    panel.append(header, list);
    wrap.append(bellBtn, panel);

    bellBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = panel.classList.contains('hidden');
      closeAllDropdowns();
      if (willOpen) {
        panel.classList.remove('hidden');
        bellBtn.setAttribute('aria-expanded', 'true');
        if (!notifState.loadedOnce) {
          loadNotifications();
        }
      }
    });

    return wrap;
  }

  function buildAvatarDropdown(user, roleLinks) {
    const wrap = document.createElement('div');
    wrap.className = 'dropdown-wrap';
    wrap.setAttribute('data-auth-control', 'true');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'user-pill avatar-dropdown-btn';
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('data-dropdown-trigger', 'avatar');

    const avatar = document.createElement('span');
    avatar.className = 'user-avatar';
    avatar.textContent = (user.name || 'U').trim().charAt(0).toUpperCase();

    const nameSpan = document.createElement('span');
    nameSpan.className = 'user-pill-name';
    nameSpan.textContent = user.name;

    const chevron = document.createElement('span');
    chevron.style.fontSize = '0.7rem';
    chevron.style.color = 'var(--muted)';
    chevron.textContent = '▾';

    trigger.append(avatar, nameSpan, chevron);

    const menu = document.createElement('div');
    menu.className = 'dropdown-menu hidden';

    const meta = document.createElement('div');
    meta.className = 'avatar-menu-meta';
    const metaName = document.createElement('strong');
    metaName.style.display = 'block';
    metaName.style.fontSize = '0.88rem';
    metaName.textContent = user.name;
    const metaRole = document.createElement('span');
    metaRole.style.fontSize = '0.78rem';
    metaRole.style.color = 'var(--muted)';
    metaRole.textContent = `${user.role.charAt(0).toUpperCase() + user.role.slice(1)} • ${user.email}`;
    meta.append(metaName, metaRole);

    menu.appendChild(meta);

    roleLinks.forEach(([href, label]) => {
      const link = document.createElement('a');
      link.href = href;
      link.className = 'avatar-menu-item';
      link.textContent = label;
      menu.appendChild(link);
    });

    const logoutItem = document.createElement('button');
    logoutItem.type = 'button';
    logoutItem.className = 'avatar-menu-item';
    logoutItem.style.color = 'var(--red-600)';
    logoutItem.textContent = 'Logout';
    logoutItem.addEventListener('click', logout);
    menu.appendChild(logoutItem);

    wrap.append(trigger, menu);

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = menu.classList.contains('hidden');
      closeAllDropdowns();
      if (willOpen) {
        menu.classList.remove('hidden');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });

    return wrap;
  }

  function renderNavbar(user) {
    const navLinks = document.getElementById('nav-links');
    const navActions = document.getElementById('nav-actions');
    const mobileMenu = document.getElementById('mobile-menu');
    if (!navLinks || !navActions) return;

    navLinks.replaceChildren();
    if (mobileMenu) mobileMenu.replaceChildren();

    const links = [];
    if (!user) {
      links.push(['/', 'Home']);
      links.push(['/login', 'Login']);
      links.push(['/register', 'Register']);
    } else if (user.role === 'donor') {
      links.push(['/board', 'Live Board']);
      links.push(['/profile', 'Donor Profile']);
    } else if (user.role === 'requester') {
      links.push(['/my-requests', 'My Requests']);
    } else if (user.role === 'admin') {
      links.push(['/admin', 'Admin Panel']);
    }

    links.forEach(([href, label]) => {
      navLinks.appendChild(buildNavLink(href, label));
      if (mobileMenu) {
        mobileMenu.appendChild(buildNavLink(href, label));
      }
    });

    const existingAuthNodes = navActions.querySelectorAll('[data-auth-control]');
    existingAuthNodes.forEach((n) => n.remove());

    if (user) {
      const bellControl = buildBellControl();
      const avatarControl = buildAvatarDropdown(user, links);

      if (mobileMenu) {
        const mobileLogout = document.createElement('button');
        mobileLogout.type = 'button';
        mobileLogout.className = 'btn btn-outline btn-sm';
        mobileLogout.textContent = `Logout (${user.name})`;
        mobileLogout.addEventListener('click', logout);
        mobileMenu.appendChild(mobileLogout);
      }

      navActions.prepend(avatarControl);
      navActions.prepend(bellControl);
      renderNotificationsDom();
    } else {
      const loginLink = document.createElement('a');
      loginLink.href = '/login';
      loginLink.className = 'btn btn-outline btn-sm';
      loginLink.setAttribute('data-auth-control', 'true');
      loginLink.textContent = 'Sign In';

      const regLink = document.createElement('a');
      regLink.href = '/register';
      regLink.className = 'btn btn-primary btn-sm';
      regLink.setAttribute('data-auth-control', 'true');
      regLink.textContent = 'Get Started';

      navActions.prepend(regLink);
      navActions.prepend(loginLink);
    }
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.dropdown-wrap')) {
      closeAllDropdowns();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllDropdowns();
    }
  });

  function setupSharedHeader() {
    initTheme();

    const themeBtn = document.getElementById('theme-toggle-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(current === 'dark' ? 'light' : 'dark');
      });
    }

    const hamburger = document.getElementById('hamburger-btn');
    const mobileMenu = document.getElementById('mobile-menu');
    if (hamburger && mobileMenu) {
      hamburger.addEventListener('click', () => {
        const isHidden = mobileMenu.classList.toggle('hidden');
        hamburger.setAttribute('aria-expanded', String(!isHidden));
      });
    }

    const storedUser = window.LifeLineApi.getStoredUser();
    renderNavbar(storedUser);
  }

  async function requireAuthPage(allowedRoles = []) {
    const token = window.LifeLineApi.getToken();
    if (!token) {
      window.location.replace('/login');
      return null;
    }

    try {
      const data = await window.LifeLineApi.request('/api/auth/me');
      const user = data.user;
      window.LifeLineApi.setSession(token, user);

      if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
        window.location.replace('/login?unauthorized=1');
        return null;
      }

      renderNavbar(user);
      loadNotifications();
      return user;
    } catch (err) {
      window.LifeLineApi.clearSession();
      window.location.replace('/login');
      return null;
    }
  }

  async function redirectIfAuthenticated() {
    const token = window.LifeLineApi.getToken();
    if (!token) return;
    try {
      const data = await window.LifeLineApi.request('/api/auth/me');
      const user = data.user;
      window.LifeLineApi.setSession(token, user);
      window.location.replace(getHomeForRole(user.role));
    } catch (err) {
      window.LifeLineApi.clearSession();
    }
  }

  document.addEventListener('DOMContentLoaded', setupSharedHeader);

  window.LifeLineNotifications = {
    reload: loadNotifications,
    onLiveNotification(payload) {
      const notif = payload && payload.notification ? payload.notification : payload;
      if (!notif || !notif.message) return;

      // Avoid duplicates if reload raced with socket push
      const exists = notifState.items.some((i) => i.id && notif.id && i.id === notif.id);
      if (!exists) {
        notifState.items.unshift({ ...notif, is_read: false });
        notifState.unreadCount += 1;
        renderNotificationsDom();
      }
      window.showToast(notif.message, 'info');
    }
  };

  window.LifeLineAuth = {
    getHomeForRole,
    logout,
    renderNavbar,
    requireAuthPage,
    redirectIfAuthenticated
  };
})();
