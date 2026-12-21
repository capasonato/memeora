'use strict';
// Transcription, with two interchangeable providers behind one function.
//
//   MEMORA_TRANSCRIBE_PROVIDER = api | whispercpp
//
//   api        an OpenAI-compatible /v1/audio/transcriptions endpoint (hosted, costs per minute)
//   whispercpp a self-hosted whisper.cpp server (POST /inference), audio never leaves the box
//
// Both read MEMORA_TRANSCRIBE_URL, so switching provider is a config change, not a code change.
// The older EK_ names are still honoured for the same reason as everywhere else.

const env = (name, fallback) => {
  const v = process.env['MEMORA_' + name] !== undefined ? process.env['MEMORA_' + name] : process.env['EK_' + name];
  return v === undefined || v === '' ? fallback : v;
};

const provider = () => {
  const explicit = String(env('TRANSCRIBE_PROVIDER', '')).toLowerCase();
  return explicit === 'whispercpp' ? 'whispercpp' : 'api';
};

const endpoint = () => String(env('TRANSCRIBE_URL', ''));
const configured = () => Boolean(endpoint());
const language = () => String(env('TRANSCRIBE_LANG', ''));

async function apiProvider({ buf, mime, filename }) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime }), filename);
  form.append('model', env('TRANSCRIBE_MODEL', 'whisper-1'));
  if (language()) form.append('language', language());
  const key = env('TRANSCRIBE_KEY', '');
  const resp = await fetch(endpoint(), {
    method: 'POST',
    headers: key ? { authorization: 'Bearer ' + key } : {},
    body: form,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error((data && data.error && data.error.message) || ('HTTP ' + resp.status));
  return String((data && data.text) || '').trim();
}

async function whisperCppProvider({ buf, mime, filename }) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime }), filename);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (language()) form.append('language', language());
  const key = env('TRANSCRIBE_KEY', '');
  const resp = await fetch(endpoint(), {
    method: 'POST',
    headers: key ? { authorization: 'Bearer ' + key } : {},
    body: form,
  });
  const raw = await resp.text();
  if (!resp.ok) throw new Error(('HTTP ' + resp.status + ' ' + raw).slice(0, 200));
  let text = '';
  try {
    const data = JSON.parse(raw);
    text = String((data && (data.text || data.transcription)) || '');
  } catch {
    text = String(raw || ''); // plain-text mode returns the transcript itself
  }
  return text.replace(/\[[0-9:.\s>-]*\]\s*/g, '').trim();
}

async function transcribe(input) {
  const name = provider();
  const text = name === 'whispercpp' ? await whisperCppProvider(input) : await apiProvider(input);
  return { text, provider: name };
}

module.exports = { provider, configured, transcribe, endpoint };
