(function () {
  function ensureContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'false');
      document.body.appendChild(container);
    }
    return container;
  }

  function createIconSvg(type) {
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

    if (type === 'success') {
      svg.style.color = 'var(--success)';
      const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p1.setAttribute('d', 'M22 11.08V12a10 10 0 1 1-5.93-9.14');
      const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      p2.setAttribute('points', '22 4 12 14.01 9 11.01');
      svg.append(p1, p2);
    } else if (type === 'error') {
      svg.style.color = 'var(--red-600)';
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', '10');
      const l1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l1.setAttribute('x1', '12');
      l1.setAttribute('y1', '8');
      l1.setAttribute('x2', '12');
      l1.setAttribute('y2', '12');
      const l2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l2.setAttribute('x1', '12');
      l2.setAttribute('y1', '16');
      l2.setAttribute('x2', '12.01');
      l2.setAttribute('y2', '16');
      svg.append(c, l1, l2);
    } else {
      svg.style.color = 'var(--info)';
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '12');
      c.setAttribute('r', '10');
      const l1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l1.setAttribute('x1', '12');
      l1.setAttribute('y1', '16');
      l1.setAttribute('x2', '12');
      l1.setAttribute('y2', '12');
      const l2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l2.setAttribute('x1', '12');
      l2.setAttribute('y1', '8');
      l2.setAttribute('x2', '12.01');
      l2.setAttribute('y2', '8');
      svg.append(c, l1, l2);
    }
    return svg;
  }

  window.showToast = function showToast(message, type = 'info', duration = 4500) {
    const container = ensureContainer();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'status');

    const icon = createIconSvg(type);
    const text = document.createElement('span');
    text.className = 'toast-msg';
    text.textContent = String(message || '');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => {
      toast.remove();
    });

    toast.append(icon, text, closeBtn);
    container.appendChild(toast);

    if (duration > 0) {
      window.setTimeout(() => {
        if (toast.isConnected) toast.remove();
      }, duration);
    }
  };
})();
