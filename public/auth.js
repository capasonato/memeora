(function () {
  'use strict';
  var form = document.getElementById('auth-form');
  var msg = document.getElementById('auth-msg');
  if (!form) return;
  var signup = !!form.querySelector('input[name="name"]');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    msg.textContent = '';
    var data = {
      email: form.email.value.trim(),
      password: form.password.value
    };
    if (signup) data.name = form.name.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) { msg.textContent = 'Enter a valid email address.'; return; }
    if (data.password.length < 8) { msg.textContent = 'Use at least 8 characters for the password.'; return; }
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = signup ? 'Creating…' : 'Signing in…';
    fetch(signup ? '/api/auth/signup' : '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data)
    }).then(function (r) { return r.json().then(function (b) { return { ok: r.ok, b: b }; }); })
      .then(function (res) {
        if (res.ok) { location.href = '/app'; return; }
        var map = { exists: 'That email already has an account. Sign in instead.', credentials: 'Email or password is wrong.', rate: 'Too many attempts. Wait a minute.', email: 'Enter a valid email address.', password: 'Use at least 8 characters.' };
        msg.textContent = map[res.b.error] || 'Something went wrong. Try again.';
        btn.disabled = false; btn.textContent = signup ? 'Create account' : 'Sign in';
      })
      .catch(function () { msg.textContent = 'No connection. Try again.'; btn.disabled = false; btn.textContent = signup ? 'Create account' : 'Sign in'; });
  });
})();
