import assert from 'node:assert/strict';
import { derive, blankWindow, layoutsFor, cartTotals, toOrderLine, orderable, cleanWindow, freightFor } from '../rules.js';

const win = o => ({ ...blankWindow(), name: 'Lounge', widths: [1620, 1622, 1621], heights: [1800, 1801, 1800], diags: [2421, 2423], depth: 70, ...o });

// inside fit: smallest measurement minus 3 mm
let d = derive(win());
assert.deepEqual(d.finished, { w: 1617, h: 1797 });
assert.equal(d.fit, 'inside');
assert.equal(d.panels, 2);                 // (1617-76)/800 -> 2
assert.equal(d.layout.code, 'L-DR');
assert.equal(d.midrailCount, 1);           // > 1500
assert.ok(orderable(d));
assert.equal(d.area, 2.91);                // 1.617*1.797 = 2.9057 -> 2.91
assert.equal(d.exGst, 1076.7);

// shallow recess -> outside recommended, largest + overlap
d = derive(win({ depth: 40 }));
assert.equal(d.recFit, 'outside');
assert.deepEqual(d.finished, { w: 1722, h: 1901 });
assert.equal(d.frame, 'L');

// forcing inside with too little depth is an error
d = derive(win({ depth: 60, fit: 'inside' }));
assert.ok(!orderable(d));
assert.match(d.issues.find(i => i.level === 'error').msg, /76 mm louvre/);

// handle eats into the depth
d = derive(win({ depth: 80, handle: true, handleMm: 30 }));
assert.equal(d.clearDepth, 50); assert.equal(d.recFit, 'outside');

// out of square -> Z frame + review, still orderable
d = derive(win({ diags: [2410, 2432] }));
assert.equal(d.frame, 'Z'); assert.ok(d.needsReview); assert.ok(orderable(d));

// height tiers
assert.equal(derive(win({ heights: [1400, 1400, 1400], diags: [2141, 2141] })).midrailCount, 0);
assert.equal(derive(win({ heights: [2300, 2300, 2300], diags: [2813, 2813] })).midrailCount, 2);

// too wide
d = derive(win({ widths: [4000, 4000, 4000], diags: [4386, 4386] }));
assert.ok(!orderable(d));

// wet room blocks timber
assert.ok(!orderable(derive(win({ wet: true, series: 'prime' }))));
assert.ok(orderable(derive(win({ wet: true, series: 'eco' }))));

// colour falls back when the range does not offer it
assert.equal(derive(win({ series: 'eco', colour: 'Dusk 02' })).colour, 'White 01');

// layouts
assert.deepEqual(layoutsFor(1).map(l => l.code), ['L', 'R']);
assert.deepEqual(layoutsFor(3).map(l => l.code).slice(0, 2).sort(), ['L-DRTR', 'LTL-DR']);
assert.equal(layoutsFor(4)[0].code, 'L-DRTL-DR');
d = derive(win({ widths: [2400, 2400, 2400], diags: [3000, 3000], panels: 4 }));
assert.equal(d.tposts.length, 1);
assert.ok(Math.abs(d.tposts[0] - 2397 / 2) <= 2);      // centre post

// add-ons and minimums
d = derive(win({ series: 'prime', colour: 'Golden Oak 61', hinge: 'hidden', rod: 'Internal Concealed' }));
assert.equal(d.perSqm, 470);
const small = win({ widths: [500, 500, 500], heights: [600, 600, 600], diags: [781, 781] });
assert.equal(derive(small).area, 0.5);
const t = cartTotals([small]);
assert.equal(t.exGst, 370); assert.equal(t.total, 425.5);

const line = toOrderLine(win());
assert.equal(line.options.fitting, 'In Fit'); assert.equal(line.width_mm, 1617);
console.log('rules: all checks passed');
{ const w = win(); const one = derive(w), t2 = cartTotals([w]);
  assert.equal(one.gst, 161.51); assert.equal(one.incGst, t2.total); }
console.log('gst: consistent');

// delivery: Auckland only, $10 per m² with a $50 minimum
{ const w = win(); const t = cartTotals([w], 'Auckland');               // 2.91 m² -> $50 minimum
  assert.equal(t.freight, 50); assert.equal(t.freightIncGst, 57.5); assert.equal(t.delivers, true);
  assert.equal(Math.round((t.goodsIncGst + t.freightIncGst) * 100), Math.round(t.total * 100));
  const big = cartTotals([w, win({ name: 'B' }), win({ name: 'C' })], 'Auckland');   // 8.73 m² -> $87.30
  assert.equal(big.freight, 87.3);
  const tiny = cartTotals([win({ widths: ['400', '400', '400'], heights: ['500', '500', '500'], diags: ['640', '640'] })], 'Auckland');
  assert.equal(tiny.freight, 50);                                       // small orders still pay the minimum
  const far = cartTotals([w], 'Canterbury'); assert.equal(far.freight, null); assert.equal(far.delivers, false);
  assert.equal(cartTotals([w]).freight, null); assert.equal(freightFor('Mars'), null); assert.equal(freightFor('Auckland', 12.34), 123.4);
  for (const x of [big, cartTotals([w, win({ series: 'prime', colour: 'Golden Oak 61' })], 'Auckland')])
    assert.equal(Math.round((x.goodsIncGst + x.freightIncGst) * 100), Math.round(x.total * 100)); }
