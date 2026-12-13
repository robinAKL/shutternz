import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { louvreSection, RAILS, LOUVRE_SPEC } from './rules.js';

/* =========================================================================
   The customer's window, to scale: a wall with a recess, the window behind
   it, tape-measure guides, and the shutter built from the derived config.
   All inputs are millimetres; the scene is in metres.
   ========================================================================= */

const FW = 0.038, FD = 0.045, SD = 0.03, TP = 0.0255, MH = 0.0726, GAP = 0.0026;
const mm = v => v / 1000;

function skyTexture() {
  const c = document.createElement('canvas'); c.width = 8; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#bcd6ea'); gr.addColorStop(0.55, '#e4eef2'); gr.addColorStop(0.56, '#b9c7a6'); gr.addColorStop(1, '#8fa57c');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createViewer(canvas, labelEl) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9e4dc);
  { const p = new THREE.PMREMGenerator(renderer), r = new RoomEnvironment(); scene.environment = p.fromScene(r, 0.04).texture; r.dispose(); p.dispose(); }
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  camera.position.set(0, 0, 5);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false; controls.enableDamping = true;
  controls.minPolarAngle = 1.15; controls.maxPolarAngle = 1.8;
  controls.minAzimuthAngle = -0.85; controls.maxAzimuthAngle = 0.85; controls.rotateSpeed = 0.5;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfc2, 0.9));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.4);
  sun.position.set(2.2, 3, 4.5); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 0.5, far: 14 });
  scene.add(sun);

  const M = {
    wall: new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.95 }),
    floor: new THREE.MeshStandardMaterial({ color: 0xc9b393, roughness: 0.7 }),
    joinery: new THREE.MeshStandardMaterial({ color: 0x74797c, roughness: 0.45, metalness: 0.5 }),
    glass: new THREE.MeshBasicMaterial({ map: skyTexture() }),
    shutter: new THREE.MeshStandardMaterial({ color: 0xf4f3ee, roughness: 0.5 }),
    hinge: new THREE.MeshStandardMaterial({ color: 0xd5d2cc, roughness: 0.4, metalness: 0.7 }),
    handle: new THREE.MeshStandardMaterial({ color: 0x2c3236, roughness: 0.4, metalness: 0.6 }),
  };
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
  const louvreGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 22).rotateZ(Math.PI / 2); // axis along X

  const room = new THREE.Group(), shutter = new THREE.Group(), guides = new THREE.Group();
  scene.add(room, shutter, guides);
  const box = (parent, mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(unitBox, mat); m.scale.set(w, h, d); m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  };
  const clear = g => { for (const c of [...g.children]) { g.remove(c); c.traverse(o => { if (o.geometry && ![unitBox, unitCyl, louvreGeo].includes(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); }); } };

  let model = null, pivots = [], insts = [], guideMap = {}, sig = '';
  let open = 0, openT = 0, tilt = 0.55, tiltT = 0.55, hi = null, azGoal = null;
  const dummy = new THREE.Object3D();

  function buildRoom(m) {
    clear(room);
    const ow = mm(m.ow), oh = mm(m.oh), dep = Math.max(0.03, mm(m.depth));
    const ww = ow + 7, top = oh / 2 + 0.55, bot = -oh / 2 - 0.85;
    const s = new THREE.Shape(); s.moveTo(-ww / 2, bot); s.lineTo(ww / 2, bot); s.lineTo(ww / 2, top); s.lineTo(-ww / 2, top); s.closePath();
    const h = new THREE.Path(); h.moveTo(-ow / 2, -oh / 2); h.lineTo(-ow / 2, oh / 2); h.lineTo(ow / 2, oh / 2); h.lineTo(ow / 2, -oh / 2); h.closePath();
    s.holes.push(h);
    const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: dep, bevelEnabled: false }), M.wall);
    wall.position.z = -dep; wall.receiveShadow = true; wall.castShadow = true; room.add(wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ww, 6), M.floor);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, bot, 3); floor.receiveShadow = true; room.add(floor);
    box(room, M.wall, ww, 0.1, 0.014, 0, bot + 0.05, 0.007); // skirting
    // the window itself, at the back of the recess
    const zj = -dep - 0.02, j = 0.045;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(ow + 0.1, oh + 0.1), M.glass); glass.position.z = zj - 0.02; room.add(glass);
    for (const sx of [-1, 1]) box(room, M.joinery, j, oh, 0.04, sx * (ow / 2 - j / 2), 0, zj);
    for (const sy of [-1, 1]) box(room, M.joinery, ow, j, 0.04, 0, sy * (oh / 2 - j / 2), zj);
    if (ow > 0.9) box(room, M.joinery, j, oh, 0.04, 0, 0, zj);
    if (m.handleMm) {
      const p = mm(m.handleMm), hx = ow > 0.9 ? 0 : ow / 2 - j / 2;
      const hd = box(room, M.handle, 0.028, 0.13, p, hx, -oh * 0.12, -dep + p / 2);
      if (m.clash) hd.material = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 });
    }
  }

  function buildGuides(m) {
    clear(guides); guideMap = {};
    const ow = mm(m.ow), oh = mm(m.oh), dep = Math.max(0.03, mm(m.depth)), z = 0.004, e = 0.07;
    const defs = {
      'widths.0': [[-ow / 2, oh / 2 - e, z], [ow / 2, oh / 2 - e, z]],
      'widths.1': [[-ow / 2, 0, z], [ow / 2, 0, z]],
      'widths.2': [[-ow / 2, -oh / 2 + e, z], [ow / 2, -oh / 2 + e, z]],
      'heights.0': [[-ow / 2 + e, -oh / 2, z], [-ow / 2 + e, oh / 2, z]],
      'heights.1': [[0, -oh / 2, z], [0, oh / 2, z]],
      'heights.2': [[ow / 2 - e, -oh / 2, z], [ow / 2 - e, oh / 2, z]],
      'diags.0': [[-ow / 2, oh / 2, z], [ow / 2, -oh / 2, z]],
      'diags.1': [[ow / 2, oh / 2, z], [-ow / 2, -oh / 2, z]],
      'depth': [[ow / 2 - 0.006, 0, 0], [ow / 2 - 0.006, 0, -dep]],
      'handleMm': [[ow > 0.9 ? 0.03 : ow / 2 - 0.06, -oh * 0.12, -dep], [ow > 0.9 ? 0.03 : ow / 2 - 0.06, -oh * 0.12, -dep + mm(m.handleMm || 40)]],
    };
    const up = new THREE.Vector3(0, 1, 0);
    for (const [key, [a, b]] of Object.entries(defs)) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A);
      const mat = new THREE.MeshBasicMaterial({ color: 0x354552, transparent: true, opacity: 0.22, depthTest: false });
      const g = new THREE.Group(); g.renderOrder = 10;
      const line = new THREE.Mesh(unitCyl, mat); line.renderOrder = 10;
      line.position.copy(A).addScaledVector(dir, 0.5);
      line.quaternion.setFromUnitVectors(up, dir.clone().normalize());
      line.scale.set(0.005, dir.length(), 0.005); g.add(line);
      for (const p of [A, B]) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), mat); s.position.copy(p); s.renderOrder = 10; g.add(s); }
      guides.add(g);
      guideMap[key] = { g, line, mat, mid: line.position.clone(), len: dir.length() };
    }
    paintGuides();
  }
  function paintGuides() {
    for (const [key, o] of Object.entries(guideMap)) {
      const on = key === hi, filled = model && model.filled.includes(key);
      const extra = key === 'handleMm' || key === 'depth';
      o.g.visible = on || (model.showGuides && (!extra || filled) && !(key === 'handleMm' && !model.handleMm));
      o.mat.color.set(on ? 0xc8571f : 0x354552);
      o.mat.opacity = on ? 1 : filled ? 0.5 : 0.2;
      o.line.scale.x = o.line.scale.z = on ? 0.011 : 0.005;
    }
  }

  function buildShutter(m) {
    clear(shutter); pivots = []; insts = [];
    shutter.visible = m.showShutter;
    const fw = mm(m.fw), fh = mm(m.fh), inside = m.fit === 'inside';
    shutter.position.z = inside ? -FD / 2 - 0.001 : FD / 2;
    M.shutter.color.set(m.hex); M.shutter.roughness = m.stained ? 0.45 : 0.55;
    M.hinge.color.set(m.hinge === 'stainless' ? 0xe6e8ea : m.stained ? 0xb59a6c : 0xd5d2cc);
    for (const s of [-1, 1]) {
      box(shutter, M.shutter, FW, fh, FD, s * (fw / 2 - FW / 2), 0, 0);
      box(shutter, M.shutter, fw - 2 * FW, FW, FD, 0, s * (fh / 2 - FW / 2), 0);
      if (m.frame === 'Z' && inside) { // the lip that sits on the wall face and hides the gap
        box(shutter, M.shutter, 0.042, fh + 0.064, 0.007, s * (fw / 2 + 0.011), 0, FD / 2 + 0.0045);
        box(shutter, M.shutter, fw + 0.064, 0.042, 0.007, 0, s * (fh / 2 + 0.011), FD / 2 + 0.0045);
      }
    }
    const n = m.hinges.length, iw = fw - 2 * FW, ih = fh - 2 * FW;
    // Panels and T-posts where the rules put them (posts as the customer marked them; 2.6 mm gaps).
    const boxes = m.panelBoxes || Array.from({ length: n }, (_, i) => ({ x: m.fw * 0.03 + i * m.fw * 0.94 / n, w: m.fw * 0.94 / n }));
    const bw = mm(m.louvre);
    const mids = m.midrails.map(y => mm(y) - fh / 2).sort((a, b) => a - b);
    // Sections between fixed edges (panel ends, mid rails); top and bottom rails take up what the louvres leave.
    const edges = [-ih / 2, ...mids.flatMap(y => [y - MH / 2, y + MH / 2]), ih / 2];
    // A section between two mid rails has no rail to take up the rest, so the factory nudges the
    // upper mid rail down until the louvres fit exactly; the top section takes up the difference.
    for (let i = 2; i < edges.length - 2; i += 2) {
      const L = louvreSection((edges[i + 1] - edges[i]) * 1000, m.louvre);
      if (!L.count) continue;
      const snug = ((L.count - 1) * L.pitch + 2 * LOUVRE_SPEC[m.louvre].clear) / 1000, shift = edges[i + 1] - edges[i] - snug;
      for (let j = i + 1; j < edges.length - 1; j++) edges[j] -= shift;
    }
    const sections = [];
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i], b = edges[i + 1], railStart = i === 0, railEnd = i === edges.length - 2;
      const L = louvreSection((b - a) * 1000, m.louvre, { railStart, railEnd, minRail: Math.min(RAILS.min, ih * 120) });
      const lo = a + (railStart ? L.rail / 1000 : 0), hi = b - (railEnd ? L.rail / 1000 : 0);
      sections.push({ a, b, lo, hi, centres: L.centres.map(c => a + c / 1000), rail: L.rail / 1000, railStart, railEnd });
    }
    m.hinges.forEach((hinge, i) => {
      const dir = hinge === 'L' ? 1 : -1;
      const x = -fw / 2 + mm(boxes[i].x), pw = mm(boxes[i].w), pv = pw;
      const SW = Math.min(0.0508, pv * 0.2), len = pv - 2 * SW - 0.002;
      const pivot = new THREE.Group(); pivot.position.set(hinge === 'L' ? x : x + pw, 0, 0); shutter.add(pivot);
      const cx = dir * pw / 2;
      for (const s of [-1, 1]) {
        box(pivot, M.shutter, SW, ih - 0.004, SD, cx + s * (pv / 2 - SW / 2), 0, 0);
      }
      for (const sec of sections) {
        if (sec.railStart) box(pivot, M.shutter, pv - 2 * SW, sec.rail, SD * 0.94, cx, -ih / 2 + sec.rail / 2 + 0.002, 0);
        if (sec.railEnd) box(pivot, M.shutter, pv - 2 * SW, sec.rail, SD * 0.94, cx, ih / 2 - sec.rail / 2 - 0.002, 0);
      }
      for (let j = 1; j < edges.length - 1; j += 2) box(pivot, M.shutter, pv - 2 * SW, MH, SD * 0.94, cx, edges[j] + MH / 2, 0);
      const bases = [];
      for (const { lo, hi, centres } of sections) {
        bases.push(...centres);
        const k = centres.length, mid = (lo + hi) / 2;
        if (k && m.rod === 'Front Centre') box(pivot, M.shutter, 0.012, hi - lo - 0.03, 0.008, cx, mid, SD / 2 + 0.014);
        if (k && m.rod === 'Front Side') box(pivot, M.shutter, 0.012, hi - lo - 0.03, 0.008, cx + dir * (len / 2 - 0.035), mid, SD / 2 + 0.014);
      }
      if (bases.length && len > 0.02) {
        const inst = new THREE.InstancedMesh(louvreGeo, M.shutter, bases.length);
        inst.castShadow = inst.receiveShadow = true; inst.frustumCulled = false; pivot.add(inst);
        insts.push({ inst, bases, cx, len, bw });
      }
      if (m.hinge !== 'hidden') {
        const k = ih > 1.4 ? 3 : 2;
        for (let q = 0; q < k; q++) {
          const hk = new THREE.Mesh(unitCyl, M.hinge); hk.scale.set(0.014, 0.075, 0.014);
          hk.position.set(0, -ih / 2 + 0.15 + q * ((ih - 0.3) / (k - 1)), SD / 2 + 0.002); pivot.add(hk);
        }
      }
      pivots.push({ pivot, dir, fold: false });
    });
    for (const t of m.tposts || []) box(shutter, M.shutter, TP, ih, SD, -fw / 2 + mm(t), 0, 0);
    // Bi-folds: a folding panel hangs from the panel beside it, so it moves with it.
    (m.foldTo || []).forEach((j, i) => {
      if (j === null || j === undefined || !pivots[j]) return;
      const child = pivots[i].pivot, parent = pivots[j].pivot;
      child.position.x -= parent.position.x; parent.add(child); pivots[i].fold = true;
    });
    poseLouvres();
  }
  function poseLouvres() {
    for (const { inst, bases, cx, len, bw } of insts) {
      bases.forEach((y, k) => {
        dummy.position.set(cx, y, 0); dummy.rotation.set(tilt * 1.4, 0, 0); dummy.scale.set(len, bw, 0.011);
        dummy.updateMatrix(); inst.setMatrixAt(k, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
    }
  }

  function frameCamera() {
    if (!model) return;
    const w = Math.max(mm(model.ow), mm(model.fw)) / 2 + 0.42, h = Math.max(mm(model.oh), mm(model.fh)) / 2 + 0.42;
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(h / t, w / (t * camera.aspect));
    const off = camera.position.clone().sub(controls.target).setLength(dist);
    camera.position.copy(controls.target).add(off);
    controls.minDistance = dist * 0.45; controls.maxDistance = dist * 1.5;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); frameCamera();
  }
  new ResizeObserver(resize).observe(canvas);

  const v = new THREE.Vector3();
  function loop() {
    requestAnimationFrame(loop);
    if (Math.abs(openT - open) > 0.001) { open += (openT - open) * 0.09; for (const { pivot, dir, fold } of pivots) pivot.rotation.y = fold ? dir * open * 3.0 : -dir * open * 1.75; }
    if (Math.abs(tiltT - tilt) > 0.001) { tilt += (tiltT - tilt) * 0.15; poseLouvres(); }
    if (azGoal !== null) {
      const az = controls.getAzimuthalAngle(), next = az + (azGoal - az) * 0.08;
      const off = camera.position.clone().sub(controls.target), r = Math.hypot(off.x, off.z);
      camera.position.set(controls.target.x + Math.sin(next) * r, camera.position.y, controls.target.z + Math.cos(next) * r);
      if (Math.abs(azGoal - next) < 0.005) azGoal = null;
    }
    controls.update();
    renderer.render(scene, camera);
    const g = hi && guideMap[hi];
    if (g && g.g.visible && labelEl.textContent) {
      v.copy(g.mid).project(camera);
      labelEl.style.transform = `translate(-50%,-50%) translate(${(v.x + 1) / 2 * canvas.clientWidth}px, ${(1 - v.y) / 2 * canvas.clientHeight}px)`;
      labelEl.hidden = false;
    } else labelEl.hidden = true;
  }
  controls.addEventListener('start', () => { azGoal = null; });
  resize(); loop();

  return {
    update(m) {
      const s = JSON.stringify(m);
      if (s === sig) return; sig = s;
      const resized = !model || model.ow !== m.ow || model.oh !== m.oh || model.fw !== m.fw || model.fh !== m.fh;
      model = m;
      buildRoom(m); buildGuides(m); buildShutter(m);
      for (const { pivot, dir, fold } of pivots) pivot.rotation.y = fold ? dir * open * 3.0 : -dir * open * 1.75;
      if (resized) frameCamera();
    },
    highlight(key, text) {
      hi = key; labelEl.textContent = text || '';
      if (model) paintGuides();
      azGoal = key === 'depth' || key === 'handleMm' ? -0.75 : key ? 0 : azGoal;
    },
    setOpen(o) { openT = o; },
    setTilt(t) { tiltT = t; },
    lookFront() { azGoal = 0; },
  };
}
