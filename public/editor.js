// hookd editor: 1 fetch song → 2 trim on the waveform → 3 decorate (filters, text, stickers) → 4 caption + post.
(() => {
const H = window.Hookd;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const { api, toast, esc } = H;
const F = window.HookdFilters;
const fmt1 = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SIZES = () => (H.sizes && H.sizes['9:16'] ? H.sizes : { '9:16': [720, 1280], '4:5': [864, 1080], '1:1': [1080, 1080], '16:9': [1280, 720] });

const S = { step: 1, src: null, start: 0, end: 30, aspect: '9:16', filter: 'normal', cx: 0.5, cy: 0.5, tags: [], overlay: null, poll: 0, raf: 0 };
const tv = $('#tv'), sv = $('#sv');

/* ---------- open / close / steps ---------- */
H.openEditor = () => {
  reset();
  $('#ed').hidden = false;
  document.body.style.overflow = 'hidden';
  $$('video[data-v]').forEach(v => v.pause());
  go(1);
  setTimeout(() => $('#yt').focus(), 50);
};
function close() {
  $('#ed').hidden = true;
  document.body.style.overflow = '';
  tv.pause(); sv.pause();
  cancelAnimationFrame(S.raf); clearTimeout(S.poll);
}
function reset() {
  clearTimeout(S.poll);
  Object.assign(S, { src: null, start: 0, end: 30, aspect: '9:16', filter: 'normal', cx: 0.5, cy: 0.5, tags: [], overlay: null });
  $('#yt').value = ''; $('#ytErr').textContent = ''; $('#prog').hidden = true; $('#file').value = '';
  $('#cap').value = ''; $('#postErr').textContent = ''; drawTags();
  tv.removeAttribute('src'); sv.removeAttribute('src');
  if (canvas) { canvas.clear(); }
  setAspectUI(); setFilter('normal');
  $('#maxMb').textContent = H.limits.maxUploadMb || 300;
}
function go(n) {
  S.step = n;
  $$('[data-step]').forEach(el => { el.hidden = +el.dataset.step !== n; });
  $$('#steps span').forEach(el => { const s = +el.dataset.s; el.classList.toggle('on', s === n); el.classList.toggle('done', s < n); });
  const next = $('#edNext');
  next.hidden = n === 4;
  next.disabled = n === 1 && !(S.src && S.src.status === 'ready');
  next.textContent = n === 3 ? 'Next: caption' : 'Next';
  tv.pause(); sv.pause(); setPlay(false);
  $('.ed-body').scrollTop = 0;
  if (n === 2) enterTrim();
  if (n === 3) enterEdit();
  if (n === 4) enterPost();
}
$('#edBack').onclick = () => (S.step === 1 ? close() : go(S.step - 1));
$('#edNext').onclick = () => go(S.step + 1);
document.addEventListener('keydown', e => {
  if ($('#ed').hidden) return;
  if (e.key === 'Escape' && !(canvas && canvas.getActiveObject() && canvas.getActiveObject().isEditing)) { S.step === 1 ? close() : go(S.step - 1); }
});

/* ---------- step 1: fetch ---------- */
function showProg(title, pct) {
  $('#prog').hidden = false;
  $('#progT').textContent = title;
  const bar = $('#pbar');
  bar.classList.toggle('indet', pct == null);
  bar.firstElementChild.style.width = pct == null ? '' : clamp(pct, 0, 100) + '%';
  $('#progP').textContent = pct == null ? '' : Math.round(pct) + '%';
}
$('#ytForm').onsubmit = async e => {
  e.preventDefault();
  $('#ytErr').textContent = '';
  const url = $('#yt').value.trim();
  if (!url) { $('#ytErr').textContent = 'Paste a YouTube link first.'; return; }
  showProg('Asking YouTube…', null);
  try { const { source } = await api('/sources', { method: 'POST', json: { url } }); track(source); }
  catch (err) { $('#prog').hidden = true; $('#ytErr').textContent = err.message; }
};
function track(src) {
  S.src = src;
  clearTimeout(S.poll);
  if (src.status === 'ready') { showProg('Ready: ' + (src.title || 'your song'), 100); setTimeout(() => go(2), 250); return; }
  if (src.status === 'error') { $('#prog').hidden = true; $('#ytErr').textContent = src.error || 'Could not get that song.'; return; }
  const label = { queued: 'Waiting in line…', downloading: 'Downloading video + audio…', processing: 'Drawing the waveform…' }[src.status] || 'Working…';
  showProg(label, src.status === 'downloading' && src.progress > 0 ? src.progress : null);
  S.poll = setTimeout(async () => {
    try { const { source } = await api('/sources/' + src.id); if (!$('#ed').hidden) track(source); }
    catch (err) { $('#prog').hidden = true; $('#ytErr').textContent = err.message; }
  }, 1000);
}
function upload(file) {
  if (!file) return;
  $('#ytErr').textContent = '';
  if (file.size > (H.limits.maxUploadMb || 300) * 1048576) { $('#ytErr').textContent = 'That file is too big.'; return; }
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/sources/upload');
  xhr.setRequestHeader('x-filename', file.name.replace(/[^\x20-\x7e]/g, '').slice(0, 120) || 'upload');
  xhr.upload.onprogress = e => e.lengthComputable && showProg('Uploading…', (e.loaded / e.total) * 100);
  xhr.onload = () => {
    let j = {}; try { j = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 200 && xhr.status < 300) track(j.source);
    else { $('#prog').hidden = true; $('#ytErr').textContent = j.error || 'Upload failed.'; }
  };
  xhr.onerror = () => { $('#prog').hidden = true; $('#ytErr').textContent = 'Upload failed. Check your connection.'; };
  showProg('Uploading…', 0);
  xhr.send(file);
}
$('#file').onchange = e => upload(e.target.files[0]);
const drop = $('#drop');
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files[0]); });

