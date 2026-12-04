(function () {
  const TOKEN_KEY = 'lifeline_token';
  const USER_KEY = 'lifeline_user';

  window.LifeLineApi = {
    getToken() {
      return localStorage.getItem(TOKEN_KEY);
    },

    getStoredUser() {
      try {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    setSession(token, user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    },

    clearSession() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },

    async request(path, options = {}) {
      const headers = new Headers(options.headers || {});
      const token = this.getToken();

      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }

      if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      let response;
      try {
        response = await fetch(path, {
          ...options,
          headers
        });
      } catch (networkErr) {
        const err = new Error('Network error. Please check your connection.');
        err.status = 0;
        throw err;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        if (!response.ok) {
          const err = new Error(`Request failed (${response.status})`);
          err.status = response.status;
          throw err;
        }
        return response;
      }

      const payload = await response.json();
      if (!response.ok || payload.success === false) {
        const err = new Error(payload.error || `Request failed (${response.status})`);
        err.status = response.status;
        err.data = payload.data || null;
        throw err;
      }

      return payload.data;
    }
  };
})();
