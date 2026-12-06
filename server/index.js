const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const cfg = require('./config');
const db = require('./db');
const media = require('./media');
const filters = require('../shared/filters');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(cookieParser());

const rid = (n = 12) => crypto.randomBytes(n).toString('base64url');
const now = () => Date.now();

/* ---------- auth ---------- */
function auth(req, _res, next) {
  const t = req.cookies.hookd;
  if (t) {
    const row = db.prepare('SELECT u.id, u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?').get(t);
    if (row) req.user = row;
  }
  next();
}
const need = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Log in first' }));
app.use(auth);

function startSession(res, userId) {
  const token = rid(24);
  db.prepare('INSERT INTO sessions (token,user_id,created) VALUES (?,?,?)').run(token, userId, now());
  res.cookie('hookd', token, { httpOnly: true, sameSite: 'lax', secure: cfg.COOKIE_SECURE, maxAge: 1000 * 3600 * 24 * 90 });
}

// Small in-memory limiter for login / fetch spam.
const hits = new Map();
function limit(key, max, windowMs) {
  const t = now(), arr = (hits.get(key) || []).filter(x => t - x < windowMs);
  arr.push(t); hits.set(key, arr);
  return arr.length > max;
}

const api = express.Router();
api.use(express.json({ limit: '16mb' }));

api.post('/auth/signup', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (limit('auth:' + req.ip, 20, 15 * 60e3)) return res.status(429).json({ error: 'Too many tries, wait a bit' });
  if (!/^[a-z0-9._]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username: 3-20 letters, numbers, dots or underscores' });
  if (password.length < 6) return res.status(400).json({ error: 'Password needs at least 6 characters' });
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) return res.status(409).json({ error: 'That username is taken' });
  const id = rid(9);
  db.prepare('INSERT INTO users (id,username,pass,created) VALUES (?,?,?,?)').run(id, username, bcrypt.hashSync(password, 10), now());
  startSession(res, id);
  res.json({ user: { id, username } });
});

api.post('/auth/login', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  if (limit('auth:' + req.ip, 20, 15 * 60e3)) return res.status(429).json({ error: 'Too many tries, wait a bit' });
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.pass)) return res.status(401).json({ error: 'Wrong username or password' });
  startSession(res, u.id);
  res.json({ user: { id: u.id, username: u.username } });
});

api.post('/auth/logout', (req, res) => {
  if (req.cookies.hookd) db.prepare('DELETE FROM sessions WHERE token=?').run(req.cookies.hookd);
  res.clearCookie('hookd');
  res.json({ ok: true });
});

api.get('/me', (req, res) => res.json({ user: req.user || null, limits: { maxClip: cfg.MAX_CLIP_SEC, minClip: cfg.MIN_CLIP_SEC, maxSource: cfg.MAX_SOURCE_SEC, maxUploadMb: cfg.MAX_UPLOAD_MB }, sizes: cfg.SIZES }));

/* ---------- sources ---------- */
const sourceJson = s => s && ({
  id: s.id, kind: s.kind, ytid: s.ytid, title: s.title, duration: s.duration, status: s.status,
  progress: s.progress, error: s.error,
  video: s.status === 'ready' ? `/media/sources/${s.id}/video.mp4` : null,
  wave: s.status === 'ready' ? `/media/sources/${s.id}/wave.png` : null,
  strip: s.status === 'ready' ? `/media/sources/${s.id}/strip.jpg` : null,
});

api.post('/sources', need, (req, res) => {
  const ytid = media.parseYouTube(req.body.url);
  if (!ytid) return res.status(400).json({ error: "That doesn't look like a YouTube link" });
  if (limit('fetch:' + req.user.id, 15, 60 * 60e3)) return res.status(429).json({ error: 'You have fetched a lot of songs this hour. Try again later.' });
  // Reuse a recent download of the same video (anyone's) to save time and bandwidth.
  const cached = db.prepare(`SELECT * FROM sources WHERE ytid=? AND status='ready' ORDER BY created DESC LIMIT 1`).get(ytid);
  if (cached && fs.existsSync(path.join(media.SRC_DIR, cached.id, 'video.mp4'))) return res.json({ source: sourceJson(cached) });
  const pending = db.prepare(`SELECT * FROM sources WHERE ytid=? AND status IN ('queued','downloading','processing') LIMIT 1`).get(ytid);
  if (pending) return res.json({ source: sourceJson(pending) });
  const id = rid(9);
  db.prepare(`INSERT INTO sources (id,user_id,kind,ytid,url,status,created) VALUES (?,?,?,?,?,?,?)`).run(id, req.user.id, 'youtube', ytid, String(req.body.url).slice(0, 500), 'queued', now());
  media.fetchYouTube(id, ytid);
  res.json({ source: sourceJson(db.prepare('SELECT * FROM sources WHERE id=?').get(id)) });
});

