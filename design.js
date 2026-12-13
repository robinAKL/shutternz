import {
  PROVISIONAL, RULES, PRICING, SERIES, LOUVRES, RODS, HINGES, STEPS, COLOURS,
  blankWindow, derive, stepIssues, stepBlocked, orderable, cartTotals, REGIONS, FREIGHT, deliversTo, PICKUP,
} from './rules.js';
import { createViewer } from './viewer.js';

/* =========================================================================
   Measure → design → cart → checkout. One state object, one render().
   ========================================================================= */

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' });
const money = v => nzd.format(v);
const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

const GUIDES = {
  'widths.0': 'Width · top', 'widths.1': 'Width · middle', 'widths.2': 'Width · bottom',
  'heights.0': 'Height · left', 'heights.1': 'Height · centre', 'heights.2': 'Height · right',
  'diags.0': 'Diagonal · top-left to bottom-right', 'diags.1': 'Diagonal · top-right to bottom-left',
  'depth': 'Recess depth', 'handleMm': 'Handle',
};
const HINTS = [
  'This is a stand-in window. It takes your real shape in the next step.',
  'Tap a box, then measure the line that lights up.',
  'Drag to look around. Open the panels to see the swing.',
  'Drag to look around.', 'Drag to look around. Open the panels to see how they swing.', 'Drag to look around.', 'This is what we will make.',
];

const draft = load('snz.draft', null);
let cart = load('snz.cart', []);
let cfg = draft?.cfg || blankWindow();
{ // a range picked on the home page carries into a new design
  const r = new URLSearchParams(location.search).get('range');
  if (r && SERIES.some(x => x.id === r) && !draft?.step) cfg.series = r;
}
let step = draft?.step || 0, reached = draft?.reached || 0;
let view = 'wizard', editing = draft?.editing || false;
let customer = { name: '', email: '', phone: '', address: '', region: '', install: false, method: 'delivery', ...load('snz.customer', {}) };
const pickingUp = () => customer.method === 'pickup';
const totalsFor = () => cartTotals(cart, customer.region, customer.method);
let me = { email: null };
const AKL = FREIGHT.auckland;
const DELIVERY_NOTE = `Delivery in Auckland is ${money(AKL.perSqm)} per m² of shutters, ${money(AKL.min)} at least (plus GST)`;
let enquirySent = false, enquiring = false;
let triedSubmit = false, panelsOpen = false, paying = false, payError = '', notice = '';
if (new URLSearchParams(location.search).get('checkout') && cart.length) { view = 'checkout'; history.replaceState(null, '', location.pathname); }
if (new URLSearchParams(location.search).get('cancelled') && cart.length) {   // back from Stripe without paying
  view = 'checkout'; notice = 'Payment cancelled. Nothing was charged, and your cart is just as you left it.';
  history.replaceState(null, '', location.pathname);
}

const app = $('#app'), panel = $('#panel'), bar = $('#bar');
const viewer = createViewer($('#view'), $('#guideLabel'));
$('#previewNote').hidden = !PROVISIONAL;

/* ------------------------------ helpers ------------------------------- */
const attr = v => esc(JSON.stringify(v));
const opt = (k, v, label, on, { disabled = false, small = '' } = {}) =>
  `<button type="button" class="opt${on ? ' is-on' : ''}" data-k="${k}" data-v="${attr(v)}" aria-pressed="${on}"${disabled ? ' disabled' : ''}>${label}${small ? `<small>${small}</small>` : ''}</button>`;
const yesNo = (k, val) => `<div class="seg">${opt(k, true, 'Yes', val === true)}${opt(k, false, 'No', val === false)}</div>`;
const mmInput = (f, label, val, guide = f) =>
  `<label class="mm"><span>${label}</span><input type="text" inputmode="numeric" autocomplete="off" data-f="${f}" data-g="${guide}" value="${esc(val ?? '')}" /></label>`;
const notes = (d, s) => stepIssues(d, s).map(i => `<p class="note note--${i.level}">${esc(i.msg)}</p>`).join('');
const addonTxt = a => a ? `+${money(PRICING.addons[a])}/m²` : 'Included';
const dims = o => `${o.w} × ${o.h} mm`;

function head(d) {
  return `<ol class="steps">${STEPS.map((s, i) =>
    `<li class="${i === step ? 'is-on' : i < step ? 'is-done' : ''}"><button type="button" data-act="goto" data-v="${i}"${i > reached ? ' disabled' : ''}${i === step ? ' aria-current="step"' : ''}>${s}</button></li>`).join('')}</ol>`;
}

