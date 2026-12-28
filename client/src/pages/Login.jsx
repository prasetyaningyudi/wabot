import { useState } from 'react';
import { api } from '../api.js';
import { getTheme, toggleTheme } from '../theme.js';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [theme, setThemeState] = useState(() => getTheme());

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await api.post('/auth/login', { username, password });
      onLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <button
        className="icon-btn theme-btn login-theme"
        onClick={() => setThemeState(toggleTheme())}
        title={theme === 'light' ? 'Ganti ke tema gelap' : 'Ganti ke tema terang'}
      >
        {theme === 'light' ? '🌙' : '☀️'}
      </button>
      <form className="login-card" onSubmit={submit}>
        <div className="brand login-brand">
          <span className="brand-icon">WA</span>
          <div>
            <strong>Bot Admin</strong>
            <div className="brand-sub">Masuk untuk melanjutkan</div>
          </div>
        </div>
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error && <div className="alert">{error}</div>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Memproses...' : 'Masuk'}
        </button>
      </form>
    </div>
  );
}
