import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import db, { getSetting, setSetting, hashPassword, verifyPassword, mediaDir } from './db.js';
import {
  createSession,
  destroySession,
  getSessionUser,
  setSessionCookie,
  clearSessionCookie,
  getTokenFromReq,
  requireAuth,
} from './auth.js';
import { connect, disconnect, getStatus } from './baileys.js';
import { parseKeywords, normalizeKeyword, findDuplicateKeyword } from './keywords.js';

const router = Router();

// ---------- Auth ----------
router.post('/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const admin = db.prepare('SELECT * FROM admin LIMIT 1').get();
  if (!admin || username !== admin.username || !password) {
    return res.status(401).json({ error: 'Username atau password salah' });
  }
  if (!verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Username atau password salah' });
  }
  const token = createSession(admin.username);
  setSessionCookie(res, token);
  res.json({ username: admin.username });
});

router.post('/auth/logout', (req, res) => {
  destroySession(getTokenFromReq(req));
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  const user = getSessionUser(getTokenFromReq(req));
  if (!user) return res.status(401).json({ error: 'Belum login' });
  res.json(user);
});

router.post('/auth/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Password lama dan baru wajib diisi' });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'Password baru minimal 6 karakter' });
  }
  const admin = db.prepare('SELECT * FROM admin LIMIT 1').get();
  if (!admin || !verifyPassword(String(currentPassword), admin.password_hash)) {
    return res.status(401).json({ error: 'Password lama salah' });
  }
  if (String(currentPassword) === String(newPassword)) {
    return res.status(400).json({ error: 'Password baru harus beda dari password lama' });
  }
  db.prepare('UPDATE admin SET password_hash = ? WHERE id = ?').run(
    hashPassword(String(newPassword)),
    admin.id
  );
  // Cabut sesi lain — hanya sesi aktif request ini yang bertahan
  const token = getTokenFromReq(req);
  db.prepare('DELETE FROM sessions WHERE token != ?').run(token);
  res.json({ ok: true });
});

// ---------- Connection ----------
function connPayload() {
  return { ...getStatus(), enabled: getSetting('bot_enabled') !== '0' };
}

router.get('/connection', requireAuth, (req, res) => {
  res.json(connPayload());
});

router.post('/connection/connect', requireAuth, async (req, res) => {
  try {
    setSetting('bot_enabled', '1');
    await connect();
    res.json(connPayload());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/connection/disconnect', requireAuth, async (req, res) => {
  setSetting('bot_enabled', '0');
  await disconnect();
  res.json(connPayload());
});

// ---------- Commands ----------
const CMD_COLS =
  'id, keyword, response, is_active, sort_order, match_mode, media_type, media_name, created_at';
const MATCH_MODES = ['contains', 'exact', 'word', 'prefix'];
const MEDIA_MAX_BYTES = 20 * 1024 * 1024; // 20MB hasil decode

const MEDIA_MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

// Simpan media base64 → file di mediaDir. Return { type, name, file } atau null (media kosong).
// Throw Error dengan pesan user-friendly jika validasi gagal.
function saveMedia(media, commandId) {
  if (!media || !media.dataUrl) return null;
  const m = /^data:([\w./+-]+);base64,(.+)$/s.exec(String(media.dataUrl));
  if (!m || !MEDIA_MIME_EXT[m[1]]) {
    throw new Error('Format media tidak didukung (gambar/jpeg/png/gif/webp atau pdf/doc/docx/xls/xlsx)');
  }
  const mime = m[1];
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length === 0) throw new Error('File media kosong');
  if (buf.length > MEDIA_MAX_BYTES) throw new Error('File media maksimal 20MB');
  const ext = MEDIA_MIME_EXT[mime];
  const original = String(media.name || `media.${ext}`).replace(/[^\w.\- ]+/g, '_');
  const file = `${commandId}_${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(mediaDir, file), buf);
  return {
    type: mime.startsWith('image/') ? 'image' : 'document',
    name: original.slice(0, 120) || `file.${ext}`,
    file,
  };
}

function removeMediaFile(file) {
  if (!file) return;
  try {
    fs.rmSync(path.join(mediaDir, file), { force: true });
  } catch {}
}

router.get('/commands', requireAuth, (req, res) => {
  const rows = db
    .prepare(`SELECT ${CMD_COLS} FROM commands ORDER BY sort_order ASC, id ASC`)
    .all();
  res.json(rows);
});

router.get('/commands/:id/media', requireAuth, (req, res) => {
  const row = db.prepare('SELECT media_file, media_name, media_type FROM commands WHERE id = ?').get(Number(req.params.id));
  if (!row?.media_file) return res.status(404).json({ error: 'Media tidak ditemukan' });
  const file = path.join(mediaDir, row.media_file);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'File media hilang' });
  const ext = path.extname(row.media_file).slice(1);
  const mime =
    row.media_type === 'image'
      ? `image/${ext === 'jpg' ? 'jpeg' : ext}`
      : ext === 'pdf'
        ? 'application/pdf'
        : 'application/octet-stream';
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(row.media_name || 'media')}"`);
  fs.createReadStream(file).pipe(res);
});

