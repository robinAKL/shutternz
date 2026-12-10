import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* =========================================================================
   Installation guide: six steps, one continuous 3D animation.
   The whole scene is a function of g, 0..6 — step i plays over g = i..i+1 —
   so any step can be replayed or jumped to without tracking state.
   Four variants: inside, Z frame, outside and with a fixed post. General
   method for a hinged shutter; supplier-specific
   hardware is still to be confirmed (docs/install-video-script.md §7).
   ========================================================================= */

const VARIANTS = [
  { id: 'inside', label: 'Inside the recess', ow: 1.2, fit: 'inside', z: false, hinges: ['L', 'R'], tAfter: [] },
  { id: 'z', label: 'Inside, Z frame', ow: 1.2, fit: 'inside', z: true, hinges: ['L', 'R'], tAfter: [] },
  { id: 'outside', label: 'Outside, on the wall', ow: 1.2, fit: 'outside', z: false, hinges: ['L', 'R'], tAfter: [] },
  { id: 'post', label: 'With a fixed post', ow: 1.8, fit: 'inside', z: false, hinges: ['L', 'L', 'R'], tAfter: [0] },
];

/* Step copy and label anchors for one variant. G is the built geometry. */
function stepsFor(v, G) {
  const out = v.fit === 'outside', k = Math.max(1, v.ow / 1.2), cam = (p, t) => [p.map((x, i) => t[i] + (x - t[i]) * k), t];
  const zf = G.z0 + 0.06;
  return [
    { title: 'Assemble the frame', time: '10 min',
      body: 'Lay the four frame pieces face down on the cardboard from the box. Each one is labelled left, right, top or bottom. Push the corners together and tap the corner keys in until they sit flush.'
        + (v.tAfter.length ? ' Then stand the fixed post in its marked position and screw it to the frame, top and bottom.' : ''),
      tip: v.tAfter.length ? 'Posts are numbered from the left, and each has a top and a bottom.' : 'If your shutter has a fixed post, screw it into the frame now, top and bottom.',
      cam: cam([1.1, 0.5, 3.5], [0, -1.45, 1.0]),
      labels: [['Corner key', [G.fw / 2 - 0.02, FLOOR + 0.06, 1.0 + G.fh / 2 - 0.02]], ['Face down', [G.postX === null ? 0 : G.fw / 4, FLOOR + 0.06, 1.0]],
        ...(G.postX === null ? [] : [['Fixed post', [G.postX, FLOOR + 0.06, 1.0]]])] },
    out ? { title: 'Hold it on the wall and level it', time: '10 min',
      body: 'Lift the frame against the wall, centred over the opening so it overlaps evenly all the way round. Put a level on the bottom piece and adjust until the bubble is centred. Then pencil round the frame so you can find the spot again.',
      tip: 'A helper to hold the frame makes this step much easier.', warn: 'Large frames are a two-person lift.',
      cam: cam([0.9, -0.1, 3.5], [0, -0.15, 0]),
      labels: [['Level the bottom first', [0, -G.fh / 2 + 0.14, zf]], ['Even overlap all round', [G.fw / 2, G.fh / 2 - 0.12, zf]]] }
    : { title: 'Sit it in the opening and level the bottom', time: '10 min',
      body: 'Lift the frame into the recess.' + (v.z ? ' The lip of the Z frame sits flat against the wall.' : '') + ' Put a level on the bottom piece first. If one side is low, slide packers under it until the bubble is centred. Then check both sides are upright.',
      tip: 'The panels are rigid. Any twist has to come out of the frame now, not later.', warn: 'Large frames are a two-person lift.',
      cam: cam([0.9, -0.1, 3.5], [0, -0.15, 0]),
      labels: [['Level the bottom first', [0, -G.fh / 2 + 0.14, zf]], ['Packers', [v.ow / 2 - 0.1, -OH / 2 - 0.03, 0.05]]] },
    { title: 'Fix it, but not tight', time: '5 min',
      body: out
        ? 'Screw through the face of the frame into the wall: one near each hinge position on both sides, then top and bottom. Fix into studs or solid timber wherever you can. Stop half a turn short, because you will want to nudge the frame once the panels are on.'
        : 'Put one screw near each hinge position on both sides, then one at the top and one at the bottom. Stop half a turn short. You will want to nudge the frame once the panels are on.',
      tip: v.z ? 'Pack behind the frame at each screw so tightening does not pull it out of shape.' : '',
      warn: 'Before you drill, check for cables and pipes in the wall.',
      cam: cam([-1.3, 0.1, 2.7], [0, 0, 0]),
      labels: [['Leave half a turn', [G.fw / 2 - 0.08, 0.42, zf]]] },
    { title: 'Hang the panels in number order', time: `${5 * v.hinges.length} min`,
      body: 'Panels are numbered from the left. Hold panel 1 open against its hinges, line the knuckles up and drop the pins in from the top. Then do the same with the next one.',
      tip: 'Louvres close upwards. If a panel looks upside down, it is.',
      cam: cam([1.3, 0.2, 3.5], [0, 0, 0.2]),
      labels: [...G.panels.map((p, i) => [String(i + 1), [p.hx + p.dir * 0.07, 0.25, G.z0 + 0.36]]), ['Drop the pin in', [G.panels[0].hx, G.ih / 2 + 0.04, G.z0 + 0.1]]] },
    { title: 'Close them and read the gaps', time: '10 min',
      body: 'Shut the panels and look along the top and down each line where two panels meet. The gaps should be even from end to end. If they taper, loosen the frame screws and ' + (out ? 'nudge the frame' : 'adjust the packers') + ' until they are parallel.',
      tip: 'For a small height difference, use the slotted hole in the hinge, then lock it with the second screw.',
      cam: cam([0.25, 0.1, 3.4], [0, 0, 0]),
      labels: [['Even gap', [-G.iw / 4, G.ih / 2, zf]], ['Even gap', [G.meets[0], -0.25, zf]]] },
    { title: 'Tighten up and finish', time: '5 min',
      body: 'Open the panels, drive every screw home and press the cover caps on. '
        + (v.z ? 'A Z frame needs no sealant, because the lip covers the gap. ' : out ? '' : 'Run a neat bead of sealant around the outside edge of the frame. ')
        + 'Close up, tilt the louvres and you are done.',
      cam: cam([1.0, 0.1, 3.5], [0, 0, 0]), labels: [] },
  ];
}
const EXTRA = [
  ['What you need', 'A drill with a cross-head bit, a spirit level, a tape, a pencil, a rubber mallet, a knife and a step ladder. Brick or concrete walls also need wall plugs. Allow about an hour a window.'],
  ['If something is not right', 'A pin that will not drop: loosen the hinge, lay a cloth over the pin and tap it gently. Panels that catch: the frame has moved, so re-level it. Louvres that droop: give the tension screw in the edge of the panel a quarter turn.'],
  ['Staying safe', 'Check for cables and pipes before drilling. Lift large frames with two people. Stand on a ladder, not on furniture. In older homes, paint may contain lead and some wall linings contain asbestos; if you are unsure, get them checked first.'],
];

