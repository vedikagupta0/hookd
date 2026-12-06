# Security

If you find a security problem, please **don't open a public issue**. Use GitHub's private
"Report a vulnerability" button on the Security tab of this repo instead.

Things already in place:
- Passwords are hashed with bcrypt; sessions are random tokens in an httpOnly cookie.
- yt-dlp and ffmpeg run with argument arrays (no shell), and only YouTube video IDs are passed to yt-dlp.
- User text is escaped before it is shown; uploads and overlays have size limits.
- Basic rate limits on log in, fetching and posting.

When you host it publicly: put it behind https, set `COOKIE_SECURE=1`, and keep yt-dlp updated.
