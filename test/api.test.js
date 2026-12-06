// Starts the real server on a spare port with a throwaway data folder and checks the main API flows.
// Needs no ffmpeg or yt-dlp: it never fetches or renders.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 39000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hookd-test-'));
let server;

test.before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, YTDLP_BIN: 'yt-dlp-not-installed-in-tests' },
    stdio: 'pipe',
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 10000);
    server.stdout.on('data', d => { if (String(d).includes('hookd running')) { clearTimeout(t); resolve(); } });
    server.on('exit', c => reject(new Error('server exited ' + c)));
  });
});
test.after(() => { server.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

let cookie = '';
async function call(method, url, body) {
  const r = await fetch(BASE + url, {
    method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
  });
  const set = r.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

test('home page and vendor files are served', async () => {
  for (const p of ['/', '/vendor/fabric.min.js', '/shared/filters.js', '/stickers/1f3b5.svg']) {
    const r = await fetch(BASE + p);
    assert.strictEqual(r.status, 200, p);
  }
});

test('anonymous visitors can read the feed but not post', async () => {
  const me = await call('GET', '/api/me');
  assert.strictEqual(me.json.user, null);
  const feed = await call('GET', '/api/posts');
  assert.deepStrictEqual(feed.json.posts, []);
  const post = await call('POST', '/api/sources', { url: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.strictEqual(post.status, 401);
});

test('sign up, log out and log in', async () => {
  const bad = await call('POST', '/api/auth/signup', { username: 'x', password: 'secret1' });
  assert.strictEqual(bad.status, 400);
  const ok = await call('POST', '/api/auth/signup', { username: 'Meera.Vibes', password: 'secret1' });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.user.username, 'meera.vibes');
  const dupe = await call('POST', '/api/auth/signup', { username: 'meera.vibes', password: 'secret1' });
  assert.strictEqual(dupe.status, 409);
  await call('POST', '/api/auth/logout');
  assert.strictEqual((await call('GET', '/api/me')).json.user, null);
  const wrong = await call('POST', '/api/auth/login', { username: 'meera.vibes', password: 'nope123' });
  assert.strictEqual(wrong.status, 401);
  const login = await call('POST', '/api/auth/login', { username: 'meera.vibes', password: 'secret1' });
  assert.strictEqual(login.status, 200);
  assert.strictEqual((await call('GET', '/api/me')).json.user.username, 'meera.vibes');
});

test('YouTube links are validated', async () => {
  const bad = await call('POST', '/api/sources', { url: 'https://example.com/video' });
  assert.strictEqual(bad.status, 400);
  const good = await call('POST', '/api/sources', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s' });
  assert.strictEqual(good.status, 200);
  assert.strictEqual(good.json.source.ytid, 'dQw4w9WgXcQ');
});

test('posting needs a ready song', async () => {
  const r = await call('POST', '/api/posts', { sourceId: 'nope', start: 0, end: 10, aspect: '9:16' });
  assert.strictEqual(r.status, 400);
});