/* ------------------------------- scene -------------------------------- */
const canvas = document.getElementById('view'), labelsEl = document.getElementById('labels');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9e4dc);
{ const p = new THREE.PMREMGenerator(renderer), r = new RoomEnvironment(); scene.environment = p.fromScene(r, 0.04).texture; r.dispose(); p.dispose(); }
scene.environmentIntensity = 0.55;
const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 60);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false; controls.enableDamping = true; controls.rotateSpeed = 0.5;
controls.minDistance = 1.6; controls.maxDistance = 6; controls.maxPolarAngle = 1.75;
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfc2, 0.9));
const sun = new THREE.DirectionalLight(0xfff3df, 2.4); sun.position.set(2.2, 3, 4.5); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01;
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 14 }); scene.add(sun);

const OH = 1.4, DEP = 0.09, FW = 0.038, FD = 0.045, SD = 0.03, TP = 0.026, FLOOR = -OH / 2 - 0.85, ACCENT = 0xc8571f;
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
const M = {
  wall: mat(0xe6dfd3, { roughness: 0.95 }), floor: mat(0xc9b393, { roughness: 0.7 }), card: mat(0xb89a72, { roughness: 0.9 }),
  joinery: mat(0x74797c, { roughness: 0.45, metalness: 0.5 }), white: mat(0xf4f3ee), metal: mat(0xb9bcc0, { roughness: 0.35, metalness: 0.8 }),
  accent: mat(ACCENT, { roughness: 0.5 }), level: mat(0xe2b93b, { roughness: 0.4 }), bubble: mat(0x9be37a, { roughness: 0.2 }),
  gap: new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, depthTest: false }),
};
const unit = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 18);
const louvreGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateZ(Math.PI / 2);
const SHARED = new Set([unit, cyl, louvreGeo]);
const box = (parent, m, w, h, d, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(unit, m); o.scale.set(w, h, d); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
const skyTex = (() => { const c = document.createElement('canvas'); c.width = 8; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#bcd6ea'); gr.addColorStop(0.55, '#e4eef2'); gr.addColorStop(0.56, '#b9c7a6'); gr.addColorStop(1, '#8fa57c'); g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const glassMat = new THREE.MeshBasicMaterial({ map: skyTex });
const dummy = new THREE.Object3D();

/* Build the room, frame, tools, screws and panels for one variant. */
let root = null, G = null;
function build(v) {
  if (root) { scene.remove(root); root.traverse(o => { if (o.geometry && !SHARED.has(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); }); }
  root = new THREE.Group(); scene.add(root);
  const OW = v.ow, out = v.fit === 'outside';
  const fw = out ? OW + 0.1 : OW - 0.003, fh = out ? OH + 0.1 : OH - 0.003;
  const z0 = out ? FD / 2 : -FD / 2 - 0.001;        // where the frame ends up
  const iw = fw - 2 * FW, ih = fh - 2 * FW;

  // room
  const ww = OW + 7, top = OH / 2 + 0.55;
  const s = new THREE.Shape(); s.moveTo(-ww / 2, FLOOR); s.lineTo(ww / 2, FLOOR); s.lineTo(ww / 2, top); s.lineTo(-ww / 2, top); s.closePath();
  const h = new THREE.Path(); h.moveTo(-OW / 2, -OH / 2); h.lineTo(-OW / 2, OH / 2); h.lineTo(OW / 2, OH / 2); h.lineTo(OW / 2, -OH / 2); h.closePath(); s.holes.push(h);
  const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: DEP, bevelEnabled: false }), M.wall); wall.position.z = -DEP; wall.receiveShadow = wall.castShadow = true; root.add(wall);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ww, 6), M.floor); floor.rotation.x = -Math.PI / 2; floor.position.set(0, FLOOR, 3); floor.receiveShadow = true; root.add(floor);
  box(root, M.wall, ww, 0.1, 0.014, 0, FLOOR + 0.05, 0.007);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(OW + 0.1, OH + 0.1), glassMat); glass.position.z = -DEP - 0.04; root.add(glass);
  for (const sx of [-1, 1]) box(root, M.joinery, 0.045, OH, 0.04, sx * (OW / 2 - 0.0225), 0, -DEP - 0.02);
  for (const sy of [-1, 1]) box(root, M.joinery, OW, 0.045, 0.04, 0, sy * (OH / 2 - 0.0225), -DEP - 0.02);
  for (let i = 1; i < Math.round(OW / 0.6); i++) box(root, M.joinery, 0.045, OH, 0.04, -OW / 2 + i * OW / Math.round(OW / 0.6), 0, -DEP - 0.02);
  const cardboard = box(root, M.card, fw + 0.5, 0.006, fh + 0.4, 0, FLOOR + 0.003, 1.0); cardboard.castShadow = false;

  // frame: four pieces that start apart, corner keys on the back face, optional Z lip and fixed posts
  const frame = new THREE.Group(); root.add(frame);
  const piece = (w, hh, x, y, dir) => {
    const g = new THREE.Group(); frame.add(g); box(g, M.white, w, hh, FD);
    if (v.z) box(g, M.white, dir[0] ? 0.042 : w + 0.11, dir[0] ? hh + 0.03 : 0.042, 0.007, dir[0] * (FW / 2 + 0.011), dir[1] * (FW / 2 + 0.011), FD / 2 + 0.0045);
    return { m: g, home: [x, y], dir };
  };
  const pieces = [
    piece(FW, fh, -(fw / 2 - FW / 2), 0, [-1, 0]), piece(FW, fh, fw / 2 - FW / 2, 0, [1, 0]),
    piece(fw - 2 * FW, FW, 0, fh / 2 - FW / 2, [0, 1]), piece(fw - 2 * FW, FW, 0, -(fh / 2 - FW / 2), [0, -1]),
  ];
  const keys = [-1, 1].flatMap(sx => [-1, 1].map(sy => ({ m: box(frame, M.accent, 0.05, 0.05, 0.008), x: sx * (fw / 2 - FW / 2), y: sy * (fh / 2 - FW / 2) })));

  // tools
  const level = new THREE.Group(); root.add(level);
  box(level, M.level, 0.55, 0.05, 0.022); const bubble = box(level, M.bubble, 0.05, 0.022, 0.024);
  const packers = out ? [] : [0, 1].map(() => box(root, M.accent, 0.07, 0.004, 0.04));

  // everything fitted after the frame is in place lives at the frame's final position
  const fitted = new THREE.Group(); fitted.position.z = z0; root.add(fitted);
  const screws = [[-1, 0, 0.42], [-1, 0, -0.42], [1, 0, 0.42], [1, 0, -0.42], [0, 1, 0], [0, -1, 0]].map(([sx, sy, at]) => {
    const g = new THREE.Group(); fitted.add(g);
    const shank = new THREE.Mesh(cyl, M.metal); shank.scale.set(0.012, 0.06, 0.012); shank.position.y = 0.03; g.add(shank);
    const head = new THREE.Mesh(cyl, M.accent); head.scale.set(0.032, 0.006, 0.032); g.add(head);
    if (out) g.rotation.x = -Math.PI / 2;                              // through the face, into the wall
    else g.rotation.z = sx ? -sx * Math.PI / 2 : sy > 0 ? 0 : Math.PI;   // through the side, into the reveal
    return { g, sx, sy, at };
  });

  const n = v.hinges.length, pw = (iw - v.tAfter.length * TP) / n, pv = pw - 0.004, SW = 0.05, RH = 0.1;
  const panels = [], posts = [], meets = []; let x = -iw / 2, postX = null;
  v.hinges.forEach((hinge, k) => {
    const dir = hinge === 'L' ? 1 : -1, hx = hinge === 'L' ? x : x + pw, cx = dir * pw / 2;
    const pivot = new THREE.Group(); fitted.add(pivot);
    for (const q of [-1, 1]) { box(pivot, M.white, SW, ih - 0.004, SD, cx + q * (pv / 2 - SW / 2)); box(pivot, M.white, pv - 2 * SW, RH, SD * 0.94, cx, q * (ih / 2 - RH / 2 - 0.002)); }
    const a = -ih / 2 + RH, b = ih / 2 - RH, pitch = 0.089 - 0.012, cnt = Math.floor((b - a - 0.004) / pitch);
    const inst = new THREE.InstancedMesh(louvreGeo, M.white, cnt); inst.castShadow = inst.receiveShadow = true; inst.frustumCulled = false; pivot.add(inst);
    const ys = [...Array(cnt)].map((_, q) => (q - (cnt - 1) / 2) * pitch);
    box(pivot, M.white, 0.012, b - a - 0.03, 0.008, cx, 0, SD / 2 + 0.014);
    const pins = [-1, 0, 1].map(q => { const kn = new THREE.Mesh(cyl, M.metal); kn.scale.set(0.016, 0.07, 0.016); kn.position.set(0, q * (ih / 2 - 0.16), SD / 2 + 0.003); pivot.add(kn);
      const pin = new THREE.Mesh(cyl, M.accent); pin.scale.set(0.007, 0.085, 0.007); pivot.add(pin); return { pin, y: kn.position.y }; });
    panels.push({ pivot, dir, hx, k, inst, ys, cx, len: pv - 2 * SW - 0.002, pins });
    x += pw;
    if (v.tAfter.includes(k)) { postX = x + TP / 2; posts.push({ m: box(frame, M.white, TP, ih, SD), x: postX }); x += TP; }
    else if (k < n - 1 && hinge === 'L' && v.hinges[k + 1] === 'R') meets.push(x);
  });
  if (!meets.length) meets.push(postX ?? 0);
  const gaps = [box(fitted, M.gap, iw, 0.006, 0.002, 0, ih / 2, SD / 2 + 0.02), ...meets.map(mx => box(fitted, M.gap, 0.006, ih, 0.002, mx, 0, SD / 2 + 0.02))];
  gaps.forEach(g => { g.castShadow = g.receiveShadow = false; g.renderOrder = 10; });

  G = { v, out, OW, fw, fh, iw, ih, z0, frame, pieces, keys, posts, postX, cardboard, level, bubble, packers, screws, panels, gaps, meets, tilt: -1 };
}

