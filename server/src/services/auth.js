import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { newId, now, AppError, parseJson } from '../lib/util.js';

const scryptAsync = promisify(scrypt);
const SESSION_DAYS = 30;
const hashToken = (t) => createHash('sha256').update(t).digest('hex');
const SCRYPT = { N: 16384, r: 8, p: 1 };

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64, SCRYPT);
  return ['scrypt', salt.toString('hex'), key.toString('hex')].join(':');
}
async function verifyPassword(password, stored) {
  const [, saltHex, keyHex] = stored.split(':');
  const key = await scryptAsync(password, Buffer.from(saltHex, 'hex'), 64, SCRYPT);
  const expected = Buffer.from(keyHex, 'hex');
  return expected.length === key.length && timingSafeEqual(expected, key);
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id, email: row.email, name: row.name, role: row.role,
    preferences: parseJson(row.preferences, {}), settings: parseJson(row.settings, {}),
    createdAt: row.created_at,
  };
}

export function authService(db) {
  const createSession = (userId) => {
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(hashToken(token), userId, now(), expires);
    return { token, expires };
  };

  const svc = {
    async register({ email, name, password }) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(400, 'invalid_email', 'Enter a valid email address.');
      if (password.length < 8) throw new AppError(400, 'weak_password', 'Password must be at least 8 characters.');
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new AppError(409, 'email_taken', 'An account with this email already exists.');
      const id = newId('usr');
      const ts = now();
      const isFirst = !db.prepare('SELECT 1 FROM users LIMIT 1').get();
      db.prepare('INSERT INTO users (id, email, name, password_hash, role, preferences, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, email, name, await hashPassword(password), isFirst ? 'admin' : 'member', JSON.stringify({ mode: 'simple' }), '{}', ts, ts);
      return { user: svc.getUser(id), session: createSession(id) };
    },
    async login({ email, password }) {
      const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      // Always run a hash so response time does not reveal whether the email exists.
      const ok = row ? await verifyPassword(password, row.password_hash) : (await hashPassword(password), false);
      if (!ok) throw new AppError(401, 'invalid_credentials', 'Email or password is incorrect.');
      return { user: publicUser(row), session: createSession(row.id) };
    },
    logout(token) { if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token)); },
    userForToken(token) {
      if (!token) return null;
      const row = db.prepare('SELECT u.*, s.expires_at AS s_exp FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').get(hashToken(token));
      if (!row) return null;
      if (row.s_exp < now()) { svc.logout(token); return null; }
      return publicUser(row);
    },
    getUser(id) { return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)); },
    updateProfile(id, { name, preferences, settings }) {
      const cur = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      db.prepare('UPDATE users SET name = ?, preferences = ?, settings = ?, updated_at = ? WHERE id = ?').run(
        name ?? cur.name,
        JSON.stringify({ ...parseJson(cur.preferences, {}), ...(preferences ?? {}) }),
        JSON.stringify({ ...parseJson(cur.settings, {}), ...(settings ?? {}) }),
        now(), id);
      return svc.getUser(id);
    },
    async changePassword(id, current, next) {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!(await verifyPassword(current, row.password_hash))) throw new AppError(400, 'invalid_credentials', 'Current password is incorrect.');
      if (next.length < 8) throw new AppError(400, 'weak_password', 'Password must be at least 8 characters.');
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(await hashPassword(next), now(), id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    },
    purgeExpired() { db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now()); },
  };
  return svc;
}
