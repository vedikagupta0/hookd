const path = require('path');

const num = (v, d) => (v !== undefined && v !== '' && !isNaN(+v) ? +v : d);

module.exports = {
  PORT: num(process.env.PORT, 3000),
  DATA_DIR: path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data')),
  YTDLP_BIN: process.env.YTDLP_BIN || 'yt-dlp',
  // Extra yt-dlp flags, e.g. "--cookies /app/cookies.txt" when YouTube asks to sign in.
  YTDLP_EXTRA: (process.env.YTDLP_EXTRA || '').split(' ').filter(Boolean),
  // yt-dlp needs a JS runtime for YouTube since 2025.11; Node is already here.
  YTDLP_JS_RUNTIME: process.env.YTDLP_JS_RUNTIME || 'node',
  FFMPEG_BIN: process.env.FFMPEG_BIN || 'ffmpeg',
  FFPROBE_BIN: process.env.FFPROBE_BIN || 'ffprobe',
  MAX_SOURCE_SEC: num(process.env.MAX_SOURCE_SEC, 15 * 60),
  MAX_CLIP_SEC: num(process.env.MAX_CLIP_SEC, 90),
  MIN_CLIP_SEC: 3,
  MAX_UPLOAD_MB: num(process.env.MAX_UPLOAD_MB, 300),
  SOURCE_TTL_HOURS: num(process.env.SOURCE_TTL_HOURS, 24),
  JOB_CONCURRENCY: num(process.env.JOB_CONCURRENCY, 2),
  COOKIE_SECURE: process.env.COOKIE_SECURE === '1',
  SIZES: { '9:16': [720, 1280], '4:5': [864, 1080], '1:1': [1080, 1080], '16:9': [1280, 720] },
};
