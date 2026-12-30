import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useConnectionStatus } from '../hooks.js';
import { getTheme, toggleTheme } from '../theme.js';

const STATUS_LABEL = {
  connected: 'Terhubung',
  qr: 'Perlu Scan QR',
  connecting: 'Menghubungkan...',
  disconnected: 'Terputus',
};

export default function Layout({ user, onLogout }) {
  const navigate = useNavigate();
  const status = useConnectionStatus();
  const [theme, setThemeState] = useState(() => getTheme());

  const [pwOpen, setPwOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [pwNotice, setPwNotice] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const flipTheme = () => {
    setThemeState(toggleTheme());
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      onLogout();
      navigate('/');
    }
  };

  const openPw = () => {
    setPwForm({ current: '', next: '', confirm: '' });
    setPwError('');
    setPwNotice('');
    setPwOpen(true);
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwNotice('');
    if (pwForm.next.length < 6) {
      setPwError('Password baru minimal 6 karakter.');
      return;
    }
    if (pwForm.next !== pwForm.confirm) {
      setPwError('Konfirmasi password tidak cocok.');
      return;
    }
    setPwBusy(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: pwForm.current,
        newPassword: pwForm.next,
      });
      setPwOpen(false);
      setPwNotice('Password berhasil diganti.');
      setTimeout(() => setPwNotice(''), 4000);
    } catch (err) {
      setPwError(err.message);
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon">WA</span>
          <div>
            <strong>Bot Admin</strong>
            <div className="brand-sub">Manajemen WhatsApp</div>
          </div>
        </div>
        <nav>
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          <NavLink to="/koneksi">Koneksi</NavLink>
          <NavLink to="/command">Command</NavLink>
          <NavLink to="/log">Log Pesan</NavLink>
        </nav>
        <div className="sidebar-footer">
          <div className={`status-pill status-${status}`}>
            <span className="dot" /> {STATUS_LABEL[status] || status}
          </div>
          <div className="user-row">
            <span>{user.username}</span>
            <div className="user-actions">
              <button
                className="icon-btn theme-btn"
                onClick={flipTheme}
                title={theme === 'light' ? 'Ganti ke tema gelap' : 'Ganti ke tema terang'}
              >
                {theme === 'light' ? '🌙' : '☀️'}
              </button>
              <button className="icon-btn" onClick={openPw} title="Ganti Password">
                🔑
              </button>
              <button className="btn-link" onClick={logout}>
                Keluar
              </button>
            </div>
          </div>
        </div>
      </aside>
      <main className="content">
        {pwNotice && <div className="success" style={{ marginBottom: 12 }}>{pwNotice}</div>}
        <Outlet />
      </main>

      {pwOpen && (
        <div
          className="modal-overlay"
          onMouseDown={(e) => e.target === e.currentTarget && setPwOpen(false)}
        >
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-head">
              <h2>Ganti Password</h2>
              <button className="icon-btn" onClick={() => setPwOpen(false)} aria-label="Tutup">
                ✕
              </button>
            </div>
            <form onSubmit={changePassword}>
              <label>
                Password lama
                <input
                  type="password"
                  value={pwForm.current}
                  onChange={(e) => setPwForm({ ...pwForm, current: e.target.value })}
                  autoComplete="current-password"
                  autoFocus
                />
              </label>
              <label>
                Password baru (min. 6 karakter)
                <input
                  type="password"
                  value={pwForm.next}
                  onChange={(e) => setPwForm({ ...pwForm, next: e.target.value })}
                  autoComplete="new-password"
                />
              </label>
              <label>
                Ulangi password baru
                <input
                  type="password"
                  value={pwForm.confirm}
                  onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
                  autoComplete="new-password"
                />
              </label>
              <p className="hint">Sesi login di perangkat lain akan ikut tercabut.</p>
              {pwError && <div className="alert">{pwError}</div>}
              <div className="form-actions">
                <button className="btn primary" disabled={pwBusy}>
                  {pwBusy ? 'Menyimpan...' : 'Simpan'}
                </button>
                <button type="button" className="btn" onClick={() => setPwOpen(false)}>
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
