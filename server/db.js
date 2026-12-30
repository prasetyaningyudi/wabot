import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Folder data produksi; bisa dialihkan (mis. untuk test) lewat env WABOT_DATA_DIR
export const dataDir = process.env.WABOT_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'wabot.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS admin (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword TEXT NOT NULL,
    response TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    match_mode TEXT NOT NULL DEFAULT 'contains',
    media_type TEXT,
    media_name TEXT,
    media_file TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS message_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    direction TEXT NOT NULL,
    sender TEXT NOT NULL,
    body TEXT NOT NULL,
    matched_command_id INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

const adminCount = db.prepare('SELECT COUNT(*) AS c FROM admin').get().c;
if (adminCount === 0) {
  db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run(
    'admin',
    hashPassword('admin')
  );
}

// Migrasi: tabel commands lama belum punya kolom sort_order
const commandCols = db.prepare('PRAGMA table_info(commands)').all();
if (!commandCols.some((c) => c.name === 'sort_order')) {
  db.exec('ALTER TABLE commands ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE commands SET sort_order = id');
}
// Migrasi: mode pencocokan per QnA (contains | exact | word | prefix)
if (!commandCols.some((c) => c.name === 'match_mode')) {
  db.exec("ALTER TABLE commands ADD COLUMN match_mode TEXT NOT NULL DEFAULT 'contains'");
}
// Migrasi: balasan media (gambar/dokumen)
if (!commandCols.some((c) => c.name === 'media_type')) {
  db.exec('ALTER TABLE commands ADD COLUMN media_type TEXT');
  db.exec('ALTER TABLE commands ADD COLUMN media_name TEXT');
  db.exec('ALTER TABLE commands ADD COLUMN media_file TEXT');
}

// Folder media balasan QnA
export const mediaDir = path.join(dataDir, 'media');
fs.mkdirSync(mediaDir, { recursive: true });

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export default db;
