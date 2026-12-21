'use strict';
// Dial-in phone line — Twilio Programmable Voice.
//
// A guest without a smartphone calls the number, types the event's six-digit code on the
// keypad, speaks after the beep, and the recording lands in the same guestbook as every
// browser message. No new storage model: the audio goes through the same media directory,
// the same SHA-256 integrity check and the same retention.
//
// Configuration (MEMORA_ prefix; EK_ still read):
//
//   MEMORA_TWILIO_SID          Account SID, AC...
//   MEMORA_TWILIO_KEY          API Key SID, SK...     (preferred over the auth token)
//   MEMORA_TWILIO_SECRET       API Key secret
//   MEMORA_TWILIO_AUTH_TOKEN   Account auth token, used to verify Twilio's webhook signature
//   MEMORA_DIALIN_NUMBER       the number guests call, E.164, e.g. +493012345678
//   MEMORA_DIALIN_LANG         prompt language, default de-DE (en-US switches to English)
//   MEMORA_DIALIN_SECRET       only needed when no auth token is configured: a shared secret
//                              carried in the webhook URL as ?k=
//   MEMORA_DIALIN_INSECURE=1   accept unsigned webhooks (local testing only)
//
// The webhook signature is Twilio's own scheme: base64(HMAC-SHA1(auth token, url + sorted
// POST params)). Without a token and without a URL secret the webhook refuses to run, so an
// open endpoint can never inject recordings into somebody's guestbook.

const crypto = require('node:crypto');

const env = (name, fallback) => {
  const v = process.env['MEMORA_' + name] !== undefined ? process.env['MEMORA_' + name] : process.env['EK_' + name];
  return v === undefined || v === '' ? fallback : v;
};

const config = () => {
  const sid = String(env('TWILIO_SID', ''));
  const key = String(env('TWILIO_KEY', ''));
  const secret = String(env('TWILIO_SECRET', ''));
  const token = String(env('TWILIO_AUTH_TOKEN', ''));
  const number = String(env('DIALIN_NUMBER', ''));
  const lang = String(env('DIALIN_LANG', 'de-DE'));
  const urlSecret = String(env('DIALIN_SECRET', ''));
  const insecure = String(env('DIALIN_INSECURE', '')) === '1';
  return {
    sid, key, secret, token, number, lang, urlSecret, insecure,
    configured: Boolean(sid && number && (token || (key && secret))),
  };
};

const LINES = {
  de: {
    enterCode: 'Willkommen bei Memora. Bitte geben Sie den sechsstelligen Code von Ihrer Einladung ein und drücken Sie dann die Raute.',
    wrong: 'Dieser Code stimmt nicht. Bitte versuchen Sie es noch einmal.',
    noDigits: 'Wir haben keinen Code erhalten. Auf Wiederhören.',
    closed: 'Diese Feier ist schon vorbei, hier werden keine Nachrichten mehr aufgenommen. Vielen Dank für Ihren Anruf.',
    welcome: 'Schön, dass Sie anrufen. Hinterlassen Sie eine Sprachnachricht, die für immer bleibt.',
    record: 'Bitte sprechen Sie jetzt nach dem Signalton. Sie haben bis zu {sec} Sekunden. Mit der Raute beenden Sie die Aufnahme.',
    saved: 'Vielen Dank. Ihre Nachricht ist gespeichert.',
    empty: 'Wir haben keine Aufnahme erhalten. Auf Wiederhören.',
    hangup: 'Auf Wiederhören.',
    notReady: 'Diese Nummer ist noch nicht eingerichtet.',
  },
  en: {
    enterCode: 'Welcome to Memora. Please enter the six digit code from your invitation, then press pound.',
    wrong: 'That code was not recognised. Please try again.',
    noDigits: 'We did not receive a code. Goodbye.',
    closed: 'This celebration is already over and is no longer taking messages. Thank you for calling.',
    welcome: 'Thank you for calling. Leave a voice message that lasts forever.',
    record: 'Please speak after the tone. You have up to {sec} seconds. Press pound to finish.',
    saved: 'Thank you. Your message is saved.',
    empty: 'We did not receive a recording. Goodbye.',
    hangup: 'Goodbye.',
    notReady: 'This number is not set up yet.',
  },
};

const lines = (lang) => (String(lang || 'de-DE').toLowerCase().startsWith('de') ? LINES.de : LINES.en);

const escapeXml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

const say = (text, lang) => `<Say language="${escapeXml(lang || config().lang)}">${escapeXml(text)}</Say>`;

// Twilio signs: base64(HMAC-SHA1(authToken, url + every POST param, sorted by name))
function verifySignature(authToken, url, params, signature) {
  if (!authToken || !signature) return false;
  const data = url + Object.keys(params || {}).sort().map((k) => k + params[k]).join('');
  const want = crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
  const a = Buffer.from(want);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Twilio hands us the recording as a URL on its own API. Fetching it needs the account
// credentials; the file arrives as WAV (8 kHz mono) unless the account is set otherwise.
async function fetchRecording(recordingUrl, cfg, maxBytes = 40 * 1024 * 1024) {
  const url = /\.(wav|mp3)$/i.test(recordingUrl) ? recordingUrl : recordingUrl + '.wav';
  const user = cfg.key || cfg.sid;
  const pass = cfg.key ? cfg.secret : cfg.token;
  const headers = user && pass ? { authorization: 'Basic ' + Buffer.from(user + ':' + pass).toString('base64') } : {};
  const resp = await fetch(url, { headers });
  if (!resp.ok) throw new Error('recording_fetch_' + resp.status);
  const len = Number(resp.headers.get('content-length') || 0);
  if (len && len > maxBytes) throw new Error('recording_too_large');
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('recording_too_large');
  const mime = /\.mp3$/i.test(url) ? 'audio/mpeg' : 'audio/wav';
  return { buf, mime };
}

module.exports = { config, lines, say, escapeXml, verifySignature, fetchRecording };
