'use strict';
const crypto = require('crypto');
const { db, now } = require('./db');

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, s, 64).toString('hex');
  return { hash, salt: s };
}

function verifyPassword(password, hash, salt) {
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const SESSION_DAYS = 7;

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 864e5);
  await db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(token, userId, created.toISOString(), expires.toISOString());
  return token;
}

async function destroySession(token) {
  await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

async function pruneSessions() {
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
}

function parseCookies(header = '') {
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

const PUBLIC_USER_COLS = 'id, name, email, role, phone, unit, zone_id, active, created_at';

async function userFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies.aqua_session || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const session = await db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) return null;
  if (new Date(session.expires_at) < new Date()) {
    await destroySession(token);
    return null;
  }
  const user = await db.prepare(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ? AND active = 1`).get(session.user_id);
  if (!user) return null;
  user.token = token;
  return user;
}

async function requireAuth(req, res, next) {
  const user = await userFromRequest(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  req.user = user;
  next();
}

function requireRole(...roles) {
  return async (req, res, next) => {
    if (!req.user) req.user = await userFromRequest(req);   // allow role checks without requireAuth first
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions for this action' });
    next();
  };
}

async function audit(userId, action, entity, entityId, detail) {
  await db.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?,?)')
    .run(userId || null, action, entity, entityId != null ? String(entityId) : null,
      detail ? (typeof detail === 'string' ? detail : JSON.stringify(detail)) : null, now());
}

module.exports = {
  hashPassword, verifyPassword, createSession, destroySession, pruneSessions,
  parseCookies, userFromRequest, requireAuth, requireRole, audit, PUBLIC_USER_COLS
};