/* ------------------------------- steps -------------------------------- */
const stepViews = [
  d => `
    <p class="kicker">Step 1 of 7</p><h1 class="h">Tell us about <em>this window.</em></h1>
    <p class="lede">You design one window at a time. Add as many as you like to the same order.</p>
    <div class="q"><label for="fName">What should we call it?</label>
      <input class="field" id="fName" data-f="name" maxlength="40" placeholder="e.g. Master bedroom" value="${esc(cfg.name)}" /></div>
    <div class="q"><p class="q__t">Is it in a bathroom, kitchen or laundry?</p>
      <p class="q__s">Steam and splashes need a moisture-proof shutter.</p>${yesNo('wet', cfg.wet)}</div>
    <div class="q"><p class="q__t">Is there a handle, lock or winder inside the recess?</p>
      <p class="q__s">Louvres need room to turn without hitting it.</p>${yesNo('handle', cfg.handle)}</div>
    ${cfg.handle ? `<div class="q"><p class="q__t">How far does it stick out from the window frame?</p>
      <div class="mm--one">${mmInput('handleMm', 'Handle depth', cfg.handleMm)}</div></div>` : ''}
    ${notes(d, 0)}`,

  d => `
    <p class="kicker">Step 2 of 7</p><h1 class="h">Measure <em>the opening.</em></h1>
    <p class="lede">Use a steel tape and write down exactly what you read, in millimetres. Don’t round and don’t take anything off. We do that for you.</p>
    <div class="q"><p class="q__t">Width, in three places</p><p class="q__s">Inside the recess, wall to wall.</p>
      <div class="mmrow">${mmInput('widths.0', 'Top', cfg.widths[0])}${mmInput('widths.1', 'Middle', cfg.widths[1])}${mmInput('widths.2', 'Bottom', cfg.widths[2])}</div></div>
    <div class="q"><p class="q__t">Height, in three places</p><p class="q__s">From the sill up to the top of the recess.</p>
      <div class="mmrow">${mmInput('heights.0', 'Left', cfg.heights[0])}${mmInput('heights.1', 'Centre', cfg.heights[1])}${mmInput('heights.2', 'Right', cfg.heights[2])}</div></div>
    <div class="q"><p class="q__t">Both diagonals <small class="chk">Check only</small></p><p class="q__s">Corner to corner. This checks the opening is square, so we can suggest the right frame. Your shutters are made from the width and height only.</p>
      <div class="mmrow mmrow--2">${mmInput('diags.0', 'Top-left to bottom-right', cfg.diags[0])}${mmInput('diags.1', 'Top-right to bottom-left', cfg.diags[1])}</div></div>
    <div class="q"><p class="q__t">Recess depth <small class="chk">Check only</small></p><p class="q__s">From the face of the wall back to the window frame. This checks the louvres have room to turn inside the recess. It is not part of the shutter size.</p>
      <div class="mm--one">${mmInput('depth', 'Depth', cfg.depth)}</div></div>
    ${d.measured ? `<div class="result"><b>${Math.min(...d.W)} × ${Math.min(...d.H)} mm</b><span>The tightest points of your opening. ${d.diagDiff !== null && d.diagDiff <= RULES.diagonal ? 'It is square.' : ''}</span></div>` : ''}
    ${notes(d, 1)}`,

  d => {
    const why = d.clearDepth === null ? '' : d.insideOk
      ? `You have ${d.clearDepth} mm of clear depth. ${d.louvre} mm louvres need ${d.need} mm.`
      : `You have ${d.clearDepth} mm of clear depth${d.handleMm ? ' in front of the handle' : ''}. ${d.louvre} mm louvres need ${d.need} mm.`;
    return `
    <p class="kicker">Step 3 of 7</p><h1 class="h">Inside or <em>outside?</em></h1>
    <p class="lede">${esc(why)}</p>
    <div class="cards q">
      <button type="button" class="card${d.fit === 'inside' ? ' is-on' : ''}" data-k="fit" data-v="${attr('inside')}">
        ${d.recFit === 'inside' ? '<i class="badge">Recommended</i>' : ''}<b>Inside the recess</b><span>The shutter sits within the opening. The neatest finish.</span></button>
      <button type="button" class="card${d.fit === 'outside' ? ' is-on' : ''}" data-k="fit" data-v="${attr('outside')}">
        ${d.recFit === 'outside' ? '<i class="badge">Recommended</i>' : ''}<b>Outside, on the wall</b><span>The frame fixes to the wall around the opening. Use this for shallow recesses and handles.</span></button>
    </div>
    ${d.fit === 'outside' ? `<div class="q"><p class="q__t">Overlap on each side</p>
      <p class="q__s">How far the frame reaches past the opening, ${RULES.outside.overlapMin}–${RULES.outside.overlapMax} mm. Check you have that much flat wall all the way round.</p>
      <div class="mm--one">${mmInput('overlap', 'Overlap', cfg.overlap, '')}</div></div>` : ''}
    ${d.finished ? `<div class="result"><b>${dims(d.finished)}</b><span>${d.fit === 'inside'
      ? `The size we make. That is your tightest opening, ${dims(d.opening)}, less ${RULES.deduction.w} mm so it slides in.`
      : `The size we make. That is your widest opening, ${dims(d.opening)}, plus ${d.overlap} mm each side.`}</span></div>` : ''}
    ${notes(d, 2)}`;
  },

  d => `
    <p class="kicker">Step 4 of 7</p><h1 class="h">Choose <em>the look.</em></h1>
    <div class="q"><p class="q__t">Range</p>
      <div class="cards cards--2">${SERIES.map(s => {
        const off = cfg.wet && !s.wetOk;
        return `<button type="button" class="card${s.id === d.series.id ? ' is-on' : ''}" data-k="series" data-v="${attr(s.id)}"${off ? ' disabled' : ''}>
          <b>${s.name} · ${s.material}</b><span>${off ? 'Not for wet rooms.' : s.blurb}</span><i>${s.warranty}-year warranty</i></button>`;
      }).join('')}</div></div>
    <div class="q"><p class="q__t">Louvre width</p><p class="q__s">Wider louvres give a clearer view. Narrower ones suit small windows.</p>
      <div class="seg">${LOUVRES.map(l => {
        const off = d.fit === 'inside' && !d.fitsInside.includes(l);
        return opt('louvre', l, `${l} mm`, l === d.louvre, { disabled: off, small: off ? `needs ${RULES.recessDepth[l]} mm depth` : '' });
      }).join('')}</div></div>
    <div class="q"><p class="q__t">Colour · ${esc(d.colour)}</p>
      <div class="swatches">${d.series.colours.map(c =>
        `<button type="button" class="sw${c === d.colour ? ' is-on' : ''}" style="--c:${COLOURS[c]}" data-k="colour" data-v="${attr(c)}" aria-label="${esc(c)}" aria-pressed="${c === d.colour}" title="${esc(c)}"></button>`).join('')}</div>
      <p class="fine" style="margin-top:10px">Screen colours are a guide.${d.stained ? ` Stained finishes add ${money(PRICING.addons.stained)}/m².` : ''}</p></div>
    ${notes(d, 3)}`,

  d => {
    const counts = []; for (let n = d.minPanels; n <= d.maxPanels; n++) counts.push(n);
    const swingQ = d => {
      // Single panels and side bi-folds can open either way; pairs and centre bi-folds open from the centre.
      const TURNS = ['L', 'R', 'LL', 'RR'];
      let pos = 0;
      const units = d.layout.groups.map(g => { const first = pos + 1; pos += g === 'LLRR' ? 4 : g.length; return { g, first, last: pos }; })
        .filter(u => TURNS.includes(u.g));
      if (!units.length) return '';
      const now = units.map(u => u.g[0]).join('');
      const flip = (j, side) => now.slice(0, j) + side + now.slice(j + 1);
      const name = u => u.first === u.last ? `Panel ${u.first}` : `Panels ${u.first}–${u.last}`;
      const fold = units.some(u => u.g.length === 2);
      return `<div class="q"><p class="q__t">${units.length === 1 ? 'Which way does it open?' : 'Which way does each one open?'}</p>
        <p class="q__s">Pick the side it ${fold ? 'folds' : 'swings'} back to, clear of handles and furniture.${d.layout.groups.some(g => g === 'LR' || g === 'LLRR') ? ' Panels that meet in the middle always open from the centre.' : ''}</p>
        ${units.map((u, j) => {
          const two = u.g.length === 2;
          return `<div class="swing">${units.length > 1 || d.panels > 1 ? `<span>${name(u)}</span>` : ''}<div class="seg">${opt('swing', flip(j, 'L'), two ? 'Fold to the left' : 'Hinged left', u.g[0] === 'L')}${opt('swing', flip(j, 'R'), two ? 'Fold to the right' : 'Hinged right', u.g[0] === 'R')}</div></div>`;
        }).join('')}</div>`;
    };
    const postsQ = d => {
      // T-posts go where the window needs them, usually in line with its mullions: the customer marks each one.
      const n = d.layout.tAfter.length;
      if (!n) return '';
      const from = d.fit === 'outside' ? 'the left edge of the window opening' : 'the left side of the recess';
      return `<div class="q"><p class="q__t">${n === 1 ? 'Where does the T-post go?' : 'Where do the T-posts go?'}</p>
        <p class="q__s">A T-post is a fixed upright between panels. Put it in line with the window's own upright bar (mullion), so it hides it. Measure from ${from} to the centre of that bar.</p>
        <div class="mm--row">${Array.from({ length: n }, (_, k) => `<label class="mm"><span>${n > 1 ? `T-post ${k + 1}` : 'T-post'}</span><input type="text" inputmode="numeric" autocomplete="off" data-f="posts.${k}" value="${esc((cfg.posts || [])[k] ?? '')}" placeholder="${Math.round(d.tposts[k] - d.toShutter)}" /></label>`).join('')}</div>
        ${d.postsMarked ? `<p class="fine">${d.sections.map((x, k) => `Section ${k + 1}: ${Math.round(x.width)} mm, ${x.panels} panel${x.panels > 1 ? 's' : ''} about ${x.check} mm each`).join(' · ')}</p>` : `<p class="fine">The grey number is the evenly spaced position, for reference only.</p>`}</div>`;
    };
    const dia = (l, boxes = null) => `<div class="dia" aria-hidden="true">${l.hinges.map((h, i) => `<u class="${h}${l.foldTo?.[i] != null ? ' f' : ''}"${boxes ? ` style="flex:${boxes[i].w}"` : ''}></u>${l.tAfter.includes(i) ? '<s></s>' : ''}`).join('')}</div>`;
    const slider = `<input class="range" type="range" data-f="midrailPos" min="${d.midRange[0]}" max="${d.midRange[1]}" step="5" value="${d.midrails[0] || 0}" aria-label="Mid rail height" />
      <p class="fine">${d.midrails[0]} mm from the bottom. Line it up with a bar or handle on your window.</p>`;
    const mid = d.midrailRequired === 2
      ? `<p class="note">Shutters over ${RULES.midrail.twoAbove} mm high get two mid rails, at ${d.midrails[0]} and ${d.midrails[1]} mm from the bottom.</p>`
      : d.midrailRequired === 1
        ? `<p class="note">Shutters over ${RULES.midrail.requiredAbove} mm high need a mid rail to stay rigid. It also lets you tilt the top and bottom louvres separately.</p>${slider}`
        : d.midrailAllowed
          ? `<p class="q__s">Optional. It lets you tilt the top and bottom louvres separately.</p>${yesNo('midrailOpt', !!cfg.midrailOpt)}${d.midrailCount ? `<div style="margin-top:12px">${slider}</div>` : ''}`
          : `<p class="q__s">This shutter is too short for a mid rail.</p>`;
    return `
    <p class="kicker">Step 5 of 7</p><h1 class="h">Panels and <em>how they open.</em></h1>
    <div class="q"><p class="q__t">Number of panels</p>
      <p class="q__s">A ${d.preview.w} mm shutter needs at least ${d.minPanels}. Each panel would be about ${d.panelW} mm wide.</p>
      <div class="seg">${counts.map(n => opt('panels', n, n, n === d.panels, { small: n === d.minPanels ? 'fewest' : '' })).join('')}</div></div>
    <div class="q"><p class="q__t">Opening layout</p><p class="q__s">The orange edge is the hinge side. A dashed edge folds with the panel beside it. A dark bar is a fixed post.${d.checkW >= RULES.bifold.maxW ? ` Folding panels need panels under ${RULES.bifold.maxW} mm: add a panel to see them.` : ''}</p>
      <div class="cards cards--2">${d.layouts.slice(0, 8).map((l, i) =>
        `<button type="button" class="card${l.code === d.layoutBase.code ? ' is-on' : ''}" data-k="layout" data-v="${attr(l.code)}">${l.code === d.layoutBase.code ? dia(d.layout, d.panelBoxes) : dia(l)}<span>${(t => t[0].toUpperCase() + t.slice(1))(l.code === d.layoutBase.code ? d.layout.label : l.label)}${i === 0 && d.layouts.length > 1 ? ' · most popular' : ''}</span></button>`).join('')}</div></div>
    ${swingQ(d)}
    ${postsQ(d)}
    <div class="q"><p class="q__t">Mid rail</p>${mid}</div>
    ${d.fit === 'inside' ? `<div class="q"><p class="q__t">Frame</p>
      <div class="cards cards--2">
        <button type="button" class="card${d.frame === 'L' ? ' is-on' : ''}" data-k="frame" data-v="${attr('L')}">${d.recFrame === 'L' ? '<i class="badge">Recommended</i>' : ''}<b>L frame</b><span>Sits fully inside the recess. For square openings.</span></button>
        <button type="button" class="card${d.frame === 'Z' ? ' is-on' : ''}" data-k="frame" data-v="${attr('Z')}">${d.recFrame === 'Z' ? '<i class="badge">Recommended</i>' : ''}<b>Z frame</b><span>A lip wraps onto the wall and hides gaps if the opening is out of square.</span></button>
      </div></div>` : ''}
    ${notes(d, 4)}`;
  },

  d => `
    <p class="kicker">Step 6 of 7</p><h1 class="h">The <em>finishing details.</em></h1>
    <div class="q"><p class="q__t">Tilt rod</p><p class="q__s">How you open and close the louvres.</p>
      <div class="cards">${RODS.map(r => `<button type="button" class="card${r.id === d.rod.id ? ' is-on' : ''}" data-k="rod" data-v="${attr(r.id)}"><b>${r.label}</b><span>${r.note}</span><i>${addonTxt(r.addon)}</i></button>`).join('')}</div></div>
    <div class="q"><p class="q__t">Hinges</p>
      <div class="cards">${HINGES.map(h => `<button type="button" class="card${h.id === d.hinge.id ? ' is-on' : ''}" data-k="hinge" data-v="${attr(h.id)}">${cfg.wet && h.id === 'stainless' ? '<i class="badge">Recommended</i>' : ''}<b>${h.label}</b><span>${h.note}</span><i>${addonTxt(h.addon)}</i></button>`).join('')}</div></div>
    ${notes(d, 5)}`,

  d => {
    const blockers = d.issues.filter(i => i.level !== 'review');
    const reviews = d.issues.filter(i => i.level === 'review');
    return `
    <p class="kicker">Step 7 of 7</p><h1 class="h">${esc(cfg.name || 'Your window')}, <em>ready to make.</em></h1>
    ${blockers.map(i => `<p class="note note--error">${esc(i.msg)} <button type="button" class="link" data-act="goto" data-v="${i.step}">Fix this</button></p>`).join('')}
    ${reviews.length ? `<p class="note note--review">We will confirm this window with you before we make it: ${esc(reviews.map(r => r.msg.split('.')[0]).join('; '))}.</p>` : ''}
    <table class="spec"><tbody>
      <tr><th>Made at</th><td>${d.finished ? dims(d.finished) : '—'}</td></tr>
      <tr><th>Your opening</th><td>${d.opening ? dims(d.opening) : '—'}, ${d.depth || '—'} mm deep</td></tr>
      <tr><th>Fit</th><td>${d.fit === 'inside' ? 'Inside the recess' : `Outside, ${d.overlap} mm overlap each side`} · ${d.frame} frame</td></tr>
      <tr><th>Range</th><td>${d.series.name} · ${d.series.material}</td></tr>
      <tr><th>Colour</th><td>${esc(d.colour)}</td></tr>
      <tr><th>Louvres</th><td>${d.louvre} mm</td></tr>
      <tr><th>Tilt rod</th><td>${d.rod.label}</td></tr>
      <tr><th>Panels</th><td>${d.panels}, ${d.layout.label}${d.tposts.length ? ` · ${d.tposts.length} fixed post${d.tposts.length > 1 ? 's' : ''}` : ''}</td></tr>
      <tr><th>Mid rail</th><td>${d.midrails.length ? d.midrails.map(y => `${y} mm`).join(' and ') + ' from the bottom' : 'None'}</td></tr>
      <tr><th>Hinges</th><td>${d.hinge.label}</td></tr>
    </tbody></table>
    <table class="spec"><tbody>
      <tr><th>Shutter, ${d.area.toFixed(2)} m² × ${money(PRICING.rate)}</th><td class="num">${money(d.area * PRICING.rate)}</td></tr>
      ${d.extras.map(e => `<tr><th>${e[0]}, ${d.area.toFixed(2)} m² × ${money(e[1])}</th><td class="num">${money(d.area * e[1])}</td></tr>`).join('')}
      <tr><th>GST 15%</th><td class="num">${money(d.gst)}</td></tr>
    </tbody><tfoot><tr><th>This window</th><td class="num">${money(d.incGst)}</td></tr></tfoot></table>
    <p class="fine">${d.trueArea < PRICING.minAreaWindow ? `Each window is charged at a minimum of ${PRICING.minAreaWindow} m². ` : ''}${DELIVERY_NOTE}. Nothing is made until we have checked your measurements.</p>`;
  },
];

