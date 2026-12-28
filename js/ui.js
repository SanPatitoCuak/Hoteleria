/**
 * ui.js - Utilidades de interfaz: escape HTML, formateo, toasts, modales, iconos.
 */
(function () {
  'use strict';

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    // Las fechas sin hora (YYYY-MM-DD) se interpretan en hora local para no correr un día en zonas UTC-5 como Perú
    const value = /^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? iso + 'T00:00:00' : iso;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return esc(iso);
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return esc(iso);
    return d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function fmtMoney(amount, currency) {
    const n = Number(amount || 0);
    const cur = currency || 'PEN';
    try {
      return new Intl.NumberFormat('es-PE', { style: 'currency', currency: cur, currencyDisplay: 'symbol' }).format(n);
    } catch (_) {
      return 'S/ ' + n.toFixed(2);
    }
  }

  function todayISO() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function relativeTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const diff = Date.now() - d.getTime();
    const s = Math.floor(diff / 1000);
    if (s < 60) return 'hace un momento';
    const m = Math.floor(s / 60);
    if (m < 60) return `hace ${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `hace ${h} h`;
    const days = Math.floor(h / 24);
    return `hace ${days} d`;
  }

  function initials(name) {
    return String(name || '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(p => p[0] || '')
      .join('')
      .toUpperCase() || 'U';
  }

  function statusLabel(status) {
    const map = {
      available: 'Disponible',
      occupied: 'Ocupado',
      reserved: 'Reservado',
      cleaning: 'Limpieza',
      maintenance: 'Mantenimiento',
      confirmed: 'Confirmada',
      pending: 'Pendiente',
      checked_in: 'Check-in',
      checked_out: 'Check-out',
      cancelled: 'Cancelada'
    };
    return map[status] || status || '—';
  }

  function statusBadge(status) {
    const map = {
      available: 'badge-success',
      occupied: 'badge-danger',
      reserved: 'badge-warn',
      cleaning: 'badge-info',
      maintenance: 'badge-violet',
      confirmed: 'badge-info',
      pending: 'badge-warn',
      checked_in: 'badge-success',
      checked_out: 'badge-muted',
      cancelled: 'badge-danger',
      active: 'badge-success',
      inactive: 'badge-danger'
    };
    const cls = map[status] || 'badge-muted';
    return `<span class="badge ${cls}">${esc(statusLabel(status))}</span>`;
  }

  function roomStatusClass(status) {
    const map = {
      available: 'st-available',
      occupied: 'st-occupied',
      reserved: 'st-reserved',
      cleaning: 'st-cleaning',
      maintenance: 'st-maintenance'
    };
    return map[status] || 'st-available';
  }

  // ---- Toasts ----
  function toast({ title, message, type, timeout }) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${type || ''}`.trim();
    const t = document.createElement('strong');
    t.className = 'toast-title';
    t.textContent = title || 'Aviso';
    const m = document.createElement('div');
    m.textContent = message || '';
    el.appendChild(t);
    el.appendChild(m);
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 180);
    }, timeout || 3200);
  }

  // ---- Modal ----
  let _modalOnClose = null;

  function openModal({ title, subtitle, contentHTML, footerHTML, size, onClose }) {
    const root = document.getElementById('modal-root');
    _modalOnClose = typeof onClose === 'function' ? onClose : null;
    root.classList.remove('hidden');
    root.innerHTML = `
      <div class="modal-overlay" data-modal-close="1"></div>
      <div class="modal ${size === 'sm' ? 'modal-sm' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title || 'Diálogo')}">
        <div class="modal-head">
          <div>
            <h3>${esc(title || '')}</h3>
            ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
          </div>
          <button type="button" class="icon-btn" data-modal-close="1" aria-label="Cerrar" title="Cerrar">✕</button>
        </div>
        <div class="modal-body">${contentHTML || ''}</div>
        ${footerHTML ? `<div class="modal-foot">${footerHTML}</div>` : ''}
      </div>
    `;
    root.querySelectorAll('[data-modal-close]').forEach(btn => {
      btn.addEventListener('click', () => closeModal('dismiss'));
    });
    const first = root.querySelector('input, select, textarea, button:not([data-modal-close])');
    if (first) first.focus();
    return root;
  }

  function closeModal(reason) {
    const root = document.getElementById('modal-root');
    if (!root || root.classList.contains('hidden')) return;
    root.classList.add('hidden');
    root.innerHTML = '';
    const cb = _modalOnClose;
    _modalOnClose = null;
    if (cb) cb(reason || 'dismiss');
  }

  function confirmDialog({ title, message, confirmText, danger }) {
    return new Promise(resolve => {
      let settled = false;
      const finish = (val) => { if (settled) return; settled = true; resolve(val); };
      openModal({
        title: title || 'Confirmar',
        subtitle: '',
        size: 'sm',
        contentHTML: `<p style="margin:0;color:var(--text-muted);line-height:1.7;">${esc(message || '')}</p>`,
        footerHTML: `
          <button type="button" class="btn btn-ghost" id="confirm-cancel">Cancelar</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${esc(confirmText || 'Confirmar')}</button>
        `,
        onClose: () => finish(false)
      });
      const cancel = document.getElementById('confirm-cancel');
      const ok = document.getElementById('confirm-ok');
      if (cancel) cancel.addEventListener('click', () => { finish(false); closeModal('cancel'); });
      if (ok) ok.addEventListener('click', () => { finish(true); closeModal('ok'); });
    });
  }

  // ---- Iconos SVG inline (pequeño set) ----
  const icons = {
    dashboard: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M3 3h8v8H3V3Zm10 0h8v5h-8V3Zm0 9h8v9h-8v-9ZM3 15h8v6H3v-6Z" stroke="currentColor" stroke-width="1.7"/></svg>',
    map: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M3 6.5 9 4l6 2.5 6-2.5v13L15 19.5 9 17 3 19.5v-13Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 4v13m6-10.5V19.5" stroke="currentColor" stroke-width="1.7"/></svg>',
    calendar: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M3 9h18M8 3v4m8-4v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    users: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M16 20a4 4 0 0 0-8 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="9" r="3.25" stroke="currentColor" stroke-width="1.7"/><path d="M21 20a3.5 3.5 0 0 0-5.5-2.8M3 20a3.5 3.5 0 0 1 5.5-2.8M17.5 11.5a2.5 2.5 0 1 0-1.3-4.66M6.5 11.5a2.5 2.5 0 1 1 1.3-4.66" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    bed: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M3 7v10m18 0v-6a2 2 0 0 0-2-2H3m0 5h18M7 12V9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    broom: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M14 4 9 9l4 4 5-5a2.83 2.83 0 0 0-4-4ZM9 9l-5.5 5.5a2.12 2.12 0 1 0 3 3L12 12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    shield: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M12 3 20 6v5c0 5.25-3.4 8.5-8 10-4.6-1.5-8-4.75-8-10V6l8-3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m9 12 2 2 4-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    audit: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    user: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.5" stroke="currentColor" stroke-width="1.7"/><path d="M4 20c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    logout: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  function icon(name) { return icons[name] || icons.dashboard; }

  // ---- Helpers DOM ----
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  function setPage(title, subtitle) {
    const t = document.getElementById('page-title');
    const s = document.getElementById('page-subtitle');
    if (t) t.textContent = title || '';
    if (s) s.textContent = subtitle || '';
  }

  function debounce(fn, ms) {
    let timer;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function escapeAttr(str) { return esc(str).replace(/`/g, '&#96;'); }

  window.AuroraUI = {
    esc, fmtDate, fmtDateTime, fmtMoney, todayISO, relativeTime, initials,
    statusLabel, statusBadge, roomStatusClass,
    toast, openModal, closeModal, confirmDialog,
    icon, qs, qsa, setPage, debounce, escapeAttr
  };
})();