import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const emptyForm = { keyword: '', response: '', match_mode: 'contains' };

const MATCH_MODES = [
  { value: 'contains', label: 'Mengandung (contains)', hint: 'Pesan mengandung keyword di mana pun' },
  { value: 'exact', label: 'Persis (exact)', hint: 'Pesan sama persis dengan keyword' },
  { value: 'word', label: 'Kata utuh (word)', hint: 'Keyword harus jadi kata utuh (bukan bagian kata)' },
  { value: 'prefix', label: 'Di awal (prefix)', hint: 'Keyword harus di awal pesan' },
];

// Pisah keyword berdempetan koma → array (trim + buang kosong)
function parseKeywords(str) {
  return String(str ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Cerminan matchKeyword server (baileys.js)
function matchKeyword(lowerText, kw, mode) {
  switch (mode) {
    case 'exact':
      return lowerText === kw;
    case 'word':
      return new RegExp(`\\b${escapeRegex(kw)}\\b`).test(lowerText);
    case 'prefix':
      return lowerText.startsWith(kw);
    default:
      return lowerText.includes(kw);
  }
}

// Cerminan renderTemplate server — konteks dummy untuk simulator
function renderTemplate(text, ctx) {
  return String(text).replace(/\{(\w+)\}/g, (m, key) =>
    Object.prototype.hasOwnProperty.call(ctx, key) ? ctx[key] : m
  );
}

const SIM_CTX = {
  nama: 'Budi',
  waktu: new Date().toLocaleString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }),
  chat: 'Grup Contoh',
  pesan: '',
};

