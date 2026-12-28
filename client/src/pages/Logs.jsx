import { useEffect, useState } from 'react';
import { api } from '../api.js';

const fmt = (ts) =>
  new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export default function Logs() {
  const [data, setData] = useState({ rows: [], total: 0, page: 1, limit: 20 });
  const [page, setPage] = useState(1);
  const [direction, setDirection] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (direction) params.set('direction', direction);
    if (query) params.set('search', query);
    api
      .get(`/logs?${params}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [page, direction, query]);

  const totalPages = Math.max(1, Math.ceil(data.total / data.limit));

  return (
    <div>
      <h1>Log Pesan</h1>
      {error && <div className="alert">{error}</div>}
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
          <button
            className="btn"
            onClick={() => {
              setPage(1);
              setQuery(search.trim());
            }}
          >
            Cari
          </button>
        </div>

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
