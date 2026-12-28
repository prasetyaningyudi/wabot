import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { api } from './api.js';
import { getTheme, applyTheme } from './theme.js';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Connection from './pages/Connection.jsx';
import Commands from './pages/Commands.jsx';
import Logs from './pages/Logs.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try {
      const me = await api.get('/auth/me');
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    applyTheme(getTheme());
    refresh();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, []);

  if (loading) {
    return <div className="loading">Memuat...</div>;
  }

  return (
    <BrowserRouter>
      {!user ? (
        <Login onLogin={(u) => setUser(u)} />
      ) : (
        <Routes>
          <Route path="/" element={<Layout user={user} onLogout={() => setUser(null)} />}>
            <Route index element={<Dashboard />} />
            <Route path="koneksi" element={<Connection />} />
            <Route path="command" element={<Commands />} />
            <Route path="log" element={<Logs />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}
    </BrowserRouter>
  );
}