// untrusted input is cleaned, and prices come only from the rules
{ const evil = { ...win(), exGst: 1, price: 0, name: 'x'.repeat(500), widths: ['1620', 'abc', 1621, 99], extra: 'drop me', panels: 2 };
  const c = cleanWindow(evil); assert.equal(c.name.length, 40); assert.equal(c.extra, undefined); assert.equal(c.widths.length, 3);
  assert.equal(c.price, undefined); assert.equal(c.exGst, undefined);
  assert.deepEqual(derive(cleanWindow(win())).finished, derive(win()).finished);
  assert.equal(derive(cleanWindow(win())).exGst, derive(win()).exGst); }
// pick-up is free, from anywhere
{ const w = win(); const pu = cartTotals([w], '', 'pickup'); assert.equal(pu.freight, 0); assert.equal(pu.pickup, true); assert.equal(pu.delivers, true);
  assert.equal(pu.freightIncGst, 0); assert.equal(pu.goodsIncGst, pu.total);
  assert.equal(cartTotals([w], 'Otago', 'pickup').freight, 0); }
// louvre layout matches the factory drawings (SS109)
{ const { louvreSection, LOUVRE_SPEC } = await import('../rules.js');
  const p1 = louvreSection(1111, 89, { railStart: true, railEnd: true });
  assert.equal(p1.count, 12); assert.ok(Math.abs(p1.rail - 103.91) < 0.2); assert.ok(Math.abs(p1.centres.at(-1) - p1.centres[0] - 848.2) < 0.5);
  const p2 = louvreSection((2210 - 72.6) / 2, 114, { railStart: true });
  assert.equal(p2.count, 9); assert.ok(Math.abs(p2.rail - 158.16) < 0.2);
  // closed louvres overlap each other and lap onto the rails: no light gap
  for (const [mm, { pitch, clear }] of Object.entries(LOUVRE_SPEC)) { const half = mm / 2 * Math.sin(1.36); assert.ok(2 * half > pitch && half > clear, mm); }
  for (const mm of [63, 76, 89, 114]) for (let len = 300; len < 2400; len += 37) { const r = louvreSection(len, mm, { railStart: true, railEnd: true }); if (r.count) assert.ok(r.rail >= 76 - 1e-9, `${mm} ${len}`); } }
// single panels can hinge on either side (factory drawings show L T L T L and L T R T R)
{ const { derive, withSwing, layoutsFor } = await import('../rules.js');
  const base = { ...win(), panels: 3, layout: 'LTLTR' };
  assert.equal(derive(base).layout.code, 'LTLTR');
  assert.equal(derive({ ...base, swing: 'LLL' }).layout.code, 'LTLTL');
  assert.equal(derive({ ...base, swing: 'LRR' }).layout.code, 'LTRTR');
  assert.deepEqual(derive({ ...base, swing: 'LRR' }).layout.hinges, ['L', 'R', 'R']);
  assert.equal(derive({ ...base, swing: 'LR' }).layout.code, 'LTLTR');            // wrong length: ignored
  assert.equal(withSwing(layoutsFor(2)[0], 'L').code, 'L-DR');                     // a pair has no single to flip
  assert.equal(cleanWindow({ swing: 'LRX' }).swing, null); assert.equal(cleanWindow({ swing: 'RL' }).swing, 'RL');
  assert.equal(toOrderLine({ ...base, swing: 'LLL' }).options.layout_code, 'LTLTL'); }