router.post('/commands', requireAuth, (req, res) => {
  const { keyword, response = '', is_active = 1, match_mode = 'contains', media } = req.body || {};
  const normKeyword = normalizeKeyword(keyword);
  const normResponse = String(response);
  if (!normKeyword || (!normResponse.trim() && !media)) {
    return res.status(400).json({ error: 'Keyword dan balasan (teks atau media) wajib diisi' });
  }
  if (!MATCH_MODES.includes(match_mode)) {
    return res.status(400).json({ error: 'Mode pencocokan tidak valid' });
  }
  const dup = findDuplicateKeyword(normKeyword);
  if (dup) {
    return res.status(400).json({ error: `Keyword "${dup}" sudah ada` });
  }
  const nextOrder =
    (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM commands').get().m || 0) + 1;
  const info = db
    .prepare(
      `INSERT INTO commands (keyword, response, is_active, sort_order, match_mode, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(normKeyword, normResponse, is_active ? 1 : 0, nextOrder, match_mode, Date.now());
  const id = Number(info.lastInsertRowid);
  try {
    const saved = saveMedia(media, id);
    if (saved) {
      db.prepare('UPDATE commands SET media_type = ?, media_name = ?, media_file = ? WHERE id = ?').run(
        saved.type,
        saved.name,
        saved.file,
        id
      );
    }
  } catch (err) {
    db.prepare('DELETE FROM commands WHERE id = ?').run(id);
    return res.status(400).json({ error: err.message });
  }
  res.status(201).json(db.prepare(`SELECT ${CMD_COLS} FROM commands WHERE id = ?`).get(id));
});

router.post('/commands/bulk', requireAuth, (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : null;
  if (!items || items.length === 0) {
    return res.status(400).json({ error: 'Tidak ada baris untuk disimpan' });
  }

  const seen = new Set();
  const toInsert = [];
  const skipped = [];

  items.forEach((item, i) => {
    const keyword = normalizeKeyword(item?.keyword);
    const response = String(item?.response ?? '').trim();
    const line = i + 1;
    if (!keyword || !response) {
      skipped.push({ line, keyword: keyword || '(kosong)', reason: 'Keyword/balasan kosong' });
      return;
    }
    const kws = parseKeywords(keyword);
    const dupKw = kws.find(
      (k) => seen.has(k.toLowerCase()) || findDuplicateKeyword(k)
    );
    if (dupKw) {
      skipped.push({ line, keyword, reason: `Duplikat: "${dupKw}"` });
      return;
    }
    kws.forEach((k) => seen.add(k.toLowerCase()));
    toInsert.push({
      keyword,
      response,
      is_active: item.is_active === 0 || item.is_active === false ? 0 : 1,
      match_mode: MATCH_MODES.includes(item.match_mode) ? item.match_mode : 'contains',
    });
  });

  let order =
    (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM commands').get().m || 0);
  const insert = db.prepare(
    'INSERT INTO commands (keyword, response, is_active, sort_order, match_mode, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const created = [];
  db.exec('BEGIN');
  try {
    for (const item of toInsert) {
      order += 1;
      const info = insert.run(
        item.keyword,
        item.response,
        item.is_active,
        order,
        item.match_mode,
        Date.now()
      );
      created.push(db.prepare(`SELECT ${CMD_COLS} FROM commands WHERE id = ?`).get(info.lastInsertRowid));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }

  res.status(201).json({ created, skipped });
});

router.put('/commands/reorder', requireAuth, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : null;
  if (!ids || ids.length === 0) {
    return res.status(400).json({ error: 'Daftar id kosong' });
  }
  const update = db.prepare('UPDATE commands SET sort_order = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    ids.forEach((id, i) => update.run(i + 1, id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }
  res.json(db.prepare(`SELECT ${CMD_COLS} FROM commands ORDER BY sort_order ASC, id ASC`).all());
});

router.put('/commands/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM commands WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Command tidak ditemukan' });
  const {
    keyword = existing.keyword,
    response = existing.response,
    is_active = existing.is_active,
    match_mode = existing.match_mode,
    media, // { dataUrl, name } ganti media | null hapus media | undefined tidak diubah
  } = req.body || {};
  const normKeyword = normalizeKeyword(keyword);
  const normResponse = String(response);
  const willHaveMedia = media === null ? false : media ? true : !!existing.media_file;
  if (!normKeyword || (!normResponse.trim() && !willHaveMedia)) {
    return res.status(400).json({ error: 'Keyword dan balasan (teks atau media) wajib diisi' });
  }
  if (!MATCH_MODES.includes(match_mode)) {
    return res.status(400).json({ error: 'Mode pencocokan tidak valid' });
  }
  const dup = findDuplicateKeyword(normKeyword, id);
  if (dup) {
    return res.status(400).json({ error: `Keyword "${dup}" sudah ada` });
  }

  let newMedia = null;
  if (media) {
    try {
      newMedia = saveMedia(media, id);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }

  db.prepare(
    'UPDATE commands SET keyword = ?, response = ?, is_active = ?, match_mode = ? WHERE id = ?'
  ).run(normKeyword, normResponse, is_active ? 1 : 0, match_mode, id);

  if (media === null) {
    removeMediaFile(existing.media_file);
    db.prepare(
      'UPDATE commands SET media_type = NULL, media_name = NULL, media_file = NULL WHERE id = ?'
    ).run(id);
  } else if (newMedia) {
    removeMediaFile(existing.media_file);
    db.prepare(
      'UPDATE commands SET media_type = ?, media_name = ?, media_file = ? WHERE id = ?'
    ).run(newMedia.type, newMedia.name, newMedia.file, id);
  }
  res.json(db.prepare(`SELECT ${CMD_COLS} FROM commands WHERE id = ?`).get(id));
});

router.delete('/commands/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT media_file FROM commands WHERE id = ?').get(Number(req.params.id));
  const info = db.prepare('DELETE FROM commands WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Command tidak ditemukan' });
  removeMediaFile(existing?.media_file);
  res.json({ ok: true });
});

// ---------- Fallback ----------
router.get('/fallback', requireAuth, (req, res) => {
  res.json({ response: getSetting('fallback_response') || '' });
});

router.put('/fallback', requireAuth, (req, res) => {
  const { response = '' } = req.body || {};
  setSetting('fallback_response', response);
  res.json({ response });
});

// ---------- Logs ----------
const LOG_MODES = ['all', 'matched', 'off'];

router.get('/log-mode', requireAuth, (req, res) => {
  res.json({ mode: getSetting('log_mode') || 'all' });
});

router.put('/log-mode', requireAuth, (req, res) => {
  const { mode } = req.body || {};
  if (!LOG_MODES.includes(mode)) {
    return res.status(400).json({ error: 'Mode tidak valid' });
  }
  setSetting('log_mode', mode);
  res.json({ mode });
});

// ---------- Cooldown balasan ----------
router.get('/cooldown', requireAuth, (req, res) => {
  res.json({ seconds: Number(getSetting('reply_cooldown') ?? 5) });
});

router.put('/cooldown', requireAuth, (req, res) => {
  const seconds = Number(req.body?.seconds);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3600) {
    return res.status(400).json({ error: 'Cooldown harus bilangan bulat 0–3600 detik' });
  }
  setSetting('reply_cooldown', String(seconds));
  res.json({ seconds });
});

router.delete('/logs', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM message_logs').run();
  res.json({ deleted: Number(info.changes) || 0 });
});

router.get('/logs', requireAuth, (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const direction = ['incoming', 'outgoing'].includes(req.query.direction)
    ? req.query.direction
    : null;
  const search = (req.query.search || '').trim();

  const where = [];
  const params = [];
  if (direction) {
    where.push('direction = ?');
    params.push(direction);
  }
  if (search) {
    where.push('(sender LIKE ? OR body LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = db.prepare(`SELECT COUNT(*) AS c FROM message_logs ${whereSql}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT id, direction, sender, body, matched_command_id, created_at
       FROM message_logs ${whereSql}
       ORDER BY id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, (page - 1) * limit);

  res.json({ rows, total, page, limit });
});

// ---------- Dashboard ----------
router.get('/dashboard', requireAuth, (req, res) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const ts = startOfDay.getTime();

  const todayIncoming = db
    .prepare("SELECT COUNT(*) AS c FROM message_logs WHERE direction = 'incoming' AND created_at >= ?")
    .get(ts).c;
  const todayOutgoing = db
    .prepare("SELECT COUNT(*) AS c FROM message_logs WHERE direction = 'outgoing' AND created_at >= ?")
    .get(ts).c;
  const totalCommands = db.prepare('SELECT COUNT(*) AS c FROM commands').get().c;
  const activeCommands = db
    .prepare('SELECT COUNT(*) AS c FROM commands WHERE is_active = 1')
    .get().c;
  const topCommands = db
    .prepare(
      `SELECT c.keyword AS keyword, COUNT(l.id) AS uses
       FROM message_logs l
       JOIN commands c ON c.id = l.matched_command_id
       WHERE l.direction = 'incoming'
       GROUP BY c.id
       ORDER BY uses DESC LIMIT 5`
    )
    .all();

  res.json({
    status: getStatus(),
    todayIncoming,
    todayOutgoing,
    totalCommands,
    activeCommands,
    topCommands,
  });
});

export default router;
