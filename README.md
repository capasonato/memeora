# Memora

QR audio guestbook. Guests scan a code, speak into their own phone, and the message lands in the host's private guestbook.

Node 22+ (26 LTS recommended), zero runtime dependencies (`node:sqlite`, `node:http`). One process, one SQLite file, one media folder.

## What works in this build

- Host accounts (email + password, scrypt hashes, server-side sessions).
- Events: title, welcome message, occasion, theme (12 themes across 4 occasions), closing time, max message length.
- Guest recording page at `/g/<event>`: record, level meter, timer, listen back, optional first name, send with progress and 3 automatic retries, thank-you screen. German/English by language detection with a manual switch.
- Question guestbook at `/q/<event>`: host writes questions, the guest gets a random one, "try another question", the answer is stored with its question.
- Host dashboard at `/app`: all events, per-event share links, QR codes, printable QR sheet, messages with player and download, delete a message, download the whole guestbook as a ZIP, close/reopen, delete the event.
- Recording fallbacks: MediaRecorder with `audio/webm;codecs=opus`, `audio/mp4` (iOS) or `audio/aac`, plus a WAV recorder for browsers without MediaRecorder.
- Audio streaming with HTTP Range (iOS needs it to play and seek).
- Voice thank-you: the host records up to 60 seconds; guests hear it right after their message is saved.
- Retention: messages are kept for 12 months after the event closes, then deleted automatically (`MEMORA_RETENTION_DAYS`, default 365).
- Privacy page, no third-party scripts, no analytics, IP stored only as a salted hash for abuse limits.

## Upload reliability and integrity

- Every message is written to the phone first (IndexedDB outbox), then uploaded with an idempotency key, then verified against the stored byte count.
- **SHA-256 integrity:** the guest page hashes the recorded bytes (Web Crypto) and sends `x-content-sha256`. The server hashes what arrived, rejects a mismatch with `400 hash_mismatch`, and stores the hash with the row. The verification endpoint re-reads the file and re-checks the hash, so a truncated or corrupted recording is caught rather than stored. Browsers without Web Crypto omit the header and behave as before.
- **Duplicates:** the same message cannot be stored twice; a repeated key returns the original recording.
- **Offline recording:** with no connection the message stays on the phone, a notice says so, and it uploads by itself when the connection returns (also after a reload). A service worker caches the guest page so it still opens.
- **Consent and instructions:** an explicit consent line before the first recording, plus one-line instructions above the mic.

## Photos attached to a message

Guests can attach up to 4 photos to a voice message, including a selfie (`capture="user"`). The phone shrinks each one to 1600 px JPEG before upload, the server verifies a SHA-256 per photo, and the files land in `media/photos/`.

Photos are **host-only**, like the voice messages: no public gallery, no guest-facing surface. They appear in the dashboard gallery, inside the ZIP export (`photos/`), and are deleted with their message, by the host, or by retention.

## Plans, payment and partner commission

Every event has a plan and a payment state. The server checks both on every request, so a
feature is open only when the event's plan is paid and the plan contains that feature:

| Plan | € | Contains |
| --- | --- | --- |
| `guestbook` | 49 | voice messages, themes, offline recording, ZIP, 12 months |
| `questions` | 69 | + question guestbook, transcripts, photos, host kit |
| `everything` | 99 | + dial-in line, voice thank-you, reels, family links |

Configuration:

```
MEMORA_BILLING_MODE=off|manual|paddle|stripe   off: nothing is charged, events are complete
MEMORA_PAYMENTS_PROVIDER=manual                manual: bank transfer, owner marks it paid
MEMORA_ADMIN_EMAIL=you@example.com             who may open /admin
MEMORA_BANK_HOLDER / _IBAN / _BIC              shown on the transfer instructions
```

`/admin` is the owner's page: create partners, see the money waiting to be matched, mark a
transfer as arrived. Marking it paid is what opens the event and books the partner's commission.

### Partners

A partner gets a code, a link (`/r/<code>`) and a private dashboard (`/p/<token>`). The link sets
a 180-day cookie, so whoever arrives through it and books within that window is credited. The
dashboard shows sign-ups, paid events, gross, commission earned and what is still owed.