/* ---------- step 2: trim on the waveform ---------- */
const track$ = $('#track'), win = $('#win');
let dur = 0;
function enterTrim() {
  const src = S.src;
  $('#songT').textContent = src.title || 'Find the best part';
  if (tv.getAttribute('src') !== src.video) {
    tv.src = src.video;
    dur = src.duration;
    const len = Math.min(30, dur);
    S.start = +clamp(dur * 0.3, 0, Math.max(0, dur - len)).toFixed(1);
    S.end = +(S.start + len).toFixed(1);
    tv.currentTime = S.start;
  }
  $('#film').style.backgroundImage = `url("${src.strip}")`;
  $('#wave').style.webkitMaskImage = $('#wave').style.maskImage = `url("${src.wave}")`;
  paintTrim();
}
const pxOf = t => (t / dur) * track$.clientWidth;
function paintTrim() {
  if (!dur) return;
  const W = track$.clientWidth, l = pxOf(S.start), r = pxOf(S.end);
  win.style.left = l + 'px'; win.style.width = (r - l) + 'px';
  $('#dimL').style.left = '0'; $('#dimL').style.width = l + 'px';
  $('#dimR').style.left = r + 'px'; $('#dimR').style.width = (W - r) + 'px';
  $('#tS').textContent = fmt1(S.start); $('#tE').textContent = fmt1(S.end);
  const len = S.end - S.start;
  $('#tL').innerHTML = `<b>${len.toFixed(1)}s</b> clip`;
  $('#gl').setAttribute('aria-valuetext', fmt1(S.start)); $('#gr').setAttribute('aria-valuetext', fmt1(S.end));
  paintHead();
}
function paintHead() { if (dur) $('#ph').style.left = pxOf(tv.currentTime || 0) - 1 + 'px'; }
function setRange(s, e, which) {
  const { minClip, maxClip } = H.limits;
  s = clamp(s, 0, dur); e = clamp(e, 0, dur);
  if (which === 's') { s = clamp(s, Math.max(0, e - maxClip), e - minClip); }
  else if (which === 'e') { e = clamp(e, s + minClip, Math.min(dur, s + maxClip)); }
  else { const len = S.end - S.start; s = clamp(s, 0, dur - len); e = s + len; }
  S.start = +s.toFixed(2); S.end = +e.toFixed(2);
  paintTrim();
}
let drag = null;
track$.addEventListener('pointerdown', e => {
  if (!dur) return;
  const rect = track$.getBoundingClientRect(), t = ((e.clientX - rect.left) / rect.width) * dur;
  const mode = e.target.id === 'gl' ? 's' : e.target.id === 'gr' ? 'e' : e.target === win ? 'm' : 'seek';
  if (mode === 'seek') { tv.currentTime = clamp(t, 0, dur); paintHead(); return; }
  drag = { mode, t0: t, s0: S.start, e0: S.end, wasPlaying: !tv.paused };
  track$.setPointerCapture(e.pointerId);
  e.preventDefault();
});
track$.addEventListener('pointermove', e => {
  if (!drag) return;
  const rect = track$.getBoundingClientRect(), t = ((e.clientX - rect.left) / rect.width) * dur;
  const d = t - drag.t0;
  if (drag.mode === 's') { setRange(drag.s0 + d, S.end, 's'); tv.currentTime = S.start; }
  else if (drag.mode === 'e') { setRange(S.start, drag.e0 + d, 'e'); tv.currentTime = Math.max(S.start, S.end - 2); }
  else { setRange(drag.s0 + d, 0, 'm'); tv.currentTime = S.start; }
});
const endDrag = () => { if (drag) { drag = null; if (!tv.paused) tv.currentTime = S.start; } };
track$.addEventListener('pointerup', endDrag);
track$.addEventListener('pointercancel', endDrag);
for (const [id, w] of [['#gl', 's'], ['#gr', 'e']]) {
  $(id).addEventListener('keydown', e => {
    const k = { ArrowLeft: -0.5, ArrowRight: 0.5, ArrowDown: -0.1, ArrowUp: 0.1 }[e.key];
    if (k == null) return;
    e.preventDefault();
    w === 's' ? setRange(S.start + k, S.end, 's') : setRange(S.start, S.end + k, 'e');
  });
}
$$('.nud').forEach(b => b.onclick = () => {
  const [w, d] = b.dataset.n.split(':');
  w === 's' ? setRange(S.start + +d, S.end, 's') : setRange(S.start, S.end + +d, 'e');
  tv.currentTime = w === 's' ? S.start : Math.max(S.start, S.end - 2);
});
$('#tSetS').onclick = () => { setRange(tv.currentTime, S.end, 's'); };
$('#tSetE').onclick = () => { setRange(S.start, tv.currentTime, 'e'); };
function setPlay(on) { $('#tPlay').textContent = on ? '❚❚ Pause' : '▶ Play clip'; }
$('#tPlay').onclick = () => {
  if (tv.paused) { if (tv.currentTime < S.start || tv.currentTime >= S.end - 0.05) tv.currentTime = S.start; tv.play().catch(() => {}); }
  else tv.pause();
};
tv.addEventListener('play', () => { setPlay(true); loop(); });
tv.addEventListener('pause', () => setPlay(false));
tv.addEventListener('seeked', paintHead);
// one animation loop keeps the playhead moving and both players looping the selection
function loop() {
  cancelAnimationFrame(S.raf);
  const tick = () => {
    if (S.step === 2 && !tv.paused) { if (tv.currentTime >= S.end) tv.currentTime = S.start; paintHead(); }
    if (S.step === 3 && !sv.paused && (sv.currentTime >= S.end || sv.currentTime < S.start - 0.5)) sv.currentTime = S.start;
    if (!tv.paused || !sv.paused) S.raf = requestAnimationFrame(tick);
  };
  S.raf = requestAnimationFrame(tick);
}
addEventListener('resize', () => { if (S.step === 2) paintTrim(); if (S.step === 3) sizeStage(); });

