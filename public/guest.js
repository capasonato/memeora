(function () {
  'use strict';
  var EK = window.__EK__ || {};
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    stage: $('g-stage'), mic: $('g-mic'), hint: $('g-hint'), meter: $('g-meter'), timer: $('g-timer'),
    stop: $('g-stop'), review: $('g-review'), audio: $('g-audio'), send: $('g-send'), redo: $('g-redo'),
    progress: $('g-progress'), bar: $('g-bar-fill'), progressText: $('g-progress-text'), done: $('g-done'),
    doneTitle: $('g-done-title'), doneSub: $('g-done-sub'), again: $('g-again'), error: $('g-error'),
    thanks: $('g-thanks'), thanksAudio: $('g-thanks-audio'), thanksLabel: $('g-thanks-label'),
    photoAdd: $('g-photo-add'), selfieAdd: $('g-selfie-add'), photoInput: $('g-photo-input'),
    selfieInput: $('g-selfie-input'), photoStrip: $('g-photo-strip'), photosLabel: $('g-photos-label'),
    question: $('g-question'), qText: $('g-q-text'), qAgain: $('g-q-again'), privacy: $('g-privacy'),
    micLabel: document.querySelector('.g-mic-label')
  };

  var STR = {
    en: {
      record: 'Tap to record', stop: 'Stop recording', hint: 'Speak naturally. Up to {max}.', send: 'Send message',
      sending: 'Uploading…', savedDevice: 'Saved on this phone', verifying: 'Checking the upload…',
      sent: 'Thank you — your message is saved.', sentSub: 'The hosts will hear it. You can close this page.',
      thanksLabel: 'A word from the hosts for you',
      photosLabel: 'Add a photo or a selfie (optional)', photoAdd: 'Add a photo', selfieAdd: 'Take a selfie',
      photoLimit: 'Up to 4 photos per message.', photoFail: 'The photo could not be added.',
      again: 'Leave another message', redo: 'Record again', anotherQ: 'Try another question', qLabel: 'Your question',
      nameLabel: 'Your name (optional)', namePlaceholder: 'First name', consent: 'I agree that the hosts keep this voice message.',
      steps: 'Find a quiet spot · hold the phone like a call · speak 20–60 seconds',
      micDenied: 'Microphone blocked. Allow the microphone for this site in your browser settings, then try again.',
      noMic: 'No microphone found on this device.', insecure: 'Recording needs a secure connection (https).',
      generic: 'Recording could not start on this browser.', retry: 'Try again', needConsent: 'Please tick the consent line first.',
      sendFail: 'Not uploaded yet. The message is saved on this phone and will be sent when the connection is back.',
      sendRetry: 'Try sending again', pendingOne: '1 message on this phone is waiting to upload.',
      pendingMany: '{n} messages on this phone are waiting to upload.',
      closedTitle: 'This guestbook is closed.', closedSub: 'The hosts are no longer taking messages.',
      unpaidTitle: 'This guestbook opens soon.', unpaidSub: 'The hosts are finishing their booking. Please try again a little later.',
      privacy: 'Your message goes only to the hosts. Guests cannot listen to each other.',
      recording: 'Recording…', nextGuest: 'Next guest', pickCategory: 'Pick a topic',
      verified: 'Upload confirmed'
    },
    de: {
      record: 'Zum Aufnehmen tippen', stop: 'Aufnahme stoppen', hint: 'Sprich einfach frei. Bis zu {max}.', send: 'Nachricht senden',
      sending: 'Wird hochgeladen…', savedDevice: 'Auf diesem Handy gespeichert', verifying: 'Upload wird geprüft…',
      sent: 'Danke — deine Nachricht ist gespeichert.', sentSub: 'Das Brautpaar hört sie sich an. Du kannst diese Seite schließen.',
      thanksLabel: 'Ein Wort der Gastgeber an dich',
      photosLabel: 'Foto oder Selfie dazu (optional)', photoAdd: 'Foto hinzufügen', selfieAdd: 'Selfie aufnehmen',
      photoLimit: 'Bis zu 4 Fotos pro Nachricht.', photoFail: 'Das Foto konnte nicht hinzugefügt werden.',
      again: 'Weitere Nachricht aufnehmen', redo: 'Neu aufnehmen', anotherQ: 'Andere Frage', qLabel: 'Deine Frage',
      nameLabel: 'Dein Name (optional)', namePlaceholder: 'Vorname', consent: 'Ich bin einverstanden, dass das Brautpaar diese Sprachnachricht behält.',
      steps: 'Ruhige Ecke suchen · Handy wie beim Telefonieren halten · 20–60 Sekunden sprechen',
      micDenied: 'Mikrofon blockiert. Erlaube das Mikrofon für diese Seite in den Browser-Einstellungen und versuche es erneut.',
      noMic: 'Kein Mikrofon gefunden.', insecure: 'Aufnehmen braucht eine sichere Verbindung (https).',
      generic: 'Die Aufnahme konnte in diesem Browser nicht starten.', retry: 'Erneut versuchen', needConsent: 'Bitte zuerst das Einverständnis anhaken.',
      sendFail: 'Noch nicht hochgeladen. Die Nachricht ist auf diesem Handy gespeichert und wird gesendet, sobald die Verbindung wieder da ist.',
      sendRetry: 'Nochmal senden', pendingOne: '1 Nachricht auf diesem Handy wartet auf den Upload.',
      pendingMany: '{n} Nachrichten auf diesem Handy warten auf den Upload.',
      closedTitle: 'Dieses Gästebuch ist geschlossen.', closedSub: 'Es werden keine Nachrichten mehr angenommen.',
      unpaidTitle: 'Dieses Gästebuch öffnet bald.', unpaidSub: 'Die Gastgeber schließen ihre Buchung gerade ab. Bitte versuchen Sie es gleich noch einmal.',
      privacy: 'Deine Nachricht geht nur an das Brautpaar. Gäste können einander nicht hören.',
      recording: 'Aufnahme läuft…', nextGuest: 'Nächster Gast', pickCategory: 'Thema wählen',
      verified: 'Upload bestätigt'
    }
  };
  var lang = (navigator.language || 'en').toLowerCase().indexOf('de') === 0 ? 'de' : 'en';
  var t = function (k, vars) {
    var s = (STR[lang] && STR[lang][k]) || STR.en[k] || k;
    if (vars) Object.keys(vars).forEach(function (v) { s = s.replace('{' + v + '}', vars[v]); });
    return s;
  };

  var state = {
    id: EK.id, mode: EK.mode === 'q' ? 'q' : 'guest', closed: !!EK.closed, unpaid: !!EK.unpaid, station: !!EK.station,
    maxSeconds: EK.maxSeconds || 120, question: null, category: null, categories: [],
    blob: null, mime: '', durationMs: 0, phase: 'idle', recorder: null, stream: null, chunks: [], photos: [],
    timerId: null, startedAt: 0, audioCtx: null, analyser: null, rafId: null, wavRecorder: null,
    wakeLock: null, uploading: false, current: null
  };

  function fmt(sec) { var m = Math.floor(sec / 60), s = Math.floor(sec % 60); return m + ':' + (s < 10 ? '0' : '') + s; }

  // ---------- tiny IndexedDB queue: a message survives a reload or a lost connection ----------
  var idb = (function () {
    var open = null;
    function db() {
      if (!open) open = new Promise(function (resolve, reject) {
        if (!window.indexedDB) return reject(new Error('no idb'));
        var req = indexedDB.open('memora', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('outbox', { keyPath: 'key' }); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
      return open;
    }
    function tx(mode, fn) {
      return db().then(function (d) {
        return new Promise(function (resolve, reject) {
          var tr = d.transaction('outbox', mode);
          var store = tr.objectStore('outbox');
          var out = fn(store);
          tr.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
          tr.onerror = function () { reject(tr.error); };
        });
      });
    }
    return {
      put: function (item) { return tx('readwrite', function (s) { return s.put(item); }).catch(function () {}); },
      all: function () { return tx('readonly', function (s) { return s.getAll(); }).catch(function () { return []; }); },
      del: function (key) { return tx('readwrite', function (s) { return s.delete(key); }).catch(function () {}); }
    };
  })();

  // ---------- language / static labels ----------
  function applyLang() {
    document.documentElement.lang = lang;
    el.micLabel.textContent = state.phase === 'recording' ? t('recording') : t('record');
    el.stop.textContent = t('stop');
    el.hint.innerHTML = t('hint', { max: '<span id="g-max">' + fmt(state.maxSeconds) + '</span>' });
    el.send.textContent = t('send');
    el.redo.textContent = t('redo');
    el.again.textContent = t('again');
    el.qAgain.textContent = t('anotherQ');
    el.doneTitle.textContent = t('sent');
    el.doneSub.textContent = t('sentSub');
    el.privacy.textContent = t('privacy');
    var ql = document.querySelector('.g-q-label'); if (ql) ql.textContent = t('qLabel');
    var nl = document.querySelector('.g-name-text'); if (nl) nl.textContent = t('nameLabel');
    var ni = document.querySelector('.g-name'); if (ni) ni.placeholder = t('namePlaceholder');
    var cl = document.querySelector('.g-consent-text'); if (cl) cl.textContent = t('consent');
    var st = document.querySelector('.g-steps'); if (st) st.textContent = t('steps');
    var ng = document.getElementById('g-next'); if (ng) ng.textContent = t('nextGuest');
    renderPending();
  }

  function showError(msg, retryFn) {
    el.error.innerHTML = '';
    var p = document.createElement('p'); p.style.margin = '0'; p.textContent = msg; el.error.appendChild(p);
    if (retryFn) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = t('retry');
      b.addEventListener('click', function () { hideError(); retryFn(); });
      el.error.appendChild(b);
    }
    el.error.hidden = false;
  }
  function hideError() { el.error.hidden = true; el.error.innerHTML = ''; }

  function showPhase(phase) {
    state.phase = phase;
    el.mic.hidden = phase !== 'idle';
    el.hint.hidden = phase !== 'idle';
    el.stop.hidden = phase !== 'recording';
    el.timer.hidden = phase !== 'recording';
    el.meter.hidden = phase !== 'recording';
    el.review.hidden = phase !== 'review' && phase !== 'sending';
    el.done.hidden = phase !== 'done';
    el.mic.classList.toggle('is-recording', phase === 'recording');
    el.micLabel.textContent = phase === 'recording' ? t('recording') : t('record');
    el.progress.hidden = phase !== 'sending';
    el.send.disabled = phase === 'sending';
    el.redo.disabled = phase === 'sending';
    var pre = document.querySelector('.g-pre');
    if (pre) pre.hidden = phase !== 'idle';
    var chips = document.getElementById('g-cats');
    if (chips) chips.hidden = !(phase === 'idle' && state.categories.length > 1 && state.mode === 'q');
  }

  // ---------- recording engine ----------
  function supportedMime() {
    if (!window.MediaRecorder) return null;
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < list.length; i++) { try { if (MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {} }
    return '';
  }

  function meterStart(stream) {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new Ctx();
      var src = state.audioCtx.createMediaStreamSource(stream);
      state.analyser = state.audioCtx.createAnalyser();
      state.analyser.fftSize = 512;
      src.connect(state.analyser);
      var bars = Array.prototype.slice.call(el.meter.children);
      var data = new Uint8Array(state.analyser.frequencyBinCount);
      var loop = function () {
        state.analyser.getByteFrequencyData(data);
        for (var i = 0; i < bars.length; i++) {
          var v = data[Math.floor(i * data.length / bars.length) + 1] || 0;
          bars[i].style.height = Math.max(8, Math.min(44, 8 + (v / 255) * 36)) + 'px';
          bars[i].style.opacity = String(0.45 + (v / 255) * 0.55);
        }
        state.rafId = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) {}
  }
  function meterStop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = null;
    if (state.audioCtx) { try { state.audioCtx.close(); } catch (e) {} }
    state.audioCtx = null; state.analyser = null;
  }

  function tick() {
    var sec = (Date.now() - state.startedAt) / 1000;
    el.timer.textContent = fmt(sec);
    if (sec >= state.maxSeconds) stopRecording();
  }

  function consentOk() {
    var box = document.querySelector('.g-consent');
    return !box || box.checked;
  }

  function startRecording() {
    hideError();
    if (!consentOk()) { showError(t('needConsent')); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError(window.isSecureContext === false ? t('insecure') : t('generic'), startRecording);
      return;
    }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then(function (stream) {
        state.stream = stream;
        state.chunks = [];
        state.startedAt = Date.now();
        var mime = supportedMime();
        if (mime === null) startWavFallback(stream);
        else {
          var rec;
          try { rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64000 }) : new MediaRecorder(stream); }
          catch (e) { startWavFallback(stream); return; }
          state.recorder = rec;
          state.mime = rec.mimeType || mime || 'audio/webm';
          rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) state.chunks.push(ev.data); };
          rec.onstop = function () { finishBlob(new Blob(state.chunks, { type: state.mime })); };
          rec.start(1000);
        }
        meterStart(stream);
        showPhase('recording');
        el.timer.textContent = '0:00';
        state.timerId = setInterval(tick, 200);
        if (navigator.wakeLock && navigator.wakeLock.request) {
          navigator.wakeLock.request('screen').then(function (l) { state.wakeLock = l; }).catch(function () {});
        }
      })
      .catch(function (err) {
        var name = (err && err.name) || '';
        if (name === 'NotAllowedError' || name === 'SecurityError') showError(t('micDenied'), startRecording);
        else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') showError(t('noMic'));
        else showError(t('generic') + (name ? ' (' + name + ')' : ''), startRecording);
      });
  }

  function stopRecording() {
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
    state.durationMs = Math.min(state.maxSeconds * 1000, Date.now() - state.startedAt);
    if (state.wavRecorder) state.wavRecorder.stop();
    else if (state.recorder && state.recorder.state !== 'inactive') { try { state.recorder.stop(); } catch (e) {} }
    meterStop();
    releaseStream();
    if (state.wakeLock) { try { state.wakeLock.release(); } catch (e) {} state.wakeLock = null; }
  }

  function releaseStream() {
    if (state.stream) state.stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
    state.stream = null;
  }

  function finishBlob(blob) {
    state.blob = blob;
    if (!state.photos) state.photos = [];
    state.mime = blob.type || state.mime || 'audio/webm';
    if (el.audio.src) URL.revokeObjectURL(el.audio.src);
    el.audio.src = URL.createObjectURL(blob);
    el.audio.load();
    showPhase('review');
  }

  function startWavFallback(stream) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    var ctx = new Ctx();
    var src = ctx.createMediaStreamSource(stream);
    var node = ctx.createScriptProcessor(4096, 1, 1);
    var buffers = [];
    node.onaudioprocess = function (e) { buffers.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    src.connect(node); node.connect(ctx.destination);
    state.wavRecorder = {
      stop: function () {
        try { node.disconnect(); src.disconnect(); } catch (e) {}
        var len = buffers.reduce(function (a, b) { return a + b.length; }, 0);
        var data = new Float32Array(len), off = 0;
        buffers.forEach(function (b) { data.set(b, off); off += b.length; });
        var rate = ctx.sampleRate;
        try { ctx.close(); } catch (e) {}
        finishBlob(wavBlob(data, rate));
      }
    };
    state.mime = 'audio/wav';
  }
  function wavBlob(samples, rate) {
    var buf = new ArrayBuffer(44 + samples.length * 2), view = new DataView(buf);
    var ws = function (o, s) { for (var i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    ws(36, 'data'); view.setUint32(40, samples.length * 2, true);
    var o = 44;
    for (var i = 0; i < samples.length; i++, o += 2) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([view], { type: 'audio/wav' });
  }

  // ---------- upload: local first, then server, with verification ----------
  function recordUrl(item) {
    return '/api/guest/' + encodeURIComponent(state.id) + '/record?mode=' + state.mode +
      (state.mode === 'q' && item.question ? '&q=' + item.question.position : '');
  }

  // SHA-256 of the recorded bytes, computed on the phone so the server can prove the upload
  // arrived complete. Needs a secure context; where it is unavailable we simply omit the header.
  function sha256(blob) {
    if (!window.crypto || !crypto.subtle || !blob || !blob.arrayBuffer) return Promise.resolve(null);
    return blob.arrayBuffer().then(function (buf) {
      return crypto.subtle.digest('SHA-256', buf);
    }).then(function (d) {
      var b = new Uint8Array(d), out = '';
      for (var i = 0; i < b.length; i++) out += ('0' + b[i].toString(16)).slice(-2);
      return out;
    }).catch(function () { return null; });
  }

  function upload(item, onProgress) {
    return sha256(item.blob).then(function (hash) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', recordUrl(item), true);
      xhr.setRequestHeader('content-type', item.mime || 'audio/webm');
      xhr.setRequestHeader('x-duration-ms', String(Math.round(item.durationMs || 0)));
      xhr.setRequestHeader('x-client-key', item.key);
      if (item.name) xhr.setRequestHeader('x-guest-name', encodeURIComponent(item.name));
      if (hash) xhr.setRequestHeader('x-content-sha256', hash);
      xhr.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = function () {
        if (xhr.status === 200) {
          var body = {};
          try { body = JSON.parse(xhr.responseText); } catch (e) {}
          resolve(body);
        } else if (xhr.status === 403) { reject({ closed: true }); }
        else if (xhr.status === 402) { reject({ unpaid: true }); }
        else reject({ status: xhr.status });
      };
      xhr.onerror = function () { reject({ network: true }); };
      xhr.ontimeout = function () { reject({ network: true }); };
      xhr.send(item.blob);
    });
    });
  }

  function verify(id) {
    return fetch('/api/guest/' + encodeURIComponent(state.id) + '/recording/' + encodeURIComponent(id), { cache: 'no-store' })
      .then(function (r) { return r.json(); }).catch(function () { return { ok: false }; });
  }

  function flush() {
    if (state.uploading) return Promise.resolve();
    state.uploading = true;
    return idb.all().then(function (items) {
      if (!items || !items.length) { state.uploading = false; return; }
      items.sort(function (a, b) { return a.createdAt - b.createdAt; });
      return items.reduce(function (chain, item) {
        return chain.then(function () {
          return upload(item).then(function (res) {
            return verify(res.id).then(function (check) {
              return idb.del(item.key).then(function () {
                renderPending();
                if (state.current && state.current.key === item.key) markDone(check.ok);
              });
            });
          }).catch(function () {
            renderPending();
            if (state.current && state.current.key === item.key) markFailed();
          });
        });
      }, Promise.resolve());
    }).then(function () { state.uploading = false; }, function () { state.uploading = false; });
  }

  function renderPending() {
    var box = document.getElementById('g-pending');
    if (!box) return;
    idb.all().then(function (items) {
      var n = (items || []).length;
      box.hidden = n === 0;
      box.textContent = n === 1 ? t('pendingOne') : t('pendingMany', { n: n });
    });
  }


  // ---------- photos: shrink on the phone, upload after the voice message ----------
  var MAX_PHOTOS = 4;
  var MAX_EDGE = 1600;

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!window.createImageBitmap || !document.createElement('canvas').getContext) return reject(new Error('no canvas'));
      createImageBitmap(file).then(function (bmp) {
        var scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
        var c = document.createElement('canvas');
        c.width = Math.round(bmp.width * scale);
        c.height = Math.round(bmp.height * scale);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        c.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error('encode')); }, 'image/jpeg', 0.85);
      }).catch(reject);
    });
  }

  function drawPhotos() {
    if (!el.photoStrip) return;
    el.photoStrip.innerHTML = '';
    state.photos.forEach(function (ph, i) {
      var wrap = document.createElement('div');
      wrap.className = 'g-photo';
      var img = document.createElement('img');
      img.src = URL.createObjectURL(ph.blob);
      img.alt = '';
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'g-photo-rm';
      rm.setAttribute('aria-label', 'Remove photo');
      rm.textContent = '×';
      rm.addEventListener('click', function () { state.photos.splice(i, 1); drawPhotos(); });
      wrap.appendChild(img); wrap.appendChild(rm);
      el.photoStrip.appendChild(wrap);
    });
    if (el.photosLabel) el.photosLabel.textContent = state.photos.length >= MAX_PHOTOS ? t('photoLimit') : t('photosLabel');
  }

  function addFiles(files) {
    var list = Array.prototype.slice.call(files || []).slice(0, MAX_PHOTOS - state.photos.length);
    if (!list.length) { drawPhotos(); return; }
    Promise.all(list.map(function (f) {
      return shrink(f).then(function (blob) { return { blob: blob, mime: 'image/jpeg' }; }).catch(function () { return null; });
    })).then(function (made) {
      made.filter(Boolean).forEach(function (ph) { if (state.photos.length < MAX_PHOTOS) state.photos.push(ph); });
      drawPhotos();
    });
  }

  if (el.photoAdd && el.photoInput) {
    el.photoAdd.addEventListener('click', function () { el.photoInput.click(); });
    el.photoInput.addEventListener('change', function () { addFiles(el.photoInput.files); el.photoInput.value = ''; });
  }
  if (el.selfieAdd && el.selfieInput) {
    el.selfieAdd.addEventListener('click', function () { el.selfieInput.click(); });
    el.selfieInput.addEventListener('change', function () { addFiles(el.selfieInput.files); el.selfieInput.value = ''; });
  }

  function uploadPhotos(eventId, recId, photos) {
    return (photos || []).reduce(function (chain, ph) {
      return chain.then(function () {
        return sha256(ph.blob).then(function (hash) {
          var headers = { 'content-type': ph.mime || 'image/jpeg' };
          if (hash) headers['x-content-sha256'] = hash;
          return fetch('/api/guest/' + encodeURIComponent(eventId) + '/recording/' + encodeURIComponent(recId) + '/photos', {
            method: 'POST', headers: headers, body: ph.blob
          });
        });
      });
    }, Promise.resolve());
  }

  function send() {
    if (!state.blob || state.phase === 'sending') return;
    var nameInput = document.querySelector('.g-name');
    var key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
    var item = {
      key: key, blob: state.blob, mime: state.mime, durationMs: state.durationMs,
      question: state.question, name: nameInput && nameInput.value.trim() ? nameInput.value.trim() : null,
      createdAt: Date.now(), event: state.id, mode: state.mode, photos: state.photos.slice()
    };
    state.current = item;
    showPhase('sending');
    el.bar.style.width = '0%';
    el.progressText.textContent = t('savedDevice');
    // 1. the message is on the device before anything touches the network
    idb.put(item).then(function () {
      renderPending();
      el.progressText.textContent = t('sending');
      var attempts = 0;
      var attempt = function () {
        attempts++;
        upload(item, function (pct) { el.bar.style.width = pct + '%'; })
          .then(function (res) {
            el.progressText.textContent = t('verifying');
            return uploadPhotos(item.event || state.id, res.id, item.photos).then(function () { return verify(res.id); }).then(function (check) {
              return idb.del(item.key).then(function () {
                renderPending();
                if (check.ok) markDone(true); else markDone(false);
              });
            });
          })
          .catch(function (err) {
            if (err && err.closed) { showClosed(); return; }
            if (err && err.unpaid) { showUnpaid(); return; }
            if (attempts < 3 && navigator.onLine !== false) { setTimeout(attempt, 800 * attempts); return; }
            markFailed();
          });
      };
      attempt();
    });
  }

  function markDone(verified) {
    state.uploading = false;
    state.blob = null;
    state.current = null;
    state.photos = [];
    drawPhotos();
    if (el.audio.src) { URL.revokeObjectURL(el.audio.src); el.audio.removeAttribute('src'); }
    if (state.station) { var nameInput = document.querySelector('.g-name'); if (nameInput) nameInput.value = ''; }
    el.doneSub.textContent = verified ? t('sentSub') : t('sentSub');
    if (EK.thanksUrl && el.thanks) {
      if (el.thanksLabel) el.thanksLabel.textContent = t('thanksLabel');
      if (!el.thanksAudio.getAttribute('src')) el.thanksAudio.src = EK.thanksUrl;
      el.thanks.hidden = false;
    }
    showPhase('done');
    if (state.station) {
      var b = document.getElementById('g-next');
      if (b) b.hidden = false;
      clearTimeout(state.stationTimer);
      state.stationTimer = setTimeout(reset, 12000);
    }
  }

  function markFailed() {
    state.uploading = false;
    showPhase('review');
    showError(t('sendFail'), function () { state.blob = state.current ? state.current.blob : null; send(); });
    el.send.textContent = t('sendRetry');
    renderPending();
  }

  function showUnpaid() {
    el.stage.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'g-done';
    var h = document.createElement('p'); h.className = 'g-done-title'; h.textContent = t('unpaidTitle');
    var p = document.createElement('p'); p.className = 'g-done-sub'; p.textContent = t('unpaidSub');
    wrap.appendChild(h); wrap.appendChild(p);
    el.stage.appendChild(wrap);
    if (el.question) el.question.hidden = true;
  }

  function showClosed() {
    el.stage.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'g-done';
    var h = document.createElement('p'); h.className = 'g-done-title'; h.textContent = t('closedTitle');
    var p = document.createElement('p'); p.className = 'g-done-sub'; p.textContent = t('closedSub');
    wrap.appendChild(h); wrap.appendChild(p);
    el.stage.appendChild(wrap);
    if (el.question) el.question.hidden = true;
  }

  function setQuestion(q) {
    state.question = q;
    if (!el.question) return;
    if (q) { el.qText.textContent = q.text; el.question.hidden = false; }
    else el.question.hidden = true;
  }

  function loadQuestion(force, category) {
    if (state.mode !== 'q') return;
    var url = '/api/guest/' + encodeURIComponent(state.id) + '?mode=q' + (force ? '&q=random&r=' + Date.now() : '');
    if (category) url += '&cat=' + encodeURIComponent(category);
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d) return;
      if (d.closed) { state.closed = true; showClosed(); return; }
      if (d.categories && d.categories.length) { state.categories = d.categories; renderCategories(); }
      if (d.question) setQuestion(d.question);
    }).catch(function () {});
  }

  function renderCategories() {
    var box = document.getElementById('g-cats');
    if (!box) return;
    box.innerHTML = '';
    var label = document.createElement('p');
    label.className = 'g-cat-label';
    label.textContent = t('pickCategory');
    box.appendChild(label);
    state.categories.forEach(function (cat) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'g-cat' + (state.category === cat ? ' is-on' : '');
      b.textContent = cat;
      b.addEventListener('click', function () {
        state.category = cat;
        Array.prototype.forEach.call(box.querySelectorAll('.g-cat'), function (c) { c.classList.remove('is-on'); });
        b.classList.add('is-on');
        loadQuestion(true, cat);
      });
      box.appendChild(b);
    });
    box.hidden = !(state.phase === 'idle' && state.categories.length > 1);
  }

  function reset() {
    hideError();
    state.blob = null;
    el.send.textContent = t('send');
    showPhase('idle');
    var next = document.getElementById('g-next');
    if (next) next.hidden = true;
    if (state.mode === 'q') loadQuestion(true, state.category);
  }

  // ---------- wire up ----------
  el.mic.addEventListener('click', startRecording);
  el.stop.addEventListener('click', stopRecording);
  el.send.addEventListener('click', send);
  el.redo.addEventListener('click', function () { hideError(); state.blob = null; state.photos = []; drawPhotos(); showPhase('idle'); });
  el.again.addEventListener('click', reset);
  el.qAgain.addEventListener('click', function () { loadQuestion(true, state.category); });

  // name + consent + instructions above the mic (idle state only)
  var stage = el.stage;
  var pre = document.createElement('div');
  pre.className = 'g-pre';
  pre.innerHTML = '<p class="g-steps"></p>' +
    '<label class="g-name-label"><span class="g-name-text"></span><input class="g-name" type="text" maxlength="40" autocomplete="given-name"/></label>' +
    '<label class="g-consent-label"><input class="g-consent" type="checkbox"/><span class="g-consent-text"></span></label>';
  stage.insertBefore(pre, stage.firstChild);

  var cats = document.createElement('div');
  cats.id = 'g-cats';
  cats.className = 'g-cats';
  cats.hidden = true;
  stage.insertBefore(cats, pre.nextSibling);

  var pending = document.createElement('p');
  pending.id = 'g-pending';
  pending.className = 'g-pending';
  pending.hidden = true;
  stage.appendChild(pending);

  if (state.station) {
    var nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.id = 'g-next';
    nextBtn.className = 'g-secondary';
    nextBtn.hidden = true;
    nextBtn.addEventListener('click', reset);
    el.done.appendChild(nextBtn);
  }

  // language switch
  var langBtn = document.createElement('button');
  langBtn.type = 'button';
  langBtn.className = 'g-lang';
  langBtn.textContent = lang === 'de' ? 'English' : 'Deutsch';
  langBtn.addEventListener('click', function () {
    lang = lang === 'de' ? 'en' : 'de';
    langBtn.textContent = lang === 'de' ? 'English' : 'Deutsch';
    applyLang();
  });
  var foot = document.querySelector('.g-foot');
  if (foot) foot.appendChild(langBtn);

  applyLang();
  if (state.closed) showClosed();
  else if (state.unpaid) showUnpaid();
  else {
    if (state.mode === 'q') loadQuestion(false);
    // anything left on this phone from an earlier visit goes out now
    flush();
    window.addEventListener('online', function () { hideError(); flush(); });
    setInterval(function () { if (navigator.onLine !== false) flush(); }, 20000);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    }
  }
})();
