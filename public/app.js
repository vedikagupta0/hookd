// hookd feed, accounts, likes and saves.
(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = t => { t = Math.max(0, Math.floor(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const store = {
  get(k, d) { try { const v = localStorage.getItem('hookd.' + k); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('hookd.' + k, v); } catch {} },
};
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2400); }
async function api(path, opts = {}) {
  const o = { credentials: 'same-origin', ...opts, headers: { ...(opts.headers || {}) } };
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers['content-type'] = 'application/json'; delete o.json; }
  const r = await fetch('/api' + path, o);
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j.error || `Request failed (${r.status})`); e.status = r.status; throw e; }
  return j;
}
const ICON = {
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>',
  note: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M9 18a3 3 0 1 1-2-2.8V5l12-2v11a3 3 0 1 1-2-2.8V6.3L9 7.8z"/></svg>',
  muted: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/></svg>',
  sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
};
const hue = n => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) % 3; return ['var(--pink)', 'var(--sky)', 'var(--gold)'][h]; };
const ago = t => { const s = (Date.now() - t) / 1e3; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : s < 604800 ? Math.floor(s / 86400) + 'd' : new Date(t).toLocaleDateString(); };

/* ---------- theme ---------- */
function applyTheme(t) { document.documentElement.dataset.theme = t; $('#themeBtn').innerHTML = t === 'dark' ? ICON.sun : ICON.moon; store.set('theme', t); }
applyTheme(document.documentElement.dataset.theme || 'light');
$('#themeBtn').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* ---------- session ---------- */
const H = window.Hookd = { me: null, limits: { maxClip: 90, minClip: 3, maxUploadMb: 300 }, sizes: {}, api, toast, esc, fmt, ICON, store };
function paintMe() {
  const b = $('#meBtn');
  if (H.me) b.innerHTML = `<span class="av" style="background:${hue(H.me.username)}">${esc(H.me.username[0].toUpperCase())}</span><span>${esc(H.me.username)}</span>`;
  else b.textContent = 'Log in';
}
let authMode = 'login', authThen = null;
H.requireLogin = (why) => new Promise(res => {
  if (H.me) return res(true);
  authThen = res;
  $('#authSub').textContent = why || 'Log in to post clips, like and save.';
  openAuth('login');
});
function openAuth(mode) {
  authMode = mode;
  $('#authT').textContent = mode === 'login' ? 'Welcome back' : 'Join hookd';
  $('#authGo').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('#authSwitch').textContent = mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in';
  $('#ap').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('#authErr').textContent = '';
  $('#authSheet').classList.add('open');
  setTimeout(() => $('#au').focus(), 30);
}
function closeAuth(ok) { $('#authSheet').classList.remove('open'); if (authThen) { authThen(!!ok); authThen = null; } }
$('#authSwitch').onclick = () => openAuth(authMode === 'login' ? 'signup' : 'login');
$('#authClose').onclick = () => closeAuth(false);
$('#authForm').onsubmit = async e => {
  e.preventDefault();
  $('#authGo').disabled = true; $('#authErr').textContent = '';
  try {
    const j = await api('/auth/' + (authMode === 'login' ? 'login' : 'signup'), { method: 'POST', json: { username: $('#au').value, password: $('#ap').value } });
    H.me = j.user; paintMe(); $('#ap').value = '';
    toast(authMode === 'login' ? `Hey ${H.me.username} 💖` : 'Account created ✨');
    closeAuth(true); load(true);
  } catch (err) { $('#authErr').textContent = err.message; }
  finally { $('#authGo').disabled = false; }
};
$('#meBtn').onclick = () => {
  if (!H.me) return H.requireLogin();
  $('#meT').textContent = '@' + H.me.username;
  $('#meSheet').classList.add('open');
};
$('#meClose').onclick = () => $('#meSheet').classList.remove('open');
$('#myClips').onclick = () => { $('#meSheet').classList.remove('open'); setTab('mine'); };
$('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); H.me = null; paintMe(); $('#meSheet').classList.remove('open'); toast('Logged out'); load(true); };
for (const id of ['#authSheet', '#meSheet']) $(id).addEventListener('click', e => { if (e.target === $(id)) id === '#authSheet' ? closeAuth(false) : $(id).classList.remove('open'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#authSheet').classList.contains('open')) closeAuth(false); $('#meSheet').classList.remove('open'); } });

/* ---------- feed ---------- */
let tab = 'feed', tag = '', query = '', offset = 0, posts = [], loading = false;
let soundOn = false;
const byId = id => posts.find(p => p.id === id);

// caption text with its #hashtags made tappable, then any extra tags that were not written in the caption
function capHtml(p) {
  const inCap = new Set();
  // split the raw caption first so escaped entities like &#39; are never mistaken for tags
  const html = String(p.caption || '').split(/(#[\p{L}\p{N}_]+)/u).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    const t = part.slice(1).toLowerCase(); inCap.add(t);
    return `<button class="tag" data-tag="${esc(t)}">${esc(part)}</button>`;
  }).join('');
  const extra = p.tags.filter(t => !inCap.has(t)).map(t => `<button class="tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join(' ');
  return html + (extra ? ' ' + extra : '');
}
function card(p) {
  const [w, h] = (p.aspect || '9:16').split(':');
  const media = p.status === 'ready'
    ? `<div class="media" style="aspect-ratio:${w}/${h}">
        <video data-v src="${esc(p.video)}" poster="${esc(p.thumb)}" loop playsinline muted preload="none"></video>
        <span class="badge"><i>♪</i> ${fmt(p.start)} – ${fmt(p.end)}</span>
        <button class="snd" data-snd aria-label="Toggle sound">${soundOn ? ICON.sound : ICON.muted}</button>
        <div class="burst">${ICON.heart}</div></div>`
    : p.status === 'error'
      ? `<div class="rendering" style="animation:none;background:var(--soft);color:var(--ink)"><b>Render failed</b><span>${esc(p.error || 'Something went wrong')}</span></div>`
      : `<div class="rendering"><div class="spin"></div><b>Rendering your clip…</b><span>Usually 10–40 seconds. It will appear here when ready.</span></div>`;
  const yt = p.ytid ? ` <a href="https://youtu.be/${esc(p.ytid)}?t=${Math.floor(p.start)}" target="_blank" rel="noopener">↗</a>` : '';
  return `<article class="card" data-id="${esc(p.id)}">
    <div class="head"><span class="av lg" style="background:${hue(p.user)}">${esc(p.user[0].toUpperCase())}</span>
      <div class="who"><button data-user="${esc(p.user)}">${esc(p.user)}</button><span>${ago(p.created)}</span></div>
      ${p.mine && p.status !== 'rendering' ? '<button class="del" data-del>Delete</button>' : ''}</div>
    ${media}
    ${p.status === 'ready' ? `<div class="acts">
      <button class="act ${p.liked ? 'on' : ''}" data-like aria-label="Like" aria-pressed="${p.liked}">${ICON.heart}<span>${p.likes}</span></button>
      <button class="act" data-share aria-label="Share">${ICON.share}</button>
      <button class="act sv ${p.saved ? 'on' : ''}" data-save aria-label="Save" aria-pressed="${p.saved}">${ICON.save}</button></div>` : ''}
    <div class="body" ${p.status === 'ready' ? '' : 'style="padding-top:12px"'}>
      <div class="song">${ICON.note}<span>${esc(p.song)}</span>${yt}</div>
      <p class="cap"><b>${esc(p.user)}</b> ${capHtml(p)}</p></div></article>`;
}

const EMPTY = {
  feed: ['No clips yet', 'Be the first: tap + Clip, paste a YouTube link and cut the hook.'],
  top: ['Nothing trending yet', 'Likes from the last 30 days decide the chart.'],
  liked: ['No likes yet', 'Tap the heart, or double-tap a clip.'],
  saved: ['Nothing saved', 'Tap the bookmark on a clip to keep it here.'],
  mine: ["You haven't posted yet", 'Tap + Clip to make your first one.'],
};
function paint() {
  observeOff();
  const feed = $('#feed');
  if (!posts.length) {
    const [h, p] = (query || tag || userF) ? ['No matches', 'Try another word or tag.'] : EMPTY[tab];
    const needLogin = !H.me && ['liked', 'saved', 'mine'].includes(tab);
    feed.innerHTML = `<div class="empty"><svg width="70" height="70" viewBox="0 0 24 24" fill="var(--pink2)"><path d="M9 18a3 3 0 1 1-2-2.8V5l12-2v11a3 3 0 1 1-2-2.8V6.3L9 7.8z"/></svg>
      <h3>${needLogin ? 'Log in to see this' : h}</h3><p>${needLogin ? 'Your likes, saves and clips live in your account.' : p}</p>
      ${needLogin ? '<button class="btn pri" data-login>Log in</button>' : ''}</div>`;
  } else feed.innerHTML = posts.map(card).join('');
  $('#moreBtn').hidden = offset === null;
  const fb = $('#filterbar');
  const f = tag ? '#' + tag : userF ? '@' + userF : '';
  fb.hidden = !f;
  fb.innerHTML = f ? `<button class="chip gold" id="clrF">${esc(f)} ✕</button>` : '';
  observeOn();
  pollRendering();
}

let userF = '';
async function load(reset) {
  if (loading) return;
  loading = true;
  if (reset) { offset = 0; posts = []; }
  const qs = new URLSearchParams({ tab, offset: offset || 0 });
  if (tag) qs.set('tag', tag);
  if (query) qs.set('q', query);
  if (userF) qs.set('user', userF);
  try {
    const j = await api('/posts?' + qs);
    posts = reset ? j.posts : posts.concat(j.posts.filter(p => !byId(p.id)));
    offset = j.next;
    paint();
  } catch (e) { toast(e.message); }
  finally { loading = false; }
}
async function loadTags() {
  try {
    const { tags } = await api('/tags');
    $('#trend').innerHTML = tags.map(t => `<button class="chip" data-tag="${esc(t.tag)}">#${esc(t.tag)}</button>`).join('');
  } catch {}
}
function setTab(t) {
  tab = t;
  document.querySelectorAll('.tab').forEach(x => x.setAttribute('aria-selected', x.dataset.t === t));
  load(true);
}
H.showMine = () => { tag = ''; query = ''; userF = ''; $('#q').value = ''; setTab('feed'); scrollTo({ top: 0, behavior: 'smooth' }); };
H.addPost = p => { posts = posts.filter(x => x.id !== p.id); posts.unshift(p); paint(); };

$('#tabs').onclick = e => { const b = e.target.closest('.tab'); if (b) setTab(b.dataset.t); };
$('#home').onclick = () => { tag = ''; query = ''; userF = ''; $('#q').value = ''; setTab('feed'); scrollTo({ top: 0, behavior: 'smooth' }); };
let qT;
$('#q').oninput = e => { clearTimeout(qT); qT = setTimeout(() => { query = e.target.value.trim(); load(true); }, 250); };
$('#moreBtn').onclick = () => load(false);
$('#trend').onclick = e => { const b = e.target.closest('[data-tag]'); if (b) { tag = b.dataset.tag; userF = ''; load(true); } };
$('#filterbar').onclick = e => { if (e.target.closest('#clrF')) { tag = ''; userF = ''; load(true); } };

/* autoplay the clip that is on screen (muted until you tap the sound button, like Insta) */
let io = null;
function observeOn() {
  io = new IntersectionObserver(entries => {
    for (const en of entries) {
      const v = en.target;
      if (en.isIntersecting && en.intersectionRatio > 0.6) {
        document.querySelectorAll('video[data-v]').forEach(o => { if (o !== v) o.pause(); });
        v.muted = !soundOn; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
      } else v.pause();
    }
  }, { threshold: [0, 0.6, 1] });
  document.querySelectorAll('video[data-v]').forEach(v => io.observe(v));
}
function observeOff() { if (io) io.disconnect(); io = null; }

async function toggle(el, p, kind, force) {
  if (!(await H.requireLogin('Log in to ' + (kind === 'like' ? 'like' : 'save') + ' clips.'))) return;
  const key = kind === 'like' ? 'liked' : 'saved';
  const want = force ?? !p[key];
  if (want === p[key]) return;
  p[key] = want; if (kind === 'like') p.likes += want ? 1 : -1;
  paintActs(el, p);
  try {
    const j = await api(`/posts/${p.id}/${kind}`, { method: 'POST', json: { on: want } });
    p[key] = j.on; p.likes = j.likes; paintActs(el, p);
    if (kind === 'save') toast(j.on ? 'Saved' : 'Removed from saved');
  } catch (e) { p[key] = !want; if (kind === 'like') p.likes += want ? -1 : 1; paintActs(el, p); toast(e.message); }
}
function paintActs(el, p) {
  const l = el.querySelector('[data-like]'), s = el.querySelector('[data-save]');
  if (l) { l.classList.toggle('on', p.liked); l.setAttribute('aria-pressed', p.liked); l.querySelector('span').textContent = p.likes; }
  if (s) { s.classList.toggle('on', p.saved); s.setAttribute('aria-pressed', p.saved); }
}

$('#feed').addEventListener('click', async e => {
  if (e.target.closest('[data-login]')) { H.requireLogin(); return; }
  const el = e.target.closest('.card'); if (!el) return;
  const p = byId(el.dataset.id); if (!p) return;
  const tg = e.target.closest('[data-tag]');
  if (tg) { tag = tg.dataset.tag; userF = ''; scrollTo({ top: 0 }); load(true); return; }
  const us = e.target.closest('[data-user]');
  if (us) { userF = us.dataset.user; tag = ''; scrollTo({ top: 0 }); load(true); return; }
  if (e.target.closest('[data-snd]')) {
    soundOn = !soundOn;
    document.querySelectorAll('video[data-v]').forEach(v => { v.muted = !soundOn; });
    document.querySelectorAll('[data-snd]').forEach(b => { b.innerHTML = soundOn ? ICON.sound : ICON.muted; });
    const v = el.querySelector('video'); if (v && v.paused) v.play().catch(() => {});
    return;
  }
  if (e.target.closest('[data-like]')) return toggle(el, p, 'like');
  if (e.target.closest('[data-save]')) return toggle(el, p, 'save');
  if (e.target.closest('[data-share]')) {
    const link = location.origin + '/?clip=' + p.id;
    const text = `${p.caption} ${p.tags.map(t => '#' + t).join(' ')}\n🎵 ${p.song}`.trim();
    try {
      if (navigator.share) { await navigator.share({ title: p.song, text, url: link }); return; }
      await navigator.clipboard.writeText(text + '\n' + link); toast('Link copied');
    } catch (err) { if (err.name !== 'AbortError') toast(link); }
    return;
  }
  if (e.target.closest('[data-del]')) {
    const b = e.target.closest('[data-del]');
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Delete'; }, 2500); return; }
    try { await api('/posts/' + p.id, { method: 'DELETE' }); posts = posts.filter(x => x !== p); paint(); toast('Deleted'); } catch (err) { toast(err.message); }
    return;
  }
  // tap on video: play/pause; double tap: like with a heart burst
  const v = e.target.closest('.media') && el.querySelector('video');
  if (v) {
    const t = Date.now();
    clearTimeout(el._h);
    if (t - (el._tap || 0) < 300) {
      el._tap = 0;
      const b = el.querySelector('.burst'); b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
      toggle(el, p, 'like', true);
      return;
    }
    el._tap = t;
    el._h = setTimeout(() => { v.paused ? v.play().catch(() => {}) : v.pause(); }, 300);
  }
});

/* poll clips that are still rendering */
let pollT = 0;
function pollRendering() {
  clearTimeout(pollT);
  const pending = posts.filter(p => p.status === 'rendering');
  if (!pending.length) return;
  pollT = setTimeout(async () => {
    let changed = false;
    for (const p of pending) {
      try {
        const { post } = await api('/posts/' + p.id);
        if (post.status !== 'rendering') { Object.assign(p, post); changed = true; if (post.status === 'ready') toast('Your clip is live 🎉'); }
      } catch {}
    }
    changed ? paint() : pollRendering();
  }, 2500);
}

/* ---------- boot ---------- */
(async () => {
  try {
    const j = await api('/me');
    H.me = j.user; H.limits = j.limits; H.sizes = j.sizes;
  } catch {}
  paintMe();
  const clip = new URLSearchParams(location.search).get('clip');
  if (clip) {
    try { const { post } = await api('/posts/' + clip); posts = [post]; offset = null; paint(); history.replaceState(null, '', '/'); }
    catch { load(true); }
  } else load(true);
  loadTags();
})();
$('#newBtn').onclick = async () => { if (await H.requireLogin('Log in to post your clip.')) H.openEditor(); };
})();
