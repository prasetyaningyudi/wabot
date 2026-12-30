// Reset password admin via SQLite — untuk kasus lupa password.
// Pakai:  node reset-password.js            (interaktif, input ter-mute)
//         node reset-password.js "baru123"  (argumen langsung)
//         NEW_PASSWORD=baru123 node reset-password.js
import readline from 'node:readline';
import db, { hashPassword } from './db.js';

const MIN_LEN = 6;

function fail(msg) {
  console.error(`Gagal: ${msg}`);
  process.exit(1);
}

function validate(pw) {
  if (String(pw).length < MIN_LEN) fail(`password minimal ${MIN_LEN} karakter`);
}

// Baca satu baris dari stdin tanpa echo (untuk password)
function promptHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const raw = stdin.isTTY;
    process.stdout.write(question);
    let buf = '';
    if (raw) stdin.setRawMode(true);
    stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\n' || ch === '\r') {
          cleanup();
          process.stdout.write('\n');
          resolve(buf);
          return;
        }
        if (ch === '\u0003') process.exit(130); // Ctrl+C
        if (ch === '\u007f' || ch === '\b') buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    const cleanup = () => {
      stdin.removeListener('data', onData);
      if (raw) stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.on('data', onData);
  });
}

function promptVisible(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  let password = process.env.NEW_PASSWORD || process.argv[2] || '';

  if (password) {
    validate(password);
    const confirm = await promptVisible('Ulangi password baru (Enter = batal): ');
    if (!confirm) fail('Dibatalkan');
    if (confirm !== password) fail('Konfirmasi tidak cocok');
  } else {
    password = await promptHidden('Password baru: ');
    validate(password);
    const again = await promptHidden('Ulangi password baru: ');
    if (again !== password) fail('Konfirmasi tidak cocok');
  }

  const admin = db.prepare('SELECT id, username FROM admin LIMIT 1').get();
  if (admin) {
    db.prepare('UPDATE admin SET password_hash = ? WHERE id = ?').run(hashPassword(password), admin.id);
  } else {
    db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run(
      'admin',
      hashPassword(password)
    );
  }

  // Cabut SEMUA sesi login (tanpa kecuali)
  const info = db.prepare('DELETE FROM sessions').run();
  const removed = Number(info.changes) || 0;

  console.log('');
  console.log('Password admin berhasil direset.');
  console.log(`  Username : ${admin ? admin.username : 'admin'}`);
  console.log(`  Sesi dihapus: ${removed} perangkat`);
  console.log('');
  console.log('Login ulang di panel dengan password baru.');
  process.exit(0);
}

main().catch((err) => fail(err.message));