/* ---------- step 3: decorate ---------- */
let canvas = null, stageW = 0, stageH = 0;
const FONTS = [['Fredoka', 700], ['Pacifico', 400], ['Bebas Neue', 400], ['Caveat', 700], ['Permanent Marker', 400], ['Nunito', 800]];
const COLORS = ['#ffffff', '#2b2233', '#f9c6dc', '#f48fb8', '#9fd8f5', '#4fb3e8', '#ffd54f', '#f5b400'];
const STICKERS = ['1f3b5', '1f3b6', '1f3a7', '1f3a4', '1f496', '2728', '1f525', '1f308', '2b50', '1f4ab', '1f98b', '1f338',
  '1f60d', '1f972', '1f62d', '1fae0', '1f979', '1f60e', '1f973', '1f480', '1f483', '1f57a', '1f3b8', '1f3b9', '1f941',
  '1f3ba', '1f4bf', '1f4fb', '1f319', '2601', '1f31e', '1f352', '1f380', '1f451', '1f48c', '1f4af'];
const tstate = { font: 'Fredoka', color: '#ffffff', style: 'plain' };

$('#fonts').innerHTML = FONTS.map(([f, w]) => `<button class="chip fontbtn" data-f="${f}" aria-pressed="${f === tstate.font}" style="font-family:'${f}';font-weight:${w}">${f.split(' ')[0]}</button>`).join('');
$('#colors').innerHTML = COLORS.map(c => `<button class="swatch" data-c="${c}" aria-label="Colour ${c}" aria-pressed="${c === tstate.color}" style="background:${c}"></button>`).join('');
$('#sgrid').innerHTML = STICKERS.map(c => `<button data-s="${c}" aria-label="Add sticker"><img src="/stickers/${c}.svg" alt="" loading="lazy"></button>`).join('');
$('#fgrid').innerHTML = F.FILTERS.map(f => `<button class="fbtn" data-flt="${f.id}" aria-pressed="${f.id === 'normal'}"><span class="sw" style="filter:${F.css(f.id)}"><i style="background:${f.tint || 'transparent'}"></i></span>${esc(f.name)}</button>`).join('');

