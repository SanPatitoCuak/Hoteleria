/**
 * app.js - Punto de entrada y orquestación de la aplicación.
 * Maneja: inicialización, login/2FA, sesión, navegación, layout, búsqueda global.
 */
(function () {
  'use strict';

  const DB = window.AuroraDB;
  const Auth = window.AuroraAuth;
  const UI = window.AuroraUI;

  // ---- Definición de rutas/módulos ----
  const ROUTES = [
    { id: 'dashboard',    label: 'Panel de control', icon: 'dashboard', section: 'Operación',   subtitle: 'Resumen operativo de tu alojamiento',       render: () => window.AuroraModules.renderDashboard },
    { id: 'mapa',         label: 'Mapa de cuartos',   icon: 'map',       section: 'Operación',   subtitle: 'Vista interactiva por pisos (5 cuartos por piso)',     render: () => window.AuroraModules.renderMapa },
    { id: 'reservas',     label: 'Reservas',         icon: 'calendar',  section: 'Operación',   subtitle: 'Gestión de reservas y estancias',   render: () => window.AuroraModules.renderReservas },
    { id: 'huespedes',    label: 'Huéspedes',        icon: 'users',     section: 'Operación',   subtitle: 'Directorio de huéspedes',           render: () => window.AuroraModules.renderHuespedes },
    { id: 'habitaciones', label: 'Cuartos',     icon: 'bed',       section: 'Operación',   subtitle: 'Inventario y estado de los cuartos', render: () => window.AuroraModules.renderCuartos },
    { id: 'housekeeping', label: 'Limpieza',         icon: 'broom',     section: 'Operación',   subtitle: 'Limpieza y mantenimiento de cuartos',          render: () => window.AuroraModules.renderLimpieza },
    { id: 'usuarios',     label: 'Usuarios',         icon: 'user',      section: 'Administración', subtitle: 'Cuentas y roles de acceso',      render: () => window.AuroraModules.renderUsuarios, roles: ['admin'] },
    { id: 'auditoria',    label: 'Auditoría',        icon: 'audit',     section: 'Administración', subtitle: 'Registro de actividad del sistema', render: () => window.AuroraModules.renderAuditoria, roles: ['admin', 'manager'] },
    { id: 'seguridad',    label: 'Seguridad',        icon: 'shield',    section: 'Mi cuenta',   subtitle: 'Contraseña, 2FA y sesiones',        render: () => window.AuroraModules.renderSeguridad }
  ];

  let currentRoute = 'dashboard';
  let isAppBooted = false;

  function getContext() {
    return {
      navigate,
      refresh: () => navigate(currentRoute, { force: true }),
      currentRoute
    };
  }

  function getRoute(id) { return ROUTES.find(r => r.id === id); }

  function allowedRoutes() {
    const user = Auth.getCurrentUser();
    if (!user) return [];
    return ROUTES.filter(r => Auth.can(user.role, r.id));
  }

  // ---- Arranque ----
  async function boot() {
    bindLogin();
    bindLanding();
    bindGlobalUI();
    applySavedTheme();
    startClock();

    async function initDbWithRecovery() {
      await DB.init();
      return await DB.seedIfNeeded();
    }
    try {
      let seedResult;
      try {
        seedResult = await initDbWithRecovery();
      } catch (err1) {
        console.warn('[AuroraStays] Reintentando DB tras error:', err1);
        try { await DB.deleteDatabase(); } catch (_) {}
        seedResult = await initDbWithRecovery();
      }
      const kind = await DB.backendKind();
      const statusEl = document.getElementById('db-status-sub');
      if (statusEl) statusEl.textContent = (kind === 'localStorage' ? 'Almacenamiento local (HTML)' : 'IndexedDB') + ' · sincronizado';
      if (seedResult && seedResult.seeded) {
        UI.toast('Base local inicializada con datos de demostración (Aurora Stays).', 'success', 4500);
      }
    } catch (err) {
      console.error('Error inicializando DB:', err);
      const msg = (err && (err.message || err.name)) ? (err.message || err.name) : String(err || '');
      showLoginAlert('No se pudo inicializar la base local del navegador.' + (msg ? ' Detalle: ' + msg : '') + ' Prueba recargar (Ctrl+F5) o usa el botón de reinicio.', 'error');
      const alert = document.getElementById('login-alert');
      if (alert && !alert.querySelector('[data-db-reset]')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline btn-sm';
        btn.style.marginTop = '10px';
        btn.setAttribute('data-db-reset', '1');
        btn.textContent = 'Reiniciar base local y reintentar';
        btn.onclick = async () => {
          btn.disabled = true;
          btn.textContent = 'Reiniciando...';
          try { await DB.deleteDatabase(); location.reload(); }
          catch (e) { showLoginAlert('No se pudo reiniciar automáticamente. Borra los datos del sitio desde el navegador y recarga.', 'error'); }
        };
        alert.appendChild(btn);
      }
      return;
    }

    // Intentar restaurar sesión
    try {
      const user = await Auth.restoreSession();
      if (user) {
        await enterApp();
        return;
      }
    } catch (err) {
      console.warn('No se pudo restaurar la sesión:', err);
    }

    if (!handlePublicHash(true)) showLanding();
  }

  // ---- Portada pública / enlaces públicos ----
  const PUBLIC_ANCHORS = ['inicio', 'espacios', 'experiencia', 'reservas-zona', 'contacto'];

  function showLanding() {
    document.getElementById('login-view').classList.add('hidden');
    document.getElementById('client-view').classList.add('hidden');
    document.getElementById('app-view').classList.add('hidden');
    document.getElementById('landing-view').classList.remove('hidden');
    show1FAStep();
    hideLoginAlert();
    document.getElementById('login-password').value = '';
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function handlePublicHash(initial) {
    const hash = (location.hash || '').replace(/^#\/?/, '').trim();
    if (hash === 'reservar') {
      if (window.AuroraClient) window.AuroraClient.openClient();
      else showLanding();
      return true;
    }
    if (hash === 'login') {
      showLogin();
      return true;
    }
    if (PUBLIC_ANCHORS.includes(hash)) {
      showLanding();
      if (!initial) {
        const target = document.getElementById(hash);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return true;
    }
    return false;
  }

  function localISO(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  async function sendWhatsAppMessage(name, phone, message) {
    const cfg = window.AURORA_WHATSAPP;
    if (!cfg || !cfg.enabled || !cfg.endpoint) return { sent: false, reason: 'not_configured' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, message, toNumber: cfg.toNumber || undefined }),
        signal: controller.signal
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json().catch(() => ({}));
      if (data && data.ok === false) throw new Error(data.error || 'Error del servicio');
      return { sent: true };
    } catch (err) {
      console.warn('[AuroraStays] No se pudo enviar por WhatsApp:', err);
      return { sent: false, reason: (err && err.message) ? err.message : 'red' };
    } finally {
      clearTimeout(timer);
    }
  }

  function bindLanding() {
    const form = document.getElementById('landing-contact-form');
    const feedback = document.getElementById('contact-feedback');
    const bar = document.getElementById('landing-booking-bar');
    const inDate = document.getElementById('lbb-in');
    const outDate = document.getElementById('lbb-out');
    const guests = document.getElementById('lbb-guests');
    const floatChat = document.getElementById('landing-float-chat');

    if (inDate && outDate) {
      inDate.min = localISO(0);
      inDate.value = localISO(0);
      outDate.min = localISO(1);
      outDate.value = localISO(1);
      inDate.addEventListener('change', () => {
        outDate.min = localISO(0) > inDate.value ? localISO(0) : inDate.value;
        const next = new Date(inDate.value + 'T12:00:00');
        next.setDate(next.getDate() + 1);
        const nextISO = next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0') + '-' + String(next.getDate()).padStart(2, '0');
        if (!outDate.value || outDate.value <= inDate.value) outDate.value = nextISO;
      });
    }
    if (bar) bar.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!window.AuroraClient) return;
      history.replaceState(null, '', '#reservar');
      window.AuroraClient.startBooking({
        checkIn: inDate.value,
        checkOut: outDate.value,
        guests: Number(guests && guests.value) || 2
      });
    });
    if (floatChat) floatChat.addEventListener('click', () => { location.hash = '#reservar'; });

    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('contact-name').value.trim();
      const phone = document.getElementById('contact-phone').value.trim();
      const message = document.getElementById('contact-message').value.trim();
      if (!name || !message) return;
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Enviando...';
      try {
        await DB.init();
        await DB.logAudit({
          action: 'contact.message',
          username: 'visitante',
          detail: 'Mensaje de ' + name + (phone ? ' (' + phone + ')' : '') + ': ' + message,
          meta: { kind: 'contact', name, phone, message }
        });
        const wa = await sendWhatsAppMessage(name, phone, message);
        feedback.textContent = wa.sent
          ? '¡Gracias, ' + name + '! Tu mensaje fue enviado por WhatsApp y quedó registrado localmente.'
          : '¡Gracias, ' + name + '! Tu mensaje quedó registrado localmente' +
            (wa.reason === 'not_configured'
              ? '. Para atención inmediata abre el chat de reservas.'
              : ', pero no se pudo enviar por WhatsApp (' + wa.reason + ').');
        feedback.classList.remove('hidden');
        form.reset();
      } catch (err) {
        console.error(err);
        feedback.textContent = 'No se pudo guardar el mensaje en este navegador. Prueba usar el chat de reservas.';
        feedback.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Enviar mensaje';
      }
    });
  }

  // ---- Login ----
  function bindLogin() {
    const form = document.getElementById('login-form');
    const toggle = document.getElementById('toggle-pass');
    const passInput = document.getElementById('login-password');
    const demoBtn = document.getElementById('show-demo-btn');
    const demoBox = document.getElementById('demo-box');
    const totpForm = document.getElementById('totp-form');
    const totpBack = document.getElementById('totp-back');

    toggle.addEventListener('click', () => {
      const show = passInput.type === 'password';
      passInput.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Ocultar' : 'Mostrar';
    });

    demoBtn.addEventListener('click', () => {
      demoBox.classList.toggle('hidden');
    });

    demoBox.querySelectorAll('.demo-account').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById('login-username').value = btn.getAttribute('data-user') || '';
        document.getElementById('login-password').value = btn.getAttribute('data-pass') || '';
        document.getElementById('login-username').focus();
        hideLoginAlert();
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideLoginAlert();
      const username = document.getElementById('login-username').value;
      const password = document.getElementById('login-password').value;
      const remember = document.getElementById('login-remember').checked;
      const submit = document.getElementById('login-submit');

      if (!username.trim() || !password) {
        showLoginAlert('Introduce tu usuario y contraseña.', 'error');
        return;
      }

      submit.disabled = true;
      submit.innerHTML = '<span>Verificando...</span>';
      try {
        const res = await Auth.login(username, password, remember);
        if (!res.ok) {
          showLoginAlert(res.error || 'No se pudo iniciar sesión.', 'error');
          return;
        }
        if (res.requires2FA) {
          show2FAStep();
          return;
        }
        await enterApp();
      } catch (err) {
        console.error(err);
        showLoginAlert('Ocurrió un error al iniciar sesión. Inténtalo de nuevo.', 'error');
      } finally {
        submit.disabled = false;
        submit.innerHTML = '<span>Entrar al sistema</span><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      }
    });

    totpForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('totp-input');
      const code = input.value.trim();
      const alertEl = document.getElementById('totp-alert');
      alertEl.classList.add('hidden');
      if (!/^\d{6}$/.test(code)) {
        showTotpAlert('Introduce un código de 6 dígitos.', 'error');
        return;
      }
      const btn = totpForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Verificando...';
      try {
        const res = await Auth.verify2FA(code);
        if (!res.ok) {
          showTotpAlert(res.error || 'Código incorrecto.', 'error');
          return;
        }
        await enterApp();
      } catch (err) {
        console.error(err);
        showTotpAlert('Error al verificar el código.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Verificar y entrar';
      }
    });

    totpBack.addEventListener('click', () => {
      Auth.cancel2FA();
      show1FAStep();
      hideLoginAlert();
    });

    // limpiar mensaje al escribir
    document.getElementById('login-username').addEventListener('input', hideLoginAlert);
    document.getElementById('login-password').addEventListener('input', hideLoginAlert);
  }

  function showLoginAlert(message, type) {
    const el = document.getElementById('login-alert');
    el.className = `alert ${type === 'success' ? 'alert-success' : 'error' ? 'alert-error' : 'alert-info'}`;
    if (type === 'success') el.className = 'alert alert-success';
    else if (type === 'info') el.className = 'alert alert-info';
    else el.className = 'alert alert-error';
    el.textContent = message;
  }
  function hideLoginAlert() {
    const el = document.getElementById('login-alert');
    el.classList.add('hidden');
    el.textContent = '';
  }
  function showTotpAlert(message, type) {
    const el = document.getElementById('totp-alert');
    el.className = `alert ${type === 'success' ? 'alert-success' : 'alert-error'}`;
    el.textContent = message;
  }
  function show2FAStep() {
    document.getElementById('login-step-1').classList.add('hidden');
    document.getElementById('login-step-2').classList.remove('hidden');
    const input = document.getElementById('totp-input');
    input.value = '';
    input.focus();
    document.getElementById('totp-alert').classList.add('hidden');
  }
  function show1FAStep() {
    document.getElementById('login-step-2').classList.add('hidden');
    document.getElementById('login-step-1').classList.remove('hidden');
    document.getElementById('totp-input').value = '';
  }

  function showLogin() {
    document.getElementById('landing-view').classList.add('hidden');
    document.getElementById('client-view').classList.add('hidden');
    document.getElementById('login-view').classList.remove('hidden');
    document.getElementById('app-view').classList.add('hidden');
    show1FAStep();
    // No borramos el usuario por comodidad, sí la contraseña
    document.getElementById('login-password').value = '';
  }

  async function enterApp() {
    const user = Auth.getCurrentUser();
    if (!user) { showLogin(); return; }
    document.getElementById('login-view').classList.add('hidden');
    document.getElementById('app-view').classList.remove('hidden');
    show1FAStep();
    document.getElementById('login-password').value = '';
    document.getElementById('totp-input').value = '';
    hideLoginAlert();

    buildSidebar();
    syncUserChip();
    bindSessionGuards();

    // Ruta inicial
    const hash = (location.hash || '').replace('#/', '').replace('#', '').trim();
    const target = getRoute(hash) && Auth.can(user.role, hash) ? hash : 'dashboard';
    await navigate(target, { force: true, replaceHash: true });
    isAppBooted = true;
    refreshNotifBadge().catch(() => {});
  }

  // ---- Navegación ----
  async function navigate(routeId, opts) {
    const options = opts || {};
    const user = Auth.getCurrentUser();
    if (!user) { showLogin(); return; }
    const route = getRoute(routeId);
    if (!route || !Auth.can(user.role, route.id)) {
      // fallback seguro
      routeId = 'dashboard';
    }
    const finalRoute = getRoute(routeId);
    if (!finalRoute) return;

    if (currentRoute === routeId && !options.force) return;
    currentRoute = routeId;

    // hash
    if (options.replaceHash) {
      history.replaceState(null, '', '#/' + routeId);
    } else {
      location.hash = '/' + routeId;
    }

    // UI activa
    document.querySelectorAll('.nav-item[data-route]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-route') === routeId);
    });

    UI.setPage(finalRoute.label, finalRoute.subtitle);
    closeSidebarMobile();

    const content = document.getElementById('content');
    content.innerHTML = `
      <div class="panel"><div class="panel-body" style="padding:40px; text-align:center; color:var(--text-muted);">
        Cargando...
      </div></div>`;

    try {
      // Control de permisos por si la sesión cambió
      if (!Auth.canCurrent(routeId)) {
        content.innerHTML = `<div class="panel"><div class="panel-body"><p class="muted">No tienes permisos para acceder a este módulo.</p></div></div>`;
        return;
      }
      const renderFn = finalRoute.render();
      await renderFn(content, getContext());
    } catch (err) {
      console.error('Error renderizando módulo', routeId, err);
      content.innerHTML = `
        <div class="panel">
          <div class="panel-body">
            <div class="alert alert-error">Ocurrió un error al cargar este módulo. Revisa la consola para más detalles.</div>
            <button class="btn btn-outline" id="retry-route">Reintentar</button>
          </div>
        </div>`;
      content.querySelector('#retry-route')?.addEventListener('click', () => navigate(routeId, { force: true }));
    }

    // Actualizar badges (no bloqueante)
    refreshNotifBadge().catch(() => {});
  }

  window.AuroraApp = { navigate, getContext };

  // ---- Sidebar / layout ----
  function buildSidebar() {
    const nav = document.getElementById('nav-menu');
    const user = Auth.getCurrentUser();
    const routes = allowedRoutes();

    const sections = [];
    routes.forEach(r => {
      if (!sections.includes(r.section)) sections.push(r.section);
    });

    nav.innerHTML = sections.map(section => {
      const items = routes.filter(r => r.section === section);
      return `
        <div class="nav-section-label">${UI.esc(section)}</div>
        ${items.map(r => `
          <button type="button" class="nav-item" data-route="${UI.esc(r.id)}">
            ${UI.icon(r.icon)}
            <span>${UI.esc(r.label)}</span>
            ${r.id === 'reservas' ? '<span class="nav-badge hidden" id="nav-badge-reservas">0</span>' : ''}
          </button>
        `).join('')}
      `;
    }).join('');

    nav.querySelectorAll('.nav-item[data-route]').forEach(btn => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-route')));
    });
  }

  function syncUserChip() {
    const user = Auth.getCurrentUser();
    if (!user) return;
    document.getElementById('user-name').textContent = user.name || user.username;
    document.getElementById('user-role').textContent = Auth.roleLabel(user.role);
    document.getElementById('user-avatar').textContent = UI.initials(user.name || user.username);
  }

  function bindGlobalUI() {
    // sidebar mobile
    document.getElementById('sidebar-toggle').addEventListener('click', openSidebarMobile);
    document.getElementById('sidebar-close').addEventListener('click', closeSidebarMobile);
    document.getElementById('sidebar-overlay').addEventListener('click', closeSidebarMobile);

    // logout
    document.getElementById('logout-btn').addEventListener('click', async () => {
      const ok = await UI.confirmDialog({
        title: 'Cerrar sesión',
        message: '¿Quieres salir del sistema?',
        confirmText: 'Salir',
        danger: false
      });
      if (!ok) return;
      await Auth.logout();
      UI.toast({ title: 'Sesión cerrada', message: 'Has salido del sistema de forma segura.', type: 'success' });
      history.replaceState(null, '', '#inicio');
      showLanding();
    });

    // theme
    document.getElementById('theme-toggle').addEventListener('click', toggleTheme);

    // notif
    document.getElementById('notif-btn').addEventListener('click', () => {
      navigate('auditoria', { force: true });
    });

    // hash navigation
    window.addEventListener('hashchange', () => {
      if (handlePublicHash(false)) return;
      if (!Auth.getCurrentUser()) return;
      const hash = (location.hash || '').replace('#/', '').replace('#', '').trim();
      if (hash && hash !== currentRoute) {
        navigate(hash, { force: false });
      }
    });

    // global search
    const search = document.getElementById('global-search');
    search.addEventListener('input', UI.debounce(handleGlobalSearch, 220));
    search.addEventListener('focus', () => { if (search.value.trim()) handleGlobalSearch(); });
    document.addEventListener('click', (e) => {
      const wrap = document.querySelector('.global-search');
      if (wrap && !wrap.contains(e.target)) hideSearchResults();
    });

    // shortcut: Escape closes search/modal overlays naturally handled elsewhere
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideSearchResults();
        closeSidebarMobile();
        if (!document.getElementById('modal-root').classList.contains('hidden')) UI.closeModal();
      }
    });
  }

  function openSidebarMobile() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-overlay').classList.remove('hidden');
  }
  function closeSidebarMobile() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-overlay').classList.add('hidden');
  }

  // ---- Reloj ----
  function startClock() {
    const el = document.getElementById('live-clock');
    function tick() {
      const d = new Date();
      el.textContent = d.toLocaleString('es-ES', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    }
    tick();
    setInterval(tick, 15000);
  }

  // ---- Tema ----
  function applySavedTheme() {
    const saved = localStorage.getItem('aurora_theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  }
  function toggleTheme() {
    const html = document.documentElement;
    const next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    html.setAttribute('data-theme', next);
    localStorage.setItem('aurora_theme', next);
  }

  // ---- Búsqueda global ----
  async function handleGlobalSearch() {
    const input = document.getElementById('global-search');
    const q = input.value.trim().toLowerCase();
    const box = document.getElementById('global-search-results');
    if (!q) { hideSearchResults(); return; }

    const [rooms, guests, reservations] = await Promise.all([
      DB.getAll('rooms'), DB.getAll('guests'), DB.getAll('reservations')
    ]);

    const results = [];
    rooms.forEach(r => {
      const hay = [r.number, r.type, r.status, String(r.floor)].join(' ').toLowerCase();
      if (hay.includes(q)) results.push({ kind: 'Cuarto', title: `Cuarto ${r.number}`, sub: `Piso ${r.floor} · ${r.type} · ${UI.statusLabel(r.status)}`, action: () => { window.AuroraMap.setFloor(Number(r.floor)); window.AuroraMap.setSelectedRoom(r.id); navigate('mapa'); } });
    });
    guests.forEach(g => {
      const hay = [g.name, g.document, g.email, g.phone].join(' ').toLowerCase();
      if (hay.includes(q)) results.push({ kind: 'Huésped', title: g.name, sub: `${g.document || ''} ${g.email || ''}`.trim(), action: () => navigate('huespedes') });
    });
    reservations.forEach(r => {
      const hay = [r.code, r.guestName, r.roomNumber, r.status].join(' ').toLowerCase();
      if (hay.includes(q)) results.push({ kind: 'Reserva', title: `${r.code} · ${r.guestName}`, sub: `Cuarto ${r.roomNumber} · ${UI.fmtDate(r.checkIn)} → ${UI.fmtDate(r.checkOut)}`, action: () => navigate('reservas') });
    });

    const limited = results.slice(0, 8);
    if (!limited.length) {
      box.innerHTML = `<div class="search-result-item"><div><strong>Sin resultados</strong><span>No se encontraron coincidencias para "${UI.esc(q)}"</span></div></div>`;
      box.classList.remove('hidden');
      return;
    }

    box.innerHTML = limited.map((r, i) => `
      <div class="search-result-item" data-search-idx="${i}">
        <div>
          <strong>${UI.esc(r.title)}</strong>
          <span>${UI.esc(r.sub)}</span>
        </div>
        <span class="search-kind">${UI.esc(r.kind)}</span>
      </div>
    `).join('');
    box.classList.remove('hidden');
    box.querySelectorAll('[data-search-idx]').forEach((el, i) => {
      el.addEventListener('click', () => {
        limited[i].action();
        hideSearchResults();
        input.value = '';
      });
    });
  }

  function hideSearchResults() {
    const box = document.getElementById('global-search-results');
    box.classList.add('hidden');
    box.innerHTML = '';
  }

  // ---- Notificaciones / badges ----
  async function refreshNotifBadge() {
    const rooms = await DB.getAll('rooms');
    const reservations = await DB.getAll('reservations');
    const pending = reservations.filter(r => r.status === 'pending').length;
    const issues = rooms.filter(r => ['cleaning', 'maintenance'].includes(r.status)).length;
    const total = pending + issues;
    const badge = document.getElementById('notif-badge');
    if (total > 0) {
      badge.textContent = String(total);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
    const navBadge = document.getElementById('nav-badge-reservas');
    if (navBadge) {
      const activeRes = reservations.filter(r => ['pending','confirmed','checked_in'].includes(r.status)).length;
      navBadge.textContent = String(activeRes);
      navBadge.classList.toggle('hidden', activeRes === 0);
    }
  }

  // refrescar badge periódicamente
  setInterval(() => {
    if (Auth.getCurrentUser()) refreshNotifBadge().catch(() => {});
  }, 30000);

  // ---- Guardas de sesión ----
  function bindSessionGuards() {
    // Validar periódicamente que la sesión siga vigente
    if (bindSessionGuards._timer) clearInterval(bindSessionGuards._timer);
    bindSessionGuards._timer = setInterval(async () => {
      const user = Auth.getCurrentUser();
      if (!user) return;
      const session = await Auth.restoreSession();
      if (!session) {
        UI.toast({ title: 'Sesión expirada', message: 'Tu sesión ha caducado. Vuelve a iniciar sesión.', type: 'warn', timeout: 4500 });
        await Auth.logout();
        showLogin();
      }
    }, 60000);
  }

  // navigate ya refresca badges al final de la carga del módulo.

  window.AuroraApp = { showLanding, showLogin };

  // ---- Inicio ----
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();