function Modal({ title, onClose, children }) {
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Commands() {
  const [rows, setRows] = useState([]);
  const [fallback, setFallback] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const [modal, setModal] = useState(null); // {type:'form'|'bulk'|'delete', ...}
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState('');

  const [bulkText, setBulkText] = useState('');
  const [bulkError, setBulkError] = useState('');

  const [importData, setImportData] = useState(null); // parsed JSON hasil file
  const [importError, setImportError] = useState('');
  const [importRestoreFb, setImportRestoreFb] = useState(true);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [testText, setTestText] = useState('');

  const [cooldown, setCooldown] = useState('5');
  const [cooldownBusy, setCooldownBusy] = useState(false);

  // Media form: dataUrl baru (null = tidak ada perubahan), hapusMedia = flag hapus
  const [mediaData, setMediaData] = useState(null); // { dataUrl, name } | null
  const [mediaExisting, setMediaExisting] = useState(null); // { type, name } dari server
  const [removeMedia, setRemoveMedia] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);

  const load = async () => {
    try {
      const [cmds, fb, cd] = await Promise.all([
        api.get('/commands'),
        api.get('/fallback'),
        api.get('/cooldown'),
      ]);
      setRows(cmds);
      setFallback(fb.response);
      setCooldown(String(cd.seconds));
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const flash = (msg) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const fail = (msg) => {
    setNotice('');
    setError(msg);
    setTimeout(() => setError(''), 6000);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'active' && !r.is_active) return false;
      if (filter === 'inactive' && r.is_active) return false;
      if (q && !r.keyword.toLowerCase().includes(q) && !r.response.toLowerCase().includes(q))
        return false;
      return true;
    });
  }, [rows, search, filter]);

  const hasQuery = search.trim() !== '' || filter !== 'all';

  const matchTest = useMemo(() => {
    const text = testText.trim().toLowerCase();
    if (!text) return null;
    const hit = rows.find(
      (r) =>
        r.is_active &&
        parseKeywords(r.keyword).some((kw) => matchKeyword(text, kw.toLowerCase(), r.match_mode))
    );
    if (!hit) return { type: 'fallback' };
    const ctx = { ...SIM_CTX, pesan: testText };
    const rendered = renderTemplate(hit.response, ctx);
    const hasMedia = !!hit.media_type;
    return { type: 'match', row: hit, rendered, hasMedia };
  }, [testText, rows]);

  const resetMedia = () => {
    setMediaData(null);
    setMediaExisting(null);
    setRemoveMedia(false);
  };

  const openAdd = () => {
    setForm(emptyForm);
    setEditingId(null);
    setFormError('');
    resetMedia();
    setModal({ type: 'form' });
  };

  const openEdit = (row) => {
    setForm({
      keyword: row.keyword,
      response: row.response,
      match_mode: row.match_mode || 'contains',
    });
    setEditingId(row.id);
    setFormError('');
    setMediaData(null);
    setRemoveMedia(false);
    setMediaExisting(
      row.media_type ? { type: row.media_type, name: row.media_name, id: row.id } : null
    );
    setModal({ type: 'form' });
  };

  const onPickMedia = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setFormError('File maksimal 15MB.');
      return;
    }
    setMediaBusy(true);
    setFormError('');
    const reader = new FileReader();
    reader.onload = () => {
      setMediaData({ dataUrl: reader.result, name: file.name });
      setRemoveMedia(false);
      setMediaBusy(false);
    };
    reader.onerror = () => {
      setFormError('Gagal membaca file.');
      setMediaBusy(false);
    };
    reader.readAsDataURL(file);
  };

  const clearPickedMedia = () => setMediaData(null);

  const save = async (e) => {
    e.preventDefault();
    const keyword = form.keyword
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
    const willHaveMedia = removeMedia ? false : mediaData ? true : !!mediaExisting;
    if (!keyword || (!form.response.trim() && !willHaveMedia)) {
      setFormError('Keyword dan balasan (teks atau media) wajib diisi.');
      return;
    }
    const newKws = parseKeywords(keyword).map((k) => k.toLowerCase());
    const dupRow = rows.find(
      (r) =>
        r.id !== editingId &&
        parseKeywords(r.keyword).some((ek) => newKws.includes(ek.toLowerCase()))
    );
    if (dupRow) {
      const dupKw = newKws.find((k) =>
        parseKeywords(dupRow.keyword).some((ek) => ek.toLowerCase() === k)
      );
      setFormError(`Keyword "${dupKw}" sudah dipakai. Pilih kata lain.`);
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const payload = { ...form, keyword };
      if (editingId) {
        if (removeMedia) payload.media = null;
        else if (mediaData) payload.media = mediaData;
        await api.put(`/commands/${editingId}`, payload);
        flash('Command diperbarui.');
      } else {
        if (mediaData) payload.media = mediaData;
        await api.post('/commands', payload);
        flash('Command ditambahkan.');
      }
      setModal(null);
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (row) => {
    try {
      await api.put(`/commands/${row.id}`, { is_active: row.is_active ? 0 : 1 });
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, is_active: r.is_active ? 0 : 1 } : r))
      );
    } catch (e) {
      fail(e.message);
    }
  };

  const move = async (row, dir) => {
    const idx = rows.findIndex((r) => r.id === row.id);
    const j = idx + dir;
    if (j < 0 || j >= rows.length) return;
    const ids = [...rows.map((r) => r.id)];
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    try {
      setRows(await api.put('/commands/reorder', { ids }));
    } catch (e) {
      fail(e.message);
    }
  };

  const confirmDelete = async () => {
    const row = modal.row;
    setBusy(true);
    try {
      await api.del(`/commands/${row.id}`);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setModal(null);
      flash(`Command "${row.keyword}" dihapus.`);
    } catch (e) {
      fail(e.message);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const bulkPreview = useMemo(() => {
    const lines = bulkText.split('\n').map((l) => l.trim()).filter(Boolean);
    const seen = new Set();
    let valid = 0;
    let dup = 0;
    for (const line of lines) {
      const [kw, ...rest] = line.split('|');
      const kws = parseKeywords(kw);
      const response = rest.join('|').trim();
      if (kws.length === 0 || !response) continue;
      const hasDup = kws.some((k) => {
        const lower = k.toLowerCase();
        if (seen.has(lower)) return true;
        if (rows.some((r) => parseKeywords(r.keyword).some((ek) => ek.toLowerCase() === lower)))
          return true;
        return false;
      });
      if (hasDup) {
        dup += 1;
      } else {
        kws.forEach((k) => seen.add(k.toLowerCase()));
        valid += 1;
      }
    }
    return { total: lines.length, valid, dup };
  }, [bulkText, rows]);

  const saveBulk = async () => {
    const items = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [kw, ...rest] = line.split('|');
        return { keyword: parseKeywords(kw).join(', '), response: rest.join('|').trim() };
      });
    if (items.length === 0) {
      setBulkError('Tidak ada baris untuk disimpan.');
      return;
    }
    setBusy(true);
    setBulkError('');
    try {
      const res = await api.post('/commands/bulk', { items });
      await load();
      setModal(null);
      setBulkText('');
      const skippedNote = res.skipped.length
        ? `, ${res.skipped.length} baris dilewati (duplikat/kosong)`
        : '';
      flash(`${res.created.length} command tersimpan${skippedNote}.`);
    } catch (e) {
      setBulkError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const doExport = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      fallback,
      commands: rows.map((r) => ({
        keyword: r.keyword,
        response: r.response,
        is_active: r.is_active,
        match_mode: r.match_mode || 'contains',
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wabot-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash(`Ekspor ${rows.length} command.`);
  };

  const importPreview = useMemo(() => {
    if (!importData) return null;
    const items = importData.commands;
    const seen = new Set();
    let baru = 0;
    let dup = 0;
    for (const c of items) {
      const kws = parseKeywords(c.keyword);
      const hasDup = kws.some((k) => {
        const lower = k.toLowerCase();
        if (seen.has(lower)) return true;
        if (rows.some((r) => parseKeywords(r.keyword).some((ek) => ek.toLowerCase() === lower)))
          return true;
        return false;
      });
      if (hasDup) dup += 1;
      else {
        kws.forEach((k) => seen.add(k.toLowerCase()));
        baru += 1;
      }
    }
    return { total: items.length, baru, dup, fallback: importData.fallback || '' };
  }, [importData, rows]);

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setImportError('');
    setImportData(null);
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.commands)) throw new Error('Format tidak valid: commands tidak ada');
      const clean = data.commands
        .filter((c) => c && String(c.keyword ?? '').trim() && String(c.response ?? '').trim())
        .map((c) => ({
          keyword: parseKeywords(c.keyword).join(', '),
          response: String(c.response),
          is_active: c.is_active === 0 || c.is_active === false ? 0 : 1,
          match_mode: ['contains', 'exact', 'word', 'prefix'].includes(c.match_mode)
            ? c.match_mode
            : 'contains',
        }));
      if (clean.length === 0 && !data.fallback) throw new Error('File tidak berisi command/fallback');
      setImportData({ commands: clean, fallback: String(data.fallback || '') });
    } catch (err) {
      setImportError(`Gagal membaca file: ${err.message}`);
    }
  };

  const applyImport = async (mode) => {
    setBusy(true);
    setImportError('');
    try {
      if (mode === 'replace') {
        for (const r of rows) {
          await api.del(`/commands/${r.id}`);
        }
      }
      const res = await api.post('/commands/bulk', { items: importData.commands });
      if (importRestoreFb && importData.fallback) {
        await api.put('/fallback', { response: importData.fallback });
      }
      await load();
      setModal(null);
      setImportData(null);
      const note =
        mode === 'replace'
          ? `Data diganti: ${res.created.length} command dipulihkan`
          : `${res.created.length} command ditambahkan, ${res.skipped.length} dilewati`;
      flash(`${note}${importRestoreFb && importData.fallback ? ' + balasan default' : ''}.`);
    } catch (e) {
      setImportError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveFallback = async () => {
    try {
      await api.put('/fallback', { response: fallback });
      flash('Balasan default disimpan.');
    } catch (e) {
      fail(e.message);
    }
  };

  const saveCooldown = async () => {
    const seconds = Number(cooldown);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3600) {
      fail('Cooldown harus bilangan bulat 0–3600 detik.');
      return;
    }
    setCooldownBusy(true);
    try {
      await api.put('/cooldown', { seconds });
      setCooldown(String(seconds));
      flash('Cooldown disimpan.');
    } catch (e) {
      fail(e.message);
    } finally {
      setCooldownBusy(false);
    }
  };

  const activeCount = rows.filter((r) => r.is_active).length;

  return (
    <div>
      <h1>Manajer Balasan</h1>
      <p className="hint">
        Pesan yang <strong>cocok</strong> dengan salah satu keyword (boleh banyak, dipisah koma)
        dibalas otomatis — mode pencocokan bisa dipilih per QnA. Balasan boleh memakai variabel{' '}
        <code>{'{nama}'}</code> <code>{'{waktu}'}</code> <code>{'{chat}'}</code>{' '}
        <code>{'{pesan}'}</code> dan menyertakan media. Urutan menentukan match pertama — atur
        dengan tombol ↑↓.
      </p>

      {error && <div className="alert">{error}</div>}
      {notice && <div className="success">{notice}</div>}

      <div className="card">
        <div className="toolbar">
          <input
            className="toolbar-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari keyword atau balasan..."
          />
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Semua status</option>
            <option value="active">Hanya aktif</option>
            <option value="inactive">Hanya nonaktif</option>
          </select>
          <span className="count-badge">
            {activeCount} aktif / {rows.length} total
          </span>
          <div className="toolbar-spacer" />
          <button className="btn" onClick={doExport}>
            Ekspor
          </button>
          <button className="btn" onClick={() => setModal({ type: 'import' })}>
            Impor
          </button>
          <button className="btn" onClick={() => setModal({ type: 'bulk' })}>
            + Input Massal
          </button>
          <button className="btn primary" onClick={openAdd}>
            + Tambah Baru
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Uji Coba Balasan</h2>
        <p className="hint">Ketik contoh pesan — lihat balasan persis yang akan dikirim bot.</p>
        <input
          value={testText}
          onChange={(e) => setTestText(e.target.value)}
          placeholder="mis. Halo, saya mau menu dong"
        />
        {matchTest && (
          <div className={`sim-result ${matchTest.type}`}>
            {matchTest.type === 'match' ? (
              <>
                <div className="sim-meta">
                  Match: <code>{matchTest.row.keyword}</code>
                  {matchTest.row.match_mode && matchTest.row.match_mode !== 'contains' && (
                    <span className="warn-tag"> {matchTest.row.match_mode}</span>
                  )}
                </div>
                {matchTest.rendered ? (
                  <div className="sim-bubble">{matchTest.rendered}</div>
                ) : (
                  <div className="sim-bubble muted">(balasan kosong)</div>
                )}
                {matchTest.hasMedia && (
                  <div className="sim-meta">📎 {matchTest.row.media_name || 'media menyertai balasan'}</div>
                )}
              </>
            ) : (
              <>
                <div className="sim-meta">
                  Tidak ada match → balasan default{fallback ? '' : ' (belum diisi, bot diam)'}
                </div>
                {fallback && <div className="sim-bubble">{fallback}</div>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <h2>
          Daftar QnA {hasQuery && <span className="muted">({filtered.length} ditampilkan)</span>}
        </h2>
        {rows.length === 0 ? (
          <p className="empty">Belum ada QnA. Klik "+ Tambah Baru" atau "+ Input Massal".</p>
        ) : filtered.length === 0 ? (
          <p className="empty">Tidak ada yang cocok dengan pencarian/filter.</p>
        ) : (
          <div className="qna-list">
            {filtered.map((r) => {
              const fullIdx = rows.findIndex((x) => x.id === r.id);
              return (
                <div key={r.id} className={`qna-row ${r.is_active ? '' : 'off'}`}>
                  <label className="switch" title={r.is_active ? 'Aktif — klik untuk nonaktifkan' : 'Nonaktif — klik untuk aktifkan'}>
                    <input type="checkbox" checked={!!r.is_active} onChange={() => toggle(r)} />
                    <span className="slider" />
                  </label>
                  <div className="qna-body">
                    <div className="qna-keyword">
                      {parseKeywords(r.keyword).map((kw, i) => (
                        <span key={kw}>
                          {i > 0 && ', '}
                          <code>{kw}</code>
                        </span>
                      ))}
                      {r.match_mode && r.match_mode !== 'contains' && (
                        <span className="warn-tag" title={`Mode pencocokan: ${r.match_mode}`}>
                          {r.match_mode}
                        </span>
                      )}
                      {r.media_type && (
                        <span title={r.media_name || 'Ada media'}>
                          {r.media_type === 'image' ? '🖼' : '📄'}
                        </span>
                      )}
                      {!r.is_active && <span className="muted"> nonaktif</span>}
                    </div>
                    <div className="qna-response">{r.response}</div>
                  </div>
                  <div className="qna-actions">
                    <button
                      className="icon-btn"
                      disabled={hasQuery || fullIdx <= 0}
                      onClick={() => move(r, -1)}
                      title="Naikkan prioritas"
                    >
                      ↑
                    </button>
                    <button
                      className="icon-btn"
                      disabled={hasQuery || fullIdx >= rows.length - 1}
                      onClick={() => move(r, 1)}
                      title="Turunkan prioritas"
                    >
                      ↓
                    </button>
                    <button className="icon-btn" onClick={() => openEdit(r)} title="Edit">
                      ✎
                    </button>
                    <button
                      className="icon-btn danger"
                      onClick={() => setModal({ type: 'delete', row: r })}
                      title="Hapus"
                    >
                      🗑
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {hasQuery && (
          <p className="hint">Tombol ↑↓ dinonaktifkan saat pencarian/filter aktif.</p>
        )}
      </div>

      <div className="card">
        <h2>Balasan Default</h2>
        <p className="hint">Dikirim saat pesan masuk tidak cocok dengan QnA mana pun.</p>
        <textarea
          value={fallback}
          onChange={(e) => setFallback(e.target.value)}
          rows={3}
          placeholder="Kosongkan untuk tidak mengirim apa-apa"
        />
        <div className="form-actions">
          <button className="btn primary" onClick={saveFallback}>
            Simpan Balasan Default
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Cooldown Balasan</h2>
        <p className="hint">
          Jeda minimum (detik) sebelum pengirim yang sama menerima balasan berikutnya — berlaku untuk
          match maupun balasan default. Pesan yang diblok tetap tercatat di log.
        </p>
        <div className="toolbar">
          <input
            type="number"
            min={0}
            max={3600}
            value={cooldown}
            onChange={(e) => setCooldown(e.target.value)}
            style={{ maxWidth: 140 }}
          />
          <span className="count-badge">{cooldown === '0' ? 'nonaktif' : `${cooldown} detik`}</span>
          <div className="toolbar-spacer" />
          <button className="btn primary" disabled={cooldownBusy} onClick={saveCooldown}>
            {cooldownBusy ? 'Menyimpan...' : 'Simpan Cooldown'}
          </button>
        </div>
      </div>

      {modal?.type === 'form' && (
        <Modal title={editingId ? 'Edit QnA' : 'Tambah QnA'} onClose={() => setModal(null)}>
          <form onSubmit={save}>
            <label>
              Keyword (pemicu, pisahkan dengan koma)
              <input
                value={form.keyword}
                onChange={(e) => setForm({ ...form, keyword: e.target.value })}
                placeholder="mis. menu, daftar menu, lihat menu"
                autoFocus
              />
            </label>
            <label>
              Mode pencocokan
              <select
                value={form.match_mode}
                onChange={(e) => setForm({ ...form, match_mode: e.target.value })}
              >
                {MATCH_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              {MATCH_MODES.find((m) => m.value === form.match_mode)?.hint}
            </p>
            <label>
              Balasan teks (boleh kosong jika ada media)
              <textarea
                value={form.response}
                onChange={(e) => setForm({ ...form, response: e.target.value })}
                placeholder={'Halo {nama}! Ini daftar layanan:\n1. ...\n2. ...'}
                rows={5}
              />
            </label>
            <p className="hint">
              Variabel: <code>{'{nama}'}</code> <code>{'{waktu}'}</code> <code>{'{chat}'}</code>{' '}
              <code>{'{pesan}'}</code> — diisi otomatis saat balasan dikirim.
            </p>

            <label>
              Media pendukung (opsional — gambar atau dokumen, maks 15MB)
              <input type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={onPickMedia} disabled={mediaBusy} />
            </label>
            {mediaBusy && <p className="hint">Membaca file...</p>}
            {mediaData && (
              <div className="import-preview">
                <strong>File baru:</strong> {mediaData.name}
                <div className="form-actions">
                  <button type="button" className="btn small" onClick={clearPickedMedia}>
                    Batalkan file ini
                  </button>
                </div>
              </div>
            )}
            {!mediaData && mediaExisting && !removeMedia && (
              <div className="import-preview">
                <strong>Media saat ini:</strong> {mediaExisting.name}
                <div className="form-actions">
                  <a
                    className="btn small"
                    href={`/api/commands/${mediaExisting.id}/media`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Lihat
                  </a>
                  <button type="button" className="btn small danger" onClick={() => setRemoveMedia(true)}>
                    Hapus media
                  </button>
                </div>
              </div>
            )}
            {removeMedia && (
              <div className="alert">
                Media akan dihapus saat disimpan.{' '}
                <button type="button" className="btn-link" onClick={() => setRemoveMedia(false)}>
                  batal
                </button>
              </div>
            )}

            {formError && <div className="alert">{formError}</div>}
            <div className="form-actions">
              <button className="btn primary" disabled={busy}>
                {busy ? 'Menyimpan...' : 'Simpan'}
              </button>
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Batal
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal?.type === 'bulk' && (
        <Modal title="Input Massal QnA" onClose={() => setModal(null)}>
          <p className="hint">
            Satu baris satu QnA, format: <code>keyword|balasan</code>. Keyword multi boleh dipisah
            koma: <code>menu, daftar menu|balasan</code>. Balasan boleh mengandung
            <code> | </code> lain.
          </p>
          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={10}
            placeholder={'menu|Daftar layanan: 1. A 2. B\nharga|Mulai 10rb\njam|Buka 08.00-17.00'}
            autoFocus
          />
          <div className="bulk-preview">
            {bulkPreview.total} baris terbaca · {bulkPreview.valid} siap simpan
            {bulkPreview.dup > 0 && (
              <span className="warn-tag"> · {bulkPreview.dup} duplikat akan dilewati</span>
            )}
          </div>
          {bulkError && <div className="alert">{bulkError}</div>}
          <div className="form-actions">
            <button className="btn primary" disabled={busy} onClick={saveBulk}>
              {busy ? 'Menyimpan...' : `Simpan ${bulkPreview.valid} QnA`}
            </button>
            <button type="button" className="btn" onClick={() => setModal(null)}>
              Batal
            </button>
          </div>
        </Modal>
      )}

      {modal?.type === 'import' && (
        <Modal title="Impor Data" onClose={() => setModal(null)}>
          <p className="hint">
            Pilih file hasil <strong>Ekspor</strong> (.json). Lihat pratinjau dulu sebelum diterapkan.
          </p>
          <input type="file" accept=".json,application/json" onChange={handleImportFile} />
          {importError && <div className="alert">{importError}</div>}
          {importPreview && (
            <div className="import-preview">
              <div className="bulk-preview">
                {importPreview.total} command dalam file ·{' '}
                <span className="ok-text">{importPreview.baru} baru</span>
                {importPreview.dup > 0 && (
                  <span className="warn-tag"> · {importPreview.dup} duplikat</span>
                )}
              </div>
              {importPreview.fallback && (
                <div className="import-fb">
                  <strong>Balasan default:</strong>
                  <div className="qna-response">{importPreview.fallback}</div>
                </div>
              )}
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={importRestoreFb}
                  onChange={(e) => setImportRestoreFb(e.target.checked)}
                />
                Pulihkan balasan default dari file
              </label>
              <div className="form-actions">
                <button
                  className="btn primary"
                  disabled={busy || importPreview.baru === 0}
                  onClick={() => applyImport('merge')}
                  title="Tambah command baru, lewati yang sudah ada"
                >
                  {busy ? 'Memproses...' : 'Gabung'}
                </button>
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() => {
                    if (!confirmReplace) {
                      setConfirmReplace(true);
                      return;
                    }
                    applyImport('replace');
                  }}
                  title="Hapus semua lalu impor sesuai file"
                >
                  {busy
                    ? 'Memproses...'
                    : confirmReplace
                      ? `Ya, ganti ${rows.length} command?`
                      : 'Ganti Semua'}
                </button>
                <button type="button" className="btn" onClick={() => setModal(null)}>
                  Batal
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {modal?.type === 'delete' && (
        <Modal title="Hapus QnA" onClose={() => setModal(null)}>
          <p>
            Hapus command <code>{modal.row.keyword}</code>? Tindakan ini tidak bisa dibatalkan.
          </p>
          <div className="form-actions">
            <button className="btn danger" disabled={busy} onClick={confirmDelete}>
              {busy ? 'Menghapus...' : 'Ya, Hapus'}
            </button>
            <button type="button" className="btn" onClick={() => setModal(null)}>
              Batal
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
