import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const fmt = (ts) =>
  new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const MODE_HINT = {
  matched: 'Mode: hanya pesan yang kena command yang dicatat.',
  off: 'Mode: log dinonaktifkan — pesan baru tidak dicatat.',
};

export default function Logs() {
  const [data, setData] = useState({ rows: [], total: 0, page: 1, limit: 20 });
  const [page, setPage] = useState(1);
  const [direction, setDirection] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);

  const [mode, setMode] = useState('all');
  const [busy, setBusy] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const armTimer = useRef(null);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (direction) params.set('direction', direction);
    if (query) params.set('search', query);
    api
      .get(`/logs?${params}`)
      .then(setData)
      .catch((e) => setError(e.message));
    api
      .get('/log-mode')
      .then((r) => setMode(r.mode))
      .catch(() => {});
  }, [page, direction, query, refresh]);

  useEffect(() => () => clearTimeout(armTimer.current), []);

  const changeMode = async (value) => {
    setMode(value);
    setError('');
    try {
      await api.put('/log-mode', { mode: value });
    } catch (e) {
      setError(e.message);
      api.get('/log-mode').then((r) => setMode(r.mode)).catch(() => {});
    }
  };

  const armDelete = () => {
    setDeleteArmed(true);
    clearTimeout(armTimer.current);
    armTimer.current = setTimeout(() => setDeleteArmed(false), 5000);
  };

  const doDelete = async () => {
    clearTimeout(armTimer.current);
    setDeleteArmed(false);
    setBusy(true);
    setError('');
    try {
      const res = await api.del('/logs');
      setNotice(`${res.deleted} log dihapus.`);
      setPage(1);
      setRefresh((r) => r + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(data.total / data.limit));

  return (
    <div>
      <h1>Log Pesan</h1>
      {error && <div className="alert">{error}</div>}
      {notice && <div className="success">{notice}</div>}
      <div className="card">
        <div className="filters">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                setQuery(search.trim());
              }
            }}
            placeholder="Cari pengirim atau isi pesan..."
          />
          <select
            value={direction}
            onChange={(e) => {
              setDirection(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua arah</option>
            <option value="incoming">Masuk</option>
            <option value="outgoing">Keluar</option>
          </select>
          <select value={mode} onChange={(e) => changeMode(e.target.value)} title="Mode pencatatan log">
            <option value="all">Semua pesan</option>
            <option value="matched">Hanya yang dijawab</option>
            <option value="off">Nonaktif (tidak catat)</option>
          </select>
          <button
            className="btn"
            onClick={() => {
              setPage(1);
              setQuery(search.trim());
            }}
          >
            Cari
          </button>
          <div className="toolbar-spacer" />
          <button
            className={`btn danger${deleteArmed ? ' armed' : ''}`}
            disabled={busy || data.total === 0}
            onClick={() => (deleteArmed ? doDelete() : armDelete())}
          >
            {busy ? 'Menghapus...' : deleteArmed ? `Ya, hapus ${data.total} log?` : 'Hapus Log'}
          </button>
        </div>
        {mode !== 'all' && <p className="hint">{MODE_HINT[mode]}</p>}

        {data.rows.length === 0 ? (
          <p className="empty">Belum ada pesan tercatat.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Arah</th>
                <th>Pengirim</th>
                <th>Pesan</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{fmt(r.created_at)}</td>
                  <td>
                    <span className={`badge ${r.direction}`}>
                      {r.direction === 'incoming' ? 'Masuk' : 'Keluar'}
                    </span>
                  </td>
                  <td className="nowrap">
                    <code>{r.sender}</code>
                  </td>
                  <td className="cell-response">{r.body}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="pager">
          <button className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            ← Sebelumnya
          </button>
          <span>
            Halaman {data.page} / {totalPages} ({data.total} pesan)
          </span>
          <button
            className="btn small"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            Berikutnya →
          </button>
        </div>
      </div>
    </div>
  );
}
