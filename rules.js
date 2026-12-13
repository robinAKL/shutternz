/* =========================================================================
   Ordering rules, pricing and order mapping for the shutter store.
   Pure functions, no DOM — shared by the configurator and (later) the server.

   PROVISIONAL: the numbers in RULES marked "industry" come from public NZ
   competitor guides, not from our supplier. Replace them with the answers to
   docs/expert-questions.md before taking real orders.
   ========================================================================= */

export const PROVISIONAL = true;

export const RULES = {
  size: { minW: 300, maxW: 3600, minH: 300, maxH: 2600 },       // industry (Q1)
  // Panel width is checked as the shutter's width ÷ panels, before frame, posts or gaps (VERA, 2026-12-14).
  panel: { maxW: 900, minW: 200, max: 6 },                       // VERA: 200–900 mm, every range and louvre
  bifold: { maxW: 600, perSide: 2 },                             // VERA: under 600 mm, at most two folding together
  frameW: 38,                                                    // frame face width, mm (BL38-16)
  tpostW: 25.5,                                                  // VERA: visible face of a T-post
  gap: 2.6,                                                      // VERA: panel to frame, post or panel, for drawing
  frames: { L: 'BL38-16', Z: 'BZ20-60' },                        // VERA: inside-fit frame codes
  midrail: { requiredAbove: 1500, twoAbove: 2100, edgeMin: 300, optionalMinH: 700 }, // 1500 is the supplier's rule; rest industry (Q3)
  recessDepth: { 63: 52, 76: 58, 89: 65, 114: 77 },              // clear depth for inside fit, mm; industry (Q4)
  deduction: { w: 3, h: 3 },                                     // inside fit, made by us; industry (Q5.2)
  variance: 5,                                                   // max spread between the 3 measurements, mm (Q5.5)
  diagonal: 15,                                                  // max diagonal difference for an L frame, mm (Q5.6)
  outside: { overlap: 50, overlapMin: 20, overlapMax: 100 },     // per side, mm; industry (Q5.4)
};

/* Delivery, NZD excl. GST. For now we deliver in Auckland only:
   $10 per m² of shutters, $50 at least. Regions outside the list in
   FREIGHT cannot be ordered online yet (customers send us an enquiry). */
export const FREIGHT = { auckland: { perSqm: 10, min: 50 } };
/* Customers anywhere can collect their order for free. */
export const PICKUP = { address: '24B Parkway Drive, Rosedale, Auckland 0632', short: 'Rosedale, Auckland' };
export const REGIONS = [
  ['Auckland', 'auckland'], ['Northland', 'north'], ['Waikato', 'north'], ['Bay of Plenty', 'north'], ['Gisborne', 'north'],
  ["Hawke's Bay", 'north'], ['Taranaki', 'north'], ['Manawatū-Whanganui', 'north'], ['Wellington', 'north'],
  ['Tasman', 'south'], ['Nelson', 'south'], ['Marlborough', 'south'], ['West Coast', 'south'], ['Canterbury', 'south'],
  ['Otago', 'south'], ['Southland', 'south'],
];
const zoneOf = region => REGIONS.find(x => x[0] === region)?.[1];
export const deliversTo = region => !!FREIGHT[zoneOf(region)];
/* Delivery for an order of `area` m² (as charged), or null where we do not deliver yet. */
export const freightFor = (region, area = 0) => {
  const f = FREIGHT[zoneOf(region)];
  return f ? ceil2(Math.max(f.min, f.perSqm * area)) : null;
};

export const PRICING = {
  rate: 370,                 // NZD per m², excl. GST — all ranges
  gst: 0.15,
  minAreaWindow: 0.5,        // m² charged per window (supplier rule)
  minAreaOrder: 1,           // m² charged per order (supplier rule)
  // per m², excl. GST. Provisional: passed through at supplier cost.
  addons: { stained: 20, stainlessHinges: 10, hiddenHinges: 40, hiddenTiltRod: 40 },
};

