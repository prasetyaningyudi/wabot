import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useConnectionStatus } from '../hooks.js';

const STATUS_LABEL = {
  connected: 'Terhubung',
  qr: 'Perlu Scan QR',
  connecting: 'Menghubungkan...',
  disconnected: 'Terputus',
};

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const status = useConnectionStatus();

  useEffect(() => {
    api
      .get('/dashboard')
      .then(setData)
      .catch((e) => setError(e.message));
    const t = setInterval(() => {
      api.get('/dashboard').then(setData).catch(() => {});
    }, 10000);
    return () => clearInterval(t);
  }, []);

  if (error) return <div className="alert">{error}</div>;
  if (!data) return <div className="loading">Memuat dashboard...</div>;

  return (
    <div>
      <h1>Dashboard</h1>
      <div className="grid">
        <div className="card stat">
          <div className="stat-label">Status Bot</div>
          <div className={`stat-value status-text-${status}`}>{STATUS_LABEL[status] || status}</div>
          <Link to="/koneksi">Kelola koneksi →</Link>
        </div>
        <div className="card stat">
          <div className="stat-label">Pesan Masuk (hari ini)</div>
          <div className="stat-value">{data.todayIncoming}</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Balasan Terkirim (hari ini)</div>
          <div className="stat-value">{data.todayOutgoing}</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Command Aktif</div>
          <div className="stat-value">
            {data.activeCommands}
            <span className="stat-sub"> / {data.totalCommands}</span>
          </div>
          <Link to="/command">Kelola command →</Link>
        </div>
      </div>

      <div className="card">
        <h2>Command Paling Sering Dipakai</h2>
        {data.topCommands.length === 0 ? (
          <p className="empty">Belum ada pesan yang memicu command.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Keyword</th>
                <th>Jumlah Pakai</th>
              </tr>
            </thead>
            <tbody>
              {data.topCommands.map((c) => (
                <tr key={c.keyword}>
                  <td>
                    <code>{c.keyword}</code>
                  </td>
                  <td>{c.uses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
