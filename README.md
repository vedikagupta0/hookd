<div align="center">

# 🎵 hookd

**Clip the best part of any song. Decorate it. Share it.**

Paste a YouTube link, drag around the hook on the waveform, add filters, text and stickers, and post it to an Insta-style feed. No chats, just clips.

[![CI](https://github.com/vedikagupta0/hookd/actions/workflows/ci.yml/badge.svg)](https://github.com/vedikagupta0/hookd/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D22.9-f48fb8)
![License](https://img.shields.io/badge/license-MIT-ffd54f)
![Made with](https://img.shields.io/badge/made%20with-yt--dlp%20%C2%B7%20ffmpeg%20%C2%B7%20Fabric.js-9fd8f5)

<img src="docs/screenshots/feed-dark.png" width="250" alt="Feed in dark theme">
<img src="docs/screenshots/trim.png" width="250" alt="Trimming on the waveform">
<img src="docs/screenshots/edit.png" width="250" alt="Adding text, stickers and a filter">

</div>

---

## ✨ Features

| | |
|---|---|
| 🔗 **Fetch** | Paste a YouTube link and the server downloads the video **with audio** using [yt-dlp](https://github.com/yt-dlp/yt-dlp). Or upload your own mp3 / m4a / wav / mp4 / mov. |
| 〰️ **Trim** | A waveform + filmstrip timeline with gold drag handles, ± nudges, "Start here / End here" and loop preview. Clips run 3–90 s. |
| 🖼️ **Frame** | 9:16 Reel, 4:5 Post, 1:1 Square or 16:9 Wide, with sliders to reframe. |
| 🎨 **Filters** | 13 looks (CSSgram-style plus **Candy**, **Sky**, **Golden**). The preview matches the final video exactly. |
| 🔤 **Text** | Drag, resize and rotate. 5 fonts, palette colours, highlight / outline / glow styles. Powered by [Fabric.js](https://github.com/fabricjs/fabric.js). |
| 💖 **Stickers** | 36 music-and-mood [Twemoji](https://github.com/jdecked/twemoji) stickers, all draggable and resizable. |
| 🎬 **Render** | ffmpeg burns everything into an H.264/AAC MP4 with soft audio fades. |
| 📱 **Feed** | Accounts, likes (double-tap too), saves, share links, Trending, Liked, Saved, My clips, trending #tags, search and profiles. Clips autoplay muted until you tap 🔈. |
| 🌗 **Theme** | Baby pink, sky blue and golden yellow, with a dark mode. |

---

## 🚀 Quick start

### Option A: Docker (easiest)

1. Install and **open** [Docker Desktop](https://www.docker.com/products/docker-desktop/). Wait until it says *Engine running*.
2. Run:
   ```bash
   git clone https://github.com/vedikagupta0/hookd.git
   cd hookd
   docker compose up --build
   ```
3. Open **http://localhost:3000**.

### Option B: Node directly

You need **Node 22.9+**, **ffmpeg** and **yt-dlp**.

<details>
<summary><b>Windows</b></summary>

```powershell
winget install OpenJS.NodeJS.LTS Gyan.FFmpeg yt-dlp.yt-dlp
```
Close and reopen PowerShell so it finds the new programs, then continue below.
</details>

<details>
<summary><b>macOS</b></summary>

```bash
brew install node ffmpeg yt-dlp
```
</details>

<details>
<summary><b>Linux (Ubuntu / Debian)</b></summary>

```bash
sudo apt install ffmpeg python3-pip
pip install -U "yt-dlp[default]"
# Node 22: https://nodejs.org or `nvm install 22`
```
</details>

```bash
git clone https://github.com/vedikagupta0/hookd.git
cd hookd
npm install
npm start
```
Open **http://localhost:3000**. To change settings, copy `.env.example` to `.env`.

---

## 🧭 Using it

1. **Log in → Create account**
2. **+ Clip** → paste a YouTube link → **Fetch**
3. Drag the gold handles around the best part → **Next**
4. Pick a frame and a filter, and add text and stickers → **Next: caption**
5. Write a caption and #hashtags → **Post clip**. It renders in ~10–40 s and shows up in the feed.

---

## ⚙️ Settings

Set these in `.env` (see [`.env.example`](.env.example)) or in `docker-compose.yml`.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Web port |
| `DATA_DIR` | `./data` | Database, downloaded songs, rendered clips |
| `MAX_CLIP_SEC` | `90` | Longest clip |
| `MAX_SOURCE_SEC` | `900` | Longest song/video that can be fetched |
| `MAX_UPLOAD_MB` | `300` | Biggest upload |
| `SOURCE_TTL_HOURS` | `24` | Downloaded songs are deleted after this (clips are kept) |
| `JOB_CONCURRENCY` | `2` | Downloads and renders running at once |
| `YTDLP_EXTRA` | – | Extra yt-dlp flags, e.g. `--cookies ./cookies.txt` |
| `YTDLP_JS_RUNTIME` | `node` | JS runtime yt-dlp uses for YouTube |
| `COOKIE_SECURE` | – | `1` when served over https |
| `FFMPEG_BIN` / `FFPROBE_BIN` / `YTDLP_BIN` | on PATH | Full paths if the programs aren't on your PATH |

---

## 🛠️ Troubleshooting

| Problem | Fix |
|---|---|
| `failed to connect to the docker API … dockerDesktopLinuxEngine` | Docker Desktop isn't running. Open it, wait for *Engine running*, then try again. |
| Docker Desktop mentions WSL | In an **admin** PowerShell: `wsl --install` then `wsl --update`, and restart the PC. |
| "ffmpeg / yt-dlp is not installed" | Reopen the terminal after installing. Otherwise set `FFMPEG_BIN` / `YTDLP_BIN` in `.env`. |
| `npm install` fails on `better-sqlite3` (Windows) | Use Node 22 LTS. If it still fails, install *Desktop development with C++* from Visual Studio Build Tools. |
| "YouTube refused the download" | Update yt-dlp: `pip install -U "yt-dlp[default]"`, `winget upgrade yt-dlp.yt-dlp` or `brew upgrade yt-dlp`. With Docker: `docker compose build --no-cache`. |
| "YouTube is asking this server to sign in" | Common on cloud servers. Export `cookies.txt` from a logged-in browser (use a spare account) and set `YTDLP_EXTRA=--cookies ./cookies.txt`. |
| Port 3000 is busy | Set `PORT=4000` in `.env`. |

Uploading a song file always works, even when YouTube is being difficult.

---

## 🏗️ How it works

```
 Browser                                  Server (Node + Express)
 ───────                                  ───────────────────────
 1. paste link ───── POST /api/sources ──▶ yt-dlp → mp4 (h264/aac, ≤720p)
                                           ffmpeg → waveform.png + filmstrip.jpg
 2. trim on waveform ◀── poll status ────
 3. Fabric.js canvas (text + stickers)
    + filter tint → one transparent PNG
 4. POST /api/posts ─────────────────────▶ ffmpeg: trim → scale/crop → colour filter
                                                   → overlay PNG → audio fade → MP4
 feed ◀──────────── GET /api/posts ──────── SQLite (users, posts, tags, likes, saves)
```

The colour filters live in [`shared/filters.js`](shared/filters.js), and **both** the CSS preview and the ffmpeg render read that one file, so what you see is what gets posted.

```
public/            browser app (no build step)
  index.html       layout: feed, log in, 4-step editor
  app.js           feed, accounts, likes, saves, autoplay, sharing
  editor.js        fetch → waveform trim → Fabric.js canvas → post
  style.css, editor.css
shared/filters.js  filter presets for preview AND render
server/
  index.js         Express API + static files
  db.js            SQLite schema
  media.js         yt-dlp, ffmpeg, job queue, cleanup
  config.js        settings from environment
test/              node:test API + filter tests
```

<details>
<summary><b>API reference</b></summary>

| Method | Path | |
|---|---|---|
| POST | `/api/auth/signup` · `/login` · `/logout` | `{username, password}` |
| GET | `/api/me` | current user + limits |
| POST | `/api/sources` | `{url}`: start a YouTube fetch |
| POST | `/api/sources/upload` | raw file body, `x-filename` header |
| GET | `/api/sources/:id` | status, progress, video/wave/strip URLs |
| GET | `/api/posts?tab=feed\|top\|liked\|saved\|mine&tag=&q=&user=&offset=` | feed |
| POST | `/api/posts` | `{sourceId,start,end,aspect,filter,cx,cy,overlay,caption,tags}` |
| GET / DELETE | `/api/posts/:id` | one post / delete your own |
| POST | `/api/posts/:id/like` · `/save` | toggle, or `{on:true\|false}` |
| GET | `/api/tags` | trending hashtags |

</details>

---

## 🌍 Hosting

hookd needs an always-on server with ffmpeg, yt-dlp and a disk, so **serverless hosts like Netlify or Vercel can't run the backend**. Good options:

- **Railway / Render / Fly.io:** deploy the Dockerfile and attach a volume at `/data`.
- **Any VPS** (Hetzner, DigitalOcean…): `docker compose up -d` behind Caddy or nginx for https.

Set `COOKIE_SECURE=1` behind https. YouTube often blocks data-centre IPs, so expect to need the cookies fix above.

---

## 🧪 Development

```bash
npm run dev     # auto-restart on changes
npm run check   # syntax check
npm test        # API + filter tests
```
CI runs the tests, renders a real clip with ffmpeg and builds the Docker image. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## ⚠️ Please note

Downloading from YouTube is against YouTube's Terms of Service, and songs are copyrighted. Keep hookd for personal or small private use, or switch to licensed sources (for example, users uploading music they have rights to) before opening it to the public.

## 🙏 Credits

[yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) · [FFmpeg](https://ffmpeg.org) (LGPL/GPL) · [Fabric.js](https://github.com/fabricjs/fabric.js) (MIT) · [Twemoji](https://github.com/jdecked/twemoji) graphics (CC-BY 4.0) · filter values adapted from [CSSgram](https://github.com/una/CSSgram) (MIT) · fonts from Google Fonts.

Released under the [MIT License](LICENSE).
