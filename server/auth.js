import crypto from 'node:crypto';
import db from './db.js';

const COOKIE_NAME = 'sid';

export function createSession(username) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, created_at) VALUES (?, ?)').run(token, Date.now());
  return token;
}

export function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function getSessionUser(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT a.username AS username FROM sessions s
       JOIN admin a ON a.id = (SELECT id FROM admin LIMIT 1)
       WHERE s.token = ?`
    )
    .get(token);
  return row ? { username: row.username } : null;
}

export function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME);
}

export function getTokenFromReq(req) {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE_NAME) return rest.join('=');
  }
  return null;
}

export function requireAuth(req, res, next) {
  const user = getSessionUser(getTokenFromReq(req));
  if (!user) return res.status(401).json({ error: 'Belum login' });
  req.user = user;
  next();
}
