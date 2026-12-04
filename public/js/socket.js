(function () {
  const MUTE_KEY = 'lifeline_sound_muted';

  function playSoftChime() {
    if (localStorage.getItem(MUTE_KEY) === 'true') return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const playTone = (freq, startOffset, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration);
      };

      playTone(587.33, 0, 0.22); // D5
      playTone(880.0, 0.14, 0.28); // A5
      window.setTimeout(() => {
        if (ctx.state !== 'closed') ctx.close().catch(() => {});
      }, 600);
    } catch (e) {
      // Ignore browser autoplay restrictions when user hasn't interacted yet
    }
  }

  function setStatus(isLive) {
    const dot = document.getElementById('socket-status-dot');
    const text = document.getElementById('socket-status-text');
    if (dot) {
      dot.classList.toggle('pulsing', isLive);
      dot.classList.toggle('reconnecting', !isLive);
    }
    if (text) {
      text.textContent = isLive ? 'Live' : 'Reconnecting...';
    }

    let banner = document.getElementById('connection-lost-banner');
    if (!isLive) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'connection-lost-banner';
        banner.className = 'connection-banner';
        banner.setAttribute('role', 'status');
        banner.textContent = 'Connection lost — attempting to reconnect in real time...';
        const navbar = document.querySelector('.navbar');
        if (navbar && navbar.parentNode) {
          navbar.parentNode.insertBefore(banner, navbar.nextSibling);
        }
      }
    } else if (banner) {
      banner.remove();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const token = window.LifeLineApi && window.LifeLineApi.getToken();
    if (!token || typeof window.io !== 'function') return;

    const socket = window.io({
      auth: { token },
      reconnection: true,
      reconnectionDelay: 1500
    });

    let hadDisconnect = false;
    setStatus(false);

    socket.on('connect', () => {
      setStatus(true);
      if (hadDisconnect) {
        hadDisconnect = false;
        if (window.LifeLineBoard && typeof window.LifeLineBoard.reload === 'function') {
          window.LifeLineBoard.reload();
        }
        if (window.LifeLineMyRequests && typeof window.LifeLineMyRequests.reload === 'function') {
          window.LifeLineMyRequests.reload();
        }
        if (window.LifeLineNotifications && typeof window.LifeLineNotifications.reload === 'function') {
          window.LifeLineNotifications.reload();
        }
      }
    });

    socket.on('disconnect', () => {
      hadDisconnect = true;
      setStatus(false);
    });

    socket.on('connect_error', () => {
      hadDisconnect = true;
      setStatus(false);
    });

    socket.on('new_request', (payload) => {
      if (!payload || !payload.request) return;
      playSoftChime();
      if (window.LifeLineBoard && typeof window.LifeLineBoard.insertLiveRequest === 'function') {
        window.LifeLineBoard.insertLiveRequest(payload.request);
      }
    });

    socket.on('donor_responded', () => {
      if (window.LifeLineMyRequests && typeof window.LifeLineMyRequests.reload === 'function') {
        window.LifeLineMyRequests.reload();
      }
      if (window.LifeLineBoard && typeof window.LifeLineBoard.reload === 'function') {
        window.LifeLineBoard.reload();
      }
    });

    const handleRequestRemoved = (payload, toastMsg) => {
      if (payload && payload.request_id) {
        if (window.LifeLineBoard && typeof window.LifeLineBoard.removeRequest === 'function') {
          window.LifeLineBoard.removeRequest(payload.request_id);
        }
      }
      if (window.LifeLineMyRequests && typeof window.LifeLineMyRequests.reload === 'function') {
        window.LifeLineMyRequests.reload();
      }
      if (toastMsg) {
        window.showToast(toastMsg, 'info');
      }
    };

    socket.on('request_fulfilled', (payload) => handleRequestRemoved(payload));
    socket.on('request_rejected', (payload) => handleRequestRemoved(payload, 'A request was closed by admin.'));
    socket.on('request_expired', (payload) => handleRequestRemoved(payload));

    socket.on('notification', (payload) => {
      if (window.LifeLineNotifications && typeof window.LifeLineNotifications.onLiveNotification === 'function') {
        window.LifeLineNotifications.onLiveNotification(payload);
      } else if (payload && payload.message) {
        window.showToast(payload.message, 'info');
      }
    });

    window.LifeLineSocket = {
      disconnect() {
        socket.disconnect();
      }
    };
  });
})();