/* ----------------------------- the timeline --------------------------- */
const clamp01 = v => Math.min(1, Math.max(0, v));
const S = (g, a, b) => { const t = clamp01((g - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function apply(g) {
  const { fw, fh, iw, ih, z0, out, OW } = G;
  // 1 — assemble on the floor
  const explode = 1 - S(g, 0.1, 0.5), keyIn = S(g, 0.55, 0.9), postIn = S(g, 0.62, 0.97);
  for (const p of G.pieces) p.m.position.set(p.home[0] + p.dir[0] * explode * 0.16, p.home[1] + p.dir[1] * explode * 0.16, 0);
  for (const k of G.keys) { k.m.position.set(k.x, k.y, -FD / 2 - 0.004 - (1 - keyIn) * 0.14); k.m.visible = g > 0.5; }
  for (const p of G.posts) { p.m.position.set(p.x, 0, -(1 - postIn) * 0.3); p.m.visible = g > 0.6; }
  // 2 — lift into place, then level
  const place = S(g, 1.05, 1.5), settle = S(g, 1.62, 1.95);
  G.frame.position.set(0, lerp(FLOOR + 0.03, 0, place) + Math.sin(place * Math.PI) * 0.25, lerp(1.0, z0, place));
  G.frame.rotation.x = lerp(Math.PI / 2, 0, place);
  G.frame.rotation.z = -0.016 * place * (1 - settle);
  G.cardboard.visible = g < 2;
  G.level.visible = g >= 1.5 && g < 2.02;
  G.level.position.set(0, -fh / 2 + FW + 0.027, z0 + 0.03); G.level.rotation.z = G.frame.rotation.z;
  G.bubble.position.x = 0.11 * (1 - settle);
  G.packers.forEach((p, i) => { p.visible = g >= 1.6; p.position.set(lerp(OW / 2 + 0.25, OW / 2 - 0.12 - i * 0.02, S(g, 1.62, 1.92)), -OH / 2 + 0.002 + i * 0.004, lerp(0.03, -0.024, S(g, 1.62, 1.92))); });
  // 3 — part-fix; 6 — drive home
  const home = S(g, 5.25, 5.6);
  G.screws.forEach((s, i) => {
    const inn = S(g, 2.1 + i * 0.11, 2.38 + i * 0.11), off = lerp(lerp(0.11, 0.018, inn), 0, home);
    s.g.visible = g > 2.05;
    if (out) s.g.position.set(s.sx ? s.sx * (fw / 2 - FW / 2) : s.at, s.sx ? s.at : s.sy * (fh / 2 - FW / 2), FD / 2 + off);
    else { const edge = s.sx ? iw / 2 - off : ih / 2 - off; s.g.position.set(s.sx ? s.sx * edge : s.at, s.sx ? s.at : s.sy * edge, 0); }
  });
  // 4 — hang; 5 — close; 6 — open, tighten, close
  const angle = 1.25 * (1 - S(g, 4.05, 4.5) + S(g, 5.0, 5.2) - S(g, 5.62, 5.85)), gap = 0.94 / G.panels.length;
  for (const p of G.panels) {
    const t0 = 3.05 + p.k * gap, arrive = S(g, t0, t0 + gap * 0.62), drop = S(g, t0 + gap * 0.62, t0 + gap * 0.9);
    p.pivot.visible = g >= t0;
    p.pivot.position.set(p.hx - p.dir * (1 - arrive) * 0.35, (1 - arrive) * 0.06, (1 - arrive) * 0.75);
    p.pivot.rotation.y = -p.dir * angle;
    for (const q of p.pins) q.pin.position.set(0, q.y + (1 - drop) * 0.11, SD / 2 + 0.003);
  }
  const pulse = g >= 4.5 && g < 5.02 ? 0.55 + 0.45 * Math.sin(performance.now() / 180) : 0;
  M.gap.opacity = pulse; G.gaps.forEach(x => { x.visible = pulse > 0; });
  const tilt = 0.12 + 0.85 * S(g, 5.82, 6);
  if (tilt !== G.tilt) {
    G.tilt = tilt;
    for (const p of G.panels) { p.ys.forEach((y, i) => { dummy.position.set(p.cx, y, 0); dummy.rotation.set(tilt * 1.4, 0, 0); dummy.scale.set(p.len, 0.089, 0.011); dummy.updateMatrix(); p.inst.setMatrixAt(i, dummy.matrix); }); p.inst.instanceMatrix.needsUpdate = true; }
  }
}

/* -------------------------------- UI ---------------------------------- */
const panelEl = document.getElementById('panel'), bar = document.getElementById('bar');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let variant = VARIANTS.find(x => x.id === new URLSearchParams(location.search).get('fit')) || VARIANTS[0];
let STEPS = [], step = 0, g = 0, playing = true, camT = 0;
const camFrom = { p: new THREE.Vector3(), t: new THREE.Vector3() };
const DUR = 5.5; // seconds per step

function render() {
  const s = STEPS[step];
  panelEl.innerHTML = `
    <div class="q"><p class="q__t">How are yours fitted?</p>
      <div class="seg">${VARIANTS.map(x => `<button type="button" class="opt${x === variant ? ' is-on' : ''}" data-fit="${x.id}" aria-pressed="${x === variant}">${x.label}</button>`).join('')}</div></div>
    <ol class="steps">${STEPS.map((x, i) => `<li class="${i === step ? 'is-on' : i < step ? 'is-done' : ''}"><button type="button" data-go="${i}"${i === step ? ' aria-current="step"' : ''}>${i + 1}</button></li>`).join('')}</ol>
    <p class="kicker">Step ${step + 1} of ${STEPS.length} · about ${s.time}</p>
    <h1 class="h">${s.title}</h1>
    <p class="lede">${s.body}</p>
    ${s.tip ? `<p class="note note--ok">${s.tip}</p>` : ''}
    ${s.warn ? `<p class="note note--review">${s.warn}</p>` : ''}
    <div class="more">${EXTRA.map(([t, b]) => `<details><summary>${t}</summary><p>${b}</p></details>`).join('')}</div>
    <p class="fine">This is a general guide for hinged shutters. Small details can differ between ranges.</p>`;
  bar.innerHTML = `<div class="bar__nav"><button type="button" class="btn btn--line" data-act="replay">Replay</button></div>
    <div class="bar__nav">${step ? '<button type="button" class="btn btn--line" data-act="back">Back</button>' : ''}${step < STEPS.length - 1
      ? '<button type="button" class="btn" data-act="next">Next step</button>' : '<a class="btn" href="design.html" style="text-decoration:none">Design your shutters</a>'}</div>`;
  labelsEl.innerHTML = s.labels.map(([t]) => `<div class="tag${/^\d$/.test(t) ? ' tag--num' : ''}">${t}</div>`).join('');
  panelEl.scrollTop = 0;
}
function go(i) {
  step = Math.min(STEPS.length - 1, Math.max(0, i));
  g = reduce ? step + 1 : step; playing = !reduce;
  camFrom.p.copy(camera.position); camFrom.t.copy(controls.target); camT = reduce ? 1 : 0;
  render();
}
function setVariant(v, at = 0) {
  variant = v; build(v); STEPS = stepsFor(v, G);
  controls.maxDistance = 6 * Math.max(1, v.ow / 1.2);
  { const q = new URLSearchParams(location.search); if (v === VARIANTS[0]) q.delete('fit'); else q.set('fit', v.id); history.replaceState(null, '', q.toString() ? `?${q}` : location.pathname); }
  go(at);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-act],[data-fit]'); if (!b) return;
  if (b.dataset.fit) setVariant(VARIANTS.find(x => x.id === b.dataset.fit), step);
  else if (b.dataset.go !== undefined) go(+b.dataset.go);
  else if (b.dataset.act === 'next') go(step + 1);
  else if (b.dataset.act === 'back') go(step - 1);
  else go(step);
});
controls.addEventListener('start', () => { camT = 1; });

function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 0.9 ? 46 : 34; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(canvas);

const clock = new THREE.Clock(), v3 = new THREE.Vector3(), cp = new THREE.Vector3(), ct = new THREE.Vector3();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta());
  if (playing) { g = Math.min(step + 1, g + dt / DUR); if (g >= step + 1) playing = false; }
  apply(g);
  if (camT < 1) {
    camT = Math.min(1, camT + dt / 1.1); const e = camT * camT * (3 - 2 * camT), [p, t] = STEPS[step].cam;
    camera.position.lerpVectors(camFrom.p, cp.set(...p), e); controls.target.lerpVectors(camFrom.t, ct.set(...t), e);
  }
  controls.update(); renderer.render(scene, camera);
  const tags = labelsEl.children, w = canvas.clientWidth, h = canvas.clientHeight, show = g - step > 0.45;
  STEPS[step].labels.forEach(([, pos], i) => {
    if (!tags[i]) return;
    v3.set(...pos).project(camera);
    tags[i].style.transform = `translate(-50%,-50%) translate(${(v3.x + 1) / 2 * w}px, ${(1 - v3.y) / 2 * h}px)`;
    tags[i].style.opacity = show && v3.z < 1 ? 1 : 0;
  });
}
resize(); setVariant(variant);
// ?capture: lets a recorder or a test place the animation at an exact point (g = 0..6)
if (/[?&]capture\b/.test(location.search)) window.__guide = {
  seek(at) { step = Math.min(STEPS.length - 1, Math.floor(at)); render(); g = at; playing = false; camT = 1;
    const [p, t] = STEPS[step].cam; camera.position.set(...p); controls.target.set(...t); },
  variant(id) { setVariant(VARIANTS.find(x => x.id === id)); },
};
camera.position.set(...STEPS[0].cam[0]); controls.target.set(...STEPS[0].cam[1]); camT = 1;
loop();