Commission is 20% by default and 25% for a partner who has brought in 10 or more paid events; the
rate can be set per partner when they are created. It is computed in one place (`recordPayment`),
so a bank transfer marked by the owner and a provider webhook credit the partner identically.

Payouts are not automated: the dashboard shows what is owed, and the transfer is yours to make.
Marking a payout as done is a `note = 'payout'` row on the payments table.

## Dial-in phone line (Twilio)

Guests without a smartphone can call a number, type the event's six-digit code on the keypad, and speak. The recording lands in the same guestbook as every browser message: same dashboard, same transcripts, same reels, same ZIP (marked `-phone` and "by phone"), same retention. The caller's number is never stored; only a salted hash, used to spot abuse.

The host turns the line on per event in the settings and gets the number plus the code to put on the table cards. The host kit prints the sentence for them. A new code can be generated at any time; the old one stops working immediately.

Server configuration:

```
MEMORA_TWILIO_SID=AC...              account SID
MEMORA_TWILIO_KEY=SK...              API key SID (preferred over the auth token)
MEMORA_TWILIO_SECRET=...             API key secret
MEMORA_TWILIO_AUTH_TOKEN=...         account auth token, used to verify Twilio's webhook signature
MEMORA_DIALIN_NUMBER=+4930...        the number guests call, shown to the host
MEMORA_DIALIN_LANG=de-DE             prompt language; en-US switches the prompts to English
```

Setup in the Twilio console, once:

1. Buy a Voice-capable number in the country you sell in (German numbers need Twilio regulatory approval, usually a few days; a UK number works immediately for testing).
2. Open the number, set **A call comes in** to **Webhook**, `https://your-host/api/voice/in`, method **POST**. Nothing else to configure: the three other webhooks (code, recording, status) are chained by the TwiML we return.
3. Put the number in `MEMORA_DIALIN_NUMBER`, the credentials in the four variables above, restart.

Security: every webhook verifies Twilio's `X-Twilio-Signature` against the auth token, so the endpoint cannot be used to inject recordings. If you give only an API key and no auth token, set `MEMORA_DIALIN_SECRET` instead and the webhook URL carries `?k=` that secret; without either, the webhooks refuse to run. `MEMORA_DIALIN_INSECURE=1` disables the check for local testing only.

Cost note: a number rental plus inbound per-minute charges from Twilio; the recordings themselves cost only disk.

## Reels and share links

One primitive, two labels. A *collection* is an ordered set of messages from one event with its own token:

- **Highlight reel** — the host plays it straight through, and can download it as a single MP3.
- **Family link** — a private URL (`/c/<token>`) showing only the selected messages, for one family or group.

Creating one is a checkbox selection in the dashboard. Links can be deleted at any time and stop working immediately. The single-file reel is built with `ffmpeg` (mixed webm/opus, mp4/aac and wav need re-encoding to join), so install it on the server: `apt-get install -y ffmpeg`. Without it the reel page and the ZIP still work and the download returns a clear message.

## Themes: two independent layers

- **Platform design** — `html[data-design="classic|minimal|premium"]`, chosen once. Dashboard, login, settings, landing page. Never touches a guest page.
- **Event theme** — `<div class="guest theme-<id>">`, chosen per event by the host. Each theme is one CSS rule setting 13 custom properties; all guest markup and behaviour is shared, so a theme changes values only, never layout.
- 12 themes: wedding (classic, rose, sage, terracotta, midnight, black tie), adult birthday (sunset, neon), kids birthday (candy, sky), corporate (corporate, gala). Five occasions each carry a default theme.
- Adding a theme is one object in `THEMES` plus one CSS line. No new page, no new route. Changing a theme never changes the QR code or the link.

## Run it

```bash
node server.js                 # http://localhost:3000
PORT=8080 MEMORA_DATA=/var/lib/memora node server.js
```

