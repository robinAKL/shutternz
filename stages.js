/* Order progress, shared by the server, the admin page and the customer's
   account page. The main line runs in order; on_hold and cancelled can be
   set at any time. */
export const STAGES = [
  { id: 'paid', label: 'Order received', text: 'We have your order and your payment.' },
  { id: 'checking', label: 'Checking your measurements', text: 'We check every measurement before anything is made, and contact you if something needs confirming.' },
  { id: 'production', label: 'Being made', text: 'Your shutters are being made to your exact size. This usually takes 10 to 12 weeks.' },
  { id: 'shipped', label: 'On its way', text: 'Your shutters have left our warehouse and are on their way to you.' },
  { id: 'delivered', label: 'Delivered', text: 'Your shutters have been delivered. Our step-by-step 3D guide walks you through fitting them.' },
];
export const SIDE = {
  on_hold: { label: 'Waiting for you', text: 'We need you to confirm something before we carry on. Please see the note from us.' },
  cancelled: { label: 'Cancelled', text: 'This order has been cancelled. Any refund goes back to your card, usually within 5 to 10 working days.' },
};
/* Pick-up orders end at our warehouse instead of the customer's door. */
const PICKUP_STAGES = {
  shipped: { id: 'shipped', label: 'Ready to pick up', text: 'Your shutters are ready. Collect them from 24B Parkway Drive, Rosedale, Auckland.' },
  delivered: { id: 'delivered', label: 'Picked up', text: 'You have collected your shutters. Our step-by-step 3D guide walks you through fitting them.' },
};
export const ALL_STAGES = [...STAGES.map(s => s.id), ...Object.keys(SIDE)];
export const stageInfo = (id, pickup = false) => (pickup && PICKUP_STAGES[id]) || STAGES.find(s => s.id === id) || SIDE[id] || STAGES[0];
export const stageIndex = id => STAGES.findIndex(s => s.id === id);

/* The customer's view of an order's progress, as HTML. */
export function timelineHtml(p, esc, pickup = false) {
  if (!p) return '';
  const when = id => { const e = [...p.log].reverse().find(x => x.stage === id); return e ? new Date(e.at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) : ''; };
  const side = SIDE[p.stage];
  // on hold / cancelled: show where the order had got to on the main line
  const reached = side ? Math.max(0, ...p.log.map(e => stageIndex(e.stage))) : stageIndex(p.stage);
  const t = p.tracking;
  return `<ol class="track${p.stage === 'cancelled' ? ' track--off' : ''}">${STAGES.map(st => stageInfo(st.id, pickup)).map((s, i) => {
    const state = i < reached || (i === reached && s.id === 'delivered') ? 'done' : i === reached && !side ? 'now' : i === reached ? 'done' : 'todo';
    return `<li class="track__step track__step--${state}"><b>${esc(s.label)}</b>${state !== 'todo' && when(s.id) ? `<span>${when(s.id)}</span>` : ''}${state === 'now' ? `<p>${esc(s.text)}</p>` : ''}</li>`;
  }).join('')}</ol>
  ${side ? `<p class="note ${p.stage === 'on_hold' ? 'note--review' : 'note--error'}"><b>${esc(side.label)}.</b> ${esc(side.text)}</p>` : ''}
  ${p.note ? `<p class="note"><b>A note from us:</b> ${esc(p.note)}</p>` : ''}
  ${t ? `<p class="note">${esc(t.carrier || 'Tracking')}${t.number ? ` · ${esc(t.number)}` : ''}${t.url ? ` · <a href="${esc(t.url)}" target="_blank" rel="noopener">Track your delivery</a>` : ''}</p>` : ''}`;
}
