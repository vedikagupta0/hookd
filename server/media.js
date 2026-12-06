// Media jobs: fetching from YouTube with yt-dlp, processing uploads, and rendering clips with ffmpeg.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const cfg = require('./config');
const db = require('./db');
const filters = require('../shared/filters');

const SRC_DIR = path.join(cfg.DATA_DIR, 'sources');
const CLIP_DIR = path.join(cfg.DATA_DIR, 'clips');
fs.mkdirSync(SRC_DIR, { recursive: true });
fs.mkdirSync(CLIP_DIR, { recursive: true });

/* ---------- tiny job queue ---------- */
const queue = [];
let running = 0;
function enqueue(fn) {
  queue.push(fn);
  pump();
}
function pump() {
  while (running < cfg.JOB_CONCURRENCY && queue.length) {
    const fn = queue.shift();
    running++;
    Promise.resolve()
      .then(fn)
      .catch(err => console.error('[job]', err))
      .finally(() => { running--; pump(); });
  }
}

/* ---------- process helpers ---------- */
function run(bin, args, { onLine, timeoutMs = 20 * 60e3 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', buf = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${path.basename(bin)} timed out`)); }, timeoutMs);
    const feed = chunk => {
      if (!onLine) return;
      buf += chunk;
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop();
      lines.forEach(onLine);
    };
    p.stdout.on('data', d => { out += d; feed(String(d)); });
    p.stderr.on('data', d => { err += d; if (err.length > 64e3) err = err.slice(-32e3); feed(String(d)); });
    p.on('error', e => { clearTimeout(timer); reject(e.code === 'ENOENT' ? new Error(`${bin} is not installed`) : e); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ out, err });
      else { const e = new Error(`${path.basename(bin)} exited with ${code}`); e.stderr = err; reject(e); }
    });
  });
}

async function probe(file) {
  const { out } = await run(cfg.FFPROBE_BIN, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeoutMs: 60e3 });
  const j = JSON.parse(out);
  const v = j.streams.find(s => s.codec_type === 'video');
  const a = j.streams.find(s => s.codec_type === 'audio');
  return { duration: +j.format.duration || 0, video: v, audio: a };
}

const setSource = (id, fields) => {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE sources SET ${keys.map(k => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...fields, id });
};

/* ---------- YouTube ---------- */
const YT_RE = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/;
function parseYouTube(url) {
  if (typeof url !== 'string' || url.length > 500) return null;
  const s = url.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(YT_RE);
  return m ? m[1] : null;
}

function friendlyYtError(stderr = '') {
  if (/does not pass filter/i.test(stderr)) return `That video is longer than ${Math.round(cfg.MAX_SOURCE_SEC / 60)} minutes.`;
  if (/Sign in to confirm/i.test(stderr)) return 'YouTube is asking this server to sign in. Add a cookies file (see README, "YouTube blocks").';
  if (/Unable to connect|ProxyError|getaddrinfo|timed out|Connection refused|Network is unreachable/i.test(stderr)) return 'Could not reach YouTube from the server. Check its internet connection and try again.';
  if (/Private video|members-only|age-restricted|confirm your age/i.test(stderr)) return 'That video is private, members-only or age-restricted.';
  if (/Video unavailable|is not available/i.test(stderr)) return 'That video is unavailable.';
  if (/File is larger than max-filesize/i.test(stderr)) return 'That video file is too large.';
  if (/Unable to download|HTTP Error/i.test(stderr)) return 'YouTube refused the download. Update yt-dlp (see README) and try again.';
  return 'Could not fetch that video.';
}

