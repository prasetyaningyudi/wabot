import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import makeWASocket, {
  useSqliteAuthState,
  useMultiFileAuthState,
  migrateAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import db, { getSetting, dataDir } from './db.js';
import { parseKeywords } from './keywords.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const authDbPath = path.join(dataDir, 'auth.db');
const legacyAuthDir = path.join(__dirname, 'auth');

const state = {
  status: 'disconnected', // disconnected | qr | connecting | connected
  qr: null,
  user: null,
};

const listeners = new Set();
let sock = null;
let shouldReconnect = false;
let authHandle = null;

const recentAutoReplies = [];

// Cooldown balasan per pengirim (anti-spam)
const lastReplyAt = new Map();

function isOnCooldown(senderKey) {
  const cooldownSec = Number(getSetting('reply_cooldown') ?? 5);
  if (cooldownSec <= 0) return false;
  const last = lastReplyAt.get(senderKey);
  if (!last) return false;
  const elapsed = Date.now() - last;
  if (elapsed >= cooldownSec * 1000) {
    lastReplyAt.delete(senderKey);
    return false;
  }
  return true;
}

function rememberAutoReply(jid, text) {
  recentAutoReplies.push({ jid, text, ts: Date.now() });
  const cutoff = Date.now() - 60_000;
  while (recentAutoReplies.length > 50) recentAutoReplies.shift();
  for (let i = recentAutoReplies.length - 1; i >= 0; i--) {
    if (recentAutoReplies[i].ts < cutoff) recentAutoReplies.splice(i, 1);
  }
}

function isRecentAutoReply(jid, text) {
  return recentAutoReplies.some((r) => r.jid === jid && r.text === text);
}

export function onStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function broadcast() {
  const payload = { type: 'status', ...state };
  for (const fn of listeners) {
    try {
      fn(payload);
    } catch {}
  }
}

export function getStatus() {
  return { ...state };
}

// Di v7 pengirim bisa berupa JID LID (@lid); utamakan bentuk nomor telepon untuk tampilan log.
function displayJid(primary, alt) {
  const candidates = [alt, primary].filter(Boolean);
  const pn = candidates.find((j) => j.endsWith('@s.whatsapp.net'));
  return (pn || primary || '').split('@')[0];
}

function extractText(msg) {
  const m = msg?.message;
  if (!m) return null;
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    null
  );
}

export function findReply(text) {
  const lower = text.toLowerCase();
  const rows = db
    .prepare('SELECT id, keyword, response FROM commands WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  for (const row of rows) {
    const kws = parseKeywords(row.keyword);
    if (kws.some((kw) => lower.includes(kw.toLowerCase()))) return row;
  }
  return null;
}

async function handleMessage(msg) {
  if (!msg.message) return;
  const jid = msg.key.remoteJid;
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return;

  const text = extractText(msg);
  const body = text || '[media/pesan non-teks]';
  const chatDisplay = displayJid(jid, msg.key.remoteJidAlt);
  const logMode = getSetting('log_mode') || 'all';

  if (msg.key.fromMe) {
    if (logMode !== 'all') return;
    if (isRecentAutoReply(jid, text || body)) return;
    db.prepare(
      'INSERT INTO message_logs (direction, sender, body, matched_command_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('outgoing', chatDisplay, body, null, Date.now());
    return;
  }

  const isGroup = !!msg.key.participant;
  const sender = displayJid(
    isGroup ? msg.key.participant : jid,
    isGroup ? msg.key.participantAlt : msg.key.remoteJidAlt
  );
  const matched = text ? findReply(text) : null;
  const shouldLog = logMode === 'all' || (logMode === 'matched' && !!matched);

  if (shouldLog) {
    db.prepare(
      'INSERT INTO message_logs (direction, sender, body, matched_command_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('incoming', sender, body, matched ? matched.id : null, Date.now());
  }

  const reply = matched ? matched.response : getSetting('fallback_response');
  if (reply && sock) {
    const senderKey = isGroup ? msg.key.participant : jid;
    if (isOnCooldown(senderKey)) return;
    try {
      await sock.sendMessage(jid, { text: reply });
      lastReplyAt.set(senderKey, Date.now());
      rememberAutoReply(jid, reply);
      if (shouldLog) {
        db.prepare(
          'INSERT INTO message_logs (direction, sender, body, matched_command_id, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run('outgoing', chatDisplay, reply, matched ? matched.id : null, Date.now());
      }
    } catch (err) {
      console.error('Gagal kirim balasan:', err.message);
    }
  }
}

async function migrateLegacyAuth() {
  if (fs.existsSync(authDbPath)) return;
  if (!fs.existsSync(path.join(legacyAuthDir, 'creds.json'))) return;

  try {
    const from = await useMultiFileAuthState(legacyAuthDir);
    const to = await useSqliteAuthState({ dbPath: authDbPath, driver: 'node:sqlite' });
    const result = await migrateAuthState({ from: from.state, to: to.state });
    await to.saveCreds();
    await to.close();
    fs.renameSync(legacyAuthDir, `${legacyAuthDir}.migrated`);
    console.log(
      `Migrasi auth lama -> SQLite: verified=${result.verified}` +
        (result.warnings.length ? `, warnings=${result.warnings.join('; ')}` : '')
    );
  } catch (err) {
    console.error('Migrasi auth lama gagal:', err.message);
  }
}

async function closeAuth() {
  if (authHandle) {
    try {
      await authHandle.close();
    } catch {}
    authHandle = null;
  }
}

function clearAuthFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(authDbPath + suffix, { force: true });
  }
}

async function start() {
  state.status = 'connecting';
  state.qr = null;
  broadcast();

  await migrateLegacyAuth();
  await closeAuth();
  authHandle = await useSqliteAuthState({ dbPath: authDbPath, driver: 'node:sqlite' });
  const { state: authState, saveCreds } = authHandle;
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: authState,
    printQRInTerminal: false,
    logger: pino({ level: 'silent' }),
    browser: ['WA Bot Admin', 'Chrome', '1.0.0'],
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      state.status = 'qr';
      state.qr = await QRCode.toDataURL(qr, { margin: 1, width: 280 });
      broadcast();
    }

    if (connection === 'open') {
      state.status = 'connected';
      state.qr = null;
      state.user = sock.user
        ? { id: sock.user.id, name: sock.user.name || sock.user.verifiedName || '' }
        : null;
      broadcast();
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      state.status = 'disconnected';
      state.qr = null;
      state.user = null;
      broadcast();

      if (loggedOut) {
        shouldReconnect = false;
        await closeAuth();
        clearAuthFiles();
      } else if (shouldReconnect) {
        setTimeout(() => {
          if (shouldReconnect) start().catch((err) => console.error(err));
        }, 1500);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') return;
    for (const msg of messages) {
      try {
        await handleMessage(msg);
      } catch (err) {
        console.error('Gagal proses pesan:', err.message);
      }
    }
  });
}

export async function connect() {
  if (state.status === 'connected' || state.status === 'qr' || state.status === 'connecting') {
    return getStatus();
  }
  shouldReconnect = true;
  await start();
  return getStatus();
}

export async function disconnect() {
  shouldReconnect = false;
  if (sock) {
    try {
      await sock.end(undefined);
    } catch {}
    sock = null;
  }
  await closeAuth();
  state.status = 'disconnected';
  state.qr = null;
  state.user = null;
  broadcast();
  return getStatus();
}