/* --------------------------- cart / checkout -------------------------- */
function totalsTable(t) {
  return `<table class="spec"><tbody>
    <tr><th>${t.lines.length} window${t.lines.length === 1 ? '' : 's'}, ${t.area.toFixed(2)} m²</th><td class="num">${money(t.goodsEx - t.topUp)}</td></tr>
    ${t.topUp ? `<tr><th>Minimum order of ${PRICING.minAreaOrder} m²</th><td class="num">${money(t.topUp)}</td></tr>` : ''}
    ${t.pickup ? `<tr><th>Pick up from ${esc(PICKUP.short)}</th><td class="num">Free</td></tr>`
      : `<tr><th>${t.freight !== null ? `Delivery to ${esc(customer.region)}` : customer.region && view === 'checkout' ? `Delivery to ${esc(customer.region)}` : 'Delivery in Auckland, or free pick-up'}</th><td class="num">${t.freight !== null ? money(t.freight) : customer.region && view === 'checkout' ? 'Not online yet' : `${money(AKL.perSqm)} / m², min ${money(AKL.min)}`}</td></tr>`}
    <tr><th>GST 15%</th><td class="num">${money(t.gst)}</td></tr>
  </tbody><tfoot><tr><th>Total</th><td class="num">${money(t.total)}</td></tr></tfoot></table>`;
}
const views = {
  wizard: d => head(d) + stepViews[step](d),
  cart: () => {
    if (!cart.length) return `<h1 class="h">Your cart is <em>empty.</em></h1><p class="lede">Measure and design your first window. It takes about ten minutes.</p>`;
    const t = cartTotals(cart);
    return `<p class="kicker">Your order</p><h1 class="h">${cart.length} window${cart.length === 1 ? '' : 's'} <em>in your cart.</em></h1>
      <div class="q" style="margin-top:18px">${cart.map((c, i) => { const d = t.lines[i]; return `<article class="item">
        <h3>${esc(c.name)}</h3><p class="price">${money(d.incGst)}</p>
        <p>${dims(d.finished)} · ${d.series.name} · ${esc(d.colour)} · ${d.louvre} mm · ${d.panels} panel${d.panels > 1 ? 's' : ''}${d.needsReview ? ' · we will confirm this one with you' : ''}</p><p></p>
        <div class="acts"><button type="button" class="link" data-act="edit" data-v="${i}">Edit</button><button type="button" class="link" data-act="copy" data-v="${i}">Copy for another window</button><button type="button" class="link" data-act="remove" data-v="${i}">Remove</button></div>
      </article>`; }).join('')}</div>${totalsTable(t)}`;
  },
  checkout: () => {
    const t = totalsFor(), far = !t.pickup && customer.region && !t.delivers;
    const miss = k => triedSubmit && !String(customer[k] || '').trim() && (far ? ENQUIRY_LABELS[k] : pickingUp() ? PICKUP_LABELS[k] : LABELS[k]);
    const locked = k => k === 'email' && me.email;   // signed in: the order goes to that email
    const inp = (k, label, type = 'text', cls = '', ac = '') => `<label class="${cls}">${label}<input class="field" type="${type}" data-c="${k}" autocomplete="${ac}" value="${esc(locked(k) ? me.email : customer[k])}"${locked(k) ? ' readonly title="You are signed in with this email"' : ''}${miss(k) ? ' aria-invalid="true" style="border-color:var(--bad)"' : ''} /></label>`;
    return `<p class="kicker">Checkout</p><h1 class="h">Where is it <em>going?</em></h1>
      ${notice ? `<p class="note">${esc(notice)}</p>` : ''}
      ${me.email ? '' : `<p class="fine">Have an account? <a href="login.html?next=${encodeURIComponent('/design.html?checkout=1')}">Sign in</a> to see this order in your account later. Or just carry on.</p>`}
      <p class="lede">We deliver across Auckland, or you can pick up free from our Rosedale warehouse. Delivery to the rest of New Zealand is coming soon. Fit them yourself with our <a href="install.html" target="_blank" rel="noopener">step-by-step 3D guide</a>, or book our installers.</p>
      <div class="form"><div class="full choice" role="radiogroup" aria-label="Delivery or pick-up">
          <label class="check"><input type="radio" name="method" data-c="method" value="delivery"${pickingUp() ? '' : ' checked'} /><span><b style="font-weight:500">Deliver to my address in Auckland</b><br><span class="fine">${money(AKL.perSqm)} per m², at least ${money(AKL.min)} (plus GST).</span></span></label>
          <label class="check"><input type="radio" name="method" data-c="method" value="pickup"${pickingUp() ? ' checked' : ''} /><span><b style="font-weight:500">Pick up from our warehouse: free</b><br><span class="fine">${esc(PICKUP.address)}. We email you when your order is ready.</span></span></label></div>
        ${pickingUp() ? '' : `<label class="full">Region<select class="field" data-c="region"${miss('region') ? ' style="border-color:var(--bad)"' : ''}><option value="">Choose a region</option>${REGIONS.map(([r]) => `<option value="${esc(r)}"${r === customer.region ? ' selected' : ''}>${esc(r)}${deliversTo(r) ? '' : ' (coming soon)'}</option>`).join('')}</select></label>`}
        ${far ? `<p class="note note--review full"><b>We do not deliver to ${esc(customer.region)} online yet.</b> Delivery outside Auckland is coming soon. Leave your details and a message, and we will get back to you about getting your shutters to you. Or choose free pick-up from our Rosedale warehouse above. Your cart stays saved.</p>` : ''}
        ${inp('name', 'Full name', 'text', '', 'name')}${inp('phone', 'Phone', 'tel', '', 'tel')}${inp('email', 'Email', 'email', 'full', 'email')}${far || pickingUp() ? '' : inp('address', 'Delivery address', 'text', 'full', 'street-address')}
        ${far ? `<label class="full">Message<textarea class="field" data-c="message" rows="3" placeholder="Your suburb or town, and anything we should know.">${esc(customer.message || '')}</textarea></label>` : ''}</div>
      ${!pickingUp() && customer.region === 'Auckland' ? `<label class="check"><input type="checkbox" data-c="install"${customer.install ? ' checked' : ''} /><span><b style="font-weight:500">I’d like you to install them.</b><br><span class="fine">Installation is charged separately. We will send you a quote with your order confirmation. Leave this unticked to fit them yourself with our 3D guide.</span></span></label>`
        : ''}
      ${enquirySent && far ? `<p class="note note--ok">Thanks, we have your message and will be in touch soon.</p>` : ''}
      ${triedSubmit && missing(far).length ? `<p class="note note--error">Please fill in: ${missing(far).join(', ')}.</p>` : ''}
      ${payError ? `<p class="note note--error">${esc(payError)}</p>` : ''}
      ${totalsTable(t)}
      ${far ? '' : `<p class="fine">You pay securely with Stripe. Before we make anything, we check every measurement and contact you if something needs confirming. If we cannot make your order, we refund you in full.</p>`}`;
  },
};
const LABELS = { name: 'full name', phone: 'phone', email: 'email', address: 'delivery address', region: 'region' };
const ENQUIRY_LABELS = { region: 'region', name: 'full name', email: 'email' };
const PICKUP_LABELS = { name: 'full name', phone: 'phone', email: 'email' };
const missing = (far = false) => { const l = far ? ENQUIRY_LABELS : pickingUp() ? PICKUP_LABELS : LABELS; return Object.keys(l).filter(k => !String(customer[k] || '').trim()).map(k => l[k]); };