$('#ttabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#ttabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  $$('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== b.dataset.p; });
};

function ensureCanvas() {
  if (canvas) return;
  canvas = new fabric.Canvas('fc', { preserveObjectStacking: true, selection: false });
  canvas.on('selection:created', onSel); canvas.on('selection:updated', onSel); canvas.on('selection:cleared', onSel);
  canvas.on('text:changed', e => { if (e.target === canvas.getActiveObject()) $('#txt').value = e.target.text; });
}
function enterEdit() {
  ensureCanvas();
  if (sv.getAttribute('src') !== S.src.video) sv.src = S.src.video;
  $$('.fbtn .sw').forEach(s => { s.style.backgroundImage = `url("${S.src.strip}")`; });
  sv.muted = false;
  const start = () => { sv.currentTime = S.start; sv.play().then(loop).catch(() => { sv.muted = true; sv.play().then(loop).catch(() => {}); }); };
  sv.readyState >= 1 ? start() : sv.addEventListener('loadedmetadata', start, { once: true });
  sv.addEventListener('loadedmetadata', sizeStage, { once: true });
  sizeStage();
}
sv.addEventListener('play', loop);
function sizeStage() {
  const [aw, ah] = SIZES()[S.aspect];
  const ratio = aw / ah;
  const availW = Math.min($('.stage-wrap').clientWidth || 360, 560);
  const maxH = Math.min(innerHeight * 0.62, 680);
  const w = Math.round(Math.min(availW, maxH * ratio)), h = Math.round(w / ratio);
  const st = $('#stage'); st.style.width = w + 'px'; st.style.height = h + 'px';
  if (canvas) {
    if (stageW && (stageW !== w || stageH !== h)) {
      const kx = w / stageW, ky = h / stageH;
      canvas.getObjects().forEach(o => { o.set({ left: o.left * kx, top: o.top * ky, scaleX: o.scaleX * kx, scaleY: o.scaleY * kx }); o.setCoords(); });
    }
    canvas.setDimensions({ width: w, height: h });
    canvas.requestRenderAll();
  }
  stageW = w; stageH = h;
  // show the framing slider for the axis that gets cropped
  const vr = sv.videoWidth && sv.videoHeight ? sv.videoWidth / sv.videoHeight : 16 / 9;
  $('#posX').hidden = !(vr > ratio + 0.01);
  $('#posY').hidden = !(vr < ratio - 0.01);
  sv.style.objectPosition = `${S.cx * 100}% ${S.cy * 100}%`;
}
function setAspectUI() { $$('#aspects .chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.a === S.aspect)); }
$('#aspects').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; S.aspect = b.dataset.a; setAspectUI(); sizeStage(); };
$('#cx').oninput = e => { S.cx = +e.target.value; sizeStage(); };
$('#cy').oninput = e => { S.cy = +e.target.value; sizeStage(); };

function setFilter(id) {
  S.filter = F.get(id).id;
  sv.style.filter = F.css(S.filter);
  $('#tint').style.background = F.get(S.filter).tint || 'transparent';
  $$('.fbtn').forEach(b => b.setAttribute('aria-pressed', b.dataset.flt === S.filter));
}
$('#fgrid').onclick = e => { const b = e.target.closest('[data-flt]'); if (b) setFilter(b.dataset.flt); };

// fabric object look: candy handles
function deco(o) {
  o.set({ cornerColor: '#ffd54f', cornerStrokeColor: '#f48fb8', borderColor: '#f48fb8', cornerStyle: 'circle', transparentCorners: false, cornerSize: 14, borderScaleFactor: 2, padding: 6 });
  return o;
}
const isLight = hex => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return r * 0.299 + g * 0.587 + b * 0.114 > 160; };
function styleText(o) {
  const c = tstate.color, fw = (FONTS.find(f => f[0] === tstate.font) || [0, 400])[1];
  const base = { fontFamily: tstate.font, fontWeight: fw, fill: c, backgroundColor: '', stroke: null, strokeWidth: 0, shadow: null };
  if (tstate.style === 'box') Object.assign(base, { backgroundColor: c, fill: isLight(c) ? '#2b2233' : '#ffffff' });
  if (tstate.style === 'outline') Object.assign(base, { stroke: isLight(c) ? '#2b2233' : '#ffffff', strokeWidth: Math.max(2, o.fontSize * 0.07), paintFirst: 'stroke', strokeLineJoin: 'round' });
  if (tstate.style === 'shadow') base.shadow = new fabric.Shadow({ color: c === '#ffffff' ? 'rgba(244,143,184,.95)' : c, blur: 22 });
  o.set(base);
}
async function loadFont() { try { await document.fonts.load(`${(FONTS.find(f => f[0] === tstate.font) || [0, 400])[1]} 40px "${tstate.font}"`); } catch {} }
const activeText = () => { const o = canvas && canvas.getActiveObject(); return o && o.type === 'textbox' ? o : null; };
async function applyToActive() { const o = activeText(); if (!o) return; await loadFont(); styleText(o); o.initDimensions && o.initDimensions(); o.setCoords(); canvas.requestRenderAll(); }

