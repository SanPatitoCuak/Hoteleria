/**
 * map.js - Mapa interactivo de cuartos (Airbnb).
 * Vista por piso con 5 cuartos + áreas comunes. Diseño responsive (sin posiciones absolutas frágiles).
 */
(function () {
  'use strict';

  const UI = window.AuroraUI;

  const FLOOR_META = {
    1: {
      label: 'Piso 1 · Acceso y áreas comunes',
      services: [
        { icon: '🛎️', name: 'Check-in', sub: 'Ingreso' },
        { icon: '🛋️', name: 'Sala común', sub: 'Lounge' },
        { icon: '🍳', name: 'Cocina', sub: 'Compartida' },
        { icon: '🧺', name: 'Lavandería', sub: 'Autoservicio' },
        { icon: '🪜', name: 'Escalera', sub: 'Acceso pisos' }
      ]
    },
    2: {
      label: 'Piso 2 · Cuartos privados',
      services: [
        { icon: '☕', name: 'Coffee corner', sub: 'Gratis' },
        { icon: '💻', name: 'Work area', sub: 'Cowork' },
        { icon: '🧹', name: 'Limpieza', sub: 'Almacén' },
        { icon: '🪴', name: 'Terraza interna', sub: 'Descanso' },
        { icon: '🪜', name: 'Escalera', sub: 'Acceso pisos' }
      ]
    },
    3: {
      label: 'Piso 3 · Cuartos premium',
      services: [
        { icon: '🌿', name: 'Terraza', sub: 'Vista ciudad' },
        { icon: '🥐', name: 'Desayuno', sub: 'Zona común' },
        { icon: '🧹', name: 'Limpieza', sub: 'Almacén' },
        { icon: '📸', name: 'Mirador', sub: 'Foto spot' },
        { icon: '🪜', name: 'Escalera', sub: 'Acceso pisos' }
      ]
    }
  };

  let currentFloor = 1;
  let selectedRoomId = null;
  let onSelectRoom = null;

  function getFloors() { return Object.keys(FLOOR_META).map(Number).sort((a, b) => a - b); }
  function setFloor(floor) { currentFloor = Number(floor); }
  function getFloor() { return currentFloor; }
  function setSelectedRoom(roomId) { selectedRoomId = roomId; }
  function getSelectedRoom() { return selectedRoomId; }
  function onRoomSelect(fn) { onSelectRoom = fn; }

  function roomIcon(type) {
    const t = (type || '').toLowerCase();
    if (t.includes('pent')) return '👑';
    if (t.includes('premium')) return '✨';
    if (t.includes('suite')) return '🛋️';
    if (t.includes('familiar')) return '👨‍👩‍👧';
    if (t.includes('loft')) return '🏙️';
    if (t.includes('estudio')) return '🛏️';
    return '🔑';
  }

  function render(container, rooms) {
    const meta = FLOOR_META[currentFloor] || { label: 'Piso ' + currentFloor, services: [] };
    if (!container) return;

    const sorted = (rooms || []).slice().sort((a, b) => String(a.number).localeCompare(String(b.number), 'es', { numeric: true }));
    if (!sorted.length) {
      container.innerHTML = '<div class="empty-selection" style="padding:40px;text-align:center;color:var(--text-muted);">No hay cuartos registrados en este piso.</div>';
      return;
    }

    const roomsHtml = sorted.map((room) => {
      const selected = selectedRoomId === room.id ? 'selected' : '';
      const stClass = UI.roomStatusClass(room.status);
      return `
        <button type="button"
          class="room-tile ${stClass} ${selected}"
          data-room-id="${UI.esc(room.id)}"
          data-room-number="${UI.esc(room.number)}"
          aria-label="Cuarto ${UI.esc(room.number)}, ${UI.esc(room.type)}, ${UI.esc(UI.statusLabel(room.status))}"
          title="Cuarto ${UI.esc(room.number)} · ${UI.esc(room.type)} · ${UI.esc(UI.statusLabel(room.status))}">
          <div class="room-tile-head">
            <span class="room-status-pill"><span class="room-status-dot"></span>${UI.esc(UI.statusLabel(room.status))}</span>
            <span class="room-icon">${roomIcon(room.type)}</span>
          </div>
          <div class="room-tile-main">
            <div class="room-num">${UI.esc(room.number)}</div>
            <div class="room-type">${UI.esc(room.type || 'Cuarto')}</div>
          </div>
          <div class="room-tile-meta">
            <span>${UI.esc(room.capacity)} pers.</span>
            <span class="room-price">${UI.fmtMoney(room.price, 'PEN')}</span>
          </div>
        </button>`;
    }).join('');

    const servicesHtml = (meta.services || []).map((s) => `
      <div class="map-service">
        <div class="svc-icon">${s.icon}</div>
        <div>
          <div class="svc-name">${UI.esc(s.name)}</div>
          <div class="svc-sub">${UI.esc(s.sub || '')}</div>
        </div>
      </div>
    `).join('');

    container.innerHTML = `
      <div class="map-plan">
        <div class="map-plan-top">
          <div>
            <div class="map-floor-label">${UI.esc(meta.label)}</div>
            <div class="map-floor-sub">5 cuartos por piso · Selecciona uno para ver detalles</div>
          </div>
          <div class="map-plan-badge">Vista tipo Airbnb</div>
        </div>

        <div class="map-section-label"><span class="map-section-dot"></span>Cuartos</div>
        <div class="map-rooms-grid">${roomsHtml}</div>

        <div class="map-corridor"><span>Pasillo / circulación</span></div>

        <div class="map-section-label"><span class="map-section-dot muted"></span>Áreas comunes</div>
        <div class="map-services-grid">${servicesHtml}</div>
      </div>
    `;

    container.querySelectorAll('.room-tile[data-room-id]').forEach(tile => {
      tile.addEventListener('click', () => {
        const id = tile.getAttribute('data-room-id');
        if (onSelectRoom) onSelectRoom(id);
      });
    });
  }

  function renderRoomDetail(room, reservation) {
    if (!room) {
      return `
        <div class="empty-selection">
          <div style="font-size:28px;margin-bottom:10px;">🏠</div>
          <strong style="display:block;color:var(--text);margin-bottom:6px;">Selecciona un cuarto</strong>
          <span>Haz clic en un cuarto del mapa para ver su estado, detalles y acciones rápidas.</span>
        </div>`;
    }

    const guestLine = reservation
      ? `<div class="detail-item"><span class="k">Huésped</span><span class="v">${UI.esc(reservation.guestName)}</span></div>
         <div class="detail-item"><span class="k">Entrada</span><span class="v">${UI.fmtDate(reservation.checkIn)}</span></div>
         <div class="detail-item"><span class="k">Salida</span><span class="v">${UI.fmtDate(reservation.checkOut)}</span></div>
         <div class="detail-item"><span class="k">Reserva</span><span class="v">${UI.esc(reservation.code)}</span></div>`
      : `<div class="detail-item" style="grid-column: span 2;"><span class="k">Huésped actual</span><span class="v muted">Sin asignación activa</span></div>`;

    const amenities = (room.amenities || []).slice(0, 8).map(a => `<span class="badge badge-soft">${UI.esc(a)}</span>`).join(' ');

    return `
      <div class="room-detail-head">
        <div>
          <h4>Cuarto ${UI.esc(room.number)}</h4>
          <p>Piso ${UI.esc(room.floor)} · ${UI.esc(room.type)}</p>
        </div>
        ${UI.statusBadge(room.status)}
      </div>
      <div class="detail-grid">
        <div class="detail-item"><span class="k">Capacidad</span><span class="v">${UI.esc(room.capacity)} personas</span></div>
        <div class="detail-item"><span class="k">Tarifa</span><span class="v">${UI.fmtMoney(room.price, 'PEN')} / noche</span></div>
        <div class="detail-item"><span class="k">Camas</span><span class="v">${UI.esc(room.beds || '—')}</span></div>
        <div class="detail-item"><span class="k">Última limpieza</span><span class="v">${UI.fmtDate(room.lastCleaned)}</span></div>
        ${guestLine}
      </div>
      <div style="margin-bottom:14px;">
        <div class="k" style="font-size:10px;font-weight:700;color:#7f95ab;text-transform:uppercase;letter-spacing:.6px;margin-bottom:8px;">Servicios</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">${amenities || '<span class="muted">—</span>'}</div>
      </div>
      ${room.notes ? `<div class="note" style="margin-top:0;margin-bottom:14px;"><strong style="color:var(--text);">Nota:</strong> ${UI.esc(room.notes)}</div>` : ''}
      <div class="detail-actions">
        <button type="button" class="btn btn-outline btn-sm" data-room-action="status" data-room-id="${UI.esc(room.id)}">Cambiar estado</button>
        <button type="button" class="btn btn-outline btn-sm" data-room-action="edit" data-room-id="${UI.esc(room.id)}">Editar</button>
      </div>
    `;
  }

  window.AuroraMap = {
    FLOOR_META,
    getFloors, setFloor, getFloor,
    setSelectedRoom, getSelectedRoom,
    onRoomSelect, render, renderRoomDetail
  };
})();