/* Regions we do not deliver to yet: the cart and details come to us by email. */
async function sendEnquiry() {
  const res = await fetch('/api/enquiry', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: customer.name, email: customer.email, phone: customer.phone, region: customer.region, message: customer.message || '', windows: cart }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'We could not send your message. Please try again.');
}

/* The single place an order leaves the page. The server re-prices everything
   from the cart and hands back a Stripe payment page. */
async function submitOrder() {
  const res = await fetch('/api/checkout', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      windows: cart,
      customer: { name: customer.name, email: customer.email, phone: customer.phone },
      delivery: pickingUp() ? { method: 'pickup' } : { method: 'delivery', address: customer.address, region: customer.region },
      install: !pickingUp() && customer.region === 'Auckland' && customer.install,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error(data.error || 'We could not start the payment. Please try again.');
  return data.url;
}

/* -------------------------------- bar --------------------------------- */
function barHtml(d) {
  const b = (act, label, o = {}) => `<button type="button" class="btn${o.line ? ' btn--line' : ''}" data-act="${act}"${o.disabled ? ' disabled' : ''}>${label}</button>`;
  if (view === 'wizard') {
    const last = step === STEPS.length - 1;
    const price = d.measured
      ? `<b>${money(d.incGst)}</b><span>${d.area.toFixed(2)} m² · incl. GST</span>`
      : `<b>${money(PRICING.rate * (1 + PRICING.gst))}<small style="font-size:13px;font-weight:400"> / m²</small></b><span>incl. GST · price appears once measured</span>`;
    return `<div class="bar__price">${price}</div><div class="bar__nav">${step ? b('back', 'Back', { line: true }) : ''}${last
      ? b('add', editing ? 'Save changes' : 'Add to cart', { disabled: !orderable(d) })
      : b('next', 'Next', { disabled: stepBlocked(d, step) })}</div>`;
  }
  const t = view === 'checkout' ? totalsFor() : cartTotals(cart), price = `<div class="bar__price"><b>${money(t.total)}</b><span>${cart.length} window${cart.length === 1 ? '' : 's'} · incl. GST</span></div>`;
  if (view === 'cart') return `${cart.length ? price : '<div></div>'}<div class="bar__nav">${b('new', cart.length ? 'Add another window' : 'Design a window', { line: !!cart.length })}${cart.length ? b('checkout', 'Checkout') : ''}</div>`;
  if (view === 'checkout') return `${price}<div class="bar__nav">${b('cart', 'Back to cart', { line: true })}${!t.pickup && customer.region && !t.delivers
      ? b('enquire', enquiring ? 'Sending…' : enquirySent ? 'Message sent' : 'Send enquiry', { disabled: enquiring || enquirySent })
      : b('submit', paying ? 'Opening payment…' : `Pay ${money(t.total)}`, { disabled: paying })}</div>`;
  return '';
}

/* ------------------------------- render ------------------------------- */
function modelFor(d) {
  const ow = d.opening ? d.opening.w : d.preview.w, oh = d.opening ? d.opening.h : d.preview.h;
  const fin = d.finished || (d.fit === 'inside' ? { w: ow - RULES.deduction.w, h: oh - RULES.deduction.h } : { w: ow + 2 * d.overlap, h: oh + 2 * d.overlap });
  const filled = Object.keys(GUIDES).filter(k => { const [a, i] = k.split('.'); return i === undefined ? cfg[a] : cfg[a][i]; });
  return {
    ow, oh, depth: d.depth || 80, fw: fin.w, fh: fin.h, fit: d.fit, frame: d.frame,
    hinges: d.layout.hinges, foldTo: d.layout.foldTo, tAfter: d.layout.tAfter, panelBoxes: d.panelBoxes, tposts: d.tposts, midrails: d.midrails, louvre: d.louvre,
    hex: d.hex, stained: d.stained, rod: d.rod.id, hinge: d.hinge.id,
    handleMm: cfg.handle ? (d.handleMm || 40) : 0, clash: d.fit === 'inside' && !d.insideOk && !!d.handleMm,
    filled, showGuides: step === 1, showShutter: step >= 2,
  };
}
function render() {
  const d = derive(cfg);
  const a = document.activeElement, key = a?.dataset?.f || a?.dataset?.c, isC = !!a?.dataset?.c, pos = a?.selectionStart;
  app.classList.toggle('is-wide', view !== 'wizard');
  panel.innerHTML = views[view](d);
  bar.innerHTML = barHtml(d);
  $('#cartCount').textContent = cart.length;
  $('#stageHint').textContent = HINTS[step];
  $('#stageTools').hidden = step < 2;
  viewer.update(modelFor(d));
  if (key) {
    const el = panel.querySelector(isC ? `[data-c="${key}"]` : `[data-f="${key}"]`);
    if (el) { el.focus({ preventScroll: true }); if (pos != null && el.setSelectionRange && el.type !== 'range') try { el.setSelectionRange(pos, pos); } catch { /* not a text field */ } }
  }
  save('snz.cart', cart); save('snz.draft', { cfg, step, reached, editing }); save('snz.customer', customer);
}
function go(v, s = step) {
  view = v; step = s; reached = Math.max(reached, s);
  if (step < 2 && panelsOpen) togglePanels(false);
  viewer.highlight(null); if (step >= 2) viewer.lookFront();
  render(); panel.scrollTop = 0;
}
function togglePanels(on) {
  panelsOpen = on; viewer.setOpen(on ? 1 : 0);
  const b = $('#btnOpen'); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Close panels' : 'Open panels';
}

/* ------------------------------- events ------------------------------- */
const setPath = (path, val) => { const [a, i] = path.split('.'); if (i === undefined) cfg[a] = val; else { if (!Array.isArray(cfg[a])) cfg[a] = []; cfg[a][i] = val; } };
const getPath = path => { const [a, i] = path.split('.'); return i === undefined ? cfg[a] : cfg[a][i]; };

panel.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.c) { customer[t.dataset.c] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.c === 'region' || t.dataset.c === 'method' || t.type === 'checkbox') render(); return; }
  if (!t.dataset.f) return;
  const f = t.dataset.f;
  if (f === 'name') cfg.name = t.value;
  else if (f === 'midrailPos') cfg.midrailPos = +t.value;
  else { const clean = t.value.replace(/[^\d]/g, '').slice(0, 5); if (clean !== t.value) t.value = clean; setPath(f, clean); }
  render();
  if (t.dataset.g) viewer.highlight(t.dataset.g, label(t.dataset.g));
});
const label = g => { const v = getPath(g); return GUIDES[g] + (v ? `  ${v} mm` : ''); };
panel.addEventListener('focusin', e => { const g = e.target.dataset?.g; if (g) viewer.highlight(g, label(g)); });
panel.addEventListener('focusout', e => { if (e.target.dataset?.g && !panel.contains(e.relatedTarget)) viewer.highlight(null); });

