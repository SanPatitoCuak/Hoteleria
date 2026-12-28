/**
 * db.js - Base de datos 100% local del navegador (sin servidor, sin puerto).
 *
 * - Al abrir index.html directamente (file://): usa localStorage del navegador,
 *   porque Chrome/Edge no permiten IndexedDB en orígenes file://.
 * - Al abrir por http(s): usa IndexedDB como antes.
 *
 * Ambos modos exponen exactamente la misma API, así que el resto del sistema
 * (login, roles, mapa, reservas, chat de huésped, auditoría) funciona igual.
 */
(function () {
  'use strict';

  const DB_NAME = 'aurora_alojamiento_db';
  const DB_VERSION = 1;
  const LS_KEY = 'aurora_alojamiento_db_local_v1';
  const STORES = ['users', 'rooms', 'guests', 'reservations', 'sessions', 'audit', 'settings'];

  let backend = null;

  // ---------- Backend IndexedDB (cuando se sirve por http/https) ----------
  function createIndexedDBBackend() {
    let dbPromise = null;

    function open() {
      if (dbPromise) return dbPromise;
      const p = new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          fail(new Error('IndexedDB no respondió; se usará almacenamiento local.'));
        }, 2500);
        const fail = (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        };
        const ok = (db) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(db);
        };

        if (!('indexedDB' in window)) {
          fail(new Error('IndexedDB no está disponible.'));
          return;
        }

        let req;
        try { req = indexedDB.open(DB_NAME, DB_VERSION); }
        catch (e) { fail(e); return; }

        req.onupgradeneeded = function (e) {
          const db = e.target.result;
          STORES.forEach(name => {
            if (!db.objectStoreNames.contains(name)) {
              const store = db.createObjectStore(name, { keyPath: 'id' });
              if (name === 'users') {
                store.createIndex('username', 'username', { unique: true });
                store.createIndex('email', 'email', { unique: false });
              }
              if (name === 'rooms') {
                store.createIndex('number', 'number', { unique: true });
                store.createIndex('floor', 'floor', { unique: false });
                store.createIndex('status', 'status', { unique: false });
              }
              if (name === 'guests') {
                store.createIndex('name', 'name', { unique: false });
                store.createIndex('email', 'email', { unique: false });
                store.createIndex('document', 'document', { unique: false });
              }
              if (name === 'reservations') {
                store.createIndex('roomId', 'roomId', { unique: false });
                store.createIndex('guestId', 'guestId', { unique: false });
                store.createIndex('status', 'status', { unique: false });
                store.createIndex('checkIn', 'checkIn', { unique: false });
                store.createIndex('checkOut', 'checkOut', { unique: false });
              }
              if (name === 'sessions') {
                store.createIndex('userId', 'userId', { unique: false });
                store.createIndex('expiresAt', 'expiresAt', { unique: false });
              }
              if (name === 'audit') {
                store.createIndex('at', 'at', { unique: false });
                store.createIndex('userId', 'userId', { unique: false });
                store.createIndex('action', 'action', { unique: false });
              }
            }
          });
        };

        req.onsuccess = () => {
          const db = req.result;
          const missing = STORES.filter(s => !db.objectStoreNames.contains(s));
          if (missing.length) {
            try { db.close(); } catch (_) {}
            let deleteReq;
            try { deleteReq = indexedDB.deleteDatabase(DB_NAME); }
            catch (e) { fail(e); return; }
            deleteReq.onsuccess = () => { dbPromise = null; open().then(ok).catch(fail); };
            deleteReq.onerror = () => fail(deleteReq.error || new Error('Base local incompleta.'));
            deleteReq.onblocked = () => fail(new Error('Base local bloqueada por otra pestaña.'));
            return;
          }
          db.onversionchange = () => { try { db.close(); } catch (_) {} dbPromise = null; };
          ok(db);
        };

        req.onerror = () => fail(req.error || new Error('No se pudo abrir IndexedDB.'));
        req.onblocked = () => fail(new Error('Base local bloqueada por otra pestaña.'));
      });
      dbPromise = p.catch((err) => { dbPromise = null; throw err; });
      return dbPromise;
    }

    function withStore(storeName, mode, fn) {
      return open().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try { result = fn(store, tx); }
        catch (err) { reject(err); return; }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
      }));
    }

    function reqToPromise(req) {
      return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    return {
      kind: 'indexeddb',
      open,
      get: (store, id) => withStore(store, 'readonly', s => reqToPromise(s.get(id))),
      getAll: (store) => withStore(store, 'readonly', s => reqToPromise(s.getAll())),
      put: (store, value) => withStore(store, 'readwrite', s => reqToPromise(s.put(value))),
      add: (store, value) => withStore(store, 'readwrite', s => reqToPromise(s.add(value))),
      del: (store, id) => withStore(store, 'readwrite', s => reqToPromise(s.delete(id))),
      clear: (store) => withStore(store, 'readwrite', s => reqToPromise(s.clear())),
      count: (store) => withStore(store, 'readonly', s => reqToPromise(s.count())),
      getByIndex: (store, indexName, value) => withStore(store, 'readonly', s => reqToPromise(s.index(indexName).get(value))),
      getAllByIndex: (store, indexName, value) => withStore(store, 'readonly', s => reqToPromise(s.index(indexName).getAll(value))),
      bulkPut: (store, items) => open().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        const s = tx.objectStore(store);
        for (const item of items) s.put(item);
        tx.oncomplete = () => resolve(items.length);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
      })),
      deleteDatabase: () => {
        dbPromise = null;
        return new Promise((resolve, reject) => {
          try {
            const req = indexedDB.deleteDatabase(DB_NAME);
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error || new Error('No se pudo borrar IndexedDB'));
            req.onblocked = () => reject(new Error('Base local bloqueada. Cierra otras pestañas de esta página y recarga.'));
          } catch (e) { reject(e); }
        });
      }
    };
  }

  // ---------- Backend localStorage (cuando se abre el HTML directamente) ----------
  function createLocalStorageBackend() {
    let state = emptyState();

    function emptyState() {
      const stores = {};
      STORES.forEach(s => { stores[s] = []; });
      return { stores };
    }

    function load() {
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) { state = emptyState(); return; }
        const parsed = JSON.parse(raw);
        state = emptyState();
        if (parsed && parsed.stores) {
          STORES.forEach(s => {
            if (Array.isArray(parsed.stores[s])) state.stores[s] = parsed.stores[s];
          });
        }
      } catch (e) {
        console.warn('[DB] No se pudo leer el almacenamiento local, se reinicia:', e);
        state = emptyState();
      }
    }

    function save() {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(state));
      } catch (e) {
        throw new Error('No se pudo guardar en el navegador (espacio o permisos): ' + (e.message || e.name));
      }
    }

    function clone(value) {
      return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    function checkStore(storeName) {
      if (!state.stores[storeName]) state.stores[storeName] = [];
      return state.stores[storeName];
    }

    load();

    return {
      kind: 'localStorage',
      open: async () => true,
      get: async (store, id) => clone(checkStore(store).find(x => x.id === id)),
      getAll: async (store) => clone(checkStore(store)),
      put: async (store, value) => {
        if (!value || !value.id) throw new Error('put() requiere un objeto con id');
        const rows = checkStore(store);
        const i = rows.findIndex(x => x.id === value.id);
        if (i >= 0) rows[i] = clone(value);
        else rows.push(clone(value));
        save();
        return value.id;
      },
      add: async (store, value) => {
        if (!value || !value.id) throw new Error('add() requiere un objeto con id');
        const rows = checkStore(store);
        if (rows.some(x => x.id === value.id)) throw new Error('Ya existe un registro con ese id');
        rows.push(clone(value));
        save();
        return value.id;
      },
      del: async (store, id) => {
        const rows = checkStore(store);
        const i = rows.findIndex(x => x.id === id);
        if (i >= 0) { rows.splice(i, 1); save(); }
      },
      clear: async (store) => { checkStore(store).length = 0; save(); },
      count: async (store) => checkStore(store).length,
      getByIndex: async (store, indexName, value) => clone(checkStore(store).find(x => x[indexName] === value)),
      getAllByIndex: async (store, indexName, value) => clone(checkStore(store).filter(x => x[indexName] === value)),
      bulkPut: async (store, items) => {
        const rows = checkStore(store);
        for (const item of items) {
          if (!item || !item.id) throw new Error('bulkPut() requiere objetos con id');
          const i = rows.findIndex(x => x.id === item.id);
          if (i >= 0) rows[i] = clone(item);
          else rows.push(clone(item));
        }
        save();
        return items.length;
      },
      deleteDatabase: async () => {
        try { localStorage.removeItem(LS_KEY); } catch (_) {}
        state = emptyState();
        return true;
      }
    };
  }

  async function ensureBackend() {
    if (backend) return backend;
    const fileMode = location.protocol === 'file:';
    if (!fileMode && 'indexedDB' in window) {
      try {
        const idb = createIndexedDBBackend();
        await idb.open();
        backend = idb;
        return backend;
      } catch (e) {
        console.warn('[DB] IndexedDB no disponible; usando almacenamiento local:', e);
      }
    }
    backend = createLocalStorageBackend();
    return backend;
  }

  // ---------- API pública (idéntica en ambos modos) ----------
  const openDB = () => ensureBackend().then(b => b.open());
  const init = openDB;
  const get = (store, id) => ensureBackend().then(b => b.get(store, id));
  const getAll = (store) => ensureBackend().then(b => b.getAll(store));
  const put = (store, value) => ensureBackend().then(b => b.put(store, value));
  const add = (store, value) => ensureBackend().then(b => b.add(store, value));
  const del = (store, id) => ensureBackend().then(b => b.del(store, id));
  const clear = (store) => ensureBackend().then(b => b.clear(store));
  const count = (store) => ensureBackend().then(b => b.count(store));
  const getByIndex = (store, indexName, value) => ensureBackend().then(b => b.getByIndex(store, indexName, value));
  const getAllByIndex = (store, indexName, value) => ensureBackend().then(b => b.getAllByIndex(store, indexName, value));
  const bulkPut = (store, items) => ensureBackend().then(b => b.bulkPut(store, items));
  const deleteDatabase = () => ensureBackend().then(b => b.deleteDatabase());
  const backendKind = () => ensureBackend().then(b => b.kind);

  async function getSetting(key) {
    const row = await get('settings', key);
    return row ? row.value : undefined;
  }

  async function setSetting(key, value) {
    return put('settings', { id: key, value, updatedAt: new Date().toISOString() });
  }

  async function logAudit(entry) {
    const record = Object.assign({
      id: window.AuroraCrypto.randomId('aud_'),
      ts: new Date().toISOString(),
      userId: null,
      username: null,
      action: 'unknown',
      detail: '',
      meta: null
    }, entry || {});
    await put('audit', record);
    return record;
  }

  async function getRecentAudit(limit) {
    const all = await getAll('audit');
    all.sort((a, b) => (b.ts || '').localeCompare(a.ts || ''));
    return all.slice(0, limit || 50);
  }

  function todayOffset(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  async function seedIfNeeded() {
    const seeded = await getSetting('seeded_v2_airbnb');
    const roomCount = await count('rooms');
    const userCount = await count('users');
    if (seeded && roomCount > 0 && userCount > 0) return { seeded: false };

    const oldSeed = await getSetting('seeded_v1');
    if (oldSeed) {
      for (const store of STORES) { await clear(store); }
      await setSetting('seeded_v1', false);
    }

    if (roomCount > 0 || userCount > 0 || (seeded && (roomCount === 0 || userCount === 0))) {
      for (const store of STORES) { await clear(store); }
    }

    const C = window.AuroraCrypto;
    const usersDef = [
      { username: 'admin', name: 'Ana Morales', email: 'admin@aurorastays.pe', role: 'admin', password: 'Admin1234!' },
      { username: 'gerente', name: 'Carlos Vega', email: 'gerente@aurorastays.pe', role: 'manager', password: 'Gerente1234!' },
      { username: 'recepcion', name: 'Lucía Pérez', email: 'recepcion@aurorastays.pe', role: 'reception', password: 'Recep1234!' },
      { username: 'limpieza', name: 'Marta Ríos', email: 'limpieza@aurorastays.pe', role: 'housekeeping', password: 'Limpieza1234!' }
    ];

    const users = [];
    for (const u of usersDef) {
      const hp = await C.hashPassword(u.password);
      users.push({
        id: C.randomId('usr_'),
        username: u.username.toLowerCase(),
        name: u.name,
        email: u.email.toLowerCase(),
        role: u.role,
        passwordHash: hp.hash,
        passwordSalt: hp.salt,
        passwordIterations: hp.iterations,
        passwordAlgo: hp.algo,
        totpEnabled: false,
        totpSecret: null,
        active: true,
        failedAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    await bulkPut('users', users);

    // 5 cuartos por piso (3 pisos = 15) - concepto Airbnb
    const roomDefs = [
      { number: '101', floor: 1, type: 'Loft',       capacity: 2, price: 180, status: 'available',   beds: '1 queen',      amenities: ['WiFi','TV','Cocina','A/C'] },
      { number: '102', floor: 1, type: 'Estudio',    capacity: 2, price: 150, status: 'occupied',    beds: '1 doble',      amenities: ['WiFi','TV','Kitchenette'] },
      { number: '103', floor: 1, type: 'Familiar',   capacity: 4, price: 260, status: 'reserved',    beds: '1 queen + 2 ind', amenities: ['WiFi','TV','Cocina','Lavadora'] },
      { number: '104', floor: 1, type: 'Suite',      capacity: 3, price: 320, status: 'cleaning',    beds: '1 king + sofá', amenities: ['WiFi','TV','Cocina','Balcón'] },
      { number: '105', floor: 1, type: 'Económica',  capacity: 2, price: 120, status: 'available',   beds: '1 doble',      amenities: ['WiFi','TV','A/C'] },
      { number: '201', floor: 2, type: 'Loft',       capacity: 2, price: 190, status: 'occupied',    beds: '1 queen',      amenities: ['WiFi','TV','Cocina','Vista'] },
      { number: '202', floor: 2, type: 'Estudio',    capacity: 2, price: 160, status: 'available',   beds: '1 doble',      amenities: ['WiFi','TV','Kitchenette','Escritorio'] },
      { number: '203', floor: 2, type: 'Familiar',   capacity: 5, price: 290, status: 'available',   beds: '1 king + 3 ind', amenities: ['WiFi','TV','Cocina','Lavadora'] },
      { number: '204', floor: 2, type: 'Suite',      capacity: 3, price: 340, status: 'reserved',    beds: '1 king + sofá', amenities: ['WiFi','TV','Cocina','Balcón','Vista'] },
      { number: '205', floor: 2, type: 'Premium',    capacity: 2, price: 380, status: 'maintenance', beds: '1 king',       amenities: ['WiFi','TV','Cocina','Jacuzzi','Vista'] },
      { number: '301', floor: 3, type: 'Loft',       capacity: 2, price: 210, status: 'available',   beds: '1 queen',      amenities: ['WiFi','TV','Cocina','Terraza'] },
      { number: '302', floor: 3, type: 'Estudio',    capacity: 2, price: 170, status: 'cleaning',    beds: '1 doble',      amenities: ['WiFi','TV','Kitchenette'] },
      { number: '303', floor: 3, type: 'Familiar',   capacity: 4, price: 300, status: 'occupied',    beds: '1 queen + 2 ind', amenities: ['WiFi','TV','Cocina','Lavadora'] },
      { number: '304', floor: 3, type: 'Suite',      capacity: 4, price: 360, status: 'available',   beds: '1 king + sofá', amenities: ['WiFi','TV','Cocina','Terraza'] },
      { number: '305', floor: 3, type: 'Penthouse',  capacity: 6, price: 520, status: 'reserved',    beds: '2 king + sofá', amenities: ['WiFi','TV','Cocina','Terraza','Jacuzzi','Vista 360'] }
    ];

    const rooms = roomDefs.map(r => Object.assign({
      id: C.randomId('room_'),
      notes: '',
      lastCleaned: todayOffset(-1),
      createdAt: new Date().toISOString()
    }, r));
    await bulkPut('rooms', rooms);
    const roomByNumber = {};
    rooms.forEach(r => { roomByNumber[r.number] = r; });

    const guestDefs = [
      { name: 'María González',  document: 'DNI 45829103', email: 'maria.gonzalez@email.com',  phone: '+51 987 654 321', country: 'Perú',     vip: true,  notes: 'Prefiere check-in digital' },
      { name: 'James Whitaker',  document: 'PASS UK882190',email: 'j.whitaker@email.com',       phone: '+44 7700 900123', country: 'Reino Unido', vip: false, notes: '' },
      { name: 'Sofía Herrera',   document: 'DNI 72100455', email: 'sofia.herrera@email.com',    phone: '+51 912 340 987', country: 'Perú',     vip: false, notes: 'Viaje familiar' },
      { name: 'Luca Bianchi',    document: 'PASS IT55102', email: 'luca.bianchi@email.com',     phone: '+39 333 110 220', country: 'Italia',   vip: false, notes: '' },
      { name: 'Elena Petrova',   document: 'PASS DE33019', email: 'elena.petrova@email.com',    phone: '+49 151 700 334', country: 'Alemania', vip: true,  notes: 'Estadías largas' },
      { name: 'Diego Martín',    document: 'DNI 30988421', email: 'diego.martin@email.com',     phone: '+51 944 555 120', country: 'Perú',     vip: false, notes: '' }
    ];
    const guests = guestDefs.map(g => Object.assign({ id: C.randomId('gst_'), createdAt: new Date().toISOString() }, g));
    await bulkPut('guests', guests);

    const resDefs = [
      { guest: 1, room: '102', checkIn: todayOffset(-2), checkOut: todayOffset(2),  status: 'checked_in',  guestsCount: 2, total: 600,  channel: 'Airbnb',    notes: 'Llegó puntual' },
      { guest: 0, room: '103', checkIn: todayOffset(1),  checkOut: todayOffset(4),  status: 'confirmed',   guestsCount: 4, total: 780,  channel: 'Directo',   notes: 'Cuna solicitada' },
      { guest: 4, room: '201', checkIn: todayOffset(-1), checkOut: todayOffset(5),  status: 'checked_in',  guestsCount: 2, total: 1140, channel: 'Airbnb',    notes: 'Trabajo remoto' },
      { guest: 2, room: '204', checkIn: todayOffset(2),  checkOut: todayOffset(6),  status: 'confirmed',   guestsCount: 2, total: 1360, channel: 'Booking',   notes: 'Aniversario' },
      { guest: 5, room: '303', checkIn: todayOffset(-3), checkOut: todayOffset(1),  status: 'checked_in',  guestsCount: 4, total: 1200, channel: 'Directo',   notes: '' },
      { guest: 3, room: '305', checkIn: todayOffset(3),  checkOut: todayOffset(7),  status: 'pending',     guestsCount: 4, total: 2080, channel: 'Airbnb',    notes: 'Pendiente de pago' },
      { guest: 0, room: '101', checkIn: todayOffset(-8), checkOut: todayOffset(-3), status: 'checked_out', guestsCount: 2, total: 900,  channel: 'Directo',   notes: '' },
      { guest: 2, room: '301', checkIn: todayOffset(6),  checkOut: todayOffset(9),  status: 'confirmed',   guestsCount: 2, total: 630,  channel: 'WhatsApp',  notes: 'Llegada nocturna' }
    ];

    const reservations = resDefs.map((r, i) => ({
      id: C.randomId('res_'),
      code: 'R' + String(1001 + i),
      guestId: guests[r.guest].id,
      guestName: guests[r.guest].name,
      roomId: roomByNumber[r.room].id,
      roomNumber: r.room,
      checkIn: r.checkIn,
      checkOut: r.checkOut,
      status: r.status,
      guestsCount: r.guestsCount,
      total: r.total,
      currency: 'PEN',
      channel: r.channel,
      notes: r.notes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));
    await bulkPut('reservations', reservations);

    await setSetting('seeded_v2_airbnb', true);
    await setSetting('alojamiento_name', 'Aurora Stays');
    await logAudit({ action: 'system.seed', detail: 'Base local inicializada con datos de demostración (Aurora Stays)', username: 'system' });
    return { seeded: true, users: users.length, rooms: rooms.length, guests: guests.length, reservations: reservations.length };
  }

  async function resetDatabase() {
    for (const store of STORES) { await clear(store); }
    await openDB();
  }

  window.AuroraDB = {
    openDB, init, get, getAll, put, add, del, clear, count,
    getByIndex, getAllByIndex, bulkPut,
    getSetting, setSetting,
    logAudit, getRecentAudit,
    seedIfNeeded, resetDatabase, deleteDatabase, backendKind
  };
})();
