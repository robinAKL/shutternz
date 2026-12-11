import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { louvreSection } from './rules.js';

/* =========================================================================
   Shutter NZ — light, architectural 3D site.
   Two sets on one stage: a sunlit room with a floor-to-ceiling 4-panel
   shutter, and a white photo studio for the product. The camera swaps
   sets only while a solid section covers the screen.
   ========================================================================= */

const T0 = performance.now();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => innerWidth < 1080;
const lowPower = innerWidth < 640 || (navigator.hardwareConcurrency || 8) <= 4;
const loadBar = document.getElementById('loadBar');
const setLoad = p => { if (loadBar) loadBar.style.transform = `scaleX(${p})`; };

/* ------------------------------ Data ---------------------------------- */
const PAINT = [
  ['White 01', '#f4f3ee'], ['Dusk 02', '#e8e1d3'], ['Soft Glow 03', '#efe6d2'], ['Old Moon 04', '#e4ded0'],
  ['Oyster 05', '#d9d1c2'], ['Sea Pearl 06', '#e7e6df'], ['Picaso 07', '#eee8da'], ['Chalk 08', '#f1efe8'],
];
const STAIN = [
  ['Golden Oak 61', '#c08a48'], ['Fruitwood 62', '#a3683f'], ['Old Mahogany 63', '#6e3324'], ['Coffee Bean 64', '#4a3326'],
  ['BlackWalnut 65', '#3a2a20'], ['Light Ash 66', '#dcc7a2'], ['Limed 67', '#e3dccd'], ['Natural 68', '#d6b388'],
  ['Rustic Gray 69', '#9a948a'], ['Provence Blue 70', '#7d93a6'],
];
const RANGES = [
  { id: 'eco', name: 'Eco', kicker: 'Range 01 / PVC', mat: 'PVC', kind: 'pvc', war: 5,
    care: 'Moisture-proof. Kitchens and bathrooms.', finishes: [PAINT[0]] },
  { id: 'classic', name: 'Classic', kicker: 'Range 02 / Premium PVC', mat: 'Premium PVC', kind: 'pvc+', war: 20,
    care: 'Premium PVC. Built to last.', finishes: PAINT },
  { id: 'natural', name: 'Natural', kicker: 'Range 03 / Pinewood', mat: 'Pinewood', kind: 'pine', war: 5,
    care: 'Light, natural pine.', finishes: PAINT },
  { id: 'prime', name: 'Prime', kicker: 'Range 04 / Basswood', mat: 'Basswood', kind: 'bass', war: 10,
    care: 'Smooth, fine-grained basswood. Painted or stained.', finishes: [...PAINT, ...STAIN] },
];

/* ---------------------------- Renderer -------------------------------- */
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio, lowPower ? 1.5 : 1.75);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
RectAreaLightUniformsLib.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9e4dc);
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose(); pmrem.dispose();
}
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 80);

/* ------------------------------ Noise --------------------------------- */
const perm = new Uint8Array(512);
{ const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const hash = (x, y) => perm[(perm[x & 255] + (y & 255)) & 511] / 255;
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2; a *= 0.5; } return s; }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ----------------------------- Textures ------------------------------- */
function canvasTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
// greyscale grain; lines run along the texture's X (= along the timber)
function grainCanvas(kind) {
  const W = 768, H = 192, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data;
  const cfg = { pine: { rings: 4.5, warp: 1.8, line: 0.42, pore: 0.05, tone: 0.14 },
                bass: { rings: 9, warp: 0.7, line: 0.07, pore: 0.04, tone: 0.06 },
                ash: { rings: 7, warp: 1.1, line: 0.28, pore: 0.16, tone: 0.1 } }[kind];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x / W) * 4, ny = y / H;
    const w = fbm(nx * 0.6, ny * 2.2) * cfg.warp;
    const r = ny * cfg.rings + w, s = r - Math.floor(r);
    const band = Math.exp(-Math.pow((s - 0.55) / 0.1, 2)) * 0.7 + smooth(0.15, 0.55, s) * (1 - smooth(0.55, 0.75, s)) * 0.3;
    const pore = vnoise(nx * 7, ny * 260);
    const tone = fbm(nx * 0.4 + 3, ny * 1.4);
    const v = 1 - cfg.line * band - cfg.pore * pore - cfg.tone * tone;
    const i = (y * W + x) * 4, k = Math.max(0, Math.min(255, v * 255));
    d[i] = k; d[i + 1] = k * 0.975; d[i + 2] = k * 0.94; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
