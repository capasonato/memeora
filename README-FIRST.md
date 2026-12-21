# Memora

QR audio guestbook. Guests scan a code, speak a message, the hosts keep it forever.

- `server.js` — the whole server: HTTP, SQLite, guest flow, host dashboard, billing, partners, dial-in line
- `lib/` — themes (12 event themes), transcription providers, Twilio dial-in, billing/plans
- `public/` — guest recorder, host dashboard, styles, service worker
- `deploy/` — systemd unit, Caddyfile, backup script
- `README.md` — configuration, deployment, and how each feature works

Zero runtime dependencies. Node 22 or newer (`node:sqlite`).

Run it locally:

```
node server.js          # http://localhost:3000
```

Deploy: see `README.md` (systemd + Caddy + `apt-get install ffmpeg` for highlight reels).
