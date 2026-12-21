(function () {
  'use strict';
  var app = document.getElementById('app');
  var state = { user: null, events: [], event: null, view: 'list' };

  function api(path, opts) {
    opts = opts || {};
    return fetch(path, Object.assign({ headers: { 'content-type': 'application/json' }, credentials: 'same-origin' }, opts))
      .then(function (r) {
        if (r.status === 401) { location.href = '/login'; throw new Error('auth'); }
        return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || 'request'); return b; });
      });
  }
  function h(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function pill(status) { return h('span', { class: 'h-pill h-pill--' + status, text: status === 'open' ? 'Open' : 'Closed' }); }
  function dt(iso) { if (!iso) return ''; var d = new Date(iso); return d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function dur(ms) { if (!ms) return ''; var s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function copy(text, btn) {
    var done = function () { var old = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = old; }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy this link', text); });
    else window.prompt('Copy this link', text);
  }

  var THEMES = [], OCCASIONS = [], BILLING = { live: false, plans: [] };
  function loadBilling() {
    return api('/api/billing').then(function (d) { BILLING = d || BILLING; }).catch(function () {});
  }
  function loadThemes() {
    return api('/api/themes').then(function (d) { THEMES = d.themes || []; OCCASIONS = d.occasions || []; }).catch(function () {});
  }

  // ---------- voice thank-you ----------
  function sha256Hex(blob) {
    if (!window.crypto || !crypto.subtle || !blob.arrayBuffer) return Promise.resolve(null);
    return blob.arrayBuffer().then(function (b) { return crypto.subtle.digest('SHA-256', b); }).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    }).catch(function () { return null; });
  }

  function thanksWidget(ev) {
    var id = ev.event.id;
    var wrap = h('div', { class: 'h-thanks' });
    var status = h('p', { class: 'h-thanks-status' });
    var audio = h('audio', { controls: 'controls', preload: 'none' });
    var recBtn = h('button', { type: 'button', class: 'h-btn', text: 'Record a thank-you' });
    var saveBtn = h('button', { type: 'button', class: 'h-btn h-btn--primary', text: 'Save', hidden: 'hidden' });
    var delBtn = h('button', { type: 'button', class: 'h-btn', text: 'Delete', hidden: 'hidden' });
    var recorder = null, chunks = [], pending = null, timer = null;

    function setStatus(t) { status.textContent = t; }

    function showSaved() {
      audio.src = ev.event.thanks.url + '?v=' + Date.now();
      saveBtn.hidden = true;
      delBtn.hidden = false;
      recBtn.textContent = 'Record again';
      setStatus('Saved. Guests hear this right after they send a message.');
    }

    if (ev.event.thanks && ev.event.thanks.has) showSaved(); else setStatus('No thank-you yet. A 15-second greeting makes the guestbook feel answered.');

    recBtn.addEventListener('click', function () {
      if (recorder) { recorder.stop(); return; }
      if (!navigator.mediaDevices || !window.MediaRecorder) { setStatus('This browser cannot record audio.'); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        chunks = [];
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          recorder = null;
          clearInterval(timer);
          pending = new Blob(chunks, { type: (chunks[0] && chunks[0].type) || 'audio/webm' });
          audio.src = URL.createObjectURL(pending);
          recBtn.textContent = 'Record again';
          saveBtn.hidden = false;
          delBtn.hidden = true;
          setStatus('Listen back, then save it.');
        };
        recorder.start();
        recBtn.textContent = 'Stop';
        var started = Date.now();
        setStatus('Recording… 0:00');
        timer = setInterval(function () {
          var s = Math.round((Date.now() - started) / 1000);
          setStatus('Recording… ' + Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2));
          if (s >= 60) recorder.stop();
        }, 500);
      }).catch(function () { setStatus('Microphone blocked. Allow it for this site and try again.'); });
    });

    saveBtn.addEventListener('click', function () {
      if (!pending) return;
      saveBtn.disabled = true;
      setStatus('Saving…');
      sha256Hex(pending).then(function (hash) {
        var headers = { 'content-type': pending.type || 'audio/webm' };
        if (hash) headers['x-content-sha256'] = hash;
        return fetch('/api/events/' + id + '/thanks', {
          method: 'POST', credentials: 'same-origin', headers: headers, body: pending
        });
      }).then(function (r) { return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || 'failed'); return b; }); })
        .then(function () {
          ev.event.thanks = { has: true, url: '/api/events/' + id + '/thanks/audio' };
          pending = null;
          showSaved();
        })
        .catch(function (e) { setStatus('Could not save: ' + e.message); })
        .then(function () { saveBtn.disabled = false; });
    });

    delBtn.addEventListener('click', function () {
      api('/api/events/' + id + '/thanks', { method: 'DELETE' }).then(function () {
        ev.event.thanks = { has: false };
        audio.removeAttribute('src');
        delBtn.hidden = true;
        saveBtn.hidden = true;
        recBtn.textContent = 'Record a thank-you';
        setStatus('Deleted. Guests no longer hear a thank-you.');
      }).catch(function (e) { setStatus('Could not delete: ' + e.message); });
    });

    wrap.appendChild(audio);
    wrap.appendChild(h('div', { class: 'h-thanks-actions' }, [recBtn, saveBtn, delBtn]));
    wrap.appendChild(status);
    return wrap;
  }

  function money(cents, currency) {
    var c = currency || (BILLING && BILLING.currency) || 'EUR';
    var sym = c === 'EUR' ? '€' : c === 'USD' ? '$' : c === 'GBP' ? '£' : c + ' ';
    var whole = Math.floor(Math.abs(cents || 0) / 100), rest = String(Math.abs(cents || 0) % 100).padStart(2, '0');
    return sym + whole + (rest === '00' ? '' : '.' + rest);
  }
  function lockBox(ev, feature) {
    var need = ({ questions: 'questions', transcripts: 'questions', photos: 'questions', hostkit: 'questions', dialin: 'everything', thanks: 'everything', collections: 'everything' })[feature];
    var p = (BILLING.plans || []).filter(function (x) { return x.id === need; })[0];
    return h('div', { class: 'h-lock' }, [
      h('p', { class: 'h-lock-title', text: 'Part of ' + (p ? p.name : need) }),
      h('p', { class: 'h-lock-sub', text: (p ? money(p.priceCents) + ' per event. ' : '') + (p ? p.blurb : '') }),
      h('button', { class: 'h-btn', type: 'button', text: 'See plans', onclick: function () { location.hash = '#/'; window.scrollTo(0, 0); } })
    ]);
  }

  // ---------- dial-in phone line ----------
  function phoneWidget(ev) {
    var id = ev.event.id;
    var di = ev.event.dialin || {};
    var wrap = h('div', { class: 'h-thanks' });
    var status = h('p', { class: 'h-thanks-status' });
    var numberLine = h('p', { class: 'h-dial-number' });
    var codeLine = h('p', { class: 'h-dial-code' });
    var toggle = h('button', { class: 'h-btn', type: 'button' });
    var regen = h('button', { class: 'h-btn', type: 'button', text: 'New code' });
    var copyBtn = h('button', { class: 'h-btn', type: 'button', text: 'Copy the sentence' });

    function sentence() {
      return 'No smartphone? Call ' + di.number + ' and enter code ' + di.code + '.';
    }
    function draw() {
      var on = Boolean(di.enabled);
      numberLine.textContent = di.number || '';
      codeLine.textContent = di.code || '';
      numberLine.hidden = !di.number;
      codeLine.hidden = !di.code;
      toggle.textContent = on ? 'Turn the phone line off' : 'Turn the phone line on';
      regen.hidden = !on;
      copyBtn.hidden = !(on && di.code && di.number);
      if (!di.configured) setStatus('Not connected yet. Add the Twilio number and credentials on the server (see README) and this switches on.');
      else if (on) setStatus('Callers hear the code prompt, then record. Messages land here like any other, marked Phone.');
      else setStatus('Off. Turn it on and guests without a smartphone can leave a message by calling.');
    }
    function setStatus(t) { status.textContent = t; }
    function save(body) {
      toggle.disabled = true;
      api('/api/events/' + id + '/dialin', { method: 'POST', body: JSON.stringify(body) })
        .then(function (d) { di = d.dialin || {}; ev.event.dialin = di; toggle.disabled = false; draw(); })
        .catch(function (err) { toggle.disabled = false; setStatus('Could not save: ' + err.message); });
    }
    toggle.addEventListener('click', function () { save({ enabled: !di.enabled }); });
    regen.addEventListener('click', function () {
      if (!window.confirm('Give this event a new code? Cards with the old code stop working.')) return;
      save({ enabled: true, regenerate: true });
    });
    copyBtn.addEventListener('click', function () { copy(sentence(), copyBtn); });

    wrap.appendChild(h('div', { class: 'h-dial' }, [numberLine, codeLine]));
    wrap.appendChild(h('div', { class: 'h-thanks-actions' }, [toggle, regen, copyBtn]));
    wrap.appendChild(status);
    draw();
    return wrap;
  }

  function themeGallery(currentId, onPick) {
    var wrap = h('div', { class: 'h-gallery' });
    var order = OCCASIONS.length ? OCCASIONS : [{ id: 'wedding', name: 'Themes' }];
    order.forEach(function (occ) {
      var list = THEMES.filter(function (t) { return t.occasion === occ.id; });
      if (!list.length) return;
      wrap.appendChild(h('p', { class: 'h-gallery-group', text: occ.name }));
      var grid = h('div', { class: 'h-theme-grid' });
      list.forEach(function (t) {
        var sw = h('span', { class: 'h-theme-swatch' });
        sw.style.backgroundImage = 'url(' + (t.artUrl || '') + ')';
        sw.style.backgroundSize = 'cover';
        sw.style.backgroundPosition = 'center';
        sw.style.color = t.swatch[1];
        sw.style.fontFamily = t.display || 'inherit';
        sw.textContent = 'Aa';
        var card = h('button', { type: 'button', class: 'h-theme-card' + (t.id === currentId ? ' is-on' : ''), 'data-theme': t.id }, [
          sw,
          h('span', { class: 'h-theme-name', text: t.name })
        ]);
        card.addEventListener('click', function () {
          Array.prototype.forEach.call(wrap.querySelectorAll('.h-theme-card'), function (c) { c.classList.remove('is-on'); });
          card.classList.add('is-on');
          onPick(t.id);
        });
        grid.appendChild(card);
      });
      wrap.appendChild(grid);
    });
    return wrap;
  }
  function phonePreview(src) {
    var frame = h('iframe', { class: 'h-phone-screen', src: src, title: 'Guest page preview', loading: 'lazy' });
    var box = h('div', { class: 'h-phone' }, [frame]);
    box.setFrame = function (next) { frame.src = next; };
    return box;
  }

  // ---------- list ----------
  function renderList() {
    app.innerHTML = '';
    var wrap = h('div', { class: 'h-wrap' }, [
      h('header', { class: 'h-bar' }, [
        h('div', {}, [h('a', { class: 'h-brand', href: '/', text: 'Memora' }), h('p', { class: 'h-sub', text: state.user ? state.user.email : '' })]),
        h('div', { class: 'h-bar-actions' }, [
          h('button', { class: 'h-btn h-btn--primary', type: 'button', text: 'New event', onclick: function () { renderNew(); } }),
          h('button', { class: 'h-btn', type: 'button', text: 'Sign out', onclick: function () { api('/api/auth/logout', { method: 'POST' }).then(function () { location.href = '/'; }); } })
        ])
      ])
    ]);
    if (!state.events.length) {
      wrap.appendChild(h('section', { class: 'h-empty' }, [
        h('h2', { text: 'No events yet' }),
        h('p', { text: 'Create an event, print its QR code, and your guests can start leaving voice messages.' }),
        h('button', { class: 'h-btn h-btn--primary', type: 'button', text: 'Create your first event', onclick: function () { renderNew(); } })
      ]));
    } else {
      var grid = h('div', { class: 'h-grid' });
      state.events.forEach(function (ev) {
        grid.appendChild(h('article', { class: 'h-card' }, [
          h('div', { class: 'h-card-top' }, [h('h3', { text: ev.title }), pill(ev.status)]),
          h('p', { class: 'h-meta', text: ev.recordings + (ev.recordings === 1 ? ' message' : ' messages') + (ev.closesAt ? ' · closes ' + dt(ev.closesAt) : '') }),
          h('div', { class: 'h-card-actions' }, [
            h('button', { class: 'h-btn h-btn--primary', type: 'button', text: 'Open', onclick: function () { location.hash = '#/event/' + ev.id; } }),
            h('button', { class: 'h-btn', type: 'button', text: 'Guest link', onclick: function (e) { copy(ev.guestUrl, e.target); } })
          ])
        ]));
      });
      wrap.appendChild(grid);
    }
    app.appendChild(wrap);
  }

  // ---------- new event ----------
  function renderNew() {
    app.innerHTML = '';
    var f = h('form', { class: 'h-form' });
    f.appendChild(h('header', { class: 'h-bar' }, [
      h('div', {}, [h('h1', { class: 'h-h1', text: 'New event' })]),
      h('button', { class: 'h-btn', type: 'button', text: 'Cancel', onclick: function () { location.hash = '#/'; } })
    ]));
    var title = h('input', { name: 'title', required: 'required', maxlength: '120', placeholder: 'Anna & Jonas — 12 September' });
    var welcome = h('textarea', { name: 'welcome', rows: '2', maxlength: '400', placeholder: 'Leave us a voice message we can keep forever.' });
    var maxSec = h('input', { name: 'maxSeconds', type: 'number', min: '15', max: '300', value: '120' });
    var closes = h('input', { name: 'closesAt', type: 'datetime-local' });
    // default: keep the guestbook open a week after today, guests can record from home
    (function () {
      var d = new Date(Date.now() + 7 * 864e5);
      d.setHours(23, 59, 0, 0);
      closes.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    })();
    var qs = h('textarea', { name: 'questions', rows: '4', placeholder: 'What is your favourite memory with us?\nWhat advice would you give us for the marriage?' });
    var theme = 'classic';
    var kind = 'wedding';
    var preview = phonePreview('/preview/' + theme);
    var gallery = themeGallery(theme, function (id) { theme = id; preview.setFrame('/preview/' + id); });
    var kindSel = h('select', {}, OCCASIONS.map(function (o) { return h('option', { value: o.id, text: o.name }); }));
    kindSel.addEventListener('change', function () {
      kind = kindSel.value;
      var occ = OCCASIONS.filter(function (o) { return o.id === kind; })[0];
      if (!occ) return;
      theme = occ.defaultTheme;
      gallery.replaceWith(gallery = themeGallery(theme, function (id) { theme = id; preview.setFrame('/preview/' + id); }));
      preview.setFrame('/preview/' + theme);
    });
    var planSel = null;
    if (BILLING.live) {
      planSel = h('select', { name: 'plan' }, (BILLING.plans || []).map(function (p) {
        return h('option', { value: p.id, text: p.name + ' — ' + money(p.priceCents) + (p.badge ? ' (' + p.badge + ')' : '') });
      }));
    }
    [['Event title', title], ['Welcome message', welcome], ['Occasion', kindSel], ['Theme — changes the guest page instantly, the QR code stays the same', h('div', {}, [gallery, preview])], ['Longest message (seconds)', maxSec], ['Closes at — a week after the event is a good default', closes], ['Question guestbook — one question per line (optional)', qs]]
      .concat(planSel ? [['Plan — the event opens once it is paid', planSel]] : []).forEach(function (pair) {
      f.appendChild(h('label', { class: 'h-field' }, [h('span', { text: pair[0] }), pair[1]]));
    });
    var msg = h('p', { class: 'h-msg', role: 'status' });
    f.appendChild(msg);
    f.appendChild(h('button', { class: 'h-btn h-btn--primary', type: 'submit', text: 'Create event' }));
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = {
        title: title.value.trim(), welcome: welcome.value.trim(), theme: theme, kind: kindSel.value,
        maxSeconds: Number(maxSec.value) || 120,
        closesAt: closes.value ? new Date(closes.value).toISOString() : null,
        questions: qs.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean)
      };
      if (planSel) body.plan = planSel.value;
      if (!body.title) { msg.textContent = 'Give the event a title.'; return; }
      api('/api/events', { method: 'POST', body: JSON.stringify(body) }).then(function (d) {
        location.hash = '#/event/' + d.event.id;
      }).catch(function (err) { msg.textContent = 'Could not create the event (' + err.message + ').'; });
    });
    app.appendChild(h('div', { class: 'h-wrap h-wrap--narrow' }, [f]));
  }

  // ---------- event ----------
  function renderEvent() {
    var ev = state.event;
    var selected = {};
    function selectedIds() { return Object.keys(selected).filter(function (k) { return selected[k]; }); }
    app.innerHTML = '';
    var wrap = h('div', { class: 'h-wrap' });
    wrap.appendChild(h('header', { class: 'h-bar' }, [
      h('div', {}, [
        h('a', { class: 'h-back', href: '#/', text: '← All events' }),
        h('h1', { class: 'h-h1' }, [ev.event.title + ' ', pill(ev.event.status)])
      ]),
      h('button', { class: 'h-btn', type: 'button', text: 'Sign out', onclick: function () { api('/api/auth/logout', { method: 'POST' }).then(function () { location.href = '/'; }); } })
    ]));

    // payment
    if (ev.event.planStatus !== 'paid') {
      var plan = (BILLING.plans || []).filter(function (p) { return p.id === ev.event.plan; })[0];
      var payBox = h('section', { class: 'h-panel h-pay' }, [
        h('h2', { class: 'h-h2', text: 'Not paid yet' }),
        h('p', { class: 'h-meta', text: (plan ? plan.name : ev.event.plan) + ' — ' + money(ev.event.priceCents, ev.event.currency) + '. The guestbook opens to guests as soon as the payment is in.' })
      ]);
      var payBtn = h('button', { class: 'h-btn h-btn--primary', type: 'button', text: 'Pay ' + money(ev.event.priceCents, ev.event.currency) });
      var payMsg = h('p', { class: 'h-msg', role: 'status' });
      payBtn.addEventListener('click', function () {
        payBtn.disabled = true;
        api('/api/events/' + ev.event.id + '/checkout', { method: 'POST', body: '{}' }).then(function (d) {
          payBtn.hidden = true;
          if (d.provider === 'manual' && d.bank) {
            payBox.appendChild(h('div', { class: 'h-pay-box' }, [
              h('p', { class: 'h-pay-amount', text: money(d.amountCents, d.currency) }),
              h('p', { class: 'h-meta', text: 'Transfer to ' + (d.bank.holder || 'the account in your invoice') + ', IBAN ' + (d.bank.iban || '—') + (d.bank.bic ? ', BIC ' + d.bank.bic : '') }),
              h('p', { class: 'h-pay-ref', text: 'Reference: ' + d.reference }),
              h('p', { class: 'h-meta', text: d.instructions || '' })
            ]));
          } else {
            payMsg.textContent = d.message || 'Payment is not connected yet.';
          }
        }).catch(function (err) { payBtn.disabled = false; payMsg.textContent = 'Could not start the payment (' + err.message + ').'; });
      });
      payBox.appendChild(h('div', { class: 'h-row-actions' }, [payBtn]));
      payBox.appendChild(payMsg);
      wrap.appendChild(payBox);
    }

    // share
    var share = h('section', { class: 'h-panel' }, [h('h2', { class: 'h-h2', text: 'Share' })]);
    share.appendChild(h('div', { class: 'h-link-row' }, [
      h('code', { text: ev.event.guestUrl }),
      h('button', { class: 'h-btn', type: 'button', text: 'Copy', onclick: function (e) { copy(ev.event.guestUrl, e.target); } })
    ]));
    if (ev.questions.length) {
      share.appendChild(h('div', { class: 'h-link-row' }, [
        h('code', { text: ev.event.questionUrl }),
        h('button', { class: 'h-btn', type: 'button', text: 'Copy', onclick: function (e) { copy(ev.event.questionUrl, e.target); } })
      ]));
    }
    var qrs = h('div', { class: 'h-qrs' }, [
      h('figure', {}, [h('img', { src: '/qr/' + ev.event.id + '.svg?mode=guest&size=320', alt: 'Guest QR code', width: '160', height: '160' }), h('figcaption', { text: 'Audio guestbook' })]),
      ev.questions.length ? h('figure', {}, [h('img', { src: '/qr/' + ev.event.id + '.svg?mode=q&size=320', alt: 'Question QR code', width: '160', height: '160' }), h('figcaption', { text: 'Questions' })]) : null
    ]);
    share.appendChild(qrs);
    share.appendChild(h('div', { class: 'h-row-actions' }, [
      ev.event.locked && ev.event.locked.hostkit ? null : h('a', { class: 'h-btn', href: '/print/' + ev.event.id, target: '_blank', rel: 'noopener', text: 'Host kit (print)' }),
      h('a', { class: 'h-btn', href: '/s/' + ev.event.id, target: '_blank', rel: 'noopener', text: 'Tablet station' }),
      h('a', { class: 'h-btn', href: '/api/events/' + ev.event.id + '/archive.zip', text: 'Download all messages' }),
      h('a', { class: 'h-btn', href: '/help', target: '_blank', rel: 'noopener', text: 'Help' })
    ]));
    if (ev.event.status === 'closed' && ev.event.daysLeft != null && ev.event.daysLeft <= 30) {
      wrap.appendChild(h('div', { class: 'h-banner' }, [
        h('strong', { text: 'This guestbook closes for good in ' + ev.event.daysLeft + ' days.' }),
        h('span', { text: ' Messages are kept for ' + (ev.event.retentionLabel || (ev.event.retentionDays + ' days')) + ' after closing, then deleted. Download the ZIP now if you want your own copy.' })
      ]));
    }
    wrap.appendChild(share);

    // recordings: search, filter, transcripts
    var recs = h('section', { class: 'h-panel' }, [h('h2', { class: 'h-h2', text: 'Messages (' + ev.recordings.length + ')' })]);
    if (!ev.recordings.length) {
      recs.appendChild(h('p', { class: 'h-meta', text: 'No messages yet. Share the QR code and they will show up here.' }));
    } else {
      var search = h('input', { class: 'h-search', type: 'search', placeholder: 'Search name, question or transcript' });
      var qFilter = h('select', { class: 'h-select' }, [h('option', { value: '', text: 'All questions' })].concat(
        ev.questions.map(function (q) { return h('option', { value: String(q.position), text: q.text }); })
      ));
      var sortSel = h('select', { class: 'h-select' }, [
        h('option', { value: 'new', text: 'Newest first' }), h('option', { value: 'old', text: 'Oldest first' })
      ]);
      recs.appendChild(h('div', { class: 'h-toolbar' }, [search, qFilter, sortSel]));
      var list = h('div', { class: 'h-reclist' });
      recs.appendChild(list);

      var bar = h('div', { class: 'h-selbar', hidden: 'hidden' });
      var barText = h('span', { class: 'h-selbar-text' });
      var reelBtn = h('button', { type: 'button', class: 'h-btn h-btn--primary', text: 'Make a highlight reel' });
      var shareBtn = h('button', { type: 'button', class: 'h-btn', text: 'Make a family link' });
      bar.appendChild(barText); bar.appendChild(reelBtn); bar.appendChild(shareBtn);
      recs.appendChild(bar);

      function updateBar() {
        var n = selectedIds().length;
        bar.hidden = n === 0;
        barText.textContent = n + (n === 1 ? ' message selected' : ' messages selected');
      }
      function makeCollection(kind) {
        var ids = selectedIds();
        if (!ids.length) return;
        var label = window.prompt(kind === 'reel' ? 'Name this reel (the hosts see it, guests do not):' : 'Who is this link for?', kind === 'reel' ? 'Best of the night' : 'Family');
        if (label === null) return;
        api('/api/events/' + ev.event.id + '/collections', {
          method: 'POST', body: JSON.stringify({ title: label, kind: kind, recordingIds: ids })
        }).then(function (d) {
          var url = d.collection.url;
          var box = h('div', { class: 'h-link-row' }, [
            h('code', { text: url }),
            h('button', { class: 'h-btn', type: 'button', text: 'Copy', onclick: function (e) { copy(url, e.target); } })
          ]);
          recs.appendChild(h('div', { class: 'h-share-note' }, [
            h('p', { class: 'h-meta', text: (kind === 'reel' ? 'Reel ready: ' : 'Link ready: ') + d.collection.count + ' messages. Anyone with this link can hear only these.' }),
            box
          ]));
          selected = {}; draw(); updateBar();
          loadEvent();
        }).catch(function (e) { window.alert('Could not create it: ' + e.message); });
      }
      reelBtn.addEventListener('click', function () { makeCollection('reel'); });
      shareBtn.addEventListener('click', function () { makeCollection('share'); });

      var draw = function () {
        var term = search.value.trim().toLowerCase();
        var qpos = qFilter.value;
        var rows = ev.recordings.filter(function (r) {
          if (qpos && String(r.questionPosition) !== qpos) {
            // fall back to matching by question text when positions are not carried
            var q = ev.questions[Number(qpos)];
            if (!q || r.question !== q.text) return false;
          }
          if (!term) return true;
          return [r.guestName, r.question, r.transcript, r.category].filter(Boolean).join(' ').toLowerCase().indexOf(term) !== -1;
        });
        if (sortSel.value === 'old') rows = rows.slice().reverse();
        list.innerHTML = '';
        if (!rows.length) { list.appendChild(h('p', { class: 'h-meta', text: 'Nothing matches that search.' })); return; }
        rows.forEach(function (r, i) {
          var head = h('div', { class: 'h-rec-head' }, [
            h('strong', { text: '#' + (rows.length - i) }),
            h('span', { class: 'h-meta', text: dt(r.createdAt) + (r.durationMs ? ' · ' + dur(r.durationMs) : '') + (r.guestName ? ' · ' + r.guestName : '') }),
            r.source === 'dialin' ? h('span', { class: 'h-tag', text: 'Phone' }) : null,
            h('button', { class: 'h-btn h-btn--danger', type: 'button', text: 'Delete', onclick: function () {
              if (!window.confirm('Delete this message? It cannot be recovered.')) return;
              api('/api/recordings/' + r.id, { method: 'DELETE' }).then(loadEvent);
            } })
          ]);
          var pick = h('input', { type: 'checkbox', class: 'h-pick', 'data-id': r.id, 'aria-label': 'Select this message' });
          pick.checked = !!selected[r.id];
          pick.addEventListener('change', function () { selected[r.id] = pick.checked; updateBar(); });
          head.insertBefore(pick, head.firstChild);
          var row = h('div', { class: 'h-rec' }, [head]);
          if (r.question) row.appendChild(h('p', { class: 'h-q', text: (r.category ? r.category + ' · ' : '') + 'Q: ' + r.question }));
          row.appendChild(h('audio', { controls: 'controls', preload: 'none', src: r.audioUrl }));
          row.appendChild(h('a', { class: 'h-dl', href: r.downloadUrl, text: 'Download' }));
          if (r.transcript) row.appendChild(h('p', { class: 'h-transcript', text: r.transcript }));
          var trBtn = h('button', { class: 'h-btn h-btn--small', type: 'button', text: r.transcript ? 'Re-transcribe' : (r.transcriptStatus === 'running' ? 'Transcribing…' : 'Transcribe'), onclick: function () {
            trBtn.disabled = true; trBtn.textContent = 'Transcribing…';
            api('/api/recordings/' + r.id + '/transcribe', { method: 'POST' })
              .then(function () { return loadEvent(); })
              .catch(function (err) {
                trBtn.disabled = false; trBtn.textContent = 'Transcribe';
                smsg.textContent = err.message === 'no_provider'
                  ? 'Transcripts need a provider: set EK_TRANSCRIBE_URL on the server.'
                  : 'Transcription failed (' + err.message + ').';
              });
          } });
          if (!ev.event.transcription) trBtn.title = 'Set EK_TRANSCRIBE_URL to enable transcripts';
          row.appendChild(h('div', { class: 'h-rec-actions' }, [ev.event.locked && ev.event.locked.transcripts ? null : trBtn]));
          list.appendChild(row);
        });
      };
      search.addEventListener('input', draw);
      qFilter.addEventListener('change', draw);
      sortSel.addEventListener('change', draw);
      draw();
    }
    wrap.appendChild(recs);

    // photos: host-only gallery
    var gallery = h('section', { class: 'h-panel' }, [h('h2', { class: 'h-h2', text: 'Photos (' + (ev.photos ? ev.photos.length : 0) + ')' })]);
    if (ev.event.locked && ev.event.locked.photos) gallery.appendChild(lockBox(ev, 'photos'));
    else if (!ev.photos || !ev.photos.length) {
      gallery.appendChild(h('p', { class: 'h-meta', text: 'Guests can attach a photo or a selfie to a message. They show up here, visible only to you.' }));
    } else {
      var grid = h('div', { class: 'h-photo-grid' });
      ev.photos.forEach(function (ph) {
        var fig = h('figure', { class: 'h-photo' }, [
          h('a', { href: ph.url, target: '_blank', rel: 'noopener' }, [h('img', { src: ph.url, alt: 'Guest photo', loading: 'lazy' })]),
          h('button', { class: 'h-btn h-btn--danger h-btn--small', type: 'button', text: 'Delete', onclick: function () {
            if (!window.confirm('Delete this photo? It cannot be recovered.')) return;
            api('/api/photos/' + ph.id, { method: 'DELETE' }).then(loadEvent);
          } })
        ]);
        grid.appendChild(fig);
      });
      gallery.appendChild(grid);
    }
    wrap.appendChild(gallery);

    // reels and share links
    var cols = h('section', { class: 'h-panel' }, [h('h2', { class: 'h-h2', text: 'Reels and share links' })]);
    if (ev.event.locked && ev.event.locked.collections) cols.appendChild(lockBox(ev, 'collections'));
    else if (!ev.collections || !ev.collections.length) {
      cols.appendChild(h('p', { class: 'h-meta', text: 'Select messages above to build a highlight reel, or a link for one family.' }));
    } else {
      ev.collections.forEach(function (c) {
        var row = h('div', { class: 'h-link-row' }, [
          h('strong', { text: c.kind === 'reel' ? 'Reel: ' : 'Link: ' }),
          h('code', { text: c.url }),
          h('span', { class: 'h-meta', text: c.title + ' · ' + c.count + ' messages' }),
          h('button', { class: 'h-btn', type: 'button', text: 'Copy', onclick: function (e) { copy(c.url, e.target); } }),
          h('button', { class: 'h-btn h-btn--danger', type: 'button', text: 'Delete', onclick: function () {
            if (!window.confirm('Delete this link? Anyone holding it will lose access.')) return;
            api('/api/collections/' + c.id, { method: 'DELETE' }).then(loadEvent);
          } })
        ]);
        cols.appendChild(row);
      });
    }
    wrap.appendChild(cols);

    // live check: hosts complained most about not knowing whether messages are arriving
    if (ev.event.status === 'open') {
      state.poll = setInterval(function () {
        api('/api/events/' + ev.event.id).then(function (d) {
          var diff = d.recordings.length - ev.recordings.length;
          if (diff > 0 && !document.getElementById('h-new')) {
            var b = h('button', { class: 'h-new', id: 'h-new', type: 'button', text: diff + (diff === 1 ? ' new message — show it' : ' new messages — show them'), onclick: loadEvent });
            recs.insertBefore(b, recs.children[1] || null);
          }
        }).catch(function () {});
      }, 20000);
    }

    // settings
    var sf = h('form', { class: 'h-form h-panel' }, [h('h2', { class: 'h-h2', text: 'Settings' })]);
    var title = h('input', { value: ev.event.title, maxlength: '120' });
    var welcome = h('textarea', { rows: '2', maxlength: '400' }); welcome.value = ev.event.welcome || '';
    var maxSec = h('input', { type: 'number', min: '15', max: '300', value: String(ev.event.maxSeconds) });
    var closes = h('input', { type: 'datetime-local' });
    if (ev.event.closesAt) { var d = new Date(ev.event.closesAt); closes.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
    var theme = ev.event.theme;
    var evPreview = phonePreview('/g/' + ev.event.id + '?theme=' + theme);
    var evGallery = themeGallery(theme, function (id) { theme = id; evPreview.setFrame('/g/' + ev.event.id + '?theme=' + id); });
    var kindSelEv = h('select', {}, OCCASIONS.map(function (o) {
      return h('option', { value: o.id, text: o.name, selected: o.id === ev.event.kind ? 'selected' : null });
    }));
    var qs = h('textarea', { rows: '4' }); qs.value = ev.questions.map(function (q) { return q.text; }).join('\n');
    [['Title', title], ['Occasion', kindSelEv], ['Welcome message', welcome],
      ['Voice thank-you — guests hear it right after they send a message', ev.event.locked && ev.event.locked.thanks ? lockBox(ev, 'thanks') : thanksWidget(ev)],
      ['Phone line — guests without a smartphone call in and speak', ev.event.locked && ev.event.locked.dialin ? lockBox(ev, 'dialin') : phoneWidget(ev)], ['Theme — changes the guest page instantly, the QR code stays the same', h('div', {}, [evGallery, evPreview])], ['Longest message (seconds)', maxSec], ['Closes at', closes], ['Questions — one per line', qs]].forEach(function (pair) {
      sf.appendChild(h('label', { class: 'h-field' }, [h('span', { text: pair[0] }), pair[1]]));
    });
    var smsg = h('p', { class: 'h-msg', role: 'status' });
    sf.appendChild(smsg);
    sf.appendChild(h('div', { class: 'h-row-actions' }, [
      h('button', { class: 'h-btn h-btn--primary', type: 'submit', text: 'Save changes' }),
      h('button', { class: 'h-btn', type: 'button', text: ev.event.status === 'open' ? 'Close guestbook' : 'Reopen guestbook', onclick: function () {
        api('/api/events/' + ev.event.id, { method: 'PATCH', body: JSON.stringify({ status: ev.event.status === 'open' ? 'closed' : 'open' }) }).then(loadEvent);
      } }),
      h('button', { class: 'h-btn h-btn--danger', type: 'button', text: 'Delete event', onclick: function () {
        if (!window.confirm('Delete this event and all its messages? This cannot be undone.')) return;
        api('/api/events/' + ev.event.id, { method: 'DELETE' }).then(function () { location.hash = '#/'; });
      } })
    ]));
    sf.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = {
        title: title.value.trim(), welcome: welcome.value.trim(), theme: theme, kind: kindSel.value,
        maxSeconds: Number(maxSec.value) || 120,
        closesAt: closes.value ? new Date(closes.value).toISOString() : null
      };
      api('/api/events/' + ev.event.id, { method: 'PATCH', body: JSON.stringify(body) })
        .then(function () {
          return api('/api/events/' + ev.event.id + '/questions', { method: 'PUT', body: JSON.stringify({ questions: qs.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean) }) });
        })
        .then(function () { smsg.textContent = 'Saved.'; return loadEvent(); })
        .catch(function (err) { smsg.textContent = 'Could not save (' + err.message + ').'; });
    });
    wrap.appendChild(sf);
    app.appendChild(wrap);
  }

  function loadEvent() {
    if (state.poll) { clearInterval(state.poll); state.poll = null; }
    var id = (location.hash.match(/#\/event\/([a-z0-9]+)/) || [])[1];
    if (!id) { state.view = 'list'; return api('/api/events').then(function (d) { state.events = d.events; renderList(); }); }
    return api('/api/events/' + id).then(function (d) { state.event = d; state.view = 'event'; renderEvent(); })
      .catch(function () { location.hash = '#/'; });
  }

  function route() { loadEvent(); }

  api('/api/auth/me').then(function (d) {
    if (!d.user) { location.href = '/login'; return; }
    state.user = d.user;
    Promise.all([loadThemes(), loadBilling()]).then(function () {
      window.addEventListener('hashchange', route);
      route();
    });
  }).catch(function () { location.href = '/login'; });
})();