function fetchYouTube(sourceId, ytid) {
  enqueue(async () => {
    const dir = path.join(SRC_DIR, sourceId);
    fs.mkdirSync(dir, { recursive: true });
    setSource(sourceId, { status: 'downloading', progress: 0 });
    const args = [
      '--no-playlist', '--newline', '--no-part', '--no-mtime',
      '--js-runtimes', cfg.YTDLP_JS_RUNTIME,
      '-f', 'bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/b',
      '--merge-output-format', 'mp4',
      '--match-filter', `duration<=${cfg.MAX_SOURCE_SEC} & !is_live`,
      '--max-filesize', '400M',
      '--write-info-json',
      '-o', path.join(dir, 'dl.%(ext)s'),
      ...cfg.YTDLP_EXTRA,
      `https://www.youtube.com/watch?v=${ytid}`,
    ];
    let last = 0;
    try {
      const { err } = await run(cfg.YTDLP_BIN, args, {
        onLine: line => {
          const m = line.match(/\[download\]\s+([\d.]+)%/);
          if (m) {
            const pct = Math.min(99, +m[1]);
            if (pct - last >= 2) { last = pct; setSource(sourceId, { progress: pct }); }
          }
        },
      });
      const file = fs.readdirSync(dir).find(f => /^dl\.(mp4|mkv|webm)$/.test(f));
      if (!file) throw Object.assign(new Error('no file'), { stderr: err });
      let title = 'YouTube song';
      try { title = JSON.parse(fs.readFileSync(path.join(dir, 'dl.info.json'), 'utf8')).title || title; } catch {}
      setSource(sourceId, { title, status: 'processing', progress: 100 });
      await finishSource(sourceId, path.join(dir, file));
    } catch (e) {
      console.error('[yt-dlp]', ytid, e.message, (e.stderr || '').slice(-600));
      setSource(sourceId, { status: 'error', error: friendlyYtError(e.stderr || e.message) });
    }
  });
}

/* ---------- uploads ---------- */
function processUpload(sourceId, file) {
  enqueue(async () => {
    setSource(sourceId, { status: 'processing', progress: 100 });
    try { await finishSource(sourceId, file); }
    catch (e) {
      console.error('[upload]', e.message, (e.stderr || '').slice(-400));
      setSource(sourceId, { status: 'error', error: e.userMessage || 'Could not read that file. Try an mp4, mov, mp3 or m4a.' });
    }
  });
}