Environment (the older `EK_*` names are still read, so an existing deployment keeps working):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 3000 | HTTP port |
| `HOST` | 0.0.0.0 | bind address (put it behind a TLS proxy) |
| `MEMORA_DATA` | ./data | SQLite database (`memora.db`) + `media/` folder |
| `MEMORA_BASE_URL` | from request | public origin used in QR codes and share links, e.g. `https://getmemora.de` |
| `MEMORA_MAX_AUDIO` | 31457280 | max upload bytes |
| `MEMORA_RETENTION_DAYS` | 365 | deletion after the event closes (12 months) |
| `MEMORA_TRANSCRIBE_URL` | unset | OpenAI-compatible `/v1/audio/transcriptions` endpoint; unset means transcripts are off |
| `MEMORA_TRANSCRIBE_KEY` | unset | bearer token for that endpoint |
| `MEMORA_TRANSCRIBE_MODEL` | whisper-1 | model name sent with the request |
| `MEMORA_TRANSCRIBE_LANG` | unset | optional language hint, e.g. `de` |

Set `MEMORA_BASE_URL` in production: QR codes and links are baked with it, and without it the links follow whatever host header the request carried.

## Deploy (Hetzner, from about €5.49/month excl. VAT)

1. Create a server: Ubuntu 24.04. A 2 vCPU / 4 GB shared instance is more than enough.
2. Point a DNS A record (e.g. `getmemora.de` and `www`) at the server IP.
3. Install Node: `curl -fsSL https://deb.nodesource.com/setup_26.x | bash - && apt-get install -y nodejs caddy`
   Node 26 is the current LTS (supported to April 2029). Node 22 reaches end of life on 30 April 2027.
4. Copy this folder to `/opt/memora`, then:
   ```bash
   mkdir -p /var/lib/memora/media
   useradd --system --home /var/lib/memora memora || true
   chown -R memora:memora /var/lib/memora /opt/memora
   cp deploy/memora.service /etc/systemd/system/
   systemctl daemon-reload && systemctl enable --now memora
   cp deploy/Caddyfile /etc/caddy/Caddyfile   # edit the domain first
   systemctl reload caddy
   ```
5. Open `https://<domain>/signup` and create the first account.

Caddy gets the HTTPS certificate automatically, which matters: browsers only allow microphone recording on a secure origin.

### Backups

`deploy/backup.sh` runs nightly from cron and does three things: an online database backup through Node's built-in `sqlite.backup()` (no `sqlite3` CLI needed — it is not installed on a minimal Ubuntu image), a tarball of the media folder, and pruning to 14 days.

Two optional settings make it a real backup rather than a local copy:

```sh
MEMORA_OFFSITE=u123456@u123456.your-storagebox.de:/home/backups   # off-machine copy via rsync
HC_PING_URL=https://hc-ping.com/<uuid>                            # heartbeat; a missing ping alerts you
```

A restore is copying `memora.db` and unpacking `media-*.tar.gz` back into the data folder. Rehearse it before launch and once a quarter.

### Update

Copy the new files over and `systemctl restart memora`.

## Test checklist on a real phone

1. Create an event on a computer, open the printable QR sheet, scan the code with the phone camera.
2. iPhone Safari: allow the microphone when asked, record ~15 s, stop, listen back, send. Check the message appears in the host dashboard.
3. Android Chrome: same, plus deny the microphone once and confirm the error message is readable, then allow it and record.
4. Answer the question link on both phones; check the question shows with the message in the dashboard.
5. Lock the phone mid-recording and come back: the page must still show the review step or a clear error.
6. Turn airplane mode on, hit send, confirm the retry message appears and sending works after reconnecting.
7. Close the event and confirm the guest page shows the closed state.

## Layout

```
server.js          HTTP server, routes, auth, SQLite schema, QR SVG, ZIP export
lib/qrcode.js      MIT QR encoder (Kazuhiko Arase)
public/guest.js    guest recorder (MediaRecorder + WAV fallback, i18n, upload retry, SHA-256, photo attach)
public/host.js     host dashboard (single page, hash routes, theme gallery)
public/auth.js     sign-up / sign-in
public/app.css     all styles, platform designs and the 12 guest themes
lib/transcribe.js  transcription providers (hosted API or local whisper.cpp)
lib/dialin.js      dial-in phone line: Twilio prompts, signature check, recording fetch
deploy/            systemd unit, Caddyfile, backup script
```

## Not in this build yet

Online payment and automatic event creation, telephone recording line, closing email, highlight reels, per-family private links, uptime monitoring and error tracking (see the architecture document).