// Upload your own audio/video (fallback when YouTube is blocked, or for your own music).
app.post('/api/sources/upload', need, express.raw({ type: () => true, limit: cfg.MAX_UPLOAD_MB + 'mb' }), (req, res) => {
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'Empty file' });
  const id = rid(9);
  const dir = path.join(media.SRC_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'upload.bin');
  fs.writeFileSync(file, req.body);
  const title = String(req.get('x-filename') || 'My upload').replace(/\.[a-z0-9]{2,4}$/i, '').slice(0, 120);
  db.prepare(`INSERT INTO sources (id,user_id,kind,title,status,created) VALUES (?,?,?,?,?,?)`).run(id, req.user.id, 'upload', title, 'queued', now());
  media.processUpload(id, file);
  res.json({ source: sourceJson(db.prepare('SELECT * FROM sources WHERE id=?').get(id)) });
});

api.get('/sources/:id', need, (req, res) => {
  const s = db.prepare('SELECT * FROM sources WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  res.json({ source: sourceJson(s) });
});

/* ---------- posts ---------- */
const POST_SELECT = `
  SELECT p.*, u.username,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) AS like_count,
    EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=@me) AS liked,
    EXISTS(SELECT 1 FROM saves s WHERE s.post_id=p.id AND s.user_id=@me) AS saved,
    (SELECT group_concat(tag, ' ') FROM post_tags t WHERE t.post_id=p.id) AS tag_list
  FROM posts p JOIN users u ON u.id=p.user_id`;

const postJson = (p, me) => ({
  id: p.id, user: p.username, mine: !!me && p.user_id === me, song: p.song, ytid: p.ytid,
  start: p.start, end: p.end, aspect: p.aspect, filter: p.filter, caption: p.caption,
  tags: p.tag_list ? p.tag_list.split(' ') : [], status: p.status, error: p.error,
  likes: p.like_count, liked: !!p.liked, saved: !!p.saved, created: p.created,
  video: p.status === 'ready' ? `/media/clips/${p.id}/clip.mp4` : null,
  thumb: p.status === 'ready' ? `/media/clips/${p.id}/thumb.jpg` : null,
});

const cleanTag = t => String(t).toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 30);

