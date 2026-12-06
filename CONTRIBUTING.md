# Contributing to hookd

Thanks for helping! 💖

## Set up

```bash
git clone https://github.com/vedikagupta0/hookd.git
cd hookd
npm install
cp .env.example .env     # optional
npm run dev              # restarts when you save a server file
```

You need Node 22.9+, ffmpeg and yt-dlp (see the README). The frontend has no build step: edit files in `public/` and refresh the browser.

## Before you open a pull request

```bash
npm run check   # syntax check
npm test        # API + filter tests (no ffmpeg needed)
```

CI also renders a real clip with ffmpeg and builds the Docker image.

## Where things live

| You want to change… | Edit |
|---|---|
| Colours, light/dark theme | `public/style.css` (the `:root` variables at the top) |
| Feed, likes, log in | `public/app.js` |
| Trim, text, stickers, posting | `public/editor.js`, `public/editor.css` |
| Filters | `shared/filters.js` only. Both the preview and the ffmpeg render read it. |
| Sticker list | `STICKERS` in `public/editor.js` (Twemoji code points) |
| API, database | `server/index.js`, `server/db.js` |
| Downloading, rendering | `server/media.js` |
| Limits and settings | `server/config.js` |

## Style

- Plain JavaScript, no framework. Keep it readable over clever.
- Anything that came from a user goes through `esc()` before it touches HTML.
- External programs are started with `spawn` and an argument array, never a shell string.
- Small, focused pull requests are easiest to review.