// VERA's panel rules (2026-12-14)
{ const { derive, layoutsFor, withSwing, RULES } = await import('../rules.js');
  const w = (W, o = {}) => win({ widths: [W, W, W], diags: [], fit: 'outside', ...o });
  // width ÷ panels must be 200–900, before frame, posts or gaps
  assert.equal(derive(w(1700)).finished.w, 1800); assert.equal(derive(w(1700)).minPanels, 2); assert.equal(derive(w(1701)).minPanels, 3);
  // bi-folds only under 600 mm a panel: 2400 / 4 = 600 has none, 2000 / 4 does
  assert.ok(!layoutsFor(4, 600).some(l => l.bifold)); assert.ok(layoutsFor(4, 500).some(l => l.code === 'LL-RR'));
  assert.ok(!derive(w(2400 + 2 * 50, { panels: 4 })).layouts.some(l => l.bifold));
  // never more than two folding together on one side
  for (const n of [2, 3, 4, 5, 6]) for (const l of layoutsFor(n, 300)) assert.ok(!/LLL|RRR/.test(l.groups.join('|').replace(/LLRR/g, 'LR')), l.code);
  // the drawings' layouts are on offer, and a side bi-fold can turn
  assert.ok(layoutsFor(6, 500).some(l => l.code === 'LTLL-RRTR'));
  const lltr = layoutsFor(3, 500).find(l => l.code === 'LLTR');
  assert.deepEqual(lltr.foldTo, [null, 0, null]); assert.equal(withSwing(lltr, 'RL').code, 'RRTL');
  assert.deepEqual(withSwing(lltr, 'RL').foldTo, [1, null, null]);
  // posts 25.5 mm, 2.6 mm gaps, frame codes on the order
  const d = derive(w(1600, { panels: 3, layout: 'LTLTR' }));
  { const sum = d.panelBoxes.reduce((t, b) => t + b.w, 0); assert.ok(Math.abs(sum - (d.finished.w - 76 - 2 * 25.5 - 6 * 2.6)) < 0.5); }
  assert.equal(RULES.tpostW, 25.5);
  assert.equal(toOrderLine(win({ fit: 'inside', frame: 'Z' })).options.frame, 'BZ20-60 (Z frame)');
  assert.equal(toOrderLine(win({ fit: 'inside', frame: 'L' })).options.frame, 'BL38-16 (L frame)');
  assert.equal(toOrderLine(w(2000, { panels: 4, layout: 'LL-RR' })).options.bifold, 'yes'); }
// T-posts go where the customer marks them; each section is checked on its own
{ const { derive } = await import('../rules.js');
  const w = o => win({ widths: [2400, 2400, 2400], diags: [], fit: 'inside', panels: 4, layout: 'L-DRTL-DR', ...o });
  const msgs = d => d.issues.filter(i => i.step === 4).map(i => i.level + ' ' + i.msg).join(' | ');
  assert.match(msgs(derive(w())), /todo Mark where the T-post goes/);
  const ok = derive(w({ posts: ['1150'] }));                       // VERA's example: 1150 / 1250, two panels each
  assert.equal(msgs(ok), ''); assert.equal(ok.tposts[0], 1148.5); assert.deepEqual(ok.sections.map(s => s.check), [574, 624]);
  assert.match(toOrderLine(w({ posts: ['1150'] })).options.vt_post, /^1148.5 mm from left to centre$/);
  // as a bi-fold the 1250 side (625 a panel) is too wide, the 1150 side (575) is fine
  assert.match(msgs(derive(w({ posts: ['1150'], layout: 'LLTRR' }))), /Section 2 \(1249 mm, 2 panels\) gives folding panels 624 mm/);
  assert.match(msgs(derive(w({ posts: ['300'] }))), /Section 1 .* 149 mm wide/);
  // panels are as wide as their own section allows
  const b = ok.panelBoxes; assert.ok(b[2].w > b[0].w); assert.equal(b.length, 4);
  assert.deepEqual(cleanWindow({ posts: ['12a3', 5] }).posts, ['123', '5']); }
// the order carries width and height only: diagonals, depth and handles are checks on the site
{ const m = toOrderLine(win()).measured; assert.deepEqual(Object.keys(m).filter(k => /diag|depth|handle/.test(k)), []);
  assert.ok(m.widths_mm && m.heights_mm); }
// no middle width and no diagonals needed any more
{ const d = derive(win({ widths: [1620, '', 1621], heights: [1800, '', 1801], diags: ['', ''] }));
  assert.equal(d.measured, true); assert.ok(!d.issues.some(i => /diagonal|three widths/i.test(i.msg)), JSON.stringify(d.issues));
  assert.equal(derive(win({ heights: ['', '', 1800] })).measured, true); }
// recess depth and handle depth are no longer asked for
{ const d = derive(win({ depth: '', handle: true, handleMm: '' }));
  assert.ok(!d.issues.some(i => i.level === 'todo' && /depth|handle/i.test(i.msg)), JSON.stringify(d.issues)); }
// one width and one height are enough
{ const d = derive(win({ widths: ['1200', '', ''], heights: ['1400', '', ''], diags: ['', ''], fit: 'inside' }));
  assert.equal(d.measured, true); assert.deepEqual(d.opening, { w: 1200, h: 1400 });
  assert.match(derive(win({ widths: ['', '', ''] })).issues.map(i => i.msg).join(' '), /Enter the width\./); }
console.log('freight + clean: ok');
