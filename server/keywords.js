// Helper keyword multi (dipisah koma) untuk QnA
import db from './db.js';

export function parseKeywords(str) {
  return String(str ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeKeyword(str) {
  return parseKeywords(str).join(', ');
}

export function findDuplicateKeyword(keyword, excludeId = null) {
  const incoming = parseKeywords(keyword).map((k) => k.toLowerCase());
  if (incoming.length === 0) return null;
  const rows = db.prepare('SELECT id, keyword FROM commands').all();
  for (const row of rows) {
    if (row.id === excludeId) continue;
    const existing = parseKeywords(row.keyword).map((k) => k.toLowerCase());
    const hit = incoming.find((k) => existing.includes(k));
    if (hit) return hit;
  }
  return null;
}
