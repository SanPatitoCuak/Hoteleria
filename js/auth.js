/**
 * auth.js - Autenticación local, sesiones y control de acceso por rol.
 * Seguridad (prototipo local): hash PBKDF2-SHA256, bloqueo por intentos,
 * sesiones con token aleatorio + caducidad, TOTP opcional.
 * NOTA: Para producción real, la autenticación debe ejecutarse en servidor.
 */
(function () {
  'use strict';

  const DB = window.AuroraDB;
  const C = window.AuroraCrypto;

  const SESSION_KEY = 'aurora_session_token';
  const MAX_FAILED = 5;
  const LOCK_MINUTES = 10;
  const SESSION_HOURS_REMEMBER = 24 * 7;
  const SESSION_HOURS_DEFAULT = 8;

  const ROLE_LABELS = {
    admin: 'Administrador',
    manager: 'Anfitrión',
    reception: 'Recepción',
    housekeeping: 'Limpieza'
  };

  // Permisos por módulo
  const PERMISSIONS = {
    dashboard:    ['admin', 'manager', 'reception', 'housekeeping'],
    mapa:         ['admin', 'manager', 'reception', 'housekeeping'],
    reservas:     ['admin', 'manager', 'reception'],
    huespedes:    ['admin', 'manager', 'reception'],
    habitaciones: ['admin', 'manager', 'reception', 'housekeeping'],
    housekeeping: ['admin', 'manager', 'housekeeping'],
    usuarios:     ['admin'],
    auditoria:    ['admin', 'manager'],
    seguridad:    ['admin', 'manager', 'reception', 'housekeeping']
  };

  let currentUser = null;
  let currentSession = null;
  let pending2FAUser = null; // usuario validado por password pendiente de TOTP

  function roleLabel(role) { return ROLE_LABELS[role] || role || 'Usuario'; }

  function can(role, module) {
    const allowed = PERMISSIONS[module];
    if (!allowed) return false;
    return allowed.includes(role);
  }

  function canCurrent(module) {
    return currentUser ? can(currentUser.role, module) : false;
  }

  function getCurrentUser() { return currentUser; }
  function getCurrentSession() { return currentSession; }

  function sanitizeUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      totpEnabled: !!user.totpEnabled,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt
    };
  }

  function saveSessionToken(token, remember) {
    try {
      if (remember) {
        localStorage.setItem(SESSION_KEY, token);
        sessionStorage.removeItem(SESSION_KEY);
      } else {
        sessionStorage.setItem(SESSION_KEY, token);
        localStorage.removeItem(SESSION_KEY);
      }
    } catch (_) { /* storage puede fallar en modos restringidos */ }
  }

  function readSessionToken() {
    try {
      return sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY) || null;
    } catch (_) { return null; }
  }

  function clearSessionToken() {
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
    } catch (_) { /* noop */ }
  }

  async function createSession(user, remember) {
    const token = C.randomId('sess_') + C.bufToBase64(C.randomBytes(24)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
    const now = Date.now();
    const hours = remember ? SESSION_HOURS_REMEMBER : SESSION_HOURS_DEFAULT;
    const session = {
      id: C.randomId('sid_'),
      token: token,
      userId: user.id,
      username: user.username,
      role: user.role,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + hours * 3600 * 1000).toISOString(),
      lastSeenAt: new Date(now).toISOString(),
      userAgent: (navigator.userAgent || '').slice(0, 180),
      remember: !!remember
    };
    await DB.put('sessions', session);
    saveSessionToken(token, remember);
    currentSession = session;
    currentUser = sanitizeUser(user);
    return session;
  }

  async function getSessionByToken(token) {
    if (!token) return null;
    const session = await DB.getByIndex('sessions', 'token', token);
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      await DB.del('sessions', session.id).catch(() => {});
      return null;
    }
    return session;
  }

  async function restoreSession() {
    const token = readSessionToken();
    if (!token) return null;
    const session = await getSessionByToken(token);
    if (!session) { clearSessionToken(); return null; }
    const user = await DB.get('users', session.userId);
    if (!user || !user.active) {
      await revokeSessionByToken(token);
      return null;
    }
    session.lastSeenAt = new Date().toISOString();
    await DB.put('sessions', session).catch(() => {});
    currentSession = session;
    currentUser = sanitizeUser(user);
    return currentUser;
  }

  async function revokeSessionByToken(token) {
    const session = token ? await DB.getByIndex('sessions', 'token', token) : null;
    if (session) await DB.del('sessions', session.id).catch(() => {});
    clearSessionToken();
    if (currentSession && (!token || currentSession.token === token)) {
      currentSession = null;
      currentUser = null;
    }
  }

  async function logout() {
    const token = readSessionToken();
    const user = currentUser;
    if (user) {
      await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.logout', detail: 'Cierre de sesión' });
    }
    await revokeSessionByToken(token);
    pending2FAUser = null;
  }

  async function listOwnSessions() {
    if (!currentUser) return [];
    const all = await DB.getAllByIndex('sessions', 'userId', currentUser.id);
    const now = Date.now();
    return all
      .filter(s => new Date(s.expiresAt).getTime() > now)
      .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''))
      .map(s => ({
        id: s.id,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        userAgent: s.userAgent,
        current: currentSession && s.id === currentSession.id,
        remember: !!s.remember
      }));
  }

  async function revokeOtherSessions() {
    if (!currentUser || !currentSession) return 0;
    const all = await DB.getAllByIndex('sessions', 'userId', currentUser.id);
    let count = 0;
    for (const s of all) {
      if (s.id !== currentSession.id) {
        await DB.del('sessions', s.id);
        count++;
      }
    }
    await DB.logAudit({ userId: currentUser.id, username: currentUser.username, action: 'auth.revoke_other_sessions', detail: `Sesiones revocadas: ${count}` });
    return count;
  }

  function normalizeUsername(v) {
    return String(v || '').trim().toLowerCase();
  }

  function isLocked(user) {
    if (!user || !user.lockedUntil) return false;
    return new Date(user.lockedUntil).getTime() > Date.now();
  }

  async function recordFailedLogin(user) {
    const attempts = (user.failedAttempts || 0) + 1;
    const patch = { failedAttempts: attempts, updatedAt: new Date().toISOString() };
    if (attempts >= MAX_FAILED) {
      patch.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
      patch.failedAttempts = 0;
    }
    Object.assign(user, patch);
    await DB.put('users', user);
    return user;
  }

  async function clearFailedLogin(user) {
    if (user.failedAttempts || user.lockedUntil) {
      user.failedAttempts = 0;
      user.lockedUntil = null;
      user.updatedAt = new Date().toISOString();
      await DB.put('users', user);
    }
  }

  /**
   * Paso 1 de login: usuario + contraseña.
   * Devuelve { ok, user, requires2FA } o { ok:false, error }.
   */
  async function login(username, password, remember) {
    const uname = normalizeUsername(username);
    const pass = String(password || '');
    if (!uname || !pass) {
      return { ok: false, error: 'Introduce usuario y contraseña.' };
    }

    // Pequeño retardo para dificultar fuerza bruta en cliente (no sustituye control de servidor)
    await delay(350);

    const user = await DB.getByIndex('users', 'username', uname);
    // Mensaje genérico para no filtrar si el usuario existe
    const genericError = 'Credenciales incorrectas. Verifica tus datos.';
    if (!user) {
      await DB.logAudit({ action: 'auth.login_failed', detail: `Intento con usuario inexistente: ${uname}`, username: uname });
      return { ok: false, error: genericError };
    }
    if (!user.active) {
      await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.login_blocked', detail: 'Cuenta desactivada' });
      return { ok: false, error: 'La cuenta está desactivada. Contacta con el administrador.' };
    }
    if (isLocked(user)) {
      const mins = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60000);
      return { ok: false, error: `Cuenta bloqueada temporalmente por intentos fallidos. Prueba en ${mins} min.` };
    }

    const valid = await C.verifyPassword(pass, user);
    if (!valid) {
      await recordFailedLogin(user);
      await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.login_failed', detail: 'Contraseña incorrecta' });
      const left = isLocked(user) ? 0 : Math.max(0, MAX_FAILED - (user.failedAttempts || 0));
      const extra = left > 0 && left <= 2 ? ` Quedan ${left} intento(s) antes del bloqueo.` : '';
      return { ok: false, error: genericError + extra };
    }

    await clearFailedLogin(user);

    if (user.totpEnabled && user.totpSecret) {
      pending2FAUser = { userId: user.id, remember: !!remember, ts: Date.now() };
      return { ok: true, requires2FA: true, user: sanitizeUser(user) };
    }

    return finalizeLogin(user, remember);
  }

  async function finalizeLogin(user, remember) {
    user.lastLoginAt = new Date().toISOString();
    user.updatedAt = user.lastLoginAt;
    await DB.put('users', user);
    await createSession(user, remember);
    await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.login', detail: 'Inicio de sesión correcto' });
    pending2FAUser = null;
    return { ok: true, requires2FA: false, user: sanitizeUser(user) };
  }

  /**
   * Paso 2 de login: código TOTP.
   */
  async function verify2FA(code) {
    if (!pending2FAUser) return { ok: false, error: 'No hay una verificación pendiente. Inicia sesión de nuevo.' };
    // Expirar el reto 2FA a los 5 minutos
    if (Date.now() - pending2FAUser.ts > 5 * 60 * 1000) {
      pending2FAUser = null;
      return { ok: false, error: 'La verificación ha caducado. Inicia sesión de nuevo.' };
    }
    const user = await DB.get('users', pending2FAUser.userId);
    if (!user || !user.active || !user.totpEnabled || !user.totpSecret) {
      pending2FAUser = null;
      return { ok: false, error: 'No se pudo completar la verificación.' };
    }
    await delay(250);
    const ok = await C.verifyTotp(user.totpSecret, code, 1);
    if (!ok) {
      await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.2fa_failed', detail: 'Código TOTP incorrecto' });
      return { ok: false, error: 'Código incorrecto o caducado. Inténtalo de nuevo.' };
    }
    const remember = pending2FAUser.remember;
    pending2FAUser = null;
    return finalizeLogin(user, remember);
  }

  function cancel2FA() { pending2FAUser = null; }
  function hasPending2FA() { return !!pending2FAUser; }

  // ---- Gestión de contraseña / 2FA ----
  async function changePassword(currentPassword, newPassword) {
    if (!currentUser) return { ok: false, error: 'Sesión no válida.' };
    const user = await DB.get('users', currentUser.id);
    if (!user) return { ok: false, error: 'Usuario no encontrado.' };
    const valid = await C.verifyPassword(String(currentPassword || ''), user);
    if (!valid) return { ok: false, error: 'La contraseña actual no es correcta.' };
    const check = validatePasswordStrength(newPassword);
    if (!check.ok) return { ok: false, error: check.error };
    const hp = await C.hashPassword(String(newPassword));
    user.passwordHash = hp.hash;
    user.passwordSalt = hp.salt;
    user.passwordIterations = hp.iterations;
    user.passwordAlgo = hp.algo;
    user.updatedAt = new Date().toISOString();
    await DB.put('users', user);
    await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.password_changed', detail: 'Contraseña actualizada' });
    return { ok: true };
  }

  function validatePasswordStrength(pw) {
    const p = String(pw || '');
    if (p.length < 8) return { ok: false, error: 'La nueva contraseña debe tener al menos 8 caracteres.' };
    if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p)) {
      return { ok: false, error: 'Debe incluir mayúsculas, minúsculas y números.' };
    }
    return { ok: true };
  }

  async function beginTotpSetup() {
    if (!currentUser) return { ok: false, error: 'Sesión no válida.' };
    const user = await DB.get('users', currentUser.id);
    const secret = C.generateTotpSecret();
    const uri = C.buildOtpAuthUri(secret, user.username, 'AuroraStays');
    // Guardamos provisionalmente en memoria; se confirma al verificar
    pending2FAUser = { setup: true, userId: user.id, secret, ts: Date.now() };
    return { ok: true, secret, uri, username: user.username };
  }

  async function confirmTotpSetup(code) {
    if (!pending2FAUser || !pending2FAUser.setup) return { ok: false, error: 'No hay una activación de 2FA en curso.' };
    if (Date.now() - pending2FAUser.ts > 10 * 60 * 1000) { pending2FAUser = null; return { ok: false, error: 'La activación ha caducado.' }; }
    const ok = await C.verifyTotp(pending2FAUser.secret, code, 1);
    if (!ok) return { ok: false, error: 'Código incorrecto. Comprueba la hora del dispositivo e inténtalo de nuevo.' };
    const user = await DB.get('users', pending2FAUser.userId);
    user.totpEnabled = true;
    user.totpSecret = pending2FAUser.secret;
    user.updatedAt = new Date().toISOString();
    await DB.put('users', user);
    await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.2fa_enabled', detail: '2FA TOTP activado' });
    currentUser = sanitizeUser(user);
    pending2FAUser = null;
    return { ok: true };
  }

  async function disableTotp(password) {
    if (!currentUser) return { ok: false, error: 'Sesión no válida.' };
    const user = await DB.get('users', currentUser.id);
    const valid = await C.verifyPassword(String(password || ''), user);
    if (!valid) return { ok: false, error: 'Contraseña incorrecta.' };
    user.totpEnabled = false;
    user.totpSecret = null;
    user.updatedAt = new Date().toISOString();
    await DB.put('users', user);
    await DB.logAudit({ userId: user.id, username: user.username, action: 'auth.2fa_disabled', detail: '2FA TOTP desactivado' });
    currentUser = sanitizeUser(user);
    return { ok: true };
  }

  // ---- Administración de usuarios (solo admin) ----
  async function listUsers() {
    const users = await DB.getAll('users');
    return users.map(u => ({
      id: u.id, username: u.username, name: u.name, email: u.email, role: u.role,
      active: !!u.active, totpEnabled: !!u.totpEnabled,
      lastLoginAt: u.lastLoginAt, createdAt: u.createdAt, lockedUntil: u.lockedUntil
    })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async function createUser(data) {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'Sin permisos.' };
    const username = normalizeUsername(data.username);
    const name = String(data.name || '').trim();
    const email = String(data.email || '').trim().toLowerCase();
    const role = String(data.role || 'reception');
    const password = String(data.password || '');
    if (!username || username.length < 3) return { ok: false, error: 'El usuario debe tener al menos 3 caracteres.' };
    if (!/^[a-z0-9._-]+$/.test(username)) return { ok: false, error: 'El usuario solo puede contener letras, números, punto, guion y guion bajo.' };
    if (!name) return { ok: false, error: 'El nombre es obligatorio.' };
    if (!ROLE_LABELS[role]) return { ok: false, error: 'Rol no válido.' };
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.ok) return { ok: false, error: pwCheck.error };
    const existing = await DB.getByIndex('users', 'username', username);
    if (existing) return { ok: false, error: 'Ese nombre de usuario ya existe.' };
    const hp = await C.hashPassword(password);
    const user = {
      id: C.randomId('usr_'),
      username, name, email, role,
      passwordHash: hp.hash, passwordSalt: hp.salt, passwordIterations: hp.iterations, passwordAlgo: hp.algo,
      totpEnabled: false, totpSecret: null, active: true,
      failedAttempts: 0, lockedUntil: null, lastLoginAt: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    await DB.put('users', user);
    await DB.logAudit({ userId: currentUser.id, username: currentUser.username, action: 'user.create', detail: `Usuario creado: ${username} (${role})` });
    return { ok: true, user: sanitizeUser(user) };
  }

  async function toggleUserActive(userId) {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'Sin permisos.' };
    if (userId === currentUser.id) return { ok: false, error: 'No puedes desactivar tu propia cuenta.' };
    const user = await DB.get('users', userId);
    if (!user) return { ok: false, error: 'Usuario no encontrado.' };
    user.active = !user.active;
    user.updatedAt = new Date().toISOString();
    await DB.put('users', user);
    if (!user.active) {
      // revocar sesiones
      const sessions = await DB.getAllByIndex('sessions', 'userId', user.id);
      for (const s of sessions) await DB.del('sessions', s.id);
    }
    await DB.logAudit({ userId: currentUser.id, username: currentUser.username, action: 'user.toggle_active', detail: `${user.username}: ${user.active ? 'activado' : 'desactivado'}` });
    return { ok: true, active: user.active };
  }

  async function resetUserPassword(userId, newPassword) {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'Sin permisos.' };
    const user = await DB.get('users', userId);
    if (!user) return { ok: false, error: 'Usuario no encontrado.' };
    const check = validatePasswordStrength(newPassword);
    if (!check.ok) return { ok: false, error: check.error };
    const hp = await C.hashPassword(newPassword);
    user.passwordHash = hp.hash; user.passwordSalt = hp.salt;
    user.passwordIterations = hp.iterations; user.passwordAlgo = hp.algo;
    user.failedAttempts = 0; user.lockedUntil = null;
    user.updatedAt = new Date().toISOString();
    await DB.put('users', user);
    await DB.logAudit({ userId: currentUser.id, username: currentUser.username, action: 'user.password_reset', detail: `Contraseña restablecida para ${user.username}` });
    return { ok: true };
  }

  function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

  window.AuroraAuth = {
    ROLE_LABELS, PERMISSIONS,
    roleLabel, can, canCurrent,
    getCurrentUser, getCurrentSession,
    restoreSession, login, verify2FA, cancel2FA, hasPending2FA, logout,
    listOwnSessions, revokeOtherSessions,
    changePassword, beginTotpSetup, confirmTotpSetup, disableTotp,
    listUsers, createUser, toggleUserActive, resetUserPassword,
    validatePasswordStrength
  };
})();