api.get('/posts', (req, res) => {
  const me = req.user ? req.user.id : '';
  const tab = String(req.query.tab || 'feed');
  const where = [`(p.status='ready' OR p.user_id=@me)`], params = { me };
  if (tab === 'liked') where.push('EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=@me)');
  if (tab === 'saved') where.push('EXISTS(SELECT 1 FROM saves s WHERE s.post_id=p.id AND s.user_id=@me)');
  if (tab === 'mine') where.push('p.user_id=@me');
  if (req.query.user) { where.push('u.username=@user'); params.user = String(req.query.user).toLowerCase(); }
  if (req.query.tag) { where.push('EXISTS(SELECT 1 FROM post_tags t WHERE t.post_id=p.id AND t.tag=@tag)'); params.tag = cleanTag(req.query.tag); }
  if (req.query.q) {
    where.push(`(p.song LIKE @q OR p.caption LIKE @q OR u.username LIKE @q OR EXISTS(SELECT 1 FROM post_tags t WHERE t.post_id=p.id AND t.tag LIKE @q))`);
    params.q = '%' + String(req.query.q).replace(/^#/, '').replace(/[%_]/g, '').slice(0, 60) + '%';
  }
  let order = 'p.created DESC';
  if (tab === 'top') { where.push('p.created > @since'); params.since = now() - 30 * 86400e3; order = 'like_count DESC, p.created DESC'; }
  const offset = Math.max(0, Math.min(5000, parseInt(req.query.offset) || 0));
  const rows = db.prepare(`${POST_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 20 OFFSET ${offset}`).all(params);
  res.json({ posts: rows.map(p => postJson(p, me)), next: rows.length === 20 ? offset + 20 : null });
});

api.get('/posts/:id', (req, res) => {
  const me = req.user ? req.user.id : '';
  const p = db.prepare(`${POST_SELECT} WHERE p.id=@id`).get({ me, id: req.params.id });
  if (!p || (p.status !== 'ready' && p.user_id !== me)) return res.status(404).json({ error: 'Not found' });
  res.json({ post: postJson(p, me) });
});

api.get('/tags', (_req, res) => {
  const rows = db.prepare(`SELECT tag, COUNT(*) n FROM post_tags t JOIN posts p ON p.id=t.post_id
    WHERE p.status='ready' AND p.created > ? GROUP BY tag ORDER BY n DESC LIMIT 12`).all(now() - 14 * 86400e3);
  res.json({ tags: rows });
});

api.post('/posts', need, (req, res) => {
  const b = req.body || {};
  const src = db.prepare('SELECT * FROM sources WHERE id=?').get(String(b.sourceId || ''));
  if (!src || src.status !== 'ready') return res.status(400).json({ error: 'The song is not ready yet' });
  const start = +b.start, end = +b.end;
  if (!(start >= 0 && end > start && end <= src.duration + 0.5)) return res.status(400).json({ error: 'Pick a start and end inside the song' });
  const len = end - start;
  if (len < cfg.MIN_CLIP_SEC - 0.01 || len > cfg.MAX_CLIP_SEC + 0.01) return res.status(400).json({ error: `Clips must be ${cfg.MIN_CLIP_SEC}-${cfg.MAX_CLIP_SEC} seconds` });
  if (!cfg.SIZES[b.aspect]) return res.status(400).json({ error: 'Unknown size' });
  const filter = filters.get(b.filter).id;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.overlay || ''));
  if (!m) return res.status(400).json({ error: 'Missing overlay layer' });
  const png = Buffer.from(m[1], 'base64');
  if (png.length > 12e6 || png.readUInt32BE(0) !== 0x89504e47) return res.status(400).json({ error: 'Bad overlay image' });
  const caption = String(b.caption || '').slice(0, 500);
  const tags = [...new Set([...(Array.isArray(b.tags) ? b.tags : []), ...(caption.match(/#[\p{L}\p{N}_]+/gu) || [])].map(cleanTag).filter(Boolean))].slice(0, 15);
  if (limit('post:' + req.user.id, 30, 60 * 60e3)) return res.status(429).json({ error: 'Slow down a little, try again later' });

  const id = rid(9);
  const dir = path.join(media.CLIP_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'overlay.png'), png);
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ cx: +b.cx, cy: +b.cy }));
  db.transaction(() => {
    db.prepare(`INSERT INTO posts (id,user_id,source_id,ytid,song,start,end,aspect,filter,caption,status,created)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.user.id, src.id, src.ytid, String(b.song || src.title || 'Untitled').slice(0, 150),
      +start.toFixed(2), +end.toFixed(2), b.aspect, filter, caption, 'rendering', now());
    const ins = db.prepare('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?,?)');
    tags.forEach(t => ins.run(id, t));
  })();
  media.renderClip(id);
  const p = db.prepare(`${POST_SELECT} WHERE p.id=@id`).get({ me: req.user.id, id });
  res.json({ post: postJson(p, req.user.id) });
});

function toggle(table) {
  return (req, res) => {
    const p = db.prepare(`SELECT id FROM posts WHERE id=? AND status='ready'`).get(req.params.id);
    if (!p) return res.status(404).json({ error: 'Not found' });
    const on = req.body && typeof req.body.on === 'boolean' ? req.body.on : null;
    const has = !!db.prepare(`SELECT 1 FROM ${table} WHERE post_id=? AND user_id=?`).get(p.id, req.user.id);
    const want = on === null ? !has : on;
    if (want && !has) db.prepare(`INSERT INTO ${table} (post_id,user_id,created) VALUES (?,?,?)`).run(p.id, req.user.id, now());
    if (!want && has) db.prepare(`DELETE FROM ${table} WHERE post_id=? AND user_id=?`).run(p.id, req.user.id);
    const likes = db.prepare('SELECT COUNT(*) n FROM likes WHERE post_id=?').get(p.id).n;
    res.json({ on: want, likes });
  };
}
api.post('/posts/:id/like', need, toggle('likes'));
api.post('/posts/:id/save', need, toggle('saves'));

api.delete('/posts/:id', need, (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
  if (!p || p.user_id !== req.user.id) return res.status(404).json({ error: 'Not found' });
  if (p.status === 'rendering') return res.status(409).json({ error: 'Still rendering, try again in a moment' });
  db.prepare('DELETE FROM posts WHERE id=?').run(p.id);
  fs.rmSync(path.join(media.CLIP_DIR, p.id), { recursive: true, force: true });
  res.json({ ok: true });
});

app.use('/api', api);

/* ---------- static ---------- */
const media404 = (req, res) => res.status(404).end();
app.use('/media/sources', express.static(media.SRC_DIR, { index: false, dotfiles: 'deny', maxAge: '1h' }), media404);
app.use('/media/clips', (req, res, next) => (/\/(clip\.mp4|thumb\.jpg)$/.test(req.path) ? next() : media404(req, res)),
  express.static(media.CLIP_DIR, { index: false, maxAge: '7d', immutable: true }), media404);
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));
// Twemoji sticker art (https://github.com/jdecked/twemoji, CC-BY 4.0), served locally so canvas export stays same-origin.
app.use('/stickers', express.static(path.join(__dirname, '..', 'node_modules', '@twemoji', 'svg'), { maxAge: '30d' }));
app.get('/vendor/fabric.min.js', (_req, res) => res.sendFile(path.join(__dirname, '..', 'node_modules', 'fabric', 'dist', 'index.min.js'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: `File too big (max ${cfg.MAX_UPLOAD_MB} MB)` });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

media.cleanup();
app.listen(cfg.PORT, () => console.log(`hookd running on http://localhost:${cfg.PORT}`));