/* Normalise to browser-friendly mp4 (h264/aac, <=720p) and draw waveform + filmstrip. */
async function finishSource(sourceId, input) {
  const dir = path.join(SRC_DIR, sourceId);
  const out = path.join(dir, 'video.mp4');
  const info = await probe(input);
  if (!info.audio) throw Object.assign(new Error('no audio'), { userMessage: 'That file has no sound.' });
  if (info.duration > cfg.MAX_SOURCE_SEC + 1) throw Object.assign(new Error('too long'), { userMessage: `Keep sources under ${Math.round(cfg.MAX_SOURCE_SEC / 60)} minutes.` });

  const okVideo = info.video && info.video.codec_name === 'h264' && (info.video.height || 0) <= 720 && /yuv420p/.test(info.video.pix_fmt || '');
  const okAudio = info.audio.codec_name === 'aac';
  if (!info.video) {
    // Audio-only upload: make a soft gradient video so it can still be clipped and decorated.
    await run(cfg.FFMPEG_BIN, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'gradients=s=720x720:c0=f9c6dc:c1=9fd8f5:c2=ffd54f:nb_colors=3:speed=0.01:r=30',
      '-i', input, '-map', '0:v', '-map', '1:a', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  } else if (input.endsWith('.mp4') && okVideo && okAudio) {
    if (input !== out) fs.renameSync(input, out);
  } else {
    await run(cfg.FFMPEG_BIN, ['-y', '-v', 'error', '-i', input,
      '-vf', "scale='if(gt(ih,720),-2,iw)':'if(gt(ih,720),720,ih)',format=yuv420p",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  }
  for (const f of fs.readdirSync(dir)) if (f !== 'video.mp4' && !f.endsWith('.json')) fs.rmSync(path.join(dir, f), { force: true });

  const { duration } = await probe(out);
  // Waveform: white on transparent, the browser tints it with the theme gradient.
  await run(cfg.FFMPEG_BIN, ['-y', '-v', 'error', '-i', out, '-filter_complex',
    'aformat=channel_layouts=mono,compand=gain=4,showwavespic=s=1600x200:colors=white:scale=sqrt', '-frames:v', '1', path.join(dir, 'wave.png')]);
  // Filmstrip: 12 frames side by side.
  const fps = (12 / Math.max(duration, 1)).toFixed(5);
  await run(cfg.FFMPEG_BIN, ['-y', '-v', 'error', '-i', out, '-vf', `fps=${fps},scale=160:90:force_original_aspect_ratio=increase,crop=160:90,tile=12x1`,
    '-frames:v', '1', '-q:v', '5', path.join(dir, 'strip.jpg')]).catch(() => {});
  setSource(sourceId, { status: 'ready', duration, progress: 100 });
}

/* ---------- render ---------- */
function renderClip(postId) {
  enqueue(async () => {
    const post = db.prepare('SELECT * FROM posts WHERE id=?').get(postId);
    if (!post) return;
    const src = path.join(SRC_DIR, post.source_id, 'video.mp4');
    const dir = path.join(CLIP_DIR, postId);
    const overlay = path.join(dir, 'overlay.png');
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    const [W, H] = cfg.SIZES[post.aspect];
    const len = +(post.end - post.start).toFixed(3);
    const cx = Math.min(1, Math.max(0, +meta.cx || 0.5)).toFixed(4);
    const cy = Math.min(1, Math.max(0, +meta.cy || 0.5)).toFixed(4);
    const fade = Math.min(0.6, len / 6).toFixed(2);
    const graph = [
      `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}:(iw-${W})*${cx}:(ih-${H})*${cy},setsar=1,${filters.ffmpeg(post.filter)},format=rgba[base]`,
      `[1:v]scale=${W}:${H},format=rgba[ov]`,
      `[base][ov]overlay=0:0:format=auto,format=yuv420p,fps=30[v]`,
      `[0:a]afade=t=in:d=0.25,afade=t=out:st=${(len - +fade).toFixed(2)}:d=${fade}[a]`,
    ].join(';');
    try {
      await run(cfg.FFMPEG_BIN, ['-y', '-v', 'error', '-ss', String(post.start), '-t', String(len), '-i', src, '-i', overlay,
        '-filter_complex', graph, '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '160k',
        '-movflags', '+faststart', '-t', String(len), path.join(dir, 'clip.mp4')]);
      await run(cfg.FFMPEG_BIN, ['-y', '-v', 'error', '-ss', String(Math.min(0.5, len / 2)), '-i', path.join(dir, 'clip.mp4'),
        '-frames:v', '1', '-q:v', '4', path.join(dir, 'thumb.jpg')]);
      db.prepare(`UPDATE posts SET status='ready', width=?, height=? WHERE id=?`).run(W, H, postId);
    } catch (e) {
      console.error('[render]', postId, e.message, (e.stderr || '').slice(-600));
      db.prepare(`UPDATE posts SET status='error', error=? WHERE id=?`).run('Rendering failed. Try again.', postId);
    }
  });
}

/* ---------- cleanup: sources are only needed while editing ---------- */
function cleanup() {
  const cutoff = Date.now() - cfg.SOURCE_TTL_HOURS * 3600e3;
  const old = db.prepare('SELECT id FROM sources WHERE created < ?').all(cutoff);
  for (const { id } of old) {
    const busy = db.prepare(`SELECT 1 FROM posts WHERE source_id=? AND status='rendering'`).get(id);
    if (busy) continue;
    fs.rmSync(path.join(SRC_DIR, id), { recursive: true, force: true });
    db.prepare('DELETE FROM sources WHERE id=?').run(id);
  }
}
setInterval(cleanup, 30 * 60e3).unref();

module.exports = { SRC_DIR, CLIP_DIR, parseYouTube, fetchYouTube, processUpload, renderClip, cleanup };
