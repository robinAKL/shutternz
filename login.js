/* Email-code sign-in. After it, go back to ?next= (same site only). */
const $ = s => document.querySelector(s);
const q = new URLSearchParams(location.search);
const next = (n => n && n.startsWith('/') && !n.startsWith('//') ? n : '/account.html')(q.get('next'));
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) }));
const show = (el, msg) => { el.textContent = msg || ''; el.hidden = !msg; };

fetch('/api/me').then(r => r.json()).then(me => { if (me.email) location.replace(next); }).catch(() => {});

$('#emailForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim(), btn = $('#sendBtn');
  btn.disabled = true; btn.textContent = 'Sending…'; show($('#emailErr'));
  const { ok, data } = await post('/api/auth/start', { email });
  btn.disabled = false; btn.textContent = 'Email me a code';
  if (!ok) return show($('#emailErr'), data.error || 'Something went wrong. Please try again.');
  $('#sentTo').textContent = email;
  $('#emailForm').hidden = true; $('#codeForm').hidden = false; $('#code').value = ''; $('#code').focus();
});

$('#codeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#verifyBtn');
  btn.disabled = true; show($('#codeErr'));
  const { ok, data } = await post('/api/auth/verify', { code: $('#code').value });
  btn.disabled = false;
  if (!ok) { show($('#codeErr'), data.error || 'Something went wrong. Please try again.'); if (data.expired) $('#code').value = ''; return; }
  location.replace(next);
});
$('#code').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); if (e.target.value.length === 6) $('#codeForm').requestSubmit(); });
$('#again').addEventListener('click', () => { $('#codeForm').hidden = true; $('#emailForm').hidden = false; $('#email').focus(); });
$('#email').value = q.get('email') || '';
$('#email').focus();