$('#addText').onclick = async () => {
  await loadFont();
  const text = $('#txt').value.trim() || 'best part ever';
  const o = new fabric.Textbox(text, {
    left: stageW / 2, top: stageH * (0.3 + Math.random() * 0.2), originX: 'center', originY: 'center',
    width: stageW * 0.8, fontSize: Math.round(stageW * 0.09), textAlign: 'center', lineHeight: 1.1, splitByGrapheme: false,
  });
  styleText(o); deco(o);
  canvas.add(o); canvas.setActiveObject(o); canvas.requestRenderAll();
  $('#txt').value = text;
};
$('#txt').addEventListener('input', () => { const o = activeText(); if (o) { o.set('text', $('#txt').value || ' '); canvas.requestRenderAll(); } });
$('#fonts').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; tstate.font = b.dataset.f; $$('#fonts .chip').forEach(x => x.setAttribute('aria-pressed', x === b)); applyToActive(); };
$('#colors').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; tstate.color = b.dataset.c; $$('#colors .swatch').forEach(x => x.setAttribute('aria-pressed', x === b)); applyToActive(); };
$('#tstyles').onclick = e => { const b = e.target.closest('[data-st]'); if (!b) return; tstate.style = b.dataset.st; $$('#tstyles .chip').forEach(x => x.setAttribute('aria-pressed', x === b)); applyToActive(); };

$('#sgrid').onclick = async e => {
  const b = e.target.closest('[data-s]'); if (!b) return;
  try {
    // Twemoji SVGs have no pixel size, so rasterise each one to a crisp 512px bitmap first.
    const svgImg = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `/stickers/${b.dataset.s}.svg`; });
    const bmp = document.createElement('canvas'); bmp.width = bmp.height = 512;
    bmp.getContext('2d').drawImage(svgImg, 0, 0, 512, 512);
    const img = new fabric.FabricImage(bmp);
    const size = stageW * 0.24;
    img.set({ originX: 'center', originY: 'center', left: stageW * (0.3 + Math.random() * 0.4), top: stageH * (0.25 + Math.random() * 0.5),
      scaleX: size / img.width, scaleY: size / img.height, angle: Math.round(Math.random() * 30 - 15) });
    deco(img); canvas.add(img); canvas.setActiveObject(img); canvas.requestRenderAll();
  } catch { toast('Could not load that sticker'); }
};

function onSel() {
  const o = canvas.getActiveObject();
  $('#selBar').hidden = !o;
  if (o && o.type === 'textbox') $('#txt').value = o.text;
  $('#addText').textContent = o && o.type === 'textbox' ? 'Add another text' : 'Add text';
}
$('#selDel').onclick = () => { const o = canvas.getActiveObject(); if (o) { canvas.remove(o); canvas.discardActiveObject(); canvas.requestRenderAll(); } };
$('#selFront').onclick = () => { const o = canvas.getActiveObject(); if (o) { canvas.bringObjectToFront(o); canvas.requestRenderAll(); } };
$('#selDup').onclick = async () => {
  const o = canvas.getActiveObject(); if (!o) return;
  const c = await o.clone(); c.set({ left: o.left + 24, top: o.top + 24 }); deco(c);
  canvas.add(c); canvas.setActiveObject(c); canvas.requestRenderAll();
};
document.addEventListener('keydown', e => {
  if ($('#ed').hidden || S.step !== 3 || !canvas) return;
  const o = canvas.getActiveObject();
  if (!o || o.isEditing || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); $('#selDel').click(); }
});

