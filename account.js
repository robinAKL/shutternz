/* A signed-in customer's orders. */
import { timelineHtml, stageInfo } from './stages.js';
const out = document.getElementById('out');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' }).format(v);
const date = s => new Date(s).toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' });

const me = await fetch('/api/me').then(r => r.json()).catch(() => ({}));
if (!me.email) location.replace('/login.html?next=/account.html');
else {
  const head = `<p class="kicker">Your account</p><h1 class="h">Your <em>orders.</em></h1>
    <p class="lede">Signed in as <b>${esc(me.email)}</b>. <button type="button" class="link" id="logout">Sign out</button>${me.admin ? ' · <a href="/admin">Admin</a>' : ''}</p>`;
  out.innerHTML = head + '<p class="fine">Loading your orders…</p>';
  const r = await fetch('/api/my-orders'), data = await r.json().catch(() => ({}));
  const orders = data.orders || [];
  out.innerHTML = head + (!r.ok ? `<p class="note note--error">${esc(data.error || 'We could not load your orders.')}</p>`
    : !orders.length ? `<p class="note">No orders yet. Orders paid with ${esc(me.email)} show up here.</p><p><a class="btn" href="design.html" style="text-decoration:none;display:inline-block">Design your shutters</a></p>`
    : orders.map(o => `<article class="order">
        <header><b>Order ${esc(o.id)}</b><span>${date(o.created)} · ${money(o.total)}</span></header>
        <p class="order__stage">${esc(stageInfo(o.progress?.stage, o.pickup).label)}</p>
        ${timelineHtml(o.progress, esc, o.pickup)}
        <table class="spec"><tbody>${o.windows.map(w => `<tr><th>${esc(w.name)}</th><td class="num">${w.width_mm} × ${w.height_mm} mm · ${esc(w.colour)}</td></tr>`).join('')}</tbody></table>
        <p class="fine">${o.pickup ? 'Pick-up from Rosedale, Auckland' : `Delivering to ${esc(o.region)}`}${o.installation_requested ? ' · installation quote requested' : ''} · questions? Reply to any email from us.</p>
      </article>`).join(''));
  document.getElementById('logout').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' }); location.replace('/index.html');
  });
}
