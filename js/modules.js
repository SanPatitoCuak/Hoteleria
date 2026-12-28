/**
 * modules.js - Módulos funcionales de la aplicación.
 * Cada módulo exporta un render(container, ctx) que pinta la vista.
 */
(function () {
  'use strict';

  const DB = window.AuroraDB;
  const UI = window.AuroraUI;
  const Auth = window.AuroraAuth;
  const C = window.AuroraCrypto;

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function getCtx(ctx) { return ctx || window.AuroraApp.getContext(); }

  /* ==================== DASHBOARD ==================== */
  async function renderDashboard(container, ctx) {
    ctx = getCtx(ctx);
    const [rooms, reservations, guests, audit] = await Promise.all([
      DB.getAll('rooms'),
      DB.getAll('reservations'),
      DB.getAll('guests'),
      DB.getRecentAudit(8)
    ]);

    const total = rooms.length;
    const available = rooms.filter(r => r.status === 'available').length;
    const occupied = rooms.filter(r => r.status === 'occupied').length;
    const reserved = rooms.filter(r => r.status === 'reserved').length;
    const cleaning = rooms.filter(r => r.status === 'cleaning').length;
    const maintenance = rooms.filter(r => r.status === 'maintenance').length;
    const occupancy = total ? Math.round((occupied / total) * 100) : 0;
    const today = UI.todayISO();
    const arrivalsToday = reservations.filter(r => r.checkIn === today && ['confirmed', 'pending'].includes(r.status)).length;
    const departuresToday = reservations.filter(r => r.checkOut === today && r.status === 'checked_in').length;
    const revenueActive = reservations
      .filter(r => ['confirmed', 'checked_in', 'checked_out'].includes(r.status))
      .reduce((sum, r) => sum + Number(r.total || 0), 0);

    const recentRes = reservations
      .slice()
      .sort((a, b) => (b.createdAt || b.checkIn || '').localeCompare(a.createdAt || a.checkIn || ''))
      .slice(0, 6);

    const statusRows = [
      { label: 'Disponibles', value: available, total, cls: 'green' },
      { label: 'Ocupados', value: occupied, total, cls: 'red' },
      { label: 'Reservados', value: reserved, total, cls: 'gold' },
      { label: 'Limpieza', value: cleaning, total, cls: '' },
      { label: 'Mantenimiento', value: maintenance, total, cls: '' }
    ];

    container.innerHTML = `
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon gold">🏨</div>
          <div>
            <div class="stat-label">Ocupación actual</div>
            <div class="stat-value">${occupancy}%</div>
            <div class="stat-meta">${occupied} de ${total} cuartos ocupados</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon green">🧳</div>
          <div>
            <div class="stat-label">Llegadas hoy</div>
            <div class="stat-value">${arrivalsToday}</div>
            <div class="stat-meta">${departuresToday} salida(s) prevista(s)</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon blue">📅</div>
          <div>
            <div class="stat-label">Reservas activas</div>
            <div class="stat-value">${reservations.filter(r => ['confirmed','checked_in','pending'].includes(r.status)).length}</div>
            <div class="stat-meta">${reservations.filter(r => r.status === 'pending').length} pendiente(s) de confirmar</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon violet">💶</div>
          <div>
            <div class="stat-label">Ingresos (registro)</div>
            <div class="stat-value" style="font-size:26px;">${UI.fmtMoney(revenueActive, 'PEN')}</div>
            <div class="stat-meta">${guests.length} huéspedes registrados</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <div>
              <h3>Estado de cuartos</h3>
              <p>Distribución operativa en tiempo real (local)</p>
            </div>
            <button class="btn btn-outline btn-sm" id="dash-go-map">Ver mapa</button>
          </div>
          <div class="panel-body">
            ${statusRows.map(row => {
              const pct = total ? Math.round((row.value / total) * 100) : 0;
              return `
                <div class="progress-row">
                  <div class="progress-label"><span>${UI.esc(row.label)}</span><strong>${row.value} <span class="muted" style="font-weight:500;">(${pct}%)</span></strong></div>
                  <div class="progress-track"><div class="progress-fill ${row.cls}" style="width:${pct}%"></div></div>
                </div>`;
            }).join('')}
            <div style="margin-top:22px; padding-top:18px; border-top:1px solid var(--line); display:flex; gap:10px; flex-wrap:wrap;">
              <span class="badge badge-success"><span class="dot" style="background:#52d69a;width:7px;height:7px;border-radius:50%;"></span> ${available} disponibles</span>
              <span class="badge badge-danger"><span class="dot" style="background:#ff8a8a;width:7px;height:7px;border-radius:50%;"></span> ${occupied} ocupados</span>
              <span class="badge badge-warn"><span class="dot" style="background:#f2c36a;width:7px;height:7px;border-radius:50%;"></span> ${reserved} reservados</span>
              <span class="badge badge-info"><span class="dot" style="background:#7dc2ff;width:7px;height:7px;border-radius:50%;"></span> ${cleaning} limpieza</span>
              <span class="badge badge-violet"><span class="dot" style="background:#b8a9ff;width:7px;height:7px;border-radius:50%;"></span> ${maintenance} mantenimiento</span>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div>
              <h3>Actividad reciente</h3>
              <p>Últimos movimientos del sistema</p>
            </div>
          </div>
          <ul class="activity-list">
            ${audit.length ? audit.map(a => `
              <li class="activity-item">
                <div class="activity-icon">${auditIcon(a.action)}</div>
                <div class="activity-body">
                  <strong>${UI.esc(auditTitle(a.action))}</strong>
                  <p>${UI.esc(a.detail || '')}</p>
                </div>
                <span class="activity-time">${UI.esc(UI.relativeTime(a.ts))}</span>
              </li>`).join('') : '<li class="table-empty">Sin actividad registrada.</li>'}
          </ul>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>Reservas recientes</h3>
            <p>Últimas reservas registradas en el sistema</p>
          </div>
          <button class="btn btn-outline btn-sm" id="dash-go-res">Ver todas</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>Código</th><th>Huésped</th><th>Cuarto</th><th>Entrada</th><th>Salida</th><th>Estado</th><th class="text-right">Total</th>
            </tr></thead>
            <tbody>
              ${recentRes.length ? recentRes.map(r => `
                <tr>
                  <td class="mono">${UI.esc(r.code)}</td>
                  <td>${UI.esc(r.guestName)}</td>
                  <td><strong>${UI.esc(r.roomNumber)}</strong></td>
                  <td>${UI.fmtDate(r.checkIn)}</td>
                  <td>${UI.fmtDate(r.checkOut)}</td>
                  <td>${UI.statusBadge(r.status)}</td>
                  <td class="text-right">${UI.fmtMoney(r.total, r.currency)}</td>
                </tr>`).join('') : '<tr><td colspan="7" class="table-empty">No hay reservas.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelector('#dash-go-map')?.addEventListener('click', () => ctx.navigate('mapa'));
    container.querySelector('#dash-go-res')?.addEventListener('click', () => ctx.navigate('reservas'));
  }

  function auditIcon(action) {
    if (!action) return '•';
    if (action.startsWith('auth.login_failed') || action.includes('failed')) return '⚠️';
    if (action.startsWith('auth.login')) return '🔐';
    if (action.startsWith('auth.logout')) return '🚪';
    if (action.startsWith('auth.2fa')) return '🛡️';
    if (action.startsWith('auth.password')) return '🔑';
    if (action.startsWith('user.')) return '👤';
    if (action.startsWith('room.')) return '🛏️';
    if (action.startsWith('reservation.')) return '📅';
    if (action.startsWith('guest.')) return '🧳';
    if (action.startsWith('system.')) return '⚙️';
    return '📝';
  }

  function auditTitle(action) {
    const map = {
      'auth.login': 'Inicio de sesión',
      'auth.logout': 'Cierre de sesión',
      'auth.login_failed': 'Intento de acceso fallido',
      'auth.login_blocked': 'Acceso bloqueado',
      'auth.2fa_failed': '2FA fallido',
      'auth.2fa_enabled': '2FA activado',
      'auth.2fa_disabled': '2FA desactivado',
      'auth.password_changed': 'Contraseña cambiada',
      'auth.revoke_other_sessions': 'Sesiones revocadas',
      'user.create': 'Usuario creado',
      'user.toggle_active': 'Estado de usuario modificado',
      'user.password_reset': 'Contraseña restablecida',
      'room.update': 'Cuarto actualizada',
      'room.status': 'Estado de cuarto cambiado',
      'reservation.create': 'Reserva creada',
      'reservation.update': 'Reserva actualizada',
      'reservation.status': 'Estado de reserva cambiado',
      'guest.create': 'Huésped creado',
      'guest.update': 'Huésped actualizado',
      'system.seed': 'Sistema inicializado',
      'system.reset': 'Base de datos reiniciada'
    };
    return map[action] || action;
  }
  /* ==================== MAPA ==================== */
  async function renderMapa(container, ctx) {
    ctx = getCtx(ctx);
    const rooms = await DB.getAll('rooms');
    const floors = window.AuroraMap.getFloors();
    const currentFloor = window.AuroraMap.getFloor();
    const floorRooms = rooms.filter(r => Number(r.floor) === Number(currentFloor));

    const total = rooms.length;
    const available = rooms.filter(r => r.status === 'available').length;
    const occupied = rooms.filter(r => r.status === 'occupied').length;
    const reserved = rooms.filter(r => r.status === 'reserved').length;
    const issues = rooms.filter(r => ['cleaning', 'maintenance'].includes(r.status)).length;

    container.innerHTML = `
      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-head">
          <div>
            <h3>Mapa de cuartos</h3>
            <p>Vista por pisos. Haz clic en una cuarto para ver detalles y cambiar su estado.</p>
          </div>
          <div class="map-legend">
            <span class="legend-item"><span class="legend-swatch sw-available"></span>Disponible</span>
            <span class="legend-item"><span class="legend-swatch sw-occupied"></span>Ocupado</span>
            <span class="legend-item"><span class="legend-swatch sw-reserved"></span>Reservado</span>
            <span class="legend-item"><span class="legend-swatch sw-cleaning"></span>Limpieza</span>
            <span class="legend-item"><span class="legend-swatch sw-maintenance"></span>Mantenimiento</span>
          </div>
        </div>
      </div>

      <div class="map-layout">
        <div class="panel map-canvas-wrap">
          <div class="map-toolbar">
            <div class="floor-tabs" id="floor-tabs">
              ${floors.map(f => `
                <button type="button" class="floor-tab ${Number(f) === Number(currentFloor) ? 'active' : ''}" data-floor="${f}">
                  Piso ${f}
                </button>`).join('')}
            </div>
            <div class="muted" style="font-size:12px;">${floorRooms.length} cuartos en este piso</div>
          </div>
          <div class="hotel-map" id="hotel-map"></div>
        </div>

        <div class="map-side">
          <div class="panel">
            <div class="panel-head">
              <div><h3>Resumen</h3><p>Estado general</p></div>
            </div>
            <div class="panel-body">
              <div class="map-summary">
                <div class="mini-stat"><span class="k">Disponibles</span><span class="v" style="color:#5ed89f;">${available}</span></div>
                <div class="mini-stat"><span class="k">Ocupados</span><span class="v" style="color:#ff9494;">${occupied}</span></div>
                <div class="mini-stat"><span class="k">Reservados</span><span class="v" style="color:#f5c87a;">${reserved}</span></div>
                <div class="mini-stat"><span class="k">Incidencias</span><span class="v" style="color:#b8acff;">${issues}</span></div>
              </div>
              <div style="margin-top:14px; font-size:12px; color:var(--text-muted); display:flex; justify-content:space-between;">
                <span>Total cuartos</span><strong style="color:var(--text);">${total}</strong>
              </div>
            </div>
          </div>

          <div class="panel selected-room-card">
            <div class="panel-head">
              <div><h3>Detalle del cuarto</h3><p>Información y acciones rápidas</p></div>
            </div>
            <div class="panel-body" id="room-detail-panel">
              ${window.AuroraMap.renderRoomDetail(null, null)}
            </div>
          </div>
        </div>
      </div>
    `;

    const mapEl = container.querySelector('#hotel-map');
    window.AuroraMap.render(mapEl, floorRooms);

    // selección
    async function selectRoom(roomId) {
      window.AuroraMap.setSelectedRoom(roomId);
      const room = await DB.get('rooms', roomId);
      let reservation = null;
      if (room) {
        const allRes = await DB.getAllByIndex('reservations', 'roomId', room.id);
        reservation = allRes
          .filter(r => ['checked_in', 'confirmed', 'pending'].includes(r.status))
          .sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || ''))[0] || null;
      }
      // re-render mapa para reflejar selección
      const freshRooms = await DB.getAll('rooms');
      const current = Number(window.AuroraMap.getFloor());
      window.AuroraMap.render(mapEl, freshRooms.filter(r => Number(r.floor) === current));
      const panel = container.querySelector('#room-detail-panel');
      panel.innerHTML = window.AuroraMap.renderRoomDetail(room, reservation);
      bindRoomDetailActions(panel, ctx);
    }

    window.AuroraMap.onRoomSelect(selectRoom);

    // tabs piso
    container.querySelectorAll('.floor-tab').forEach(btn => {
      btn.addEventListener('click', async () => {
        const floor = Number(btn.getAttribute('data-floor'));
        window.AuroraMap.setFloor(floor);
        await renderMapa(container, ctx);
      });
    });

    // si ya había selección, mostrarla
    const selectedId = window.AuroraMap.getSelectedRoom();
    if (selectedId) {
      const selectedRoom = rooms.find(r => r.id === selectedId);
      if (selectedRoom && Number(selectedRoom.floor) === Number(window.AuroraMap.getFloor())) {
        await selectRoom(selectedId);
      } else if (selectedRoom) {
        window.AuroraMap.setSelectedRoom(null); // evita saltos raros entre pisos
      }
    }
  }

  function bindRoomDetailActions(panel, ctx) {
    panel.querySelectorAll('[data-room-action]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-room-id');
        const action = btn.getAttribute('data-room-action');
        const room = await DB.get('rooms', id);
        if (!room) return;
        if (action === 'status') await openRoomStatusModal(room, ctx);
        if (action === 'edit') await openRoomEditModal(room, ctx);
      });
    });
  }

  async function openRoomStatusModal(room, ctx) {
    const options = ['available', 'occupied', 'reserved', 'cleaning', 'maintenance'];
    UI.openModal({
      title: `Cuarto ${room.number}`,
      subtitle: 'Cambiar estado operativo',
      size: 'sm',
      contentHTML: `
        <div class="field">
          <label for="room-status-select">Nuevo estado</label>
          <select id="room-status-select">
            ${options.map(s => `<option value="${s}" ${s === room.status ? 'selected' : ''}>${UI.esc(UI.statusLabel(s))}</option>`).join('')}
          </select>
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="room-status-note">Nota (opcional)</label>
          <textarea id="room-status-note" rows="3" placeholder="Observación rápida...">${UI.esc(room.notes || '')}</textarea>
        </div>
      `,
      footerHTML: `
        <button type="button" class="btn btn-ghost" data-modal-close="1">Cancelar</button>
        <button type="button" class="btn btn-primary" id="room-status-save">Guardar</button>
      `
    });
    document.getElementById('room-status-save').addEventListener('click', async () => {
      const status = document.getElementById('room-status-select').value;
      const notes = document.getElementById('room-status-note').value.trim().slice(0, 500);
      const prev = room.status;
      room.status = status;
      room.notes = notes;
      room.updatedAt = new Date().toISOString();
      if (status === 'available' || status === 'cleaning') {
        // si pasa a disponible/limpieza no tocamos lastCleaned salvo que ya estaba en limpieza y pasa a disponible
      }
      if (prev === 'cleaning' && status === 'available') {
        room.lastCleaned = UI.todayISO();
      }
      await DB.put('rooms', room);
      const user = Auth.getCurrentUser();
      await DB.logAudit({
        userId: user?.id, username: user?.username,
        action: 'room.status',
        detail: `Cuarto ${room.number}: ${UI.statusLabel(prev)} → ${UI.statusLabel(status)}`
      });
      UI.closeModal();
      UI.toast({ title: 'Cuarto actualizada', message: `La cuarto ${room.number} ahora está "${UI.statusLabel(status)}".`, type: 'success' });
      ctx.refresh();
    });
  }

  async function openRoomEditModal(room, ctx) {
    UI.openModal({
      title: `Editar cuarto ${room.number}`,
      subtitle: 'Actualiza la información de el cuarto',
      contentHTML: `
        <div class="form-grid">
          <div class="field">
            <label for="edit-room-type">Tipo</label>
            <select id="edit-room-type">
              ${['Económica','Estudio','Loft','Familiar','Suite','Premium','Penthouse'].map(t =>
                `<option value="${UI.esc(t)}" ${room.type === t ? 'selected' : ''}>${UI.esc(t)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="edit-room-price">Tarifa por noche (S/)</label>
            <input id="edit-room-price" type="number" min="0" step="1" value="${UI.esc(room.price)}">
          </div>
          <div class="field">
            <label for="edit-room-capacity">Capacidad</label>
            <input id="edit-room-capacity" type="number" min="1" max="10" value="${UI.esc(room.capacity)}">
          </div>
          <div class="field">
            <label for="edit-room-beds">Camas</label>
            <input id="edit-room-beds" type="text" value="${UI.escapeAttr(room.beds || '')}">
          </div>
          <div class="field span-2">
            <label for="edit-room-notes">Notas</label>
            <textarea id="edit-room-notes" rows="3">${UI.esc(room.notes || '')}</textarea>
          </div>
        </div>
      `,
      footerHTML: `
        <button type="button" class="btn btn-ghost" data-modal-close="1">Cancelar</button>
        <button type="button" class="btn btn-primary" id="room-edit-save">Guardar cambios</button>
      `
    });
    document.getElementById('room-edit-save').addEventListener('click', async () => {
      room.type = document.getElementById('edit-room-type').value;
      room.price = Math.max(0, Number(document.getElementById('edit-room-price').value || 0));
      room.capacity = Math.max(1, parseInt(document.getElementById('edit-room-capacity').value || '1', 10));
      room.beds = document.getElementById('edit-room-beds').value.trim().slice(0, 60);
      room.notes = document.getElementById('edit-room-notes').value.trim().slice(0, 500);
      room.updatedAt = new Date().toISOString();
      await DB.put('rooms', room);
      const user = Auth.getCurrentUser();
      await DB.logAudit({ userId: user?.id, username: user?.username, action: 'room.update', detail: `Cuarto ${room.number} actualizada` });
      UI.closeModal();
      UI.toast({ title: 'Guardado', message: `Cuarto ${room.number} actualizada.`, type: 'success' });
      ctx.refresh();
    });
  }  /* ==================== RESERVAS ==================== */
  async function renderReservas(container, ctx) {
    ctx = getCtx(ctx);
    const [reservations, rooms, guests] = await Promise.all([DB.getAll('reservations'), DB.getAll('rooms'), DB.getAll('guests')]);
    reservations.sort((a, b) => (b.checkIn || '').localeCompare(a.checkIn || ''));

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Reservas</h3>
          <p>Gestiona reservas, llegadas y salidas de tu alojamiento.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="res-new">+ Nueva reserva</button>
        </div>
      </div>
      <div class="panel">
        <div class="panel-body" style="padding-bottom:0;">
          <div class="toolbar">
            <input id="res-search" class="search-input" type="search" placeholder="Buscar por código, huésped o cuarto...">
            <select id="res-filter" class="filter-select">
              <option value="">Todos los estados</option>
              <option value="pending">Pendiente</option>
              <option value="confirmed">Confirmada</option>
              <option value="checked_in">Check-in</option>
              <option value="checked_out">Check-out</option>
              <option value="cancelled">Cancelada</option>
            </select>
            <div class="toolbar-spacer"></div>
            <span class="muted" style="font-size:12px;">${reservations.length} registro(s)</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>Código</th><th>Huésped</th><th>Cuarto</th><th>Entrada</th><th>Salida</th><th>Canal</th><th>Estado</th><th class="text-right">Total</th><th></th>
            </tr></thead>
            <tbody id="res-tbody">
              ${renderReservaRows(reservations)}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const tbody = container.querySelector('#res-tbody');
    const search = container.querySelector('#res-search');
    const filter = container.querySelector('#res-filter');
    function applyFilters() {
      const q = search.value.trim().toLowerCase();
      const st = filter.value;
      const filtered = reservations.filter(r => {
        const matchQ = !q || [r.code, r.guestName, r.roomNumber, r.channel].some(v => String(v || '').toLowerCase().includes(q));
        const matchS = !st || r.status === st;
        return matchQ && matchS;
      });
      tbody.innerHTML = renderReservaRows(filtered);
      bindRowActions();
    }
    search.addEventListener('input', UI.debounce(applyFilters, 200));
    filter.addEventListener('change', applyFilters);

    function bindRowActions() {
      tbody.querySelectorAll('[data-res-action]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-res-id');
          const action = btn.getAttribute('data-res-action');
          const res = await DB.get('reservations', id);
          if (!res) return;
          if (action === 'status') await openReservationStatusModal(res, ctx);
          if (action === 'cancel') await cancelReservation(res, ctx);
        });
      });
    }
    bindRowActions();

    container.querySelector('#res-new').addEventListener('click', () => openNewReservationModal(rooms, guests, ctx));
  }

  function renderReservaRows(list) {
    if (!list.length) return '<tr><td colspan="9" class="table-empty">No se encontraron reservas.</td></tr>';
    return list.map(r => `
      <tr>
        <td class="mono">${UI.esc(r.code)}</td>
        <td>${UI.esc(r.guestName)}</td>
        <td><strong>${UI.esc(r.roomNumber)}</strong></td>
        <td>${UI.fmtDate(r.checkIn)}</td>
        <td>${UI.fmtDate(r.checkOut)}</td>
        <td>${UI.esc(r.channel || '—')}</td>
        <td>${UI.statusBadge(r.status)}</td>
        <td class="text-right">${UI.fmtMoney(r.total, r.currency)}</td>
        <td class="text-right">
          <div class="row-actions">
            <button class="action-btn" data-res-action="status" data-res-id="${UI.esc(r.id)}">Estado</button>
            ${r.status !== 'cancelled' && r.status !== 'checked_out' ? `<button class="action-btn danger" data-res-action="cancel" data-res-id="${UI.esc(r.id)}">Cancelar</button>` : ''}
          </div>
        </td>
      </tr>`).join('');
  }

  async function openNewReservationModal(rooms, guests, ctx) {
    const availableRooms = rooms.slice().sort((a,b) => a.number.localeCompare(b.number));
    UI.openModal({
      title: 'Nueva reserva',
      subtitle: 'Registra una reserva en la base de datos local.',
      contentHTML: `
        <div class="form-grid">
          <div class="field">
            <label for="res-guest">Huésped</label>
            <select id="res-guest">
              <option value="">Seleccionar huésped...</option>
              ${guests.map(g => `<option value="${UI.esc(g.id)}">${UI.esc(g.name)} (${UI.esc(g.document)})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="res-room">Cuarto</label>
            <select id="res-room">
              <option value="">Seleccionar cuarto...</option>
              ${availableRooms.map(r => `<option value="${UI.esc(r.id)}">${UI.esc(r.number)} · ${UI.esc(r.type)} (${UI.esc(UI.statusLabel(r.status))})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="res-checkin">Check-in</label>
            <input id="res-checkin" type="date" value="${UI.todayISO()}">
          </div>
          <div class="field">
            <label for="res-checkout">Check-out</label>
            <input id="res-checkout" type="date" value="${UI.todayISO()}">
          </div>
          <div class="field">
            <label for="res-guests">Nº huéspedes</label>
            <input id="res-guests" type="number" min="1" value="1">
          </div>
          <div class="field">
            <label for="res-channel">Canal</label>
            <select id="res-channel">
              <option>Directo</option><option>Web</option><option>Booking</option><option>Expedia</option><option>Agencia</option><option>Teléfono</option>
            </select>
          </div>
          <div class="field">
            <label for="res-total">Total (S/)</label>
            <input id="res-total" type="number" min="0" step="0.01" value="0">
          </div>
          <div class="field">
            <label for="res-status">Estado inicial</label>
            <select id="res-status">
              <option value="pending">Pendiente</option>
              <option value="confirmed" selected>Confirmada</option>
              <option value="checked_in">Check-in</option>
            </select>
          </div>
          <div class="field span-2">
            <label for="res-notes">Notas</label>
            <textarea id="res-notes" rows="2" placeholder="Observaciones..."></textarea>
          </div>
        </div>
        <div id="res-form-error" class="alert alert-error hidden" style="margin-top:14px;"></div>
      `,
      footerHTML: `
        <button type="button" class="btn btn-ghost" data-modal-close="1">Cancelar</button>
        <button type="button" class="btn btn-primary" id="res-save">Crear reserva</button>
      `
    });

    // auto total simple al elegir cuarto/fechas
    const roomSel = document.getElementById('res-room');
    const inEl = document.getElementById('res-checkin');
    const outEl = document.getElementById('res-checkout');
    const totalEl = document.getElementById('res-total');
    function recalc() {
      const room = rooms.find(r => r.id === roomSel.value);
      const a = new Date(inEl.value);
      const b = new Date(outEl.value);
      const nights = Math.round((b - a) / 86400000);
      if (room && nights > 0) totalEl.value = String((Number(room.price) * nights).toFixed(2));
    }
    roomSel.addEventListener('change', recalc);
    inEl.addEventListener('change', recalc);
    outEl.addEventListener('change', recalc);

    document.getElementById('res-save').addEventListener('click', async () => {
      const err = document.getElementById('res-form-error');
      err.classList.add('hidden');
      const guestId = document.getElementById('res-guest').value;
      const roomId = document.getElementById('res-room').value;
      const checkIn = document.getElementById('res-checkin').value;
      const checkOut = document.getElementById('res-checkout').value;
      const guestsCount = Math.max(1, parseInt(document.getElementById('res-guests').value || '1', 10));
      const channel = document.getElementById('res-channel').value;
      const total = Math.max(0, Number(document.getElementById('res-total').value || 0));
      const status = document.getElementById('res-status').value;
      const notes = document.getElementById('res-notes').value.trim().slice(0, 500);

      const guest = guests.find(g => g.id === guestId);
      const room = rooms.find(r => r.id === roomId);
      if (!guest) return showFormErr(err, 'Selecciona un huésped.');
      if (!room) return showFormErr(err, 'Selecciona una cuarto.');
      if (!checkIn || !checkOut) return showFormErr(err, 'Indica las fechas de entrada y salida.');
      if (checkOut <= checkIn) return showFormErr(err, 'La fecha de salida debe ser posterior a la entrada.');

      // Comprobar solapamiento básico
      const existing = await DB.getAllByIndex('reservations', 'roomId', roomId);
      const overlap = existing.some(r => ['pending','confirmed','checked_in'].includes(r.status) &&
        !(checkOut <= r.checkIn || checkIn >= r.checkOut));
      if (overlap) return showFormErr(err, 'La cuarto ya tiene una reserva que se solapa en esas fechas.');

      const allRes = await DB.getAll('reservations');
      const seq = 1001 + allRes.length + Math.floor(Math.random() * 20);
      const reservation = {
        id: C.randomId('res_'),
        code: 'R' + seq,
        guestId: guest.id,
        guestName: guest.name,
        roomId: room.id,
        roomNumber: room.number,
        checkIn, checkOut, status,
        guestsCount, total, currency: 'PEN', channel, notes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await DB.put('reservations', reservation);

      // Sincronizar estado de cuarto según reserva
      if (status === 'checked_in') room.status = 'occupied';
      else if (status === 'confirmed' || status === 'pending') {
        if (room.status === 'available') room.status = 'reserved';
      }
      room.updatedAt = new Date().toISOString();
      await DB.put('rooms', room);

      const user = Auth.getCurrentUser();
      await DB.logAudit({ userId: user?.id, username: user?.username, action: 'reservation.create', detail: `Reserva ${reservation.code} creada para ${guest.name} (cuarto ${room.number})` });
      UI.closeModal();
      UI.toast({ title: 'Reserva creada', message: `Reserva ${reservation.code} registrada correctamente.`, type: 'success' });
      ctx.refresh();
    });
  }

  function showFormErr(el, msg) { el.textContent = msg; el.classList.remove('hidden'); }

  async function openReservationStatusModal(res, ctx) {
    const options = ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'];
    UI.openModal({
      title: `Reserva ${res.code}`,
      subtitle: `${res.guestName} · Cuarto ${res.roomNumber}`,
      size: 'sm',
      contentHTML: `
        <div class="field">
          <label for="res-status-select">Estado</label>
          <select id="res-status-select">
            ${options.map(s => `<option value="${s}" ${s === res.status ? 'selected' : ''}>${UI.esc(UI.statusLabel(s))}</option>`).join('')}
          </select>
        </div>
        <p class="note" style="margin-top:0;">Al cambiar a <strong>Check-in</strong> la cuarto se marcará como ocupada. Al hacer <strong>Check-out</strong> o cancelar, pasará a limpieza (si estaba ocupado/reservado).</p>
      `,
      footerHTML: `
        <button class="btn btn-ghost" data-modal-close="1">Cerrar</button>
        <button class="btn btn-primary" id="res-status-save">Guardar</button>
      `
    });
    document.getElementById('res-status-save').addEventListener('click', async () => {
      const newStatus = document.getElementById('res-status-select').value;
      const prev = res.status;
      res.status = newStatus;
      res.updatedAt = new Date().toISOString();
      await DB.put('reservations', res);

      // Sincronizar cuarto
      const room = await DB.get('rooms', res.roomId);
      if (room) {
        if (newStatus === 'checked_in') room.status = 'occupied';
        else if (newStatus === 'checked_out') room.status = 'cleaning';
        else if (newStatus === 'cancelled' && ['occupied', 'reserved'].includes(room.status)) room.status = 'available';
        else if (newStatus === 'confirmed' && room.status === 'available') room.status = 'reserved';
        room.updatedAt = new Date().toISOString();
        await DB.put('rooms', room);
      }
      const user = Auth.getCurrentUser();
      await DB.logAudit({ userId: user?.id, username: user?.username, action: 'reservation.status', detail: `Reserva ${res.code}: ${UI.statusLabel(prev)} → ${UI.statusLabel(newStatus)}` });
      UI.closeModal();
      UI.toast({ title: 'Reserva actualizada', message: `${res.code} ahora está "${UI.statusLabel(newStatus)}".`, type: 'success' });
      ctx.refresh();
    });
  }

  async function cancelReservation(res, ctx) {
    const ok = await UI.confirmDialog({ title: 'Cancelar reserva', message: `¿Cancelar la reserva ${res.code} de ${res.guestName}?`, confirmText: 'Sí, cancelar', danger: true });
    if (!ok) return;
    const prev = res.status;
    res.status = 'cancelled';
    res.updatedAt = new Date().toISOString();
    await DB.put('reservations', res);
    const room = await DB.get('rooms', res.roomId);
    if (room && ['occupied', 'reserved'].includes(room.status)) {
      room.status = 'available';
      room.updatedAt = new Date().toISOString();
      await DB.put('rooms', room);
    }
    const user = Auth.getCurrentUser();
    await DB.logAudit({ userId: user?.id, username: user?.username, action: 'reservation.status', detail: `Reserva ${res.code} cancelada (antes ${UI.statusLabel(prev)})` });
    UI.toast({ title: 'Reserva cancelada', message: `La reserva ${res.code} fue cancelada.`, type: 'warn' });
    ctx.refresh();
  }
  /* ==================== HUÉSPEDES ==================== */
  async function renderHuespedes(container, ctx) {
    ctx = getCtx(ctx);
    const guests = await DB.getAll('guests');
    guests.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Huéspedes</h3>
          <p>Directorio de huéspedes registrados en el alojamiento.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="guest-new">+ Nuevo huésped</button>
        </div>
      </div>
      <div class="panel">
        <div class="panel-body" style="padding-bottom:0;">
          <div class="toolbar">
            <input id="guest-search" class="search-input" type="search" placeholder="Buscar por nombre, documento o email...">
            <div class="toolbar-spacer"></div>
            <span class="muted" style="font-size:12px;">${guests.length} huésped(es)</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Nombre</th><th>Documento</th><th>Email</th><th>Teléfono</th><th>País</th><th>VIP</th><th></th></tr></thead>
            <tbody id="guest-tbody">${renderGuestRows(guests)}</tbody>
          </table>
        </div>
      </div>
    `;

    const tbody = container.querySelector('#guest-tbody');
    container.querySelector('#guest-search').addEventListener('input', UI.debounce((e) => {
      const q = e.target.value.trim().toLowerCase();
      const filtered = guests.filter(g => [g.name, g.document, g.email, g.phone, g.country].some(v => String(v||'').toLowerCase().includes(q)));
      tbody.innerHTML = renderGuestRows(filtered);
      bindGuestActions();
    }, 200));

    function bindGuestActions() {
      tbody.querySelectorAll('[data-guest-edit]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const g = await DB.get('guests', btn.getAttribute('data-guest-edit'));
          if (g) openGuestModal(g, ctx);
        });
      });
    }
    bindGuestActions();
    container.querySelector('#guest-new').addEventListener('click', () => openGuestModal(null, ctx));
  }

  function renderGuestRows(list) {
    if (!list.length) return '<tr><td colspan="7" class="table-empty">No se encontraron huéspedes.</td></tr>';
    return list.map(g => `
      <tr>
        <td><strong>${UI.esc(g.name)}</strong></td>
        <td class="mono" style="font-size:12px;">${UI.esc(g.document || '—')}</td>
        <td>${UI.esc(g.email || '—')}</td>
        <td>${UI.esc(g.phone || '—')}</td>
        <td>${UI.esc(g.country || '—')}</td>
        <td>${g.vip ? '<span class="badge badge-warn">VIP</span>' : '<span class="muted">—</span>'}</td>
        <td class="text-right"><div class="row-actions"><button class="action-btn" data-guest-edit="${UI.esc(g.id)}">Editar</button></div></td>
      </tr>`).join('');
  }

  function openGuestModal(guest, ctx) {
    const isNew = !guest;
    UI.openModal({
      title: isNew ? 'Nuevo huésped' : 'Editar huésped',
      subtitle: isNew ? 'Registra un nuevo huésped.' : `Editando a ${guest.name}`,
      contentHTML: `
        <div class="form-grid">
          <div class="field span-2">
            <label for="g-name">Nombre completo</label>
            <input id="g-name" type="text" value="${UI.escapeAttr(guest?.name || '')}" required>
          </div>
          <div class="field">
            <label for="g-doc">Documento</label>
            <input id="g-doc" type="text" value="${UI.escapeAttr(guest?.document || '')}" placeholder="DNI / Pasaporte">
          </div>
          <div class="field">
            <label for="g-country">País</label>
            <input id="g-country" type="text" value="${UI.escapeAttr(guest?.country || '')}">
          </div>
          <div class="field">
            <label for="g-email">Email</label>
            <input id="g-email" type="email" value="${UI.escapeAttr(guest?.email || '')}">
          </div>
          <div class="field">
            <label for="g-phone">Teléfono</label>
            <input id="g-phone" type="tel" value="${UI.escapeAttr(guest?.phone || '')}">
          </div>
          <div class="field span-2">
            <label class="checkbox-row" style="margin:0;"><input id="g-vip" type="checkbox" ${guest?.vip ? 'checked' : ''}><span>Marcar como huésped VIP</span></label>
          </div>
          <div class="field span-2">
            <label for="g-notes">Notas</label>
            <textarea id="g-notes" rows="2">${UI.esc(guest?.notes || '')}</textarea>
          </div>
        </div>
        <div id="g-error" class="alert alert-error hidden" style="margin-top:14px;"></div>
      `,
      footerHTML: `
        <button class="btn btn-ghost" data-modal-close="1">Cancelar</button>
        <button class="btn btn-primary" id="g-save">Guardar</button>
      `
    });
    document.getElementById('g-save').addEventListener('click', async () => {
      const err = document.getElementById('g-error');
      err.classList.add('hidden');
      const name = document.getElementById('g-name').value.trim();
      if (!name) { err.textContent = 'El nombre es obligatorio.'; err.classList.remove('hidden'); return; }
      const payload = {
        id: guest?.id || C.randomId('gst_'),
        name,
        document: document.getElementById('g-doc').value.trim(),
        country: document.getElementById('g-country').value.trim(),
        email: document.getElementById('g-email').value.trim().toLowerCase(),
        phone: document.getElementById('g-phone').value.trim(),
        vip: document.getElementById('g-vip').checked,
        notes: document.getElementById('g-notes').value.trim().slice(0, 500),
        createdAt: guest?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await DB.put('guests', payload);
      const user = Auth.getCurrentUser();
      await DB.logAudit({ userId: user?.id, username: user?.username, action: isNew ? 'guest.create' : 'guest.update', detail: `${isNew ? 'Huésped creado' : 'Huésped actualizado'}: ${name}` });
      UI.closeModal();
      UI.toast({ title: 'Guardado', message: `Huésped ${name} guardado correctamente.`, type: 'success' });
      ctx.refresh();
    });
  }

  /* ==================== CUARTOS ==================== */
  async function renderCuartos(container, ctx) {
    ctx = getCtx(ctx);
    const rooms = await DB.getAll('rooms');
    rooms.sort((a, b) => String(a.number).localeCompare(String(b.number)));

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Cuartos</h3>
          <p>Inventario y estado operativo de todas las cuartos.</p>
        </div>
      </div>
      <div class="panel">
        <div class="panel-body" style="padding-bottom:0;">
          <div class="toolbar">
            <input id="room-search" class="search-input" type="search" placeholder="Buscar por número o tipo...">
            <select id="room-filter-status" class="filter-select">
              <option value="">Todos los estados</option>
              <option value="available">Disponible</option>
              <option value="occupied">Ocupada</option>
              <option value="reserved">Reservada</option>
              <option value="cleaning">Limpieza</option>
              <option value="maintenance">Mantenimiento</option>
            </select>
            <select id="room-filter-floor" class="filter-select">
              <option value="">Todos los pisos</option>
              <option value="1">Piso 1</option>
              <option value="2">Piso 2</option>
              <option value="3">Piso 3</option>
              <option value="4">
            </select>
            <div class="toolbar-spacer"></div>
            <span class="muted" style="font-size:12px;">${rooms.length} cuartos</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>
              <th>Cuarto</th><th>Piso</th><th>Tipo</th><th>Cap.</th><th>Camas</th><th>Tarifa</th><th>Estado</th><th>Última limpieza</th><th></th>
            </tr></thead>
            <tbody id="rooms-tbody">${renderRoomRows(rooms)}</tbody>
          </table>
        </div>
      </div>
    `;

    const tbody = container.querySelector('#rooms-tbody');
    const q = container.querySelector('#room-search');
    const fs = container.querySelector('#room-filter-status');
    const ff = container.querySelector('#room-filter-floor');
    function apply() {
      const term = q.value.trim().toLowerCase();
      const st = fs.value; const fl = ff.value;
      tbody.innerHTML = renderRoomRows(rooms.filter(r => {
        const mq = !term || String(r.number).toLowerCase().includes(term) || String(r.type).toLowerCase().includes(term);
        const ms = !st || r.status === st;
        const mf = !fl || String(r.floor) === fl;
        return mq && ms && mf;
      }));
      bind();
    }
    q.addEventListener('input', UI.debounce(apply, 200));
    fs.addEventListener('change', apply);
    ff.addEventListener('change', apply);

    function bind() {
      tbody.querySelectorAll('[data-room-edit]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const room = await DB.get('rooms', btn.getAttribute('data-room-edit'));
          if (room) openRoomEditModal(room, ctx);
        });
      });
      tbody.querySelectorAll('[data-room-status]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const room = await DB.get('rooms', btn.getAttribute('data-room-status'));
          if (room) openRoomStatusModal(room, ctx);
        });
      });
      tbody.querySelectorAll('[data-room-map]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const room = await DB.get('rooms', btn.getAttribute('data-room-map'));
          if (room) {
            window.AuroraMap.setFloor(Number(room.floor));
            window.AuroraMap.setSelectedRoom(room.id);
            ctx.navigate('mapa');
          }
        });
      });
    }
    bind();
  }

  function renderRoomRows(list) {
    if (!list.length) return '<tr><td colspan="9" class="table-empty">No se encontraron cuartos.</td></tr>';
    return list.map(r => `
      <tr>
        <td><strong>${UI.esc(r.number)}</strong></td>
        <td>${UI.esc(r.floor)}</td>
        <td>${UI.esc(r.type)}</td>
        <td>${UI.esc(r.capacity)}</td>
        <td>${UI.esc(r.beds || '—')}</td>
        <td>${UI.fmtMoney(r.price, 'PEN')}</td>
        <td>${UI.statusBadge(r.status)}</td>
        <td>${UI.fmtDate(r.lastCleaned)}</td>
        <td class="text-right">
          <div class="row-actions">
            <button class="action-btn" data-room-map="${UI.esc(r.id)}">Mapa</button>
            <button class="action-btn" data-room-status="${UI.esc(r.id)}">Estado</button>
            <button class="action-btn" data-room-edit="${UI.esc(r.id)}">Editar</button>
          </div>
        </td>
      </tr>`).join('');
  }
  /* ==================== LIMPIEZA ==================== */
  async function renderLimpieza(container, ctx) {
    ctx = getCtx(ctx);
    const rooms = await DB.getAll('rooms');
    const attention = rooms.filter(r => ['cleaning', 'maintenance'].includes(r.status));
    const clean = rooms.filter(r => r.status === 'available');
    const occupied = rooms.filter(r => r.status === 'occupied');
    const dirty = rooms.filter(r => r.status === 'cleaning');
    const maint = rooms.filter(r => r.status === 'maintenance');

    const list = rooms.slice().sort((a, b) => {
      const prio = { maintenance: 0, cleaning: 1, occupied: 2, reserved: 3, available: 4 };
      return (prio[a.status] ?? 9) - (prio[b.status] ?? 9) || String(a.number).localeCompare(String(b.number));
    });

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Limpieza</h3>
          <p>Control de limpieza y mantenimiento de cuartos.</p>
        </div>
      </div>

      <div class="stats-grid" style="grid-template-columns: repeat(4, minmax(0,1fr));">
        <div class="stat-card"><div class="stat-icon blue">🧹</div><div><div class="stat-label">Pendientes de limpieza</div><div class="stat-value">${dirty.length}</div><div class="stat-meta">Cuartos en limpieza</div></div></div>
        <div class="stat-card"><div class="stat-icon violet">🛠️</div><div><div class="stat-label">Mantenimiento</div><div class="stat-value">${maint.length}</div><div class="stat-meta">Requieren atención técnica</div></div></div>
        <div class="stat-card"><div class="stat-icon green">✅</div><div><div class="stat-label">Listos para recibir huéspedes</div><div class="stat-value">${clean.length}</div><div class="stat-meta">Disponibles y limpios</div></div></div>
        <div class="stat-card"><div class="stat-icon red">🛏️</div><div><div class="stat-label">Ocupados</div><div class="stat-value">${occupied.length}</div><div class="stat-meta">En uso por huéspedes</div></div></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div><h3>Cola de trabajo</h3><p>Prioriza limpieza y mantenimiento. Marca como disponible al terminar.</p></div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Cuarto</th><th>Piso</th><th>Tipo</th><th>Estado</th><th>Última limpieza</th><th>Nota</th><th></th></tr></thead>
            <tbody id="hk-tbody">
              ${renderHkRows(list)}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-hk-action]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const room = await DB.get('rooms', btn.getAttribute('data-hk-id'));
        if (!room) return;
        const action = btn.getAttribute('data-hk-action');
        if (action === 'clean') {
          room.status = 'cleaning';
          room.updatedAt = new Date().toISOString();
          await DB.put('rooms', room);
          await logRoomAction(room, `Cuarto ${room.number} marcada para limpieza`);
          UI.toast({ title: 'Actualizado', message: `Cuarto ${room.number} marcado en limpieza.`, type: 'success' });
          ctx.refresh();
        } else if (action === 'available') {
          room.status = 'available';
          room.lastCleaned = UI.todayISO();
          room.updatedAt = new Date().toISOString();
          await DB.put('rooms', room);
          await logRoomAction(room, `Cuarto ${room.number} lista (disponible)`);
          UI.toast({ title: 'Cuarto lista', message: `Cuarto ${room.number} marcado como disponible.`, type: 'success' });
          ctx.refresh();
        } else if (action === 'maintenance') {
          room.status = 'maintenance';
          room.updatedAt = new Date().toISOString();
          await DB.put('rooms', room);
          await logRoomAction(room, `Cuarto ${room.number} enviada a mantenimiento`);
          UI.toast({ title: 'Actualizado', message: `Cuarto ${room.number} marcado en mantenimiento.`, type: 'warn' });
          ctx.refresh();
        }
      });
    });
  }

  function renderHkRows(list) {
    return list.map(r => `
      <tr>
        <td><strong>${UI.esc(r.number)}</strong></td>
        <td>${UI.esc(r.floor)}</td>
        <td>${UI.esc(r.type)}</td>
        <td>${UI.statusBadge(r.status)}</td>
        <td>${UI.fmtDate(r.lastCleaned)}</td>
        <td style="max-width:260px; color:var(--text-muted);">${UI.esc(r.notes || '—')}</td>
        <td class="text-right">
          <div class="row-actions">
            ${r.status !== 'cleaning' ? `<button class="action-btn" data-hk-action="clean" data-hk-id="${UI.esc(r.id)}">A limpieza</button>` : ''}
            ${r.status !== 'available' ? `<button class="action-btn" data-hk-action="available" data-hk-id="${UI.esc(r.id)}">Marcar lista</button>` : ''}
            ${r.status !== 'maintenance' ? `<button class="action-btn danger" data-hk-action="maintenance" data-hk-id="${UI.esc(r.id)}">Mantenimiento</button>` : ''}
          </div>
        </td>
      </tr>`).join('');
  }

  async function logRoomAction(room, detail) {
    const user = Auth.getCurrentUser();
    await DB.logAudit({ userId: user?.id, username: user?.username, action: 'room.status', detail });
  }

  /* ==================== USUARIOS (ADMIN) ==================== */
  async function renderUsuarios(container, ctx) {
    ctx = getCtx(ctx);
    const current = Auth.getCurrentUser();
    if (!current || current.role !== 'admin') {
      container.innerHTML = `<div class="panel"><div class="panel-body"><p class="muted">No tienes permisos para acceder a este módulo.</p></div></div>`;
      return;
    }
    const users = await Auth.listUsers();

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Usuarios y roles</h3>
          <p>Administra las cuentas con acceso al sistema.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="user-new">+ Nuevo usuario</button>
        </div>
      </div>
      <div class="panel">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Email</th><th>2FA</th><th>Estado</th><th>Último acceso</th><th></th></tr></thead>
            <tbody>
              ${users.map(u => `
                <tr>
                  <td><strong>${UI.esc(u.name)}</strong></td>
                  <td class="mono">${UI.esc(u.username)}</td>
                  <td>${UI.esc(Auth.roleLabel(u.role))}</td>
                  <td>${UI.esc(u.email || '—')}</td>
                  <td>${u.totpEnabled ? '<span class="badge badge-success">Activo</span>' : '<span class="badge badge-muted">No</span>'}</td>
                  <td>${u.active ? '<span class="badge badge-success">Activo</span>' : '<span class="badge badge-danger">Inactivo</span>'}</td>
                  <td>${u.lastLoginAt ? UI.fmtDateTime(u.lastLoginAt) : '<span class="muted">Nunca</span>'}</td>
                  <td class="text-right">
                    <div class="row-actions">
                      <button class="action-btn" data-user-reset="${UI.esc(u.id)}">Reset clave</button>
                      ${u.id !== current.id ? `<button class="action-btn ${u.active ? 'danger' : ''}" data-user-toggle="${UI.esc(u.id)}">${u.active ? 'Desactivar' : 'Activar'}</button>` : '<span class="muted" style="font-size:12px;">Tu cuenta</span>'}
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
      <p class="note" style="margin-top:14px;">Nota de seguridad: este es un prototipo local. En producción, la gestión de usuarios y autenticación debe hacerse en servidor con políticas de acceso y almacenamiento seguro.</p>
    `;

    container.querySelector('#user-new').addEventListener('click', () => openNewUserModal(ctx));
    container.querySelectorAll('[data-user-toggle]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-user-toggle');
        const u = users.find(x => x.id === id);
        const ok = await UI.confirmDialog({
          title: u?.active ? 'Desactivar usuario' : 'Activar usuario',
          message: u?.active ? `¿Desactivar la cuenta de ${u.name}? Se cerrarán sus sesiones.` : `¿Activar la cuenta de ${u?.name}?`,
          confirmText: u?.active ? 'Desactivar' : 'Activar',
          danger: !!u?.active
        });
        if (!ok) return;
        const res = await Auth.toggleUserActive(id);
        if (!res.ok) return UI.toast({ title: 'Error', message: res.error, type: 'error' });
        UI.toast({ title: 'Usuario actualizado', message: 'El estado de la cuenta fue actualizado.', type: 'success' });
        ctx.refresh();
      });
    });
    container.querySelectorAll('[data-user-reset]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-user-reset');
        const u = users.find(x => x.id === id);
        openResetPasswordModal(u, ctx);
      });
    });
  }

  function openNewUserModal(ctx) {
    UI.openModal({
      title: 'Nuevo usuario',
      subtitle: 'Crea una cuenta de acceso al sistema.',
      contentHTML: `
        <div class="form-grid">
          <div class="field span-2"><label for="u-name">Nombre completo</label><input id="u-name" type="text"></div>
          <div class="field"><label for="u-username">Usuario</label><input id="u-username" type="text" placeholder="ej. jperez"></div>
          <div class="field"><label for="u-role">Rol</label>
            <select id="u-role">
              <option value="reception">Recepción</option>
              <option value="limpieza">Limpieza</option>
              <option value="manager">Gerencia</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
          <div class="field span-2"><label for="u-email">Email</label><input id="u-email" type="email"></div>
          <div class="field span-2"><label for="u-pass">Contraseña temporal</label><input id="u-pass" type="password" placeholder="Mín. 8 caracteres, mayús/minús/número"></div>
        </div>
        <div id="u-error" class="alert alert-error hidden" style="margin-top:14px;"></div>
      `,
      footerHTML: `<button class="btn btn-ghost" data-modal-close="1">Cancelar</button><button class="btn btn-primary" id="u-save">Crear usuario</button>`
    });
    document.getElementById('u-save').addEventListener('click', async () => {
      const err = document.getElementById('u-error');
      err.classList.add('hidden');
      const payload = {
        name: document.getElementById('u-name').value,
        username: document.getElementById('u-username').value,
        role: document.getElementById('u-role').value,
        email: document.getElementById('u-email').value,
        password: document.getElementById('u-pass').value
      };
      const res = await Auth.createUser(payload);
      if (!res.ok) { err.textContent = res.error; err.classList.remove('hidden'); return; }
      UI.closeModal();
      UI.toast({ title: 'Usuario creado', message: `La cuenta ${res.user.username} fue creada.`, type: 'success' });
      ctx.refresh();
    });
  }

  function openResetPasswordModal(user, ctx) {
    if (!user) return;
    UI.openModal({
      title: 'Restablecer contraseña',
      subtitle: `Usuario: ${user.username}`,
      size: 'sm',
      contentHTML: `
        <div class="field">
          <label for="reset-pass">Nueva contraseña</label>
          <input id="reset-pass" type="password" placeholder="Mín. 8 caracteres, mayús/minús/número">
        </div>
        <div id="reset-error" class="alert alert-error hidden"></div>
      `,
      footerHTML: `<button class="btn btn-ghost" data-modal-close="1">Cancelar</button><button class="btn btn-primary" id="reset-save">Restablecer</button>`
    });
    document.getElementById('reset-save').addEventListener('click', async () => {
      const err = document.getElementById('reset-error');
      err.classList.add('hidden');
      const pw = document.getElementById('reset-pass').value;
      const res = await Auth.resetUserPassword(user.id, pw);
      if (!res.ok) { err.textContent = res.error; err.classList.remove('hidden'); return; }
      UI.closeModal();
      UI.toast({ title: 'Contraseña restablecida', message: `Se actualizó la contraseña de ${user.username}.`, type: 'success' });
    });
  }
  /* ==================== AUDITORÍA ==================== */
  async function renderAuditoria(container, ctx) {
    ctx = getCtx(ctx);
    const logs = await DB.getRecentAudit(200);
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Auditoría</h3>
          <p>Registro de actividad del sistema (guardado localmente).</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-outline" id="audit-refresh">Actualizar</button>
        </div>
      </div>
      <div class="panel">
        <div class="panel-body" style="padding-bottom:0;">
          <div class="toolbar">
            <input id="audit-search" class="search-input" type="search" placeholder="Filtrar por acción, usuario o detalle...">
            <div class="toolbar-spacer"></div>
            <span class="muted" style="font-size:12px;">${logs.length} evento(s)</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead>
            <tbody id="audit-tbody">
              ${renderAuditRows(logs)}
            </tbody>
          </table>
        </div>
      </div>
    `;
    const tbody = container.querySelector('#audit-tbody');
    container.querySelector('#audit-search').addEventListener('input', UI.debounce((e) => {
      const q = e.target.value.trim().toLowerCase();
      tbody.innerHTML = renderAuditRows(logs.filter(l => [l.username, l.action, l.detail].some(v => String(v||'').toLowerCase().includes(q))));
    }, 200));
    container.querySelector('#audit-refresh').addEventListener('click', () => ctx.refresh());
  }

  function renderAuditRows(list) {
    if (!list.length) return '<tr><td colspan="4" class="table-empty">Sin eventos.</td></tr>';
    return list.map(l => `
      <tr>
        <td style="white-space:nowrap;">${UI.fmtDateTime(l.ts)}</td>
        <td>${UI.esc(l.username || '—')}</td>
        <td><span class="mono" style="font-size:12px;">${UI.esc(l.action)}</span></td>
        <td style="color:var(--text-muted);">${UI.esc(l.detail || '')}</td>
      </tr>`).join('');
  }

  /* ==================== SEGURIDAD ==================== */
  async function renderSeguridad(container, ctx) {
    ctx = getCtx(ctx);
    const user = Auth.getCurrentUser();
    const sessions = await Auth.listOwnSessions();
    const fullUser = await DB.get('users', user.id);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h3>Seguridad de la cuenta</h3>
          <p>Gestiona tu contraseña, verificación en dos pasos y sesiones activas.</p>
        </div>
      </div>

      <div class="security-grid">
        <div class="panel">
          <div class="panel-head">
            <div><h3>Perfil</h3><p>Información de tu cuenta</p></div>
          </div>
          <div class="panel-body">
            <div class="kv">
              <div class="k">Nombre</div><div class="v">${UI.esc(fullUser.name)}</div>
              <div class="k">Usuario</div><div class="v mono">${UI.esc(fullUser.username)}</div>
              <div class="k">Email</div><div class="v">${UI.esc(fullUser.email || '—')}</div>
              <div class="k">Rol</div><div class="v">${UI.esc(Auth.roleLabel(fullUser.role))}</div>
              <div class="k">Último acceso</div><div class="v">${fullUser.lastLoginAt ? UI.fmtDateTime(fullUser.lastLoginAt) : '—'}</div>
              <div class="k">2FA</div><div class="v">${fullUser.totpEnabled ? '<span class="badge badge-success">Activado</span>' : '<span class="badge badge-muted">Desactivado</span>'}</div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h3>Cambiar contraseña</h3><p>Usa una contraseña robusta y única.</p></div>
          </div>
          <div class="panel-body">
            <form id="pw-form" novalidate>
              <div class="field">
                <label for="pw-current">Contraseña actual</label>
                <input id="pw-current" type="password" autocomplete="current-password">
              </div>
              <div class="field">
                <label for="pw-new">Nueva contraseña</label>
                <input id="pw-new" type="password" autocomplete="new-password" placeholder="Mín. 8 caracteres, mayús/minús/número">
              </div>
              <div class="field">
                <label for="pw-confirm">Confirmar nueva contraseña</label>
                <input id="pw-confirm" type="password" autocomplete="new-password">
              </div>
              <div id="pw-msg" class="alert hidden"></div>
              <button type="submit" class="btn btn-primary">Actualizar contraseña</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h3>Verificación en dos pasos (TOTP)</h3><p>Añade una capa extra de seguridad con una app de autenticación.</p></div>
          </div>
          <div class="panel-body" id="totp-panel">
            ${renderTotpPanel(fullUser)}
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h3>Sesiones activas</h3><p>Dispositivos con acceso a tu cuenta.</p></div>
            <button class="btn btn-outline btn-sm" id="revoke-others">Cerrar otras sesiones</button>
          </div>
          <div class="panel-body">
            <ul class="session-list">
              ${sessions.length ? sessions.map(s => `
                <li class="session-item">
                  <div>
                    <strong>${s.current ? 'Esta sesión' : 'Sesión'} ${s.remember ? '(recordada)' : ''}</strong>
                    <p>Inicio: ${UI.fmtDateTime(s.createdAt)}<br>Última actividad: ${UI.fmtDateTime(s.lastSeenAt)}<br>Expira: ${UI.fmtDateTime(s.expiresAt)}</p>
                    <p style="margin-top:6px;color:var(--text-dim);word-break:break-word;">${UI.esc((s.userAgent || '').slice(0, 120))}</p>
                  </div>
                  <div>${s.current ? '<span class="badge badge-success">Actual</span>' : ''}</div>
                </li>`).join('') : '<li class="muted">No hay sesiones activas.</li>'}
            </ul>
          </div>
        </div>
      </div>

      <div class="panel" style="margin-top:20px;">
        <div class="panel-head">
          <div><h3>Zona de demostración</h3><p>Herramientas útiles para probar el prototipo local.</p></div>
        </div>
        <div class="panel-body" style="display:flex; gap:12px; flex-wrap:wrap; align-items:center;">
          <button class="btn btn-outline" id="export-db">Exportar copia (JSON)</button>
          <button class="btn btn-danger" id="reset-db">Reiniciar base de datos local</button>
          <span class="muted" style="font-size:12px;">La exportación se genera localmente en tu navegador. El reinicio borra los datos de este navegador.</span>
        </div>
      </div>
    `;

    // cambio de contraseña
    container.querySelector('#pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = container.querySelector('#pw-msg');
      msg.className = 'alert hidden';
      const currentPw = container.querySelector('#pw-current').value;
      const nw = container.querySelector('#pw-new').value;
      const cf = container.querySelector('#pw-confirm').value;
      if (!currentPw || !nw || !cf) { showMsg(msg, 'Completa todos los campos.', 'error'); return; }
      if (nw !== cf) { showMsg(msg, 'La confirmación no coincide.', 'error'); return; }
      const res = await Auth.changePassword(currentPw, nw);
      if (!res.ok) { showMsg(msg, res.error, 'error'); return; }
      container.querySelector('#pw-form').reset();
      showMsg(msg, 'Contraseña actualizada correctamente.', 'success');
      UI.toast({ title: 'Contraseña actualizada', message: 'Tu contraseña se cambió correctamente.', type: 'success' });
    });

    // 2FA
    bindTotpPanel(container, ctx, fullUser);

    // sesiones
    container.querySelector('#revoke-others').addEventListener('click', async () => {
      const n = await Auth.revokeOtherSessions();
      UI.toast({ title: 'Sesiones cerradas', message: n ? `Se cerraron ${n} sesión(es).` : 'No había otras sesiones activas.', type: 'success' });
      ctx.refresh();
    });

    // export/reset
    container.querySelector('#export-db').addEventListener('click', exportDatabase);
    container.querySelector('#reset-db').addEventListener('click', async () => {
      const ok = await UI.confirmDialog({
        title: 'Reiniciar base de datos',
        message: 'Esto borrará usuarios, cuartos, reservas, huéspedes y registros de este navegador y volverá a cargar los datos de demostración. Tendrás que iniciar sesión de nuevo.',
        confirmText: 'Reiniciar',
        danger: true
      });
      if (!ok) return;
      await DB.resetDatabase();
      await Auth.logout();
      UI.toast({ title: 'Base reiniciada', message: 'La base local se ha reiniciado.', type: 'warn' });
      window.location.reload();
    });
  }

  function showMsg(el, text, type) {
    el.className = `alert ${type === 'success' ? 'alert-success' : 'alert-error'}`;
    el.textContent = text;
  }

  function renderTotpPanel(user) {
    if (user.totpEnabled) {
      return `
        <p style="margin-top:0;color:var(--text-muted);font-size:14px;line-height:1.7;">La verificación en dos pasos está <strong style="color:#7ce8ba;">activada</strong>. Se te pedirá un código al iniciar sesión.</p>
        <div class="field">
          <label for="disable-2fa-pass">Confirma tu contraseña para desactivarla</label>
          <input id="disable-2fa-pass" type="password" placeholder="Contraseña actual">
        </div>
        <div id="totp-msg" class="alert hidden"></div>
        <button class="btn btn-danger" id="disable-2fa-btn">Desactivar 2FA</button>
      `;
    }
    return `
      <p style="margin-top:0;color:var(--text-muted);font-size:14px;line-height:1.7;">Protege tu cuenta con un código temporal (TOTP). Compatible con Google Authenticator, Microsoft Authenticator, Authy, etc.</p>
      <div id="totp-setup-area">
        <button class="btn btn-primary" id="start-2fa-btn">Activar 2FA</button>
      </div>
      <div id="totp-msg" class="alert hidden"></div>
    `;
  }

  function bindTotpPanel(container, ctx, user) {
    const startBtn = container.querySelector('#start-2fa-btn');
    const disableBtn = container.querySelector('#disable-2fa-btn');
    const msg = container.querySelector('#totp-msg');

    if (startBtn) {
      startBtn.addEventListener('click', async () => {
        const res = await Auth.beginTotpSetup();
        if (!res.ok) { showMsg(msg, res.error, 'error'); return; }
        const area = container.querySelector('#totp-setup-area');
        area.innerHTML = `
          <div class="alert alert-info" style="margin-bottom:16px;">
            Añade esta cuenta manualmente en tu app de autenticación con la clave secreta de abajo (tipo: TOTP, 6 dígitos, 30s).
          </div>
          <div class="field">
            <label>Cuenta</label>
            <div class="mono-box">${UI.esc(res.username)} @ Aurora Stays</div>
          </div>
          <div class="field">
            <label>Clave secreta (Base32)</label>
            <div class="mono-box" id="totp-secret">${UI.esc(res.secret)}</div>
          </div>
          <div class="field">
            <label>URI otpauth (para apps compatibles)</label>
            <div class="mono-box" style="font-size:11px; line-height:1.7;">${UI.esc(res.uri)}</div>
          </div>
          <div class="field">
            <label for="totp-confirm-code">Introduce el código de 6 dígitos para confirmar</label>
            <input id="totp-confirm-code" type="text" inputmode="numeric" maxlength="6" placeholder="000000" style="max-width:220px;font-family:var(--mono);letter-spacing:6px;font-size:20px;text-align:center;">
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn btn-primary" id="confirm-2fa-btn">Confirmar y activar</button>
            <button class="btn btn-ghost" id="cancel-2fa-btn">Cancelar</button>
          </div>
        `;
        area.querySelector('#cancel-2fa-btn').addEventListener('click', () => { Auth.cancel2FA(); ctx.refresh(); });
        area.querySelector('#confirm-2fa-btn').addEventListener('click', async () => {
          const code = area.querySelector('#totp-confirm-code').value;
          const r = await Auth.confirmTotpSetup(code);
          if (!r.ok) { showMsg(msg, r.error, 'error'); return; }
          UI.toast({ title: '2FA activado', message: 'La verificación en dos pasos está activa.', type: 'success' });
          ctx.refresh();
        });
      });
    }

    if (disableBtn) {
      disableBtn.addEventListener('click', async () => {
        const pass = container.querySelector('#disable-2fa-pass').value;
        const res = await Auth.disableTotp(pass);
        if (!res.ok) { showMsg(msg, res.error, 'error'); return; }
        UI.toast({ title: '2FA desactivado', message: 'La verificación en dos pasos se ha desactivado.', type: 'warn' });
        ctx.refresh();
      });
    }
  }

  async function exportDatabase() {
    const stores = ['users', 'rooms', 'guests', 'reservations', 'sessions', 'audit', 'settings'];
    const data = { exportedAt: new Date().toISOString(), app: 'AuroraAlojamientoPMS', version: 1, stores: {} };
    for (const s of stores) {
      const rows = await DB.getAll(s);
      // No exportar hashes/salts/totp secrets en claro? Para prototipo local, avisamos y ofuscamos parcialmente.
      if (s === 'users') {
        data.stores[s] = rows.map(u => ({
          ...u,
          passwordHash: '[PROTEGIDO]',
          passwordSalt: '[PROTEGIDO]',
          totpSecret: u.totpSecret ? '[PROTEGIDO]' : null
        }));
      } else if (s === 'sessions') {
        data.stores[s] = rows.map(sess => ({ ...sess, token: '[PROTEGIDO]' }));
      } else {
        data.stores[s] = rows;
      }
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aurora-alojamiento-backup-${UI.todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    UI.toast({ title: 'Exportación lista', message: 'Se descargó una copia JSON (campos sensibles ocultos).', type: 'success' });
  }

  window.AuroraModules = {
    renderDashboard,
    renderMapa,
    renderReservas,
    renderHuespedes,
    renderCuartos,
    renderHabitaciones: renderCuartos,
    renderLimpieza,
    renderHousekeeping: renderLimpieza,
    renderUsuarios,
    renderAuditoria,
    renderSeguridad
  };
})();