const PAINT = [
  ['White 01', '#f4f3ee'], ['Dusk 02', '#e8e1d3'], ['Soft Glow 03', '#efe6d2'], ['Old Moon 04', '#e4ded0'],
  ['Oyster 05', '#d9d1c2'], ['Sea Pearl 06', '#e7e6df'], ['Picaso 07', '#eee8da'], ['Chalk 08', '#f1efe8'],
];
const STAIN = [
  ['Golden Oak 61', '#c08a48'], ['Fruitwood 62', '#a3683f'], ['Old Mahogany 63', '#6e3324'], ['Coffee Bean 64', '#4a3326'],
  ['BlackWalnut 65', '#3a2a20'], ['Light Ash 66', '#dcc7a2'], ['Limed 67', '#e3dccd'], ['Natural 68', '#d6b388'],
  ['Rustic Gray 69', '#9a948a'], ['Provence Blue 70', '#7d93a6'],
];
export const COLOURS = Object.fromEntries([...PAINT, ...STAIN]);
const STAINED = new Set(STAIN.map(s => s[0]));
const names = list => list.map(c => c[0]);

export const SERIES = [
  { id: 'eco', supplierCode: 'Shutters_PVC_Eco', name: 'Eco', material: 'PVC', wetOk: true, warranty: 5,
    blurb: 'Moisture-proof PVC. Made for kitchens and bathrooms.', colours: ['White 01'] },
  { id: 'classic', supplierCode: 'Shutters_PVC', name: 'Classic', material: 'Premium PVC', wetOk: true, warranty: 20,
    blurb: 'Premium PVC. Moisture-proof and built to last.', colours: names(PAINT) },
  { id: 'natural', supplierCode: 'Shutters_Pinewood', name: 'Natural', material: 'Pinewood', wetOk: false, warranty: 5,
    blurb: 'Light, natural pine with a painted finish.', colours: names(PAINT) },
  { id: 'prime', supplierCode: 'Shutters_Basswood', name: 'Prime', material: 'Basswood', wetOk: false, warranty: 10,
    blurb: 'Fine-grained basswood. Painted or stained.', colours: names([...PAINT, ...STAIN]) },
];

export const LOUVRES = [63, 76, 89, 114];

/* Louvre spacing, from the factory's panel drawings (SS109). `pitch` is
   centre to centre; `clear` is from a rail's edge to the nearest louvre's
   centre, so a closed louvre laps onto the rail and no light gets through.
   Rails take up whatever the louvres leave: they are never under `min`
   (the factory gives no warranty below it); a mid rail is a fixed 72.6. */
export const LOUVRE_SPEC = {
  63: { pitch: 51.5, clear: 14.5 }, 76: { pitch: 64.5, clear: 21 },
  89: { pitch: 77.1, clear: 27.5 }, 114: { pitch: 102.85, clear: 43.9 },
};
export const RAILS = { min: 76, mid: 72.6, stile: 50.8 };
/* Louvres in one section of a panel, `len` mm between fixed edges (the
   panel's edge or a mid rail's). Rails at the start and/or end grow to
   take up the rest, shared equally. Returns centres measured from the
   section's start. */
export function louvreSection(len, louvre, { railStart = false, railEnd = false, minRail = RAILS.min } = {}) {
  const { pitch, clear } = LOUVRE_SPEC[louvre] || LOUVRE_SPEC[89];
  const rails = +railStart + +railEnd, free = len - rails * minRail - 2 * clear;
  const count = free < 0 ? 0 : Math.floor(free / pitch) + 1;
  if (!count) return { count, pitch, rail: rails ? len / rails : 0, centres: [] };
  const rest = len - (count - 1) * pitch - 2 * clear;
  const rail = rails ? rest / rails : 0, first = (railStart ? rail : rails ? 0 : rest / 2) + clear;
  return { count, pitch, rail, centres: Array.from({ length: count }, (_, i) => first + i * pitch) };
}
export const RODS = [
  { id: 'Front Centre', label: 'Centre rod', note: 'The classic look. A slim rod down the middle of each panel.' },
  { id: 'Front Side', label: 'Side rod', note: 'The rod sits to one side for a clearer view.' },
  { id: 'Back Hidden', label: 'Hidden at the back', note: 'A flat strip behind the louvres. Nothing on the front.' },
  { id: 'Internal Concealed', label: 'Fully concealed', note: 'The mechanism is inside the panel frame.', addon: 'hiddenTiltRod' },
];
export const HINGES = [
  { id: 'standard', label: 'Standard', note: 'Colour-matched hinges.' },
  { id: 'stainless', label: 'Stainless steel', note: 'Best for bathrooms and coastal homes.', addon: 'stainlessHinges' },
  { id: 'hidden', label: 'Hidden', note: 'Hinges are tucked out of sight.', addon: 'hiddenHinges' },
];