document.addEventListener('click', async e => {
  const pick = e.target.closest('[data-k]');
  if (pick && !pick.disabled) {
    const k = pick.dataset.k; cfg[k] = JSON.parse(pick.dataset.v);
    if (k === 'panels') { cfg.layout = null; cfg.swing = null; }
    if (k === 'layout') cfg.swing = null;
    if (k === 'fit') cfg.frame = null;
    if (k === 'layout' && !panelsOpen) { togglePanels(true); }
    return render();
  }
  const btn = e.target.closest('[data-act]'); if (!btn || btn.disabled) return;
  const act = btn.dataset.act, v = +btn.dataset.v;
  if (act === 'next') go('wizard', step + 1);
  else if (act === 'back') go('wizard', step - 1);
  else if (act === 'goto') go('wizard', v);
  else if (act === 'add') {
    const i = cart.findIndex(c => c.id === cfg.id);
    if (i >= 0) cart[i] = cfg; else cart.push(cfg);
    cfg = blankWindow(); editing = false; reached = 0; togglePanels(false); go('cart', 0);
  }
  else if (act === 'new') { cfg = blankWindow(); editing = false; reached = 0; go('wizard', 0); }
  else if (act === 'edit') { cfg = structuredClone(cart[v]); editing = true; reached = STEPS.length - 1; go('wizard', STEPS.length - 1); }
  else if (act === 'copy') { const c = structuredClone(cart[v]); cfg = { ...c, id: blankWindow().id, name: '', widths: ['', '', ''], heights: ['', '', ''], diags: ['', ''], depth: '', posts: [] }; editing = false; reached = 0; go('wizard', 0); }
  else if (act === 'remove') { cart.splice(v, 1); render(); }
  else if (act === 'cart') go('cart', step);
  else if (act === 'checkout') { triedSubmit = false; go('checkout', step); }
  else if (act === 'enquire') {
    triedSubmit = true; payError = ''; notice = '';
    if (missing(true).length) return render();
    enquiring = true; render();
    try { await sendEnquiry(); enquirySent = true; }
    catch (err) { payError = err.message; }
    enquiring = false; render();
  }
  else if (act === 'submit') {
    triedSubmit = true; payError = ''; notice = '';
    if (missing().length) return render();
    paying = true; render();
    try { const url = await submitOrder(); location.assign(url); }
    catch (err) { paying = false; payError = err.message; render(); }
  }
});
$('#cartBtn').addEventListener('click', () => go('cart', step));
$('#btnOpen').addEventListener('click', () => togglePanels(!panelsOpen));
$('#tilt').addEventListener('input', e => viewer.setTilt(e.target.value / 100));

render();
fetch('/api/me').then(r => r.json()).then(m => {
  if (!m.email) return;
  me = m; customer.email = m.email;
  const a = $('#accountLink'); a.textContent = 'Your account'; a.href = 'account.html';
  render();
}).catch(() => {});
