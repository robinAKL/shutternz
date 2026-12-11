import { timelineHtml } from './stages.js';
/* Thank-you page after Stripe. Confirms the order with the server; the
   session id in the link proves it is the customer's own order. */
const out = document.getElementById('out');
const q = new URLSearchParams(location.search);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' }).format(v);

async function check(tries = 0) {
  let o;
  try {
    const res = await fetch(`/api/order?id=${encodeURIComponent(q.get('id') || '')}&session_id=${encodeURIComponent(q.get('session_id') || '')}`);
    if (!res.ok) throw new Error('missing');
    o = await res.json();
  } catch {
    out.innerHTML = `<h1 class="h">We couldn’t find <em>that order.</em></h1><p class="lede">If you have just paid, you will get a receipt by email. Please contact us if you need help.</p>`;
    return;
  }
  if (o.status === 'awaiting_payment' && tries < 8) {   // the bank can take a few seconds to confirm
    out.innerHTML = `<p class="lede">Confirming your payment…</p>`;
    return setTimeout(() => check(tries + 1), 2000);
  }
  if (o.status !== 'paid') {
    out.innerHTML = `<p class="kicker">Order ${esc(o.id)}</p><h1 class="h">Payment <em>not confirmed yet.</em></h1>
      <p class="lede">We have your order, but the payment has not gone through. If you were charged, you will get a receipt by email. Otherwise you can <a href="design.html">go back to your cart</a> and try again.</p>`;
    return;
  }
  if (o.test) {   // the $1 check from /admin: keep the cart, skip the next steps
    out.innerHTML = `<p class="kicker">Test ${esc(o.id)}</p><h1 class="h">Test payment <em>received.</em></h1>
      <p class="lede">Stripe confirmed ${money(o.total)}. You can see it in <a href="/admin">the order list</a> and in your Stripe dashboard under Payments. Refund it there when you are done.</p>`;
    return;
  }
  try { localStorage.removeItem('snz.cart'); localStorage.removeItem('snz.draft'); } catch { /* private mode */ }
  const review = o.windows.some(w => w.review);
  out.innerHTML = `<p class="kicker">Order ${esc(o.id)}</p><h1 class="h">Thank you. <em>Your order is in.</em></h1>
    <p class="lede">We have received your payment of ${money(o.total)}. A receipt is on its way to ${esc(o.email)}.</p>
    <table class="spec"><tbody>${o.windows.map(w => `<tr><th>${esc(w.name)}</th><td class="num">${w.width_mm} × ${w.height_mm} mm</td></tr>`).join('')}</tbody></table>
    <h2 class="q__t">What happens next</h2>
    ${timelineHtml(o.progress, esc, o.pickup)}
    <p class="fine">We email you at every step${review ? ', and some of your measurements need a quick confirmation, so we will be in touch soon' : ''}. ${o.pickup ? 'When your order is ready, collect it free from 24B Parkway Drive, Rosedale, Auckland' : `We deliver to your door in ${esc(o.region)}`}${o.installation_requested ? ', and send you a quote for installation' : ', and our <a href="install.html">step-by-step 3D guide</a> walks you through fitting them'}.</p>
    <p><a class="btn" href="index.html" style="text-decoration:none;display:inline-block">Back to home</a></p>
    <p class="fine">Sign in with ${esc(o.email)} at any time to <a href="account.html">see your orders</a>.</p>`;
}
check();
