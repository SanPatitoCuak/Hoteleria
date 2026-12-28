/**
 * client.js - Portal cliente tipo chat (WhatsApp) para reservar cuartos por día.
 * Usa la misma base local del navegador del prototipo (localStorage en file://, IndexedDB en http://).
 */
(function () {
  'use strict';

  const DB = window.AuroraDB;
  const UI = window.AuroraUI;
  const C = window.AuroraCrypto;

  const state = {
    step: 'idle',
    mode: 'booking',
    _availableRooms: [],
    booking: {
      checkIn: '',
      checkOut: '',
      guests: 2,
      roomId: '',
      roomNumber: '',
      roomType: '',
      price: 0,
      total: 0,
      nights: 0,
      name: '',
      phone: '',
      document: '',
      email: '',
      notes: ''
    }
  };

  function $(id) { return document.getElementById(id); }
  function chat() { return $('wa-chat'); }
  function quick() { return $('wa-quick'); }
  function input() { return $('wa-input'); }

  function resetBooking() {
    state.booking = { checkIn:'', checkOut:'', guests:2, roomId:'', roomNumber:'', roomType:'', price:0, total:0, nights:0, name:'', phone:'', document:'', email:'', notes:'' };
    state._availableRooms = [];
  }

  function scrollBottom() {
    const el = chat();
    if (el) el.scrollTop = el.scrollHeight;
  }

  function timeNow() {
    const d = new Date();
    return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  }

  function escapeHtml(s) { return UI.esc(s); }

  function addMessage(text, who, opts) {
    const el = chat();
    const wrap = document.createElement('div');
    wrap.className = 'wa-msg ' + (who === 'me' ? 'me' : 'bot');
    const safe = escapeHtml(text).replace(/\n/g, '<br>');
    wrap.innerHTML =
      '<div class="wa-bubble">' +
        (opts && opts.title ? '<div class="wa-title">' + escapeHtml(opts.title) + '</div>' : '') +
        '<div class="wa-text">' + safe + '</div>' +
        (opts && opts.html ? '<div class="wa-rich">' + opts.html + '</div>' : '') +
        '<div class="wa-meta">' + timeNow() + (who === 'me' ? ' <span class="wa-ticks">✓✓</span>' : '') + '</div>' +
      '</div>';
    el.appendChild(wrap);
    scrollBottom();
  }

  function addTyping() {
    const el = chat();
    const wrap = document.createElement('div');
    wrap.className = 'wa-msg bot';
    wrap.id = 'wa-typing';
    wrap.innerHTML = '<div class="wa-bubble"><div class="wa-typing"><span></span><span></span><span></span></div></div>';
    el.appendChild(wrap);
    scrollBottom();
  }
  function removeTyping() {
    const t = document.getElementById('wa-typing');
    if (t) t.remove();
  }

  async function botSay(text, opts) {
    addTyping();
    await delay(opts && opts.delay ? opts.delay : 420);
    removeTyping();
    addMessage(text, 'bot', opts);
  }

  function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

  function setQuickReplies(items) {
    const q = quick();
    q.innerHTML = '';
    (items || []).forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wa-quick-btn' + (item.primary ? ' primary' : '');
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        if (item.value !== undefined) handleUserInput(String(item.value), item.label);
        else handleUserInput(item.label, item.label);
      });
      q.appendChild(btn);
    });
  }

  function clearQuick() { quick().innerHTML = ''; }

  function fmtDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('es-PE', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }

  function todayISO() {
    const d = new Date();
    const p = n => String(n).padStart(2,'0');
    return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate());
  }
  function addDays(iso, days) {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + days);
    const p = n => String(n).padStart(2,'0');
    return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate());
  }
  function nightsBetween(a,b) {
    const d1 = new Date(a+'T00:00:00');
    const d2 = new Date(b+'T00:00:00');
    return Math.round((d2-d1)/86400000);
  }
  function isValidISO(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s+'T00:00:00').getTime()); }

  function normalizeDateInput(text) {
    const t = (text || '').trim().toLowerCase();
    if (t === 'hoy') return todayISO();
    if (t === 'mañana' || t === 'manana') return addDays(todayISO(), 1);
    if (t === 'pasado mañana' || t === 'pasado manana') return addDays(todayISO(), 2);
    const m = t.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
      const iso = m[3] + '-' + String(m[2]).padStart(2,'0') + '-' + String(m[1]).padStart(2,'0');
      if (isValidISO(iso)) return iso;
    }
    if (isValidISO(t)) return t;
    return null;
  }

  async function getAvailableRooms(checkIn, checkOut, guests) {
    const rooms = await DB.getAll('rooms');
    const reservations = await DB.getAll('reservations');
    const active = reservations.filter(r => ['pending','confirmed','checked_in'].includes(r.status));
    return rooms.filter(room => {
      if (Number(room.capacity) < Number(guests)) return false;
      if (room.status === 'maintenance') return false;
      const overlap = active.some(r => r.roomId === room.id && !(checkOut <= r.checkIn || checkIn >= r.checkOut));
      return !overlap;
    }).sort((a,b) => Number(a.price) - Number(b.price) || String(a.number).localeCompare(String(b.number), 'es', { numeric:true }));
  }

  let _dbReady = null;
  async function ensureDb() {
    if (_dbReady) return _dbReady;
    _dbReady = (async () => {
      await DB.init();
      await DB.seedIfNeeded();
    })().catch((err) => {
      _dbReady = null; // permitir reintento
      throw err;
    });
    return _dbReady;
  }

  let _startingChat = null;
  function startChat() {
    if (_startingChat) return _startingChat;
    _startingChat = runStartChat().finally(() => { _startingChat = null; });
    return _startingChat;
  }

  async function runStartChat() {
    chat().innerHTML = '';
    clearQuick();
    resetBooking();
    state.step = 'menu';
    try {
      await ensureDb();
    } catch (e) {
      console.error(e);
      const msg = (e && e.message) ? String(e.message) : '';
      addMessage('No pude cargar la base local del navegador. ' + (msg ? '(' + msg + ') ' : '') + 'Prueba recargar (Ctrl+F5) o reiniciar la base desde Seguridad.', 'bot');
      setQuickReplies([{ label: 'Reintentar', value: 'menu', primary: true }]);
      return;
    }
    await botSay('¡Hola! Bienvenido/a a Aurora Stays.', { delay: 250 });
    await botSay('Soy tu asistente de reservas. Puedes separar o agendar un cuarto por día en soles (S/).');
    await botSay('¿Qué deseas hacer?');
    setQuickReplies([
      { label: 'Reservar un cuarto', value: 'reservar', primary: true },
      { label: 'Ver disponibilidad', value: 'ver_disponibilidad' },
      { label: 'Ver cuartos', value: 'ver_cuartos' }
    ]);
  }

  async function handleUserInput(raw, displayLabel) {
    const text = (raw || '').trim();
    if (!text) return;
    addMessage(displayLabel || text, 'me');
    clearQuick();
    input().value = '';

    const lower = text.toLowerCase();
    if (lower === 'reiniciar' || lower === 'inicio' || lower === 'menu' || lower === 'menú') {
      await startChat();
      return;
    }

    try {
      await ensureDb();
      await routeStep(text, lower);
    } catch (err) {
      console.error(err);
      const msg = (err && err.message) ? String(err.message) : '';
      if (msg.toLowerCase().includes('indexeddb') || msg.toLowerCase().includes('database') || msg.toLowerCase().includes('db')) {
        await botSay('No pude acceder a la base local del navegador. Recarga la página (Ctrl+F5) o reinicia la base desde Seguridad.');
      } else {
        await botSay('Ocurrió un error. Escribe "menu" para volver a empezar.');
      }
      setQuickReplies([{ label: 'Volver al inicio', value: 'menu' }]);
    }
  }

  async function routeStep(text, lower) {
    switch (state.step) {
      case 'menu':
        if (lower.includes('reservar') || lower.includes('agendar') || lower.includes('separar')) return askCheckIn('booking');
        if (lower.includes('disponibilidad')) return askCheckIn('booking');
        if (lower.includes('cuartos') || lower.includes('ver cuartos')) return showRooms();
        await botSay('Puedo ayudarte a reservar un cuarto. Elige una opción:');
        setQuickReplies([
          { label: 'Reservar un cuarto', value: 'reservar', primary: true },
          { label: 'Ver disponibilidad', value: 'ver_disponibilidad' }
        ]);
        return;

      case 'checkin': {
        const iso = normalizeDateInput(text);
        if (!iso) {
          await botSay('No pude leer la fecha. Escríbela como AAAA-MM-DD (ej: 2026-12-28) o usa un botón.');
          setQuickReplies([
            { label: 'Hoy', value: 'hoy' },
            { label: 'Mañana', value: 'mañana' },
            { label: 'Pasado mañana', value: 'pasado mañana' }
          ]);
          return;
        }
        if (iso < todayISO()) {
          await botSay('La fecha de entrada no puede ser anterior a hoy. Elige otra fecha.');
          setQuickReplies([{ label: 'Hoy', value: 'hoy' }, { label: 'Mañana', value: 'mañana' }]);
          return;
        }
        state.booking.checkIn = iso;
        await botSay('Entrada: ' + fmtDate(iso));
        return askCheckOut();
      }

      case 'checkout': {
        const iso = normalizeDateInput(text);
        if (!iso) {
          await botSay('Escribe la fecha de salida (AAAA-MM-DD) o usa un botón.');
          setQuickReplies([
            { label: '1 noche', value: addDays(state.booking.checkIn, 1) },
            { label: '2 noches', value: addDays(state.booking.checkIn, 2) },
            { label: '3 noches', value: addDays(state.booking.checkIn, 3) }
          ]);
          return;
        }
        if (iso <= state.booking.checkIn) {
          await botSay('La salida debe ser después de la entrada.');
          setQuickReplies([
            { label: '1 noche', value: addDays(state.booking.checkIn, 1) },
            { label: '2 noches', value: addDays(state.booking.checkIn, 2) }
          ]);
          return;
        }
        state.booking.checkOut = iso;
        state.booking.nights = nightsBetween(state.booking.checkIn, state.booking.checkOut);
        await botSay('Salida: ' + fmtDate(iso) + ' (' + state.booking.nights + ' noche(s))');
        return askGuests();
      }

      case 'guests': {
        const n = parseInt(text, 10);
        if (!Number.isFinite(n) || n < 1 || n > 10) {
          await botSay('Indica el número de huéspedes (1 a 10).');
          setQuickReplies([{label:'1',value:'1'},{label:'2',value:'2'},{label:'3',value:'3'},{label:'4',value:'4'}]);
          return;
        }
        state.booking.guests = n;
        await botSay('Perfecto, para ' + n + ' huésped(es).');
        return showAvailability();
      }

      case 'room_select':
        return handleRoomSelection(text);

      case 'name':
        if (text.length < 3) { await botSay('Por favor escribe tu nombre completo.'); return; }
        state.booking.name = text.trim().slice(0, 80);
        await botSay('Gracias, ' + state.booking.name.split(' ')[0] + '.');
        state.step = 'phone';
        await botSay('¿Cuál es tu número de celular/WhatsApp?');
        return;

      case 'phone': {
        const phone = text.replace(/\s+/g,' ').trim();
        if (phone.length < 6) { await botSay('Escribe un número de contacto válido.'); return; }
        state.booking.phone = phone.slice(0, 30);
        state.step = 'document';
        await botSay('¿Tu DNI o documento? (puedes escribir "omitir")');
        setQuickReplies([{ label: 'Omitir', value: 'omitir' }]);
        return;
      }

      case 'document':
        state.booking.document = (lower === 'omitir') ? '' : text.trim().slice(0, 40);
        state.step = 'email';
        await botSay('¿Tu correo electrónico? (opcional, escribe "omitir")');
        setQuickReplies([{ label: 'Omitir', value: 'omitir' }]);
        return;

      case 'email':
        if (lower !== 'omitir') {
          const email = text.trim();
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            await botSay('Ese correo no parece válido. Intenta de nuevo o escribe "omitir".');
            setQuickReplies([{ label: 'Omitir', value: 'omitir' }]);
            return;
          }
          state.booking.email = email.slice(0, 80);
        }
        return showSummary();

      case 'confirm':
        if (lower.includes('confirm') || lower === 'si' || lower === 'sí') return confirmBooking();
        if (lower.includes('cambiar') || lower.includes('no')) { await botSay('De acuerdo, empecemos de nuevo.'); return askCheckIn('booking'); }
        await botSay('¿Confirmas la reserva? Responde "Confirmar" o "Cambiar".');
        setQuickReplies([{label:'Confirmar reserva', value:'confirmar', primary:true}, {label:'Cambiar', value:'cambiar'}]);
        return;

      case 'done':
        if (lower.includes('reservar') || lower.includes('otra')) return askCheckIn('booking');
        await startChat();
        return;

      default:
        await botSay('Escribe "menu" para ver opciones.');
        setQuickReplies([{ label: 'Menú', value: 'menu' }]);
    }
  }

  async function askCheckIn(mode) {
    state.mode = mode || 'booking';
    state.step = 'checkin';
    resetBookingKeepDates();
    await botSay('¿Cuál es la fecha de entrada? (check-in)');
    setQuickReplies([
      { label: 'Hoy', value: 'hoy' },
      { label: 'Mañana', value: 'mañana' },
      { label: 'Pasado mañana', value: 'pasado mañana' }
    ]);
    const q = quick();
    const hint = document.createElement('div');
    hint.className = 'wa-hint';
    hint.innerHTML = 'También puedes escribir: <code>2026-12-28</code> o <code>28/12/2026</code>';
    q.appendChild(hint);
  }

  function resetBookingKeepDates() {
    const ci = state.booking.checkIn;
    const co = state.booking.checkOut;
    resetBooking();
    // keep nothing; fresh booking
  }

  async function askCheckOut() {
    state.step = 'checkout';
    await botSay('¿Cuál es la fecha de salida? (check-out)');
    setQuickReplies([
      { label: '1 noche', value: addDays(state.booking.checkIn, 1) },
      { label: '2 noches', value: addDays(state.booking.checkIn, 2) },
      { label: '3 noches', value: addDays(state.booking.checkIn, 3) },
      { label: '7 noches', value: addDays(state.booking.checkIn, 7) }
    ]);
  }

  async function askGuests() {
    state.step = 'guests';
    await botSay('¿Para cuántos huéspedes?');
    setQuickReplies([{label:'1',value:'1'},{label:'2',value:'2'},{label:'3',value:'3'},{label:'4',value:'4'},{label:'5+',value:'5'}]);
  }

  async function showAvailability() {
    const b = state.booking;
    const available = await getAvailableRooms(b.checkIn, b.checkOut, b.guests);
    if (!available.length) {
      await botSay('No encontré cuartos disponibles para ' + fmtDate(b.checkIn) + ' al ' + fmtDate(b.checkOut) + ' (' + b.guests + ' huésped(es)).');
      await botSay('Puedes probar con otras fechas.');
      setQuickReplies([{label:'Cambiar fechas', value:'reservar', primary:true}, {label:'Menú', value:'menu'}]);
      state.step = 'menu';
      return;
    }

    const cards = available.map(r => {
      const total = Number(r.price) * b.nights;
      return '<button type="button" class="wa-room-card" data-room-id="' + escapeHtml(r.id) + '">' +
        '<div class="wa-room-top"><span class="wa-room-num">Cuarto ' + escapeHtml(r.number) + '</span><span class="wa-room-price">S/ ' + escapeHtml(r.price) + ' <small>/ noche</small></span></div>' +
        '<div class="wa-room-type">' + escapeHtml(r.type) + '</div>' +
        '<div class="wa-room-meta">' + escapeHtml(r.capacity) + ' pers. · ' + escapeHtml(r.beds || '') + '</div>' +
        '<div class="wa-room-total">Total: <strong>S/ ' + total.toFixed(2) + '</strong> (' + b.nights + ' noche(s))</div>' +
        '<div class="wa-room-cta">Seleccionar este cuarto</div>' +
      '</button>';
    }).join('');

    await botSay('Encontré ' + available.length + ' cuarto(s) disponible(s) para tus fechas:', { html: '<div class="wa-room-list">' + cards + '</div>' });

    chat().querySelectorAll('.wa-room-card[data-room-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-room-id');
        const room = available.find(r => r.id === id);
        if (!room) return;
        chat().querySelectorAll('.wa-room-card').forEach(c => c.classList.remove('selected'));
        btn.classList.add('selected');
        await handleRoomSelection('__id__:' + id);
      }, { once: true });
    });

    state.step = 'room_select';
    state._availableRooms = available;
    setQuickReplies([{label:'Cambiar fechas', value:'reservar'}, {label:'Menú', value:'menu'}]);
  }

  async function handleRoomSelection(text) {
    let room = null;
    const available = state._availableRooms || [];
    if (text.startsWith('__id__:')) {
      const id = text.slice(7);
      room = available.find(r => r.id === id);
    } else {
      const num = text.trim();
      room = available.find(r => String(r.number) === num);
    }
    if (!room) {
      await botSay('Selecciona un cuarto tocando una opción de la lista.');
      return;
    }
    const b = state.booking;
    b.roomId = room.id;
    b.roomNumber = room.number;
    b.roomType = room.type;
    b.price = Number(room.price);
    b.nights = nightsBetween(b.checkIn, b.checkOut);
    b.total = b.price * b.nights;

    await botSay('Cuarto ' + room.number + ' (' + room.type + ') seleccionado.\nTotal: S/ ' + b.total.toFixed(2) + ' por ' + b.nights + ' noche(s).');
    state.step = 'name';
    await botSay('¿Cuál es tu nombre completo?');
  }

  async function showSummary() {
    const b = state.booking;
    const summary =
      'Entrada: ' + fmtDate(b.checkIn) + '\n' +
      'Salida: ' + fmtDate(b.checkOut) + ' (' + b.nights + ' noche(s))\n' +
      'Cuarto: ' + b.roomNumber + ' (' + b.roomType + ')\n' +
      'Huéspedes: ' + b.guests + '\n' +
      'Total: S/ ' + b.total.toFixed(2) + ' (PEN)\n' +
      'Nombre: ' + b.name + '\n' +
      'Contacto: ' + b.phone +
      (b.document ? '\nDocumento: ' + b.document : '') +
      (b.email ? '\nCorreo: ' + b.email : '');

    await botSay('Resumen de tu reserva:\n\n' + summary);
    await botSay('¿Confirmas la reserva? (Se separará el cuarto para esas fechas)');
    state.step = 'confirm';
    setQuickReplies([
      { label: 'Confirmar reserva', value: 'confirmar', primary: true },
      { label: 'Cambiar fechas/cuarto', value: 'cambiar' },
      { label: 'Cancelar', value: 'menu' }
    ]);
  }

  async function confirmBooking() {
    const b = state.booking;
    const available = await getAvailableRooms(b.checkIn, b.checkOut, b.guests);
    const still = available.find(r => r.id === b.roomId);
    if (!still) {
      await botSay('Lo siento, ese cuarto ya no está disponible para esas fechas. Vamos a buscar otro.');
      return showAvailability();
    }

    const guests = await DB.getAll('guests');
    let guest = guests.find(g => (b.email && g.email && g.email.toLowerCase() === b.email.toLowerCase()) || (b.document && g.document && g.document === b.document));
    if (!guest) {
      guest = {
        id: C.randomId('gst_'),
        name: b.name,
        document: b.document || '',
        email: (b.email || '').toLowerCase(),
        phone: b.phone || '',
        country: 'Perú',
        vip: false,
        notes: 'Creado desde portal cliente',
        createdAt: new Date().toISOString()
      };
      await DB.put('guests', guest);
    } else {
      guest.name = b.name || guest.name;
      guest.phone = b.phone || guest.phone;
      if (b.email) guest.email = b.email.toLowerCase();
      if (b.document) guest.document = b.document;
      guest.updatedAt = new Date().toISOString();
      await DB.put('guests', guest);
    }

    const allRes = await DB.getAll('reservations');
    const seq = 1001 + allRes.length + Math.floor(Math.random() * 90);
    const reservation = {
      id: C.randomId('res_'),
      code: 'R' + seq,
      guestId: guest.id,
      guestName: guest.name,
      roomId: b.roomId,
      roomNumber: b.roomNumber,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      status: 'confirmed',
      guestsCount: b.guests,
      total: b.total,
      currency: 'PEN',
      channel: 'Portal cliente',
      notes: 'Reserva creada por chat cliente',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await DB.put('reservations', reservation);

    const room = await DB.get('rooms', b.roomId);
    if (room) {
      const today = todayISO();
      if (b.checkIn <= today && b.checkOut > today && room.status === 'available') {
        room.status = 'reserved';
        room.updatedAt = new Date().toISOString();
        await DB.put('rooms', room);
      }
      // futuras reservas no cambian estado del cuarto ahora (evita bloqueo visual), pero sí bloquean por solapamiento
    }

    await DB.logAudit({ action: 'reservation.create', detail: 'Reserva ' + reservation.code + ' creada desde portal cliente (' + guest.name + ', cuarto ' + b.roomNumber + ')', username: 'portal-cliente' });

    await botSay('¡Listo! Tu reserva fue registrada.');
    await botSay(
      'Código: ' + reservation.code + '\n' +
      'Cuarto: ' + b.roomNumber + ' (' + b.roomType + ')\n' +
      'Entrada: ' + fmtDate(b.checkIn) + '\n' +
      'Salida: ' + fmtDate(b.checkOut) + '\n' +
      'Total: S/ ' + b.total.toFixed(2) + '\n\n' +
      'Presenta tu código al llegar. Te esperamos en Aurora Stays.',
      { title: 'Confirmación' }
    );

    state.step = 'done';
    setQuickReplies([
      { label: 'Hacer otra reserva', value: 'reservar', primary: true },
      { label: 'Menú', value: 'menu' }
    ]);
  }

  async function showRooms() {
    const rooms = await DB.getAll('rooms');
    const sorted = rooms.slice().sort((a,b)=> Number(a.floor)-Number(b.floor) || String(a.number).localeCompare(String(b.number), 'es', {numeric:true}));
    const lines = sorted.map(r => '- Cuarto ' + r.number + ' (Piso ' + r.floor + ') - ' + r.type + ' | S/ ' + r.price + '/noche | ' + UI.statusLabel(r.status)).join('\n');
    await botSay('Estos son nuestros cuartos:\n\n' + lines);
    await botSay('¿Quieres reservar uno?');
    state.step = 'menu';
    setQuickReplies([{label:'Reservar', value:'reservar', primary:true}, {label:'Menú', value:'menu'}]);
  }

  function openClient(opts) {
    document.getElementById('landing-view').classList.add('hidden');
    document.getElementById('login-view').classList.add('hidden');
    document.getElementById('app-view').classList.add('hidden');
    document.getElementById('client-view').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (!chat().hasChildNodes() && !(opts && opts.skipStart)) return startChat();
  }

  function closeClient() {
    document.getElementById('client-view').classList.add('hidden');
    if (window.AuroraApp && window.AuroraApp.showLanding) window.AuroraApp.showLanding();
    else document.getElementById('landing-view').classList.remove('hidden');
    if (location.hash === '#reservar') history.replaceState(null, '', '#inicio');
  }

  function bind() {
    const openBtn = $('open-client-btn');
    const backBtn = $('client-back-btn');
    const resetBtn = $('wa-reset-btn');
    const form = $('wa-form');
    const inp = $('wa-input');

    if (openBtn) openBtn.addEventListener('click', openClient);
    if (backBtn) backBtn.addEventListener('click', closeClient);
    if (resetBtn) resetBtn.addEventListener('click', startChat);
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = inp.value;
      if (!v.trim()) return;
      handleUserInput(v, v);
    });
  }

  async function startBooking(opts) {
    const o = opts || {};
    openClient({ skipStart: true });
    await startChat();
    if (!o.checkIn || !o.checkOut || o.checkOut <= o.checkIn || o.checkIn < todayISO()) return;
    state.booking.checkIn = o.checkIn;
    state.booking.checkOut = o.checkOut;
    state.booking.nights = nightsBetween(o.checkIn, o.checkOut);
    state.booking.guests = Math.max(1, Math.min(10, Number(o.guests) || 2));
    await botSay('Entrada: ' + fmtDate(o.checkIn) + ' · Salida: ' + fmtDate(o.checkOut) + ' (' + state.booking.nights + ' noche(s)) · ' + state.booking.guests + ' huésped(es)');
    await showAvailability();
  }

  window.AuroraClient = { openClient, closeClient, startChat, startBooking };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