/* overlay = filter tint + every text and sticker, at the final video size */
function exportOverlay() {
  const [W, Hh] = SIZES()[S.aspect];
  canvas.discardActiveObject(); canvas.renderAll();
  const layer = canvas.toCanvasElement(W / stageW);
  const out = document.createElement('canvas'); out.width = W; out.height = Hh;
  const ctx = out.getContext('2d');
  const tint = F.get(S.filter).tint;
  if (tint) { ctx.fillStyle = tint; ctx.fillRect(0, 0, W, Hh); }
  ctx.drawImage(layer, 0, 0, W, Hh);
  return out;
}
// first-frame preview for step 4: video frame + filter + overlay, the same maths ffmpeg uses
function composePreview(overlay) {
  const W = overlay.width, Hh = overlay.height;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const ctx = c.getContext('2d');
  try {
    const vw = sv.videoWidth, vh = sv.videoHeight;
    if (vw) {
      const k = Math.max(W / vw, Hh / vh), dw = vw * k, dh = vh * k;
      ctx.filter = F.css(S.filter);
      ctx.drawImage(sv, (W - dw) * S.cx, (Hh - dh) * S.cy, dw, dh);
      ctx.filter = 'none';
    }
  } catch {}
  ctx.drawImage(overlay, 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}

/* ---------- step 4: caption + post ---------- */
function enterPost() {
  const ov = exportOverlay();
  S.overlay = ov.toDataURL('image/png');
  $('#mini').src = composePreview(ov);
  $('#postSong').textContent = `🎵 ${S.src.title || 'Your song'} · ${fmt1(S.start)}–${fmt1(S.end)} · ${S.aspect} · ${F.get(S.filter).name}`;
  api('/tags').then(({ tags }) => {
    const base = tags.map(t => t.tag);
    for (const t of ['hook', 'bestpart', 'onrepeat', 'chorus', 'vibes']) if (!base.includes(t)) base.push(t);
    $('#sugg').innerHTML = base.slice(0, 12).map(t => `<button class="chip" data-t="${esc(t)}">+ #${esc(t)}</button>`).join('');
  }).catch(() => {});
  setTimeout(() => $('#cap').focus(), 50);
}
function drawTags() { $('#tagList').innerHTML = S.tags.map((t, i) => `<span class="chip">#${esc(t)}<button data-i="${i}" aria-label="Remove #${esc(t)}">✕</button></span>`).join(''); }
function addTag(v) {
  v = String(v ?? $('#tagIn').value).toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 30);
  if (v && !S.tags.includes(v) && S.tags.length < 15) { S.tags.push(v); drawTags(); }
  $('#tagIn').value = '';
}
$('#tagIn').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ' || e.key === ',') { e.preventDefault(); addTag(); }
  else if (e.key === 'Backspace' && !e.target.value && S.tags.length) { S.tags.pop(); drawTags(); }
});
$('#tagIn').addEventListener('blur', () => addTag());
$('#tagList').onclick = e => { const b = e.target.closest('button'); if (b) { S.tags.splice(+b.dataset.i, 1); drawTags(); } };
$('#sugg').onclick = e => { const b = e.target.closest('[data-t]'); if (b) addTag(b.dataset.t); };
$('#postBtn').onclick = async () => {
  addTag();
  const b = $('#postBtn');
  b.disabled = true; b.textContent = 'Posting…'; $('#postErr').textContent = '';
  try {
    await api('/posts', { method: 'POST', json: {
      sourceId: S.src.id, song: S.src.title, start: S.start, end: S.end, aspect: S.aspect, filter: S.filter,
      cx: S.cx, cy: S.cy, overlay: S.overlay, caption: $('#cap').value.trim(), tags: S.tags,
    } });
    close();
    toast('Posted! Rendering your clip ✨');
    H.showMine();
  } catch (err) { $('#postErr').textContent = err.message; }
  finally { b.disabled = false; b.textContent = 'Post clip'; }
};
})();
