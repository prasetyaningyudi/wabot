# WA Bot Admin

Panel admin untuk bot WhatsApp berbasis **Baileys 7.3.1**, **React (Vite)**, dan **SQLite** (`node:sqlite` bawaan Node.js — tanpa build native).

## Fitur

- **Login admin** — sesi berbasis cookie, **ganti password** dari panel (sesi lain otomatis tercabut)
- **Dashboard** — ringkasan koneksi, command, dan pesan masuk
- **Koneksi WhatsApp** — QR code / pairing code, status real-time via WebSocket, auto-reconnect, auto-connect saat server hidup
- **Manajer Balasan (QnA)** — keyword → balasan, keyword multi dipisah koma (mis. `menu, daftar menu`), mode pencocokan per QnA (contains/exact/word/prefix), prioritas urutan (bisa diatur ↑↓), variabel balasan `{nama}` `{waktu}` `{chat}` `{pesan}`, balasan media (gambar/dokumen, upload base64 maks 20MB), balasan default (fallback), **cooldown anti-spam per pengirim** (default 5 detik, bisa diatur), input massal, simulator uji, toggle aktif/nonaktif, **Ekspor/Impor** backup JSON (gabung atau ganti semua; media tidak ikut ekspor)
- **Log pesan** — riwayat pesan masuk + jawaban bot
- **Tema gelap/terang** — default mengikuti sistem, bisa diubah manual

## Prasyarat

- **Node.js ≥ 24** (memakai modul `node:sqlite` bawaan)

## Cara Menjalankan

```bash
npm install
npm run dev
```

- Buka **http://localhost:3600** (dari perangkat lain: `http://<IP-PC>:3600`)
- Login default: **admin / admin** (segera ganti)

Buka halaman **Koneksi** → pindai QR dari aplikasi WhatsApp (Perangkat Tertaut).

## Docker (Production)

Butuh Docker + Docker Compose di mesin target.

```bash
docker compose up -d --build
```

- Buka **http://localhost:3600**
- Data produksi (SQLite `wabot.db`, sesi WhatsApp, media QnA) tersimpan di **`server/data/`** (bind mount ke folder project) → terlihat langsung di file manager, aman saat rebuild/update container
- Update kode: `git pull && docker compose up -d --build`
- Lihat log: `docker compose logs -f`
- Stop: `docker compose down` (data tetap di `server/data/`)
- Reset total: hentikan container lalu hapus isi `server/data/` (folder ini ikut `.gitignore`, tidak masuk git)

Tanpa Compose:

```bash
docker build -t wabot .
docker run -d -p 3600:3600 -v $(pwd)/server/data:/app/server/data --name wabot wabot
```

> Catatan: QR WhatsApp dipindai sekali lewat halaman Koneksi — sesi tersimpan di `server/data/` sehingga tetap login setelah container restart.

Migrasi dari setup lama (named volume `wabot-data`) — pindahkan data sekali:

```bash
docker cp wabot:/app/server/data/. ./server/data/
docker compose down && docker compose up -d --build
```

## Build Produksi

```bash
npm run build   # build client ke client/dist
npm run start   # jalankan server (port 3600, menyajikan client/dist)
```

## Struktur

```
wabot/
├── server/          # Express + WebSocket + Baileys + SQLite
│   ├── index.js     # server HTTP/WS + auto-connect saat boot
│   ├── routes.js    # API REST (auth, commands, conn, logs)
│   ├── baileys.js   # manajer koneksi WhatsApp
│   ├── db.js        # skema SQLite + helper
│   └── auth.js      # login & sesi admin
└── client/          # React + Vite
    └── src/pages/   # Dashboard, Connection, Commands, Logs, Login
```

## Data & Backup

- Database (`wabot.db`) dan sesi WhatsApp (`auth.db`) ada di `server/data/` — **tidak ikut ke versi kontrol**
- Folder data bisa dialihkan lewat env `WABOT_DATA_DIR`
- Backup: tombol **Ekspor** di Manajer Balasan → file JSON (commands + fallback); kembalikan lewat **Impor**

## Lupa Password

Kalau password admin lupa, reset lewat terminal (server boleh tetap jalan):

```bash
# lokal
node server/reset-password.js
# via npm
npm run reset-password -w server
# Docker / ZimaOS
docker exec -it wabot node server/reset-password.js
```

- Mode interaktif: ketik password baru 2× (input tidak tampil saat diketik)
- Cepat: `node server/reset-password.js "password-baru"` atau `NEW_PASSWORD=xxx node server/reset-password.js`
- **Semua sesi login otomatis terhapus** — semua perangkat wajib login ulang dengan password baru
- Ganti password proaktif bisa lewat panel: tombol 🔑 di sidebar (butuh password lama)

## Keamanan

- Ganti password default `admin/admin` setelah deploy
- Ses WhatsApp dan database tidak boleh dibagikan ke publik