function oakFloorCanvas() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  const PW = S / 7, PL = S * 0.8;
  const base = [0.66, 0.5, 0.35]; // mid-tone oak: a warm anchor under the white shutters
  for (let x = 0; x < S; x++) {
    const pi = Math.floor(x / PW), lx = x - pi * PW, off = hash(pi, 7) * PL;
    for (let y = 0; y < S; y++) {
      const seg = Math.floor((y + off) / PL), ly = (y + off) - seg * PL;
      const tone = 0.86 + hash(pi * 13 + seg, 3) * 0.22;
      const r = (lx / PW) * 5 + fbm(lx * 0.01 + pi, y * 0.0022 + seg, 3) * 2.2;
      const s = r - Math.floor(r);
      const band = Math.exp(-Math.pow((s - 0.5) / 0.12, 2));
      const pore = vnoise(lx * 0.35 + pi * 50, y * 0.012);
      let v = tone * (1 - 0.16 * band - 0.07 * pore);
      if (lx < 1.6 || lx > PW - 1.2) v *= 0.62;
      if (ly < 1.6) v *= 0.68;
      const i = (y * S + x) * 4;
      d[i] = Math.min(255, base[0] * v * 255); d[i + 1] = Math.min(255, base[1] * v * 255); d[i + 2] = Math.min(255, base[2] * v * 255); d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
function plasterCanvas() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = 0.5 + 0.5 * (fbm(x * 0.05, y * 0.05) - 0.47) * 1.6, i = (y * S + x) * 4, k = v * 255;
    d[i] = d[i + 1] = d[i + 2] = k; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
function skyCanvas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#bcd5ea'); grd.addColorStop(0.5, '#eef2f2'); grd.addColorStop(1, '#f7f1e6');
  g.fillStyle = grd; g.fillRect(0, 0, 1024, 512);
  g.filter = 'blur(18px)';
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 1024, y = 440 + Math.random() * 90, r = 40 + Math.random() * 80;
    g.fillStyle = `rgba(${165 + Math.random() * 30},${180 + Math.random() * 20},${150 + Math.random() * 20},${0.35 + Math.random() * 0.3})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.filter = 'blur(40px)';
  const sun = g.createRadialGradient(260, 120, 0, 260, 120, 260);
  sun.addColorStop(0, 'rgba(255,248,230,.95)'); sun.addColorStop(1, 'rgba(255,248,230,0)');
  g.fillStyle = sun; g.fillRect(0, 0, 1024, 512);
  return c;
}
setLoad(0.15);
const GRAIN = {};
for (const k of ['pine', 'bass', 'ash']) {
  const cv = grainCanvas(k);
  const h = canvasTex(cv); h.repeat.set(1, 1);
  const v = canvasTex(cv); v.center.set(0.5, 0.5); v.rotation = Math.PI / 2;
  GRAIN[k] = { h, v };
}
setLoad(0.45);

/* ----------------------------- Materials ------------------------------ */
const mk = () => new THREE.MeshPhysicalMaterial({ color: 0xf4f3ee, roughness: 0.5, clearcoatRoughness: 0.4 });
const MATS = { frameV: mk(), frameH: mk(), stile: mk(), rail: mk(), louvre: mk() };
const VERTICAL = new Set(['frameV', 'stile']);
const hingeMat = new THREE.MeshStandardMaterial({ color: 0xd5d2cc, metalness: 0.7, roughness: 0.38 });
const PART_MATS = { frame: [MATS.frameV, MATS.frameH], stile: [MATS.stile], rail: [MATS.rail], louvre: [MATS.louvre], hinge: [hingeMat] };
for (const m of [...Object.values(MATS), hingeMat]) { m.emissive = new THREE.Color(0xc8a77c); m.emissiveIntensity = 0; }

function applyFinish(range, hex, animate = true) {
  const k = range.kind, wood = k === 'pine' || k === 'bass' || k === 'ash';
  const stain = STAIN.some(s => s[1] === hex);
  const c = new THREE.Color(hex);
  for (const [name, m] of Object.entries(MATS)) {
    const tex = wood ? GRAIN[k][VERTICAL.has(name) ? 'v' : 'h'] : null;
    m.map = wood && stain ? tex : null;
    m.bumpMap = tex;
    m.bumpScale = wood ? (stain ? 0.9 : 0.35) : 0;
    m.roughness = k === 'pvc+' ? 0.34 : k === 'pvc' ? 0.45 : stain ? 0.5 : 0.62;
    m.clearcoat = k === 'pvc+' ? 0.5 : k === 'pvc' ? 0.12 : stain ? 0.3 : 0.04;
    m.needsUpdate = true;
    if (animate && !reduceMotion) gsap.to(m.color, { r: c.r, g: c.g, b: c.b, duration: 0.8, ease: 'power2.out' });
    else m.color.copy(c);
  }
  hingeMat.color.set(stain ? 0xb59a6c : 0xd8d6d0);
}

/* ------------------------------ Louvre -------------------------------- */
const louvreGeoCache = new Map();
function louvreGeo(mm, length) {
  const key = mm + '|' + length.toFixed(3);
  if (louvreGeoCache.has(key)) return louvreGeoCache.get(key);
  const bw = mm / 1000, th = 0.0105 + mm * 0.000025;
  const pts = [], N = 56, n = 3.2;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    pts.push(new THREE.Vector2((bw / 2) * Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n), (th / 2) * Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n)));
  }
  let g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: length, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -length / 2);
  g.rotateY(Math.PI / 2);         // length along X, blade width along Z, thickness along Y
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-6);
  g.computeVertexNormals();
  const pos = g.attributes.position, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / 1.0 + 0.5; uv[i * 2 + 1] = pos.getZ(i) / bw * 0.25 + 0.5 + pos.getY(i) * 4; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  louvreGeoCache.set(key, g);
  return g;
}

/* ------------------------------ Shutter ------------------------------- */
// A shutter: frame + N panels (bifold pairs hinge from each side) + instanced louvres.
const SW = 0.0508, SD = 0.032, RH = 0.1, MH = 0.0726, FW = 0.06, FD = 0.045;
function makeShutter({ W, H, panels, midY = null }) {
  const group = new THREE.Group();
  const sh = { group, W, H, panels, midY, pivots: [], panelData: [], parts: [], mm: 89 };
  const add = (parent, mesh, part, off) => {
    mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh);
    sh.parts.push({ mesh, part, home: mesh.position.clone(), off });
  };
  // frame (on the wall face, around the opening)
  const fv = new RoundedBoxGeometry(FW, H + 2 * FW, FD, 2, 0.006);
  const fh = new RoundedBoxGeometry(W, FW, FD, 2, 0.006);
  for (const s of [-1, 1]) {
    const v = new THREE.Mesh(fv, MATS.frameV); v.position.set(s * (W / 2 + FW / 2), 0, FD / 2 - 0.01);
    add(group, v, 'frame', new THREE.Vector3(s * 0.16, 0, -0.32));
    const h = new THREE.Mesh(fh, MATS.frameH); h.position.set(0, s * (H / 2 + FW / 2), FD / 2 - 0.01);
    add(group, h, 'frame', new THREE.Vector3(0, s * 0.16, -0.32));
  }
  const slot = W / panels, pw = slot - 0.004;
  const stG = new RoundedBoxGeometry(SW, H - 0.006, SD, 2, 0.005);
  const rG = new RoundedBoxGeometry(pw - 2 * SW + 0.002, RH, SD * 0.94, 2, 0.005);
  const mG = new RoundedBoxGeometry(pw - 2 * SW + 0.002, MH, SD * 0.94, 2, 0.005);
  const hG = new THREE.CylinderGeometry(0.0075, 0.0075, 0.085, 20);
  const leafG = new THREE.BoxGeometry(0.028, 0.075, 0.002);
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(side * W / 2, 0, 0); group.add(pivot);
    sh.pivots.push({ pivot, side });
    for (let j = 0; j < panels / 2; j++) {
      const cx = -side * (j + 0.5) * slot;
      const out = side * (1 + j * 0.4);
      for (const s of [-1, 1]) {
        const st = new THREE.Mesh(stG, MATS.stile); st.position.set(cx + s * (pw / 2 - SW / 2), 0, 0);
        add(pivot, st, 'stile', new THREE.Vector3(out * 0.1 + s * 0.12, 0, 0.18));
      }
      const rails = [];
      for (const s of [-1, 1]) {
        const r = new THREE.Mesh(rG, MATS.rail); r.position.set(cx, s * (H / 2 - RH / 2 - 0.003), 0);
        add(pivot, r, 'rail', new THREE.Vector3(out * 0.1, s * 0.14, 0.3));
        rails.push({ s, part: sh.parts.at(-1) });   // heights are set with the louvres
      }
      if (midY !== null) { const m = new THREE.Mesh(mG, MATS.rail); m.position.set(cx, midY, 0); add(pivot, m, 'rail', new THREE.Vector3(out * 0.1, 0, 0.34)); }
      if (j === 0) {
        const n = H > 2 ? 4 : 2;
        for (let k = 0; k < n; k++) {
          const y = -H / 2 + 0.16 + k * ((H - 0.32) / (n - 1));
          const hk = new THREE.Mesh(hG, hingeMat); hk.position.set(0, y, SD / 2 + 0.002);
          add(pivot, hk, 'hinge', new THREE.Vector3(side * 0.28, 0, 0.1));
          const lf = new THREE.Mesh(leafG, hingeMat); lf.position.set(-side * 0.016, y, SD / 2 + 0.001);
          add(pivot, lf, 'hinge', new THREE.Vector3(side * 0.28, 0, 0.1));
        }
      }
      sh.panelData.push({ pivot, cx, out, inst: null, bases: [], rails });
    }
  }
  sh.louvreLen = pw - 2 * SW + 0.004;
  return sh;
}
const dummy = new THREE.Object3D();
function buildLouvres(sh, mm) {
  sh.mm = mm;
  const H = sh.H, M = 1000;
  // Sections between fixed edges; the top and bottom rails grow to take up what the louvres leave.
  const sections = sh.midY === null
    ? [{ a: -H / 2, b: H / 2, railStart: true, railEnd: true }]
    : [{ a: -H / 2, b: sh.midY - MH / 2, railStart: true }, { a: sh.midY + MH / 2, b: H / 2, railEnd: true }];
  const laid = sections.map(sec => ({ ...sec, ...louvreSection((sec.b - sec.a) * M, mm, sec) }));
  const railH = { [-1]: laid[0].rail / M, [1]: laid.at(-1).rail / M };
  const geo = louvreGeo(mm, sh.louvreLen);
  let perPanel = 0;
  for (const pd of sh.panelData) {
    if (pd.inst) { pd.pivot.remove(pd.inst); pd.inst.dispose(); }
    for (const { s, part } of pd.rails) {
      part.mesh.scale.y = railH[s] / RH;
      part.home.y = s * (H / 2 - railH[s] / 2 - 0.002);
    }
    pd.bases = [];
    for (const sec of laid) for (const c of sec.centres) pd.bases.push({ x: pd.cx, y: sec.a + c / M, i: pd.bases.length });
    perPanel = pd.bases.length;
    pd.inst = new THREE.InstancedMesh(geo, MATS.louvre, pd.bases.length);
    pd.inst.castShadow = pd.inst.receiveShadow = true;
    pd.inst.frustumCulled = false;
    pd.pivot.add(pd.inst);
  }
  sh.lastExplode = null;            // re-place the resized rails
  sh.perPanel = perPanel;
  sh.pitch = laid[0].pitch / M;
  sh.railMM = Math.round(laid[0].rail);
}
function poseShutter(sh, { open, explode = 0, swing = 0, time = 0 }) {
  const tilt = (1 - open) * 1.36;
  for (const { pivot, side } of sh.pivots) pivot.rotation.y = side * swing * 1.25;
  for (const pd of sh.panelData) {
    for (const b of pd.bases) {
      const k = b.i;
      dummy.position.set(b.x + explode * pd.out * 0.1, b.y * (1 + 0.16 * explode), explode * (0.55 + 0.05 * Math.sin(k * 1.3)));
      dummy.rotation.set(tilt + explode * 0.35 * Math.sin(k * 0.45 + time * 0.9), 0, 0);
      dummy.updateMatrix();
      pd.inst.setMatrixAt(k, dummy.matrix);
    }
    pd.inst.instanceMatrix.needsUpdate = true;
  }
  if (sh.parts.length && sh.lastExplode !== explode) {
    for (const p of sh.parts) p.mesh.position.copy(p.home).addScaledVector(p.off, explode);
    sh.lastExplode = explode;
  }
}

/* ================================ ROOM ================================= */
// A gallery-like room: one long wall with three floor-to-ceiling windows,
// each dressed in a 4-panel VERA shutter with a divider rail.
const room = new THREE.Group(); scene.add(room);
const fallbackOutside = [];
const NW = 3, WW = 2.4, WH = 3.0, SILL = 0.12, PIER = 0.95, CEIL = 3.75;
const WCY = SILL + WH / 2, WPITCH = WW + PIER, WX0 = -((NW - 1) / 2) * WPITCH - WW / 2;
const winX = i => (i - (NW - 1) / 2) * WPITCH;
const plaster = canvasTex(plasterCanvas(), false); plaster.repeat.set(8, 3);
const wallMat = new THREE.MeshStandardMaterial({ color: 0xe9e3da, roughness: 0.95, bumpMap: plaster, bumpScale: 0.6 });
const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: 0.55 });
{
  const D = 0.34, RW = 46;
  const mkWall = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, D), wallMat); m.position.set(x, y, -D / 2); m.castShadow = m.receiveShadow = true; room.add(m); };
  const left = WX0, right = -WX0;
  mkWall(RW / 2 + left, CEIL, (-RW / 2 + left) / 2, CEIL / 2);
  mkWall(RW / 2 - right, CEIL, (RW / 2 + right) / 2, CEIL / 2);
  for (let i = 0; i < NW - 1; i++) mkWall(PIER, CEIL, winX(i) + WPITCH / 2, CEIL / 2);
  mkWall(right - left, CEIL - (SILL + WH), 0, (SILL + WH + CEIL) / 2);
  mkWall(right - left, SILL, 0, SILL / 2);
  const cor = new THREE.Mesh(new RoundedBoxGeometry(RW, 0.12, 0.1, 2, 0.02), whiteMat); cor.position.set(0, CEIL - 0.06, 0.05); room.add(cor);
  const cor2 = new THREE.Mesh(new RoundedBoxGeometry(RW, 0.04, 0.05, 2, 0.01), whiteMat); cor2.position.set(0, CEIL - 0.15, 0.025); room.add(cor2);
  const sk = new THREE.Mesh(new RoundedBoxGeometry(RW, 0.14, 0.02, 2, 0.006), whiteMat); sk.position.set(0, 0.07, 0.01); sk.receiveShadow = true; room.add(sk);
  const alu = new THREE.MeshStandardMaterial({ color: 0x353d43, roughness: 0.45, metalness: 0.5 });
  for (let i = 0; i < NW; i++) {
    const x = winX(i);
    for (const [w, h, bx, by] of [[WW, 0.05, 0, SILL + 0.025], [WW, 0.05, 0, SILL + WH - 0.025], [0.05, WH, -WW / 2 + 0.025, WCY], [0.05, WH, WW / 2 - 0.025, WCY], [0.04, WH, 0, WCY], [WW, 0.04, 0, SILL + WH * 0.72]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), alu); b.position.set(x + bx, by, -D + 0.03); b.castShadow = true; room.add(b);
    }
  }
  const floorTex = canvasTex(oakFloorCanvas()); floorTex.repeat.set(RW / 2.6, 18 / 2.6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(RW, 18), new THREE.MeshPhysicalMaterial({ map: floorTex, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.3 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 9); floor.receiveShadow = true; room.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, 18), whiteMat);
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, CEIL, 9); room.add(ceil);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(60, 24), new THREE.MeshBasicMaterial({ map: canvasTex(skyCanvas()) }));
  sky.material.color.setScalar(1.45); sky.position.set(0, 7, -11); room.add(sky); fallbackOutside.push(sky);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 12), new THREE.MeshStandardMaterial({ color: 0xc6cab2, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.4, -6); room.add(ground); fallbackOutside.push(ground);
}
const roomShutters = [];
for (let i = 0; i < NW; i++) {
  const sh = makeShutter({ W: WW, H: WH, panels: 4, midY: -0.32 });
  sh.group.position.set(winX(i), WCY, 0.03);
  room.add(sh.group); buildLouvres(sh, 89); roomShutters.push(sh);
}
const roomShutter = roomShutters[0];

/* =============================== STUDIO ================================ */
const X0 = 40;
const studio = new THREE.Group(); studio.position.x = X0; scene.add(studio);
{
  // seamless cyclorama: floor that curves up into a back wall
  const L = 20, R = 2.4, Lf = 7, segs = 120, widthS = 24;
  const geo = new THREE.PlaneGeometry(widthS, L, 1, segs);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = (p.getY(i) + L / 2); // 0..L
    let y, z;
    if (s < Lf) { y = 0; z = 6 - s; }
    else {
      const a = Math.min((s - Lf) / R, Math.PI / 2);
      const rest = Math.max(0, s - Lf - R * Math.PI / 2);
      y = R * (1 - Math.cos(a)) + rest; z = 6 - Lf - R * Math.sin(a);
    }
    p.setXYZ(i, p.getX(i), y, z);
  }
  geo.computeVertexNormals();
  const cyc = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd3ccbf, roughness: 1, side: THREE.DoubleSide }));
  cyc.receiveShadow = false; studio.add(cyc);
  // soft contact shadow under the floating product
  const sc = document.createElement('canvas'); sc.width = sc.height = 256;
  const sg = sc.getContext('2d'), gr = sg.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(40,45,50,.38)'); gr.addColorStop(0.5, 'rgba(40,45,50,.14)'); gr.addColorStop(1, 'rgba(40,45,50,0)');
  sg.fillStyle = gr; sg.fillRect(0, 0, 256, 256);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, toneMapped: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.set(0, 0.003, 0.05); studio.add(blob);
}
const studioShutter = makeShutter({ W: 1.3, H: 1.12, panels: 2, midY: null });
studioShutter.group.position.set(0, 1.02, 0);
studio.add(studioShutter.group);
buildLouvres(studioShutter, 89);

/* ------------------------------- Lights ------------------------------- */
const sun = new THREE.DirectionalLight(0xfff0d8, 4);
sun.castShadow = true;
const SM = lowPower ? 2048 : 4096;
sun.shadow.mapSize.set(SM, SM);
sun.shadow.normalBias = 0.015; sun.shadow.bias = -0.0002; sun.shadow.radius = lowPower ? 1.5 : 2.6; sun.shadow.blurSamples = 12;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xe8eef4, 0xcbb59a, 1.0);
scene.add(hemi);
const windowGlow = new THREE.RectAreaLight(0xffe2bd, 3, NW * WPITCH, WH);
windowGlow.position.set(0, WCY, 0.06); windowGlow.lookAt(0, WCY, 5);
scene.add(windowGlow);
const key2 = new THREE.DirectionalLight(0xffffff, 0);
key2.position.set(X0 + 4, 3, 6); key2.target.position.set(X0, 1, 0);
scene.add(key2, key2.target);

const LIGHTS = {
  room: { sunPos: [-5.6, 4.8, -8.6], sunTgt: [1.6, 0.2, 4.2], box: 11, env: 0.3, hemi: 0.42, glow: 3.2, key2: 0, bg: 0xece7df },
  studio: { sunPos: [X0 - 1.6, 7.5, 2.6], sunTgt: [X0, 0.8, 0], box: 2.4, env: 0.36, hemi: 0.3, glow: 0, key2: 0.95, bg: 0xd3ccbf },
};
let mode = null, outdoor = null;
const bgColor = new THREE.Color();
function setMode(m) {
  if (mode === m) return;
  mode = m;
  const L = LIGHTS[m];
  sun.position.set(...L.sunPos); sun.target.position.set(...L.sunTgt);
  Object.assign(sun.shadow.camera, { left: -L.box, right: L.box, top: L.box, bottom: -L.box, near: 0.5, far: 24 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.environmentIntensity = L.env; hemi.intensity = L.hemi; key2.intensity = L.key2;
  scene.background = (m === 'room' && outdoor) ? outdoor : bgColor.set(L.bg);
  sun.color.set(m === 'room' ? 0xffcf96 : 0xffffff);  // late-afternoon gold
  hemi.color.set(m === 'room' ? 0xd9e3f0 : 0xffffff); hemi.groundColor.set(m === 'room' ? 0xb4916c : 0xdedbd5);
  room.visible = m === 'room'; studio.visible = m === 'studio';
  beamScene.visible = m === 'room';
}

/* ------------------- Real outdoor view (CC0 HDRI) --------------------
   A photographed meadow (Poly Haven, CC0) is used as the room's backdrop, so
   what you see through the windows is real. The panorama is rotated so its
   sun sits where the scene's sun comes from. */
new RGBELoader().setDataType(THREE.FloatType).load(
  `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/${lowPower ? '1k' : '2k'}/meadow_2_${lowPower ? '1k' : '2k'}.hdr`,
  tex => {
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    const { width: w, height: h, data } = tex.image;
    let best = 0, bx = 0;
    for (let y = 0; y < h >> 1; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, l = data[i] + data[i + 1] + data[i + 2];
      if (l > best) { best = l; bx = x; }
    }
    const from = new THREE.Vector3(...LIGHTS.room.sunPos).sub(new THREE.Vector3(...LIGHTS.room.sunTgt));
    const phiWant = Math.atan2(from.z, from.x), phiSun = (bx / w - 0.5) * Math.PI * 2;
    // -0.8 rad: swing the view so the windows face the sunlit trees, not their shaded side
    scene.backgroundRotation.set(0, phiWant - phiSun - 0.8, 0);
    scene.backgroundIntensity = 1.05;
    outdoor = tex;
    for (const m of fallbackOutside) m.visible = false;
    if (mode === 'room') scene.background = outdoor;
  },
  undefined,
  () => { /* keep the painted fallback sky */ }
);

/* ------------------------- Light shafts + dust ------------------------ */
const sunDirRoom = new THREE.Vector3().subVectors(new THREE.Vector3(...LIGHTS.room.sunTgt), new THREE.Vector3(...LIGHTS.room.sunPos)).normalize();
const beamScene = new THREE.Scene();
const BU = {
  uBoxMin: { value: new THREE.Vector3(-7.5, 0.0, 0.08) }, uBoxMax: { value: new THREE.Vector3(9.5, CEIL, 9.0) },
  uDir: { value: sunDirRoom }, uRect: { value: new THREE.Vector4(WX0, WW, SILL, SILL + WH) }, uWinP: { value: WPITCH }, uWinN: { value: NW },
  uPanels: { value: 4 }, uSW: { value: SW }, uRH: { value: RH }, uMidY: { value: WCY - 0.32 }, uMH: { value: MH },
  uPitch: { value: 0.077 }, uBlade: { value: 0.089 }, uOpen: { value: 0.1 }, uScreen: { value: 1 },
  uIntensity: { value: 0 }, uColor: { value: new THREE.Color(0xffd7a0) }, uTime: { value: 0 }, uSteps: { value: lowPower ? 16 : 28 },
};
const MASK = /* glsl */`
  uniform vec3 uDir; uniform vec4 uRect; uniform float uWinP, uWinN, uPanels, uSW, uRH, uMidY, uMH, uPitch, uBlade, uOpen, uScreen;
  float shutterMask(vec3 p, out float s) {
    s = p.z / uDir.z; vec3 q = p - uDir * s;
    if (s < 0.0) return 0.0;
    float rx = q.x - uRect.x, wi = floor(rx / uWinP), lx = rx - wi * uWinP;
    float inR = step(0.0, wi) * step(wi, uWinN - 1.0) * step(lx, uRect.y) * step(uRect.z, q.y) * step(q.y, uRect.w);
    float pw = uRect.y / uPanels;
    float f = fract(lx / pw);
    float st = step(uSW / pw, f) * step(f, 1.0 - uSW / pw);
    float rl = step(uRH, q.y - uRect.z) * step(uRH, uRect.w - q.y) * step(uMH * 0.5, abs(q.y - uMidY));
    float fr = fract((q.y - uRect.z) / uPitch);
    float gap = clamp(1.0 - (uBlade / uPitch) * sin((1.0 - uOpen) * 1.36) * 0.96, 0.0, 1.0);
    float lv = smoothstep(0.5 - gap * 0.5 - 0.05, 0.5 - gap * 0.5, fr) * (1.0 - smoothstep(0.5 + gap * 0.5, 0.5 + gap * 0.5 + 0.05, fr));
    lv *= step(0.02, gap);
    return inR * mix(1.0, lv * st * rl, uScreen);
  }`;
{
  const mat = new THREE.ShaderMaterial({
    uniforms: BU, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uBoxMin, uBoxMax, uColor; uniform float uIntensity, uTime, uSteps; varying vec3 vW;
      ${MASK}
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vW - ro);
        vec3 a = (uBoxMin - ro) / rd, b = (uBoxMax - ro) / rd, mn = min(a,b), mx = max(a,b);
        float tn = max(max(max(mn.x, mn.y), mn.z), 0.0), tf = min(min(mx.x, mx.y), mx.z);
        if (tf <= tn) discard;
        float j = h(gl_FragCoord.xy + fract(uTime)), acc = 0.0;
        for (int i = 0; i < 40; i++) {
          if (float(i) >= uSteps) break;
          vec3 p = ro + rd * mix(tn, tf, (float(i) + j) / uSteps);
          float s; float m = shutterMask(p, s);
          acc += m * exp(-s * 0.32) * smoothstep(0.0, 0.4, p.y);
        }
        gl_FragColor = vec4(uColor * acc * (tf - tn) / uSteps * uIntensity, 1.0);
      }`,
  });
  const size = new THREE.Vector3().subVectors(BU.uBoxMax.value, BU.uBoxMin.value);
  const box = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mat);
  box.position.addVectors(BU.uBoxMax.value, BU.uBoxMin.value).multiplyScalar(0.5); box.frustumCulled = false;
  beamScene.add(box);

  const N = lowPower ? 500 : 1300, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  const mn = BU.uBoxMin.value, mx = BU.uBoxMax.value;
  for (let i = 0; i < N; i++) { pos[i * 3] = THREE.MathUtils.lerp(mn.x, mx.x, Math.random()); pos[i * 3 + 1] = Math.random() * CEIL; pos[i * 3 + 2] = THREE.MathUtils.lerp(0.1, 7.5, Math.random()); seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const dm = new THREE.ShaderMaterial({
    uniforms: { ...BU, uDust: { value: 0 }, uPx: { value: DPR } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float seed; uniform float uTime, uDust, uPx; varying float vA;
      ${MASK}
      void main(){
        vec3 p = position;
        p.y = mod(p.y + uTime * (0.01 + seed * 0.025), ${CEIL.toFixed(2)});
        p.x += sin(uTime * 0.25 + seed * 40.0) * 0.1; p.z += cos(uTime * 0.2 + seed * 30.0) * 0.08;
        float s; float m = shutterMask(p, s);
        vA = m * uDust * (0.3 + 0.7 * seed);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.0 + seed * 2.2) * uPx * (3.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float r = length(gl_PointCoord - .5); if (r > .5) discard; gl_FragColor = vec4(uColor * vA * (1. - r * 2.), 1.); }`,
  });
  const dust = new THREE.Points(g, dm); dust.frustumCulled = false; beamScene.add(dust);
  BU._dust = dm.uniforms.uDust;
}

/* --------------------------- Post (GTAO) ------------------------------ */
let composer = null, bloom = null, grade = null;
if (!lowPower) {
  try {
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(Math.min(DPR, 1.5));
    composer.setSize(innerWidth, innerHeight);
    composer.addPass(new RenderPass(scene, camera));
    const ao = new GTAOPass(scene, camera, innerWidth, innerHeight);
    ao.output = GTAOPass.OUTPUT.Default;
    ao.blendIntensity = 0.75;
    ao.updateGtaoMaterial({ radius: 0.22, distanceExponent: 1.4, thickness: 1, scale: 1, samples: 16 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    composer.addPass(ao);
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.2, 0.6, 0.92);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uContrast: { value: 1.1 }, uSat: { value: 1.12 }, uVig: { value: 0.28 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uContrast, uSat, uVig; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          c = clamp((c - 0.5) * uContrast + 0.5 + 0.015, 0.0, 1.0);            // S-curve around mid grey
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uSat);
          vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(d * vec2(1.0, 0.85)));
          c *= mix(1.0 - uVig, 1.0, v);                                        // warm-neutral vignette
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    composer.addPass(grade);
  } catch (e) { console.warn('GTAO unavailable', e); composer = null; }
}

/* ------------------------------ Keyframes ----------------------------- */
const K = {
  hero:     { m: 'room', c: [3.6, 1.5, 7.0], t: [-2.4, 1.62, 0.4], open: 0.72, sun: 6.4, beams: 0.9 },
  heroOpen: { m: 'room', c: [4.6, 1.35, 7.4], t: [-1.0, 1.45, 0.8], open: 1, sun: 7.0, beams: 1 },
  walk:     { m: 'room', c: [2.4, 1.45, 6.2], t: [-3.2, 1.55, 0.4], open: 1, sun: 7.2, beams: 1.2 },
  macroA:   { m: 'room', c: [1.3, 1.9, 2.4], t: [-0.4, 1.72, 0.1], open: 0.08, sun: 6.0, beams: 0.8 },
  macroB:   { m: 'room', c: [0.95, 1.66, 1.6], t: [-0.3, 1.62, 0], open: 1, sun: 7.2, beams: 1.4 },
  macroC:   { m: 'room', c: [1.9, 1.6, 3.4], t: [-0.4, 1.6, 0.2], open: 1, sun: 7.2, beams: 1.3, swing: 0.75 },
  anaA:     { m: 'studio', c: [X0 + 0.55, 1.2, 3.7], t: [X0 - 0.55, 0.98, 0], open: 0.55, sun: 3.4, rotY: -0.42 },
  anaB:     { m: 'studio', c: [X0 + 2.3, 1.6, 4.3], t: [X0 - 0.55, 0.98, 0.15], open: 0.45, sun: 3.4, explode: 1, rotY: -0.62 },
  ranges:   { m: 'studio', c: [X0 + 0.3, 1.2, 4.1], t: [X0 - 0.78, 0.98, 0], open: 0.7, sun: 3.4, rotY: -0.36 },
  // process: the shutter assembles, closes, tilts open, then folds back
  p1: { m: 'studio', shiftY: 0.1, c: [X0 + 2.2, 1.55, 4.6], t: [X0 - 0.35, 1.05, 0.1], open: 0.5, sun: 3.4, explode: 1, rotY: -0.75 },
  p2: { m: 'studio', shiftY: 0.1, c: [X0 + 1.8, 1.45, 4.4], t: [X0 - 0.35, 1.05, 0.1], open: 0.4, sun: 3.4, explode: 0.65, rotY: -0.55 },
  p3: { m: 'studio', shiftY: 0.1, c: [X0 + 1.3, 1.35, 4.2], t: [X0 - 0.35, 1.05, 0.05], open: 0.2, sun: 3.4, explode: 0.22, rotY: -0.38 },
  p4: { m: 'studio', shiftY: 0.1, c: [X0 + 0.9, 1.3, 4.0], t: [X0 - 0.35, 1.03, 0], open: 0, sun: 3.4, rotY: -0.2 },
  p5: { m: 'studio', shiftY: 0.1, c: [X0 + 0.5, 1.25, 3.9], t: [X0 - 0.35, 1.03, 0], open: 0.5, sun: 3.4, rotY: -0.05 },
  p6: { m: 'studio', shiftY: 0.1, c: [X0 + 0.2, 1.25, 3.9], t: [X0 - 0.35, 1.03, 0], open: 1, sun: 3.4, rotY: 0.12 },
  p7: { m: 'studio', shiftY: 0.1, c: [X0 - 0.1, 1.3, 4.3], t: [X0 - 0.35, 1.03, 0], open: 1, sun: 3.4, swing: 1, rotY: 0.3 },
  ctaA:     { m: 'room', c: [0, 1.7, 13.5], t: [0, 2.9, 0], open: 0.45, sun: 4.5, beams: 0.8 },
  cta:      { m: 'room', c: [0, 1.6, 12.8], t: [0, 3.0, 0], open: 1, sun: 6.0, beams: 1.1, swing: 0.15 },
  finale:   { m: 'room', shiftY: 0.2, c: [0, 1.55, 16.5], t: [0, 1.65, 0], open: 1, sun: 7.2, beams: 1.3, swing: 0.55 },
};
const NUM = ['open', 'sun', 'beams', 'explode', 'swing', 'rotY', 'shiftY'];
for (const k of Object.values(K)) for (const n of NUM) k[n] ??= 0;
// process shots: pull back so the whole shutter sits above the step cards
for (const n of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']) { const k = K[n]; k.c = k.c.map((v, i) => k.t[i] + (v - k.t[i]) * 1.32); k.shiftY = 0.06; }
let stops = [];
function measure() {
  const vh = innerHeight, top = el => el.getBoundingClientRect().top + scrollY, q = s => document.querySelector(s);
  const bd = q('.band'), st = q('.statement'), an = q('.anatomy'), ra = q('.ranges'), pr = q('.process'), ap = q('.approach'), ct = q('.cta');
  const stRun = st.offsetHeight - vh, prRun = pr.offsetHeight - vh;
  stops = [
    { y: 0, k: K.hero }, { y: vh * 0.95, k: K.heroOpen },
    { y: top(bd) + bd.offsetHeight * 0.5 - vh * 0.5, k: K.walk },
    { y: top(st), k: K.macroA }, { y: top(st) + stRun * 0.55, k: K.macroB }, { y: top(st) + stRun, k: K.macroC },
    // room → studio: the veil fades up, the camera cuts, the veil fades away
    { y: top(an) - vh * 0.35, k: K.macroC }, { y: top(an) + vh * 0.05, k: K.anaA },
    { y: top(an) + an.offsetHeight - vh * 1.15, k: K.anaB },
    { y: top(ra) + vh * 0.05, k: K.ranges }, { y: top(pr) - vh * 0.2, k: K.ranges },
    ...['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map((n, i) => ({ y: top(pr) + prRun * (0.04 + i / 6 * 0.9), k: K[n] })),
    // studio → room happens while the solid About section covers the screen
    { y: top(ap) + 2, k: K.p7 }, { y: top(ap) + 3, k: K.ctaA },
    { y: top(ct) - vh * 0.3, k: K.ctaA }, { y: top(ct) + vh * 0.2, k: K.cta },
    { y: Math.max(top(ct) + vh * 0.3, document.documentElement.scrollHeight - vh), k: K.finale },
  ];
}
const tgt = { c: new THREE.Vector3(), t: new THREE.Vector3(), m: 'room' };
const cur = { c: new THREE.Vector3(), t: new THREE.Vector3() };
const ease = x => x * x * (3 - 2 * x);
const lerp = THREE.MathUtils.lerp;
const va = new THREE.Vector3(), vb = new THREE.Vector3();
function sample(y) {
  let a = stops[0], b = stops[0], f = 0;
  if (y >= stops[stops.length - 1].y) { a = b = stops[stops.length - 1]; }
  else for (let i = 0; i < stops.length - 1; i++) if (y >= stops[i].y && y < stops[i + 1].y) { a = stops[i]; b = stops[i + 1]; f = ease((y - a.y) / Math.max(1, b.y - a.y)); break; }
  tgt.m = f < 0.5 ? a.k.m : b.k.m;
  tgt.veil = 0;
  if (a.k.m !== b.k.m) {           // a scene change: hold each shot, cross through the veil
    tgt.veil = THREE.MathUtils.clamp((1 - Math.abs(2 * f - 1)) * 1.8, 0, 1);
    a = b = f < 0.5 ? a : b; f = 0;
  }
  tgt.c.lerpVectors(va.set(...a.k.c), vb.set(...b.k.c), f);
  tgt.t.lerpVectors(va.set(...a.k.t), vb.set(...b.k.t), f);
  if (isMobile()) {
    const cx = tgt.m === 'room' ? 0 : X0;
    tgt.t.x = cx;
    const dir = va.copy(tgt.c).sub(tgt.t);
    const far = tgt.m === 'room' ? (innerWidth < 640 ? 1.75 : 1.35) : (innerWidth < 640 ? 1.35 : 1.15);
    tgt.c.copy(tgt.t).addScaledVector(dir, far);
    if (tgt.m === 'room') { const ph = innerWidth < 640; tgt.t.y -= ph ? 1.9 : 0.5; if (ph) tgt.c.y += 0.5; }
  }
  for (const n of NUM) tgt[n] = lerp(a.k[n], b.k[n], f);
}

/* --------------------------- Interaction ------------------------------ */
const ptr = { x: 0, y: 0, sx: 0, sy: 0 };
addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; }, { passive: true });
const drag = { rot: 0, open: 0, on: false, lx: 0, ly: 0 };
const stageEl = document.getElementById('configStage');
stageEl.addEventListener('pointerdown', e => { drag.on = true; drag.lx = e.clientX; drag.ly = e.clientY; stageEl.setPointerCapture(e.pointerId); });
stageEl.addEventListener('pointermove', e => {
  if (!drag.on) return;
  drag.rot = THREE.MathUtils.clamp(drag.rot + (e.clientX - drag.lx) * 0.006, -1.1, 1.1);
  drag.open = THREE.MathUtils.clamp(drag.open + (e.clientY - drag.ly) * 0.004, -0.7, 0.3);
  drag.lx = e.clientX; drag.ly = e.clientY;
});
for (const ev of ['pointerup', 'pointercancel']) stageEl.addEventListener(ev, () => { drag.on = false; });
let inRanges = 0, highlight = null;

/* ------------------------------ Loop ---------------------------------- */
const clock = new THREE.Clock();
let first = true;
const veilEl = document.getElementById('veil');
let capTime = 0, baseFov = 32;
const capQ = new URLSearchParams(location.search), CAP_SX = +(capQ.get('sx') || 0), CAP_FK = +(capQ.get('fk') || 1);
function frame(capDt) {
  const dt = capDt ?? Math.min(clock.getDelta(), 0.05), time = capDt ? (capTime += capDt) : clock.elapsedTime;
  sample(scrollY);
  veilEl.style.opacity = tgt.veil.toFixed(3);
  const snap = first || tgt.m !== mode;
  setMode(tgt.m);
  const k = snap || reduceMotion ? 1 : 1 - Math.pow(0.002, dt);
  cur.c.lerp(tgt.c, k); cur.t.lerp(tgt.t, k);
  for (const n of NUM) cur[n] = snap ? tgt[n] : lerp(cur[n], tgt[n], k);
  first = false;

  ptr.sx = lerp(ptr.sx, ptr.x, k * 0.5); ptr.sy = lerp(ptr.sy, ptr.y, k * 0.5);
  const par = reduceMotion ? 0 : 0.14;
  camera.position.set(cur.c.x + ptr.sx * par, cur.c.y - ptr.sy * par * 0.5, cur.c.z);
  camera.lookAt(cur.t);
  // ?capture&sx=..&fk=..: reframe the studio shot for portrait recordings (sx = horizontal view shift, fk = fov scale)
  const capSX = mode === 'studio' ? CAP_SX : 0, capFov = baseFov * (mode === 'studio' ? CAP_FK : 1);
  if (camera.fov !== capFov) { camera.fov = capFov; camera.updateProjectionMatrix(); }
  if (Math.abs(cur.shiftY) > 0.002 || capSX) camera.setViewOffset(innerWidth, innerHeight, capSX * innerWidth, cur.shiftY * innerHeight, innerWidth, innerHeight);
  else if (camera.view) camera.clearViewOffset();

  if (!drag.on) { const d = 1 - (1 - inRanges) * 0.06; drag.rot *= d; drag.open *= d; }
  const open = THREE.MathUtils.clamp(cur.open + drag.open * inRanges, 0, 1);
  sun.intensity = cur.sun;

  if (mode === 'room') {
    for (const sh of roomShutters) poseShutter(sh, { open, swing: cur.swing, time });
    windowGlow.intensity = 0.4 + 0.9 * open + cur.swing * 0.9;
    BU.uOpen.value = open; BU.uScreen.value = 1 - cur.swing;
    BU.uIntensity.value = cur.beams * 0.034 * (0.3 + 0.7 * open);
    BU.uTime.value = time; BU._dust.value = cur.beams * 0.5;
    BU.uPitch.value = roomShutter.pitch; BU.uBlade.value = roomShutter.mm / 1000;
  } else {
    windowGlow.intensity = 0;
    const g = studioShutter.group;
    g.rotation.y = cur.rotY + drag.rot * inRanges + (reduceMotion ? 0 : Math.sin(time * 0.4) * 0.03);
    g.position.y = 1.02 + (reduceMotion ? 0 : Math.sin(time * 0.8) * 0.012);
    poseShutter(studioShutter, { open, explode: cur.explode, swing: cur.swing, time });
  }
  for (const [name, mats] of Object.entries(PART_MATS)) for (const m of mats) m.emissiveIntensity = lerp(m.emissiveIntensity, highlight === name ? 0.22 : 0, 0.12);

  if (bloom) bloom.enabled = mode === 'room';
  if (grade) { grade.uniforms.uVig.value = mode === 'room' ? 0.28 : 0.12; grade.uniforms.uContrast.value = mode === 'room' ? 1.12 : 1.05; grade.uniforms.uSat.value = mode === 'room' ? 1.2 : 1.06; }
  if (composer) composer.render(); else renderer.render(scene, camera);
  if (mode === 'room' && cur.beams > 0.01) { renderer.autoClear = false; renderer.render(beamScene, camera); renderer.autoClear = true; }
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  if (composer) composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = baseFov = innerWidth < 640 ? 40 : innerWidth < 1080 ? 36 : 32;
  camera.updateProjectionMatrix();
  measure();
}
addEventListener('resize', () => { resize(); ScrollTrigger.refresh(); });

/* ================================ DOM ================================= */
gsap.registerPlugin(ScrollTrigger);
let lenis = null;
// ?capture: frame-by-frame recording drives scroll directly, so smooth scrolling is off
const CAPTURE = /[?&]capture\b/.test(location.search);
if (!reduceMotion && window.Lenis && !CAPTURE) {
  lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0);
  lenis.stop();
}
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const id = a.getAttribute('href'), el = id === '#top' ? null : document.querySelector(id);
  e.preventDefault();
  if (lenis) lenis.scrollTo(el || 0, { duration: 1.6 }); else el ? el.scrollIntoView() : scrollTo(0, 0);
}));

const nav = document.getElementById('nav');
ScrollTrigger.create({ start: 40, onUpdate: s => nav.classList.toggle('is-scrolled', s.scroll() > 40) });
document.querySelectorAll('.dark').forEach(el => ScrollTrigger.create({ trigger: el, start: 'top 50px', end: 'bottom 50px', toggleClass: { targets: nav, className: 'is-dark' } }));

// statement word reveal
{
  const el = document.getElementById('statementText');
  const gold = new Set(['daylight', 'privacy', 'room.']);
  el.innerHTML = el.textContent.trim().split(/\s+/).map(w => `<span class="w${gold.has(w.toLowerCase()) ? ' gold' : ''}">${w}</span>`).join(' ');
  const words = el.querySelectorAll('.w');
  const note = document.querySelector('.statement__note');
  ScrollTrigger.create({ trigger: '.statement', start: 'top 70%', end: 'bottom bottom', onUpdate: s => { const n = Math.round(s.progress / 0.55 * words.length); words.forEach((w, i) => w.classList.toggle('on', i < n)); note.classList.toggle('on', s.progress > 0.62); } });
}

// anatomy
{
  const items = [...document.querySelectorAll('.callouts li')];
  ScrollTrigger.create({
    trigger: '.anatomy', start: 'top top', end: 'bottom bottom',
    onUpdate: s => {
      const p = s.progress, idx = p < 0.15 || p > 0.98 ? -1 : Math.min(items.length - 1, Math.floor((p - 0.15) / 0.83 * items.length));
      items.forEach((li, i) => li.classList.toggle('on', i === idx));
      highlight = idx >= 0 ? items[idx].dataset.part : null;
    },
    onLeave: () => { highlight = null; }, onLeaveBack: () => { highlight = null; },
  });
  const readout = document.getElementById('louvreReadout');
  const setMM = mm => {
    buildLouvres(studioShutter, mm); for (const sh of roomShutters) buildLouvres(sh, mm);
    readout.textContent = `${mm} mm louvre · ${studioShutter.perPanel} blades · ${studioShutter.railMM} mm top and bottom rails`;
  };
  document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.seg button').forEach(x => { x.classList.toggle('is-on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    setMM(+b.dataset.louvre);
  }));
  readout.textContent = `89 mm louvre · ${studioShutter.perPanel} blades · ${studioShutter.railMM} mm top and bottom rails`;
}

// ranges
let active = RANGES[0], activeHex = PAINT[0][1];
{
  const $ = id => document.getElementById(id), tabs = $('rangeTabs'), sw = $('rSwatches'), card = $('rangeCard');
  tabs.innerHTML = RANGES.map((r, i) => `<button role="tab" aria-selected="${i === 0}" data-i="${i}">${r.name}</button>`).join('');
  const setFinish = (name, hex) => {
    $('rFinish').textContent = name;
    sw.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.hex === hex)));
    applyFinish(active, hex); activeHex = hex;
  };
  const setRange = (i, instant = false) => {
    const r = RANGES[i]; active = r;
    tabs.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
    const swap = () => {
      $('rKicker').textContent = r.kicker; $('rName').textContent = r.name; $('rCare').textContent = r.care;
      $('rMat').textContent = r.mat; $('rWar').textContent = `${r.war} years`;
      $('rLink').href = `design.html?range=${r.id}`;
      sw.innerHTML = r.finishes.map(([n, h]) => `<button role="radio" aria-checked="false" aria-label="${n}" title="${n}" data-hex="${h}" data-name="${n}" style="background:${h}"></button>`).join('');
      sw.querySelectorAll('button').forEach(b => b.addEventListener('click', () => setFinish(b.dataset.name, b.dataset.hex)));
      const def = r.kind === 'ash' ? r.finishes[7] : r.finishes[0];
      setFinish(def[0], def[1]);
    };
    if (instant || reduceMotion) return swap();
    gsap.to(card, { opacity: 0, y: 8, duration: 0.2, ease: 'power2.in', onComplete: () => { swap(); gsap.to(card, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' }); } });
  };
  tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setRange(+b.dataset.i); });
  tabs.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = (RANGES.indexOf(active) + (e.key === 'ArrowRight' ? 1 : RANGES.length - 1)) % RANGES.length;
    setRange(i); tabs.querySelectorAll('button')[i].focus();
  });
  setRange(0, true);
  ScrollTrigger.create({ trigger: '.ranges', start: 'top 60%', end: 'bottom 40%', onToggle: s => gsap.to({ v: inRanges }, { v: s.isActive ? 1 : 0, duration: 0.6, onUpdate() { inRanges = this.targets()[0].v; } }) });
}

// process rail
{
  const rail = document.getElementById('processRail'), bar = document.getElementById('stepBar'), now = document.getElementById('stepNow');
  const steps = [...rail.children]; steps[0].classList.add('is-on');
  gsap.to(rail, {
    x: () => -Math.max(0, rail.scrollWidth - innerWidth), ease: 'none',
    scrollTrigger: { trigger: '.process', start: 'top top', end: 'bottom bottom', scrub: reduceMotion ? true : 0.6, invalidateOnRefresh: true,
      onUpdate: s => { const n = Math.min(7, 1 + Math.round(Math.max(0, s.progress - 0.04) / 0.9 * 6)); now.textContent = String(n).padStart(2, '0'); bar.style.transform = `scaleX(${n / 7})`; steps.forEach((el, i) => el.classList.toggle('is-on', i === n - 1)); } },
  });
}

// hero copy steps aside as the light floods in
gsap.to('.hero__copy, .hero__scroll', { opacity: 0, y: -40, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top+=' + Math.round(innerHeight * 0.35) + ' top', end: 'top+=' + Math.round(innerHeight * 0.8) + ' top', scrub: true } });

// reveals
if (!reduceMotion) {
  document.querySelectorAll('.kicker, .h2, .body, .card, .pillars li, .mats li, .cta__title').forEach(el => {
    if (el.closest('.hero') || el.closest('.anatomy__pin') || el.closest('.statement') || el.closest('.process')) return;
    gsap.from(el, { y: 36, opacity: 0, duration: 1.1, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%' } });
  });
  gsap.from('.anatomy__copy', { x: -30, opacity: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: '.anatomy', start: 'top 60%' } });
}

/* ------------------- Range thumbnails, rendered live ------------------
   Each range is photographed in the studio with the real shutter model:
   one still with the louvres closed, one with them open (shown on hover). */
const THUMB = { eco: '#f4f3ee', classic: '#efe6d2', natural: '#e4ded0', prime: '#d6b388', deluxe: '#4a3326' };
function renderThumbs() {
  const links = [...document.querySelectorAll('.mats a')];
  if (!links.length) return;
  const W = 480, H = 600, prevPR = renderer.getPixelRatio(), prevMode = mode;
  const cam = new THREE.PerspectiveCamera(27, W / H, 0.05, 40);
  cam.position.set(X0 + 0.95, 1.3, 3.9); cam.lookAt(X0 - 0.02, 0.92, 0);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
  setMode('studio'); renderer.setPixelRatio(1.5); renderer.setSize(W, H, false);
  const g = studioShutter.group; g.rotation.y = -0.32; g.position.y = 1.02;
  const shot = () => { renderer.render(scene, cam); ctx.drawImage(renderer.domElement, 0, 0, W, H); return cv.toDataURL('image/jpeg', 0.88); };
  links.forEach((a, i) => {
    const r = RANGES[i], hex = Object.values(THUMB)[i];
    applyFinish(r, hex, false);
    poseShutter(studioShutter, { open: 0.04 }); const closed = shot();
    poseShutter(studioShutter, { open: 1 }); const opened = shot();
    const box = document.createElement('span'); box.className = 'thumb';
    box.innerHTML = `<img src="${closed}" alt="${r.name} shutter, louvres closed" /><img class="thumb__open" src="${opened}" alt="" aria-hidden="true" />`;
    a.querySelector('i')?.replaceWith(box);
  });
  applyFinish(active, activeHex, false);
  renderer.setPixelRatio(DPR); resize(); setMode(prevMode);
}

/* ------------------------------ Boot ---------------------------------- */
applyFinish(RANGES[0], PAINT[0][1], false);
setMode('room');
resize();

setLoad(0.7);
const loader = document.getElementById('loader');
(async () => {
  try { await renderer.compileAsync(scene, camera); } catch (_) {}
  
  try { renderThumbs(); } catch (e) { console.warn('thumbs', e); }
  if (CAPTURE && capQ.has('nobrand')) {
    // Brand-free recordings: logos become a neutral wordmark, brand words are dropped from copy
    for (const img of document.querySelectorAll('img[src*="vera-logo"]')) {
      const w = document.createElement('span');
      w.textContent = 'SHUTTERS 3D';
      w.style.cssText = `font:400 ${img.classList.contains('foot__logo') ? 34 : 22}px/1 var(--serif);letter-spacing:.22em;color:var(--ink);white-space:nowrap;display:inline-block`;
      img.replaceWith(w);
    }
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (const k of document.querySelectorAll('.kicker')) if (/New Zealand/i.test(k.textContent)) k.textContent = 'Interior shutters';
    for (let n; (n = tw.nextNode());) if (/VERA/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/VERA\s+/g, '').replace(/VERA/g, '');
  }
  if (CAPTURE) {
    // Recorder drives time: each step advances the 3D, GSAP and CSS animations by exactly dt.
    gsap.ticker.remove(gsap.updateRoot);
    let gT = gsap.ticker.time;
    window.__cap = {
      step(dt = 1 / 30) {
        gT += dt; gsap.updateRoot(gT);
        for (const a of document.getAnimations()) { a.pause(); a.currentTime = (a.currentTime || 0) + dt * 1000; }
        ScrollTrigger.update();
        frame(dt);
      },
    };
    loader.remove(); document.body.classList.remove('is-loading'); ScrollTrigger.refresh(); measure();
    frame(1 / 30); window.__capReady = true;
    return;
  }
  renderer.setAnimationLoop(() => frame());
  setLoad(1);
  await new Promise(r => setTimeout(r, reduceMotion ? 0 : 500));
  gsap.timeline()
    .to(loader, { opacity: 0, duration: reduceMotion ? 0.01 : 0.9, ease: 'power2.inOut' })
    .add(() => { loader.remove(); document.body.classList.remove('is-loading'); lenis && lenis.start(); ScrollTrigger.refresh(); measure(); })
    .from('.hero__title .line > span', { yPercent: 110, duration: 1.4, ease: 'expo.out', stagger: 0.1 }, '-=0.4')
    .from('.hero .reveal', { y: 22, opacity: 0, duration: 1, ease: 'power3.out', stagger: 0.08 }, '-=1.1')
    .from('.nav', { y: -24, opacity: 0, duration: 0.9, ease: 'power3.out' }, '-=1.2');
})();