export const STEPS = ['Window', 'Measure', 'Fit', 'Style', 'Layout', 'Details', 'Review'];

export const blankWindow = () => ({
  id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  name: '', wet: false, handle: false, handleMm: '',
  widths: ['', '', ''], heights: ['', '', ''], diags: ['', ''], depth: '',
  fit: null, overlap: RULES.outside.overlap,
  series: 'classic', louvre: 89, colour: 'White 01',
  panels: null, layout: null, swing: null, posts: [], midrailOpt: false, midrailPos: null, frame: null,
  rod: 'Front Centre', hinge: 'standard',
});

const num = v => { const x = parseFloat(v); return Number.isFinite(x) && x > 0 ? Math.round(x) : null; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ceil2 = v => Math.ceil(v * 100 - 1e-9) / 100;
const gstOn = v => Math.round(v * PRICING.gst * 100 + 1e-6) / 100;

/* A layout from its groups, left to right, with a T-post between groups:
     'L' / 'R'   one panel hinged on that side
     'LR'        a pair opening from the centre (factory code L-DR)
     'LL' / 'RR' two panels folding together to that side (bi-fold)
     'LLRR'      bi-folds on both sides, opening from the centre
   `foldTo[i]` is the panel that panel i hangs from in a bi-fold (null when
   it hangs from the frame or a post). Singles, pairs and posts use the
   factory's codes; bi-fold codes here only describe the layout and the
   factory's own code is confirmed on the drawing. */
const GROUP = {
  L: { n: 1, code: 'L', label: 'one hinged left', hinges: ['L'], fold: [null] },
  R: { n: 1, code: 'R', label: 'one hinged right', hinges: ['R'], fold: [null] },
  LR: { n: 2, code: 'L-DR', label: 'pair opening from the centre', hinges: ['L', 'R'], fold: [null, null] },
  LL: { n: 2, code: 'LL', label: 'two folding to the left', hinges: ['L', 'L'], fold: [null, -1], bifold: true },
  RR: { n: 2, code: 'RR', label: 'two folding to the right', hinges: ['R', 'R'], fold: [1, null], bifold: true },
  LLRR: { n: 4, code: 'LL-RR', label: 'four folding from the centre', hinges: ['L', 'L', 'R', 'R'], fold: [null, -1, 1, null], bifold: true },
};
const TURNS = ['L', 'R', 'LL', 'RR'];                 // groups the customer can turn the other way
export function layoutFromGroups(groups) {
  const hinges = [], foldTo = [], tAfter = [];
  groups.forEach((g, k) => {
    const G = GROUP[g], start = hinges.length;
    G.hinges.forEach((h, j) => { hinges.push(h); foldTo.push(G.fold[j] === null ? null : start + j + G.fold[j]); });
    if (k < groups.length - 1) tAfter.push(hinges.length - 1);
  });
  return {
    code: groups.map(g => GROUP[g].code).join('T'),
    groups, hinges, foldTo, tAfter, bifold: groups.some(g => GROUP[g].bifold),
    label: groups.map(g => GROUP[g].label).join(' + '),
  };
}
/* The same layout turned the way the customer chose: `swing` has one 'L' or
   'R' per single panel or side bi-fold, left to right. */
export function withSwing(layout, swing) {
  const turns = layout.groups.filter(g => TURNS.includes(g)).length;
  if (typeof swing !== 'string' || swing.length !== turns || !/^[LR]*$/.test(swing)) return layout;
  let k = 0;
  return layoutFromGroups(layout.groups.map(g => TURNS.includes(g) ? swing[k++].repeat(g.length) : g));
}

/* Every layout for n panels, each panel `panelW` mm wide (the shutter's width
   ÷ n, as the factory checks it). Bi-folds only when panels are under 600 mm. Singles and side bi-folds
   start out opening outwards (left half to the left); see withSwing. */
export function layoutsFor(n, panelW = 0) {
  const fold = panelW < RULES.bifold.maxW, comps = [];
  (function rec(left, g) {
    if (!left) return comps.push(g);
    rec(left - 1, [...g, 'single']);
    if (left >= 2) rec(left - 2, [...g, 'pair']);
    if (fold && left >= 2) rec(left - 2, [...g, 'fold']);
    if (fold && left >= 4) rec(left - 4, [...g, 'LLRR']);
  })(n, []);
  const side = (i, len) => (i < len / 2 || (len === 1)) ? 'L' : 'R';
  const seen = new Set(), out = [];
  for (const c of comps) {
    const groups = c.map((k, i) => k === 'pair' ? 'LR' : k === 'LLRR' ? 'LLRR'
      : k === 'fold' ? side(i, c.length).repeat(2) : n === 1 ? 'L' : i === c.length - 1 ? 'R' : 'L');
    const l = layoutFromGroups(groups);
    if (!seen.has(l.code)) { seen.add(l.code); out.push(l); }
  }
  if (n === 1) out.push(layoutFromGroups(['R']));
  const folds = l => l.groups.filter(g => GROUP[g].bifold).length;
  // Simplest first: fewest posts and bi-folds together, then fewest bi-folds.
  return out.sort((a, b) => a.tAfter.length + folds(a) - b.tAfter.length - folds(b) || folds(a) - folds(b));
}

/* Turn what the customer entered into a buildable shutter, plus a list of
   issues: todo (not filled in yet), error (cannot be ordered),
   review (can be ordered; our team confirms it with the customer). */
export function derive(c) {
  const issues = [];
  const add = (step, level, msg) => issues.push({ step, level, msg });
  const R = RULES;
  // Widths at the top and bottom, heights at the left and right (a middle one from older carts
  // still counts); diagonals are no
  // longer asked for, but older carts that have them still get the square check.
  const W = c.widths.map(num).filter((v, i) => i !== 1 || v), H = c.heights.map(num).filter((v, i) => i !== 1 || v), D = c.diags.map(num), depth = num(c.depth);
  const series = SERIES.find(s => s.id === c.series) || SERIES[1];
  const colour = series.colours.includes(c.colour) ? c.colour : series.colours[0];
  const stained = STAINED.has(colour);
  const louvre = LOUVRES.includes(+c.louvre) ? +c.louvre : 89;

  if (!c.name.trim()) add(0, 'todo', 'Give this window a name so we can label it.');
  // Recess depth and handles are no longer asked for (the customer picks inside or outside fit and
  // we check the recess before making); older carts that have them still get the depth check.
  const handleMm = c.handle ? num(c.handleMm) : 0;

  const measured = W.every(Boolean) && H.every(Boolean);
  if (!W.every(Boolean)) add(1, 'todo', 'Enter the width at the top and at the bottom.');
  if (!H.every(Boolean)) add(1, 'todo', 'Enter the height on the left and on the right.');

  const spread = a => a.every(Boolean) ? Math.max(...a) - Math.min(...a) : null;
  const varW = spread(W), varH = spread(H), diagDiff = spread(D);
  if (varW > R.variance) add(1, 'review', `Your widths differ by ${varW} mm. Please measure again. If they are right, we will confirm this window with you before making it.`);
  if (varH > R.variance) add(1, 'review', `Your heights differ by ${varH} mm. Please measure again. If they are right, we will confirm this window with you before making it.`);
  if (diagDiff > R.diagonal) add(1, 'review', `The diagonals differ by ${diagDiff} mm, so the opening is out of square. A Z frame hides the gap, and we will confirm this window with you.`);
  if (D.every(Boolean) && measured) {
    const expect = Math.hypot(Math.min(...W), Math.min(...H));
    if (Math.abs((D[0] + D[1]) / 2 - expect) > 60) add(1, 'review', 'The diagonals do not match the width and height you entered. Please check for a typing slip.');
  }

  const need = R.recessDepth[louvre];
  const clearDepth = depth ? depth - (handleMm || 0) : null;
  const insideOk = clearDepth === null || clearDepth >= need;
  const recFit = insideOk ? 'inside' : 'outside';
  const fit = c.fit || recFit;
  const fitsInside = LOUVRES.filter(l => clearDepth === null || clearDepth >= R.recessDepth[l]);
  if (fit === 'inside' && !insideOk) {
    const alt = fitsInside.length ? ` Choose outside fit, or a ${Math.max(...fitsInside)} mm louvre.` : ' Choose outside fit.';
    add(2, 'error', `${louvre} mm louvres need ${need} mm of clear depth to turn. You have ${clearDepth} mm.${alt}`);
  }
  const overlap = clamp(num(c.overlap) || R.outside.overlap, R.outside.overlapMin, R.outside.overlapMax);

  let opening = null, finished = null;
  if (measured) {
    opening = fit === 'inside' ? { w: Math.min(...W), h: Math.min(...H) } : { w: Math.max(...W), h: Math.max(...H) };
    finished = fit === 'inside'
      ? { w: opening.w - R.deduction.w, h: opening.h - R.deduction.h }
      : { w: opening.w + 2 * overlap, h: opening.h + 2 * overlap };
    const s = R.size;
    if (finished.w < s.minW || finished.w > s.maxW) add(1, 'error', `We make shutters from ${s.minW} to ${s.maxW} mm wide. Yours would be ${finished.w} mm. Contact us for a custom quote.`);
    if (finished.h < s.minH || finished.h > s.maxH) add(1, 'error', `We make shutters from ${s.minH} to ${s.maxH} mm high. Yours would be ${finished.h} mm. Contact us for a custom quote.`);
  }

  if (c.wet && !series.wetOk) add(3, 'error', `${series.material} is not suitable for wet rooms. Choose a PVC range.`);

  const recFrame = fit === 'inside' && diagDiff > R.diagonal ? 'Z' : 'L';
  const frame = fit === 'outside' ? 'L' : (c.frame || recFrame);

  // Preview size keeps the 3D model alive before all measurements are in.
  const fw = finished ? finished.w : (W.find(Boolean) || 1200);
  const fh = finished ? finished.h : (H.find(Boolean) || 1400);

  // Panel count: the shutter's width ÷ panels must be 200–900 mm (VERA).
  const inner = fw - 2 * R.frameW;
  const minPanels = Math.max(1, Math.ceil(fw / R.panel.maxW));
  const maxPanels = Math.max(minPanels, Math.min(R.panel.max, Math.floor(fw / R.panel.minW)));
  if (minPanels > R.panel.max) add(4, 'error', `This opening needs more than ${R.panel.max} panels. Contact us for a custom quote.`);
  const panels = clamp(c.panels || minPanels, minPanels, maxPanels);
  const checkW = fw / panels;              // the factory's check: before frame, posts and gaps
  const layouts = layoutsFor(panels, checkW);
  const layoutBase = layouts.find(l => l.code === c.layout) || layouts[0];
  const layout = withSwing(layoutBase, c.swing);
  // T-posts go where the window needs them (usually in line with its mullions), so the customer
  // marks each one: mm from the opening's left edge to the post's centre. Until then we preview
  // them evenly spaced. Each section between posts is checked on its own (VERA): its width ÷ its
  // panels must be 200–900 mm, and under 600 mm for a bi-fold.
  const nPosts = layout.tAfter.length;
  const toShutter = fit === 'outside' ? overlap : -R.deduction.w / 2;   // opening's left edge → shutter's
  const marked = Array.from({ length: nPosts }, (_, k) => num((c.posts || [])[k]));
  const postsMarked = marked.every(v => v > 0);
  const groupN = layout.groups.map(g => g === 'LLRR' ? 4 : g.length);
  let cum = 0;
  const evenly = groupN.slice(0, -1).map(n => (cum += n, Math.round(fw * cum / panels * 10) / 10));
  const tposts = postsMarked ? marked.map(v => v + toShutter) : evenly;   // centres, mm from the shutter's left edge
  if (nPosts && !postsMarked) add(4, 'todo', nPosts === 1 ? 'Mark where the T-post goes.' : 'Mark where each T-post goes.');
  const bounds = [0, ...tposts, fw], sections = [];
  layout.groups.forEach((g, k) => {
    const n = groupN[k], width = bounds[k + 1] - bounds[k], check = width / n;
    sections.push({ group: g, panels: n, width: Math.round(width * 10) / 10, check: Math.round(check) });
    if (!postsMarked) return;
    const where = nPosts ? `Section ${k + 1} (${Math.round(width)} mm, ${n} panel${n > 1 ? 's' : ''})` : '';
    if (width <= 0) add(4, 'error', 'The T-posts must go from left to right, inside the window.');
    else if (check < R.panel.minW || check > R.panel.maxW)
      add(4, 'error', `${where} gives panels ${Math.round(check)} mm wide. Panels must be ${R.panel.minW}–${R.panel.maxW} mm: move the post or change the panels.`);
    else if (/LL|RR/.test(g) && check >= R.bifold.maxW)
      add(4, 'error', `${where} gives folding panels ${Math.round(check)} mm wide. Folding panels must be under ${R.bifold.maxW} mm: move the post or choose another layout.`);
  });
  // Each panel as built: inside the frame or post, less a 2.6 mm gap beside every panel edge.
  const panelBoxes = [];
  layout.groups.forEach((g, k) => {
    const left = k === 0 ? R.frameW : bounds[k] + R.tpostW / 2, right = k === nPosts ? fw - R.frameW : bounds[k + 1] - R.tpostW / 2;
    const n = groupN[k], w = (right - left - (n + 1) * R.gap) / n;
    for (let j = 0; j < n; j++) panelBoxes.push({ x: Math.round((left + R.gap + j * (w + R.gap)) * 10) / 10, w: Math.round(w * 10) / 10 });
  });
  const panelW = Math.floor(Math.min(...panelBoxes.map(b => b.w)));

  const M = R.midrail;
  const midrailRequired = fh > M.twoAbove ? 2 : fh > M.requiredAbove ? 1 : 0;
  const midrailAllowed = fh >= M.optionalMinH;
  const midrailCount = midrailRequired || (c.midrailOpt && midrailAllowed ? 1 : 0);
  const midRange = [M.edgeMin, Math.max(M.edgeMin, fh - M.edgeMin)];
  const midrails = midrailCount === 2 ? [Math.round(fh / 3), Math.round(fh * 2 / 3)]
    : midrailCount === 1 ? [clamp(num(c.midrailPos) || Math.round(fh / 2), ...midRange)] : [];

  const rod = RODS.find(r => r.id === c.rod) || RODS[0];
  const hinge = HINGES.find(h => h.id === c.hinge) || HINGES[0];
  const extras = [];
  if (stained) extras.push(['Stained finish', PRICING.addons.stained]);
  if (rod.addon) extras.push([rod.label + ' tilt rod', PRICING.addons[rod.addon]]);
  if (hinge.addon) extras.push([hinge.label + ' hinges', PRICING.addons[hinge.addon]]);
  const perSqm = PRICING.rate + extras.reduce((s, e) => s + e[1], 0);
  const trueArea = ceil2(fw * fh / 1e6);
  const area = Math.max(PRICING.minAreaWindow, trueArea);
  const exGst = ceil2(area * perSqm);

  return {
    issues, measured, W, H, D, depth, varW, varH, diagDiff, handleMm: handleMm || 0, clearDepth, need,
    fit, recFit, insideOk, fitsInside, overlap, opening, finished, preview: { w: fw, h: fh },
    series, colour, hex: COLOURS[colour], stained, louvre,
    frame, recFrame, minPanels, maxPanels, panels, checkW, layouts, layoutBase, layout, panelW, panelBoxes, tposts, postsMarked, sections, toShutter,
    midrailRequired, midrailAllowed, midrailCount, midrails, midRange,
    rod, hinge, extras, perSqm, trueArea, area, exGst, gst: gstOn(exGst), incGst: exGst + gstOn(exGst),
    needsReview: issues.some(i => i.level === 'review'),
  };
}

export const stepIssues = (d, step) => d.issues.filter(i => i.step === step);
export const stepBlocked = (d, step) => d.issues.some(i => i.step === step && i.level !== 'review');
export const orderable = d => !d.issues.some(i => i.level !== 'review');

/* Order totals. The supplier charges at least 1 m² per order. Delivery is
   added once a region is known (freight is null until then).
   goodsIncGst is the shutters' share of the total, freightIncGst the rest:
   the two always add up to total, to the cent. */
export function cartTotals(list, region = '', method = 'delivery') {
  const lines = list.map(derive);
  const area = lines.reduce((s, d) => s + d.area, 0);
  let goodsEx = lines.reduce((s, d) => s + d.exGst, 0);
  const topUp = lines.length && area < PRICING.minAreaOrder ? ceil2(goodsEx * (PRICING.minAreaOrder / area - 1)) : 0;
  goodsEx = ceil2(goodsEx + topUp);
  const pickup = method === 'pickup';
  const freight = !lines.length || pickup ? 0 : freightFor(region, Math.max(area, PRICING.minAreaOrder));
  const exGst = ceil2(goodsEx + (freight || 0));
  const gst = gstOn(exGst);
  const total = Math.round((exGst + gst) * 100) / 100;
  const freightIncGst = freight ? Math.round((freight + gstOn(freight)) * 100) / 100 : 0;
  return { lines, area: ceil2(area), topUp, goodsEx, freight, delivers: !lines.length || pickup || deliversTo(region), pickup, exGst, gst, total,
    freightIncGst, goodsIncGst: Math.round((total - freightIncGst) * 100) / 100 };
}

/* Rebuild a window from untrusted input (the browser's cart): known fields
   only, with their expected types. Prices are always recomputed from this. */
export function cleanWindow(raw) {
  const b = blankWindow(), r = raw && typeof raw === 'object' ? raw : {};
  const str = (v, n) => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : '';
  const list = (v, n) => Array.from({ length: n }, (_, i) => str(Array.isArray(v) ? v[i] : '', 6));
  return {
    ...b,
    id: str(r.id, 40) || b.id, name: str(r.name, 40), wet: r.wet === true, handle: r.handle === true, handleMm: str(r.handleMm, 6),
    widths: list(r.widths, 3), heights: list(r.heights, 3), diags: list(r.diags, 2), depth: str(r.depth, 6),
    fit: r.fit === 'inside' || r.fit === 'outside' ? r.fit : null, overlap: str(r.overlap, 6) || b.overlap,
    series: str(r.series, 20) || b.series, louvre: +r.louvre || b.louvre, colour: str(r.colour, 40) || b.colour,
    panels: Number.isInteger(r.panels) ? r.panels : null, layout: r.layout ? str(r.layout, 40) : null,
    swing: typeof r.swing === 'string' && /^[LR]{1,6}$/.test(r.swing) ? r.swing : null,
    posts: Array.isArray(r.posts) ? r.posts.slice(0, 5).map(v => str(v, 6).replace(/[^\d]/g, '')) : [],
    midrailOpt: r.midrailOpt === true, midrailPos: Number.isFinite(+r.midrailPos) && r.midrailPos !== null ? +r.midrailPos : null,
    frame: r.frame === 'L' || r.frame === 'Z' ? r.frame : null, rod: str(r.rod, 40) || b.rod, hinge: str(r.hinge, 20) || b.hinge,
  };
}

/* One window in the shape the supplier's order form expects. */
export function toOrderLine(c) {
  const d = derive(c);
  return {
    window_name: c.name.trim(),
    product: d.series.supplierCode,
    width_mm: d.finished.w,
    height_mm: d.finished.h,
    quantity: 1,
    panel_count: d.panels,
    options: {
      opening_style: 'Hinged',
      fitting: d.fit === 'inside' ? 'In Fit' : 'Out Fit',
      layout_code: d.layout.code,
      layout: d.layout.label,
      bifold: d.layout.bifold ? 'yes' : 'no',
      vt_post: d.tposts.length ? d.tposts.map(x => `${Math.round(x * 10) / 10} mm from left to centre`).join('; ') : '',
      midrail: d.midrails.length ? d.midrails.map(y => `${y} mm from bottom to centre`).join('; ') : '',
      frame: d.fit === 'inside' ? `${RULES.frames[d.frame]} (${d.frame} frame)` : 'L frame, outside fit',
      louver_size: d.louvre + 'mm',
      colour: d.colour,
      control_rod: d.rod.id,
      stained_colour: d.stained ? 'yes' : 'no',
      stainless_hinges: d.hinge.id === 'stainless' ? 'yes' : 'no',
      hidden_hinges: d.hinge.id === 'hidden' ? 'yes' : 'no',
      hidden_tilt_rod: d.rod.addon ? 'yes' : 'no',
    },
    // width_mm / height_mm are the finished size: our deduction is already applied.
    // Only width and height make the order. Diagonals, recess depth and handles are checks on the
    // window (square? room for the louvres?) done on the site, so they stay out of the order.
    measured: {
      widths_mm: d.W, heights_mm: d.H, wet_room: c.wet,
      opening_mm: d.opening, deduction_mm: d.fit === 'inside' ? RULES.deduction : null,
      overlap_per_side_mm: d.fit === 'outside' ? d.overlap : null,
    },
    needs_review: d.issues.filter(i => i.level === 'review').map(i => i.msg),
    price: { area_sqm: d.area, per_sqm_ex_gst: d.perSqm, ex_gst: d.exGst },
  };
}
