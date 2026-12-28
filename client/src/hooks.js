import { useEffect, useState } from 'react';
import { api } from './api.js';

export function useConnectionStatus() {
  const [status, setStatus] = useState('disconnected');

  useEffect(() => {
    let ws;
    let closed = false;

    const connectWs = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === 'status') setStatus(data.status);
        } catch {}
      };
      ws.onclose = () => {
        if (!closed) setTimeout(connectWs, 3000);
      };
    };

    connectWs();
    api.get('/connection').then((s) => setStatus(s.status)).catch(() => {});

    return () => {
      closed = true;
      if (!ws) return;
      if (ws.readyState === WebSocket.CONNECTING) {
        // Menutup saat masih handshake memaksa RST (memicu log ECONNRESET di Vite);
        // tunggu terbuka dulu lalu tutup dengan normal.
        ws.onclose = null;
        ws.addEventListener('open', () => ws.close(), { once: true });
      } else {
        ws.close();
      }
    };
  }, []);

  return status;
}
