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
              <button className="btn-link" onClick={logout}>
                Keluar
              </button>
            </div>
          </div>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
