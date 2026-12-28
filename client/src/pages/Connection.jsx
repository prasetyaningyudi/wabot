import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useConnectionStatus } from '../hooks.js';

const STATUS_LABEL = {
  connected: 'Terhubung',
  qr: 'Perlu Scan QR',
  connecting: 'Menghubungkan...',
  disconnected: 'Terputus',
};

export default function Connection() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const status = useConnectionStatus();

  const load = () => api.get('/connection').then(setInfo).catch((e) => setError(e.message));

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  const act = async (path) => {
    setBusy(true);
    setError('');
    try {
      setInfo(await api.post(`/connection/${path}`));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const current = info?.status || status;
  const manualOff = info?.enabled === false && current === 'disconnected';
  const label = manualOff ? 'Nonaktif (dimatikan)' : STATUS_LABEL[current];

  return (
    <div>
      <h1>Koneksi WhatsApp</h1>
      {error && <div className="alert">{error}</div>}
      <div className="card">
        <div className="conn-row">
          <div>
            <div className="stat-label">Status</div>
            <div className={`stat-value status-text-${manualOff ? 'disconnected' : current}`}>
              {label}
            </div>
            {manualOff && (
              <div className="conn-user">
                Bot dimatikan manual — klik Hubungkan untuk menyalakan lagi (akan tersimpan).
              </div>
            )}
            {info?.user && (
              <div className="conn-user">
                {info.user.name} <code>{info.user.id}</code>
              </div>
            )}
          </div>
          <div className="conn-actions">
            {current === 'disconnected' && (
              <button className="btn primary" disabled={busy} onClick={() => act('connect')}>
                {busy ? 'Menghubungkan...' : 'Hubungkan'}
              </button>
            )}
            {current !== 'disconnected' && (
              <button className="btn danger" disabled={busy} onClick={() => act('disconnect')}>
                Putuskan
              </button>
            )}
          </div>
        </div>
      </div>

      {current === 'qr' && info?.qr && (
        <div className="card center">
          <h2>Scan QR dengan WhatsApp</h2>
          <p className="empty">WhatsApp → Perangkat Tertaut → Tautkan Perangkat</p>
          <img src={info.qr} alt="QR WhatsApp" className="qr" />
        </div>
      )}

      {current === 'connected' && (
        <div className="card center">
          <h2>Bot sedang aktif</h2>
          <p className="empty">Pesan masuk akan dijawab otomatis sesuai konfigurasi Command.</p>
        </div>
      )}
    </div>
  );
}
