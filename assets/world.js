// Batcave Gaming Lounge world: one fixed WebGL scene behind the page. The camera flies along a path keyed to the
// page's sections as you scroll; every model is built from code (no downloads), lit by a studio
// environment and finished with bloom.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const J = window.JOYPIT || (window.JOYPIT = { station: 0, mouse: { x: 0, y: 0 } });
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pctEl = document.getElementById("loadPct");
const setPct = (p) => { if (pctEl) pctEl.textContent = Math.round(p); };
const finish = () => {
  document.getElementById("loader")?.classList.add("done");
  if (!J.started) { J.started = true; J.start && J.start(); }
};

/* ---------- device quality tier ----------
   0 = low (2-4 GB phones, old iPhones, data saver), 1 = medium (most phones/tablets, 4-core laptops), 2 = high.
   A live frame-rate check below lowers quality further if the device still struggles. ?quality=low|medium|high forces a tier. */
const nav = navigator, mem = nav.deviceMemory || 8, cores = nav.hardwareConcurrency || 8;
const coarse = matchMedia("(pointer: coarse)").matches;
const conn = nav.connection || {};
const slowNet = !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "");
const oldIOS = (() => { const m = nav.userAgent.match(/OS (\d+)_\d+(?:_\d+)? like Mac OS X/); return m && +m[1] < 16; })();
let TIER = (mem <= 2 || cores <= 2 || slowNet || oldIOS) ? 0 : (mem <= 4 || cores <= 4 || coarse) ? 1 : 2;
const forced = new URLSearchParams(location.search).get("quality");
if (forced) TIER = { low: 0, medium: 1, high: 2 }[forced] ?? TIER;
if (coarse && mem <= 4) TIER = Math.min(TIER, 0);
J.tier = TIER;
document.documentElement.dataset.tier = TIER;
const Q = [
  { pr: 1.0, stars: 450, dust: 220, oct: 2, seg: 2, bloom: 0, sky: [24, 14], physical: false },
  { pr: 1.25, stars: 900, dust: 450, oct: 3, seg: 3, bloom: 4, sky: [36, 22], physical: false },
  { pr: 1.6, stars: 1600, dust: 900, oct: 5, seg: 4, bloom: 2, sky: [48, 32], physical: true },
][TIER];

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("world"), antialias: false, powerPreference: TIER === 2 ? "high-performance" : "default", stencil: false });
} catch (e) {
  document.body.classList.add("no-webgl");
  finish();
}

if (renderer) {
  const isMobile = () => innerWidth < 700;
  let prScale = 1;
  const pixelRatio = () => Math.min(devicePixelRatio, Q.pr) * prScale;
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  setPct(15);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05040b);
  scene.fog = new THREE.FogExp2(0x05040b, 0.028);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(0, 2, 9);

  /* ---------- material helpers ---------- */
  const neon = (c, k = 2.6) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
  const plastic = (c, r = 0.32, m = 0.05) => Q.physical ? new THREE.MeshPhysicalMaterial({ color: c, roughness: r, metalness: m, clearcoat: 0.8, clearcoatRoughness: 0.25 }) : new THREE.MeshStandardMaterial({ color: c, roughness: r * 0.85, metalness: m });
  const metal = (c, r = 0.25) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 1 });
  const RB = (w, h, d, r = 0.06) => new RoundedBoxGeometry(w, h, d, Q.seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
  const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
  const C = { pink: 0xff2e88, cyan: 0x22e6ff, lime: 0xb6ff3b, yellow: 0xffd23b, blue: 0x3d8bff, orange: 0xff6a3d };

  /* ---------- lights ---------- */
  scene.add(new THREE.AmbientLight(0xffffff, 0.18));
  scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x220814, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); scene.add(key, key.target);
  const lp = new THREE.PointLight(C.pink, 60, 26, 2), lc = new THREE.PointLight(C.cyan, 60, 26, 2);
  scene.add(lp, lc);

  /* ---------- world: neon grid floor, pillars, arches, stars ---------- */
  const floorMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW; uniform float uT; uniform vec3 uCam;
      float grid(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main(){
        vec2 p = vW.xz + vec2(0.0, uT * 1.6);
        float a = grid(p, 2.0), b = grid(p, 10.0);
        vec3 col = vec3(0.13, 0.9, 1.0) * a * 0.45 + vec3(1.0, 0.18, 0.53) * b * 1.4;
        float fade = exp(-distance(vW.xz, uCam.xz) * 0.035);
        gl_FragColor = vec4(col * fade * 1.4, 1.0);
      }`,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 360), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -130);
  scene.add(floor);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(260, 360), new THREE.MeshStandardMaterial({ color: 0x07060f, roughness: 0.35, metalness: 0.6 }));
  under.rotation.x = -Math.PI / 2; under.position.set(0, -0.01, -130); scene.add(under);

  // pillars with neon strips, instanced
  const pillarZ = []; for (let z = 14; z > -250; z -= 16) pillarZ.push(z);
  const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 14, 1.1), plastic(0x0d0c18, 0.5, 0.4), pillarZ.length * 2);
  const stripP = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 14, 0.08), neon(C.pink, 2.2), pillarZ.length * 2);
  const stripC = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 14, 0.08), neon(C.cyan, 2.2), pillarZ.length * 2);
  const m4 = new THREE.Matrix4();
  pillarZ.forEach((z, i) => [-15, 15].forEach((x, k) => {
    const n = i * 2 + k, s = Math.sign(x);
    m4.makeTranslation(x, 7, z); pillars.setMatrixAt(n, m4);
    m4.makeTranslation(x - s * 0.56, 7, z + 0.56); (i % 2 ? stripC : stripP).setMatrixAt(n, m4);
    m4.makeTranslation(x - s * 0.56, 7, z - 0.56); (i % 2 ? stripP : stripC).setMatrixAt(n, m4);
  }));
  scene.add(pillars, stripP, stripC);

  // neon arches the camera flies through
  const arches = [];
  [-16, -50, -80, -110, -134, -164, -194].forEach((z, i) => {
    const a = new THREE.Mesh(new THREE.TorusGeometry(11, 0.06, 8, 120, Math.PI), neon(i % 2 ? C.cyan : C.pink, 2.4));
    a.position.set(0, 0, z); scene.add(a); arches.push(a);
  });

  // stars
  const starN = Q.stars, sp = new Float32Array(starN * 3);
  for (let i = 0; i < starN; i++) { sp[i * 3] = (Math.random() - 0.5) * 180; sp[i * 3 + 1] = 3 + Math.random() * 70; sp[i * 3 + 2] = 30 - Math.random() * 300; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x9fdcff, size: 0.12, transparent: true, opacity: 0.85, depthWrite: false }));
  scene.add(stars);
  setPct(35);


  /* ---------- 4D sky: drifting nebula, aurora curtains, depth dust ---------- */
  scene.background = null;
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, defines: { OCT: Q.oct },
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vD; uniform float uT;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
      float n(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x), mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x), f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x), mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x), f.y), f.z); }
      float fbm(vec3 p){ float v = 0.0, a = 0.5; for (int k = 0; k < OCT; k++){ v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vD);
        float up = clamp(d.y, -0.2, 1.0);
        vec3 col = mix(vec3(0.012,0.008,0.035), vec3(0.03,0.01,0.08), smoothstep(-0.1, 0.8, up));
        float neb = fbm(d * 3.0 + vec3(uT * 0.015, 0.0, uT * 0.01));
        float neb2 = fbm(d * 6.0 - vec3(0.0, uT * 0.02, 0.0));
        col += vec3(0.85,0.12,0.45) * pow(neb, 3.0) * 0.9 * smoothstep(0.0, 0.5, up);
        col += vec3(0.05,0.55,0.9) * pow(neb2, 4.0) * 0.55 * smoothstep(0.05, 0.6, up);
        // aurora curtains near the horizon
        float a = sin(d.x * 9.0 + uT * 0.25 + fbm(d * 4.0 + uT * 0.05) * 6.0);
        float band = smoothstep(0.08, 0.22, up) * (1.0 - smoothstep(0.3, 0.55, up));
        col += mix(vec3(0.1,1.0,0.6), vec3(0.2,0.6,1.0), d.x * 0.5 + 0.5) * pow(max(a, 0.0), 6.0) * band * 0.9;
        // twinkling star field
        vec3 g = floor(d * 380.0); float s = h(g);
        col += vec3(0.9,0.95,1.0) * step(0.9975, s) * (0.6 + 0.4 * sin(uT * 3.0 + s * 50.0)) * smoothstep(0.0, 0.2, up);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(320, Q.sky[0], Q.sky[1]), skyMat);
  scene.add(sky);
  scene.fog.color.set(0x07051a);

  // soft bokeh dust along the whole flight path
  const dustTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d");
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const dN = Q.dust, dP = new Float32Array(dN * 3), dC = new Float32Array(dN * 3);
  const dCols = [new THREE.Color(C.pink), new THREE.Color(C.cyan), new THREE.Color(C.yellow), new THREE.Color(0xffffff)];
  for (let i = 0; i < dN; i++) {
    dP[i * 3] = (Math.random() - 0.5) * 34; dP[i * 3 + 1] = Math.random() * 14; dP[i * 3 + 2] = 14 - Math.random() * 230;
    const c = dCols[i % 4]; dC[i * 3] = c.r; dC[i * 3 + 1] = c.g; dC[i * 3 + 2] = c.b;
  }
  const dG = new THREE.BufferGeometry(); dG.setAttribute("position", new THREE.BufferAttribute(dP, 3)); dG.setAttribute("color", new THREE.BufferAttribute(dC, 3));
  const dust = new THREE.Points(dG, new THREE.PointsMaterial({ size: 0.35, map: dustTex, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(dust);

  /* ---------- 1. hero: the controller ---------- */
  function controllerShape() {
    const s = new THREE.Shape();
    s.moveTo(-1.2, 0.62);
    s.bezierCurveTo(-0.6, 0.78, 0.6, 0.78, 1.2, 0.62);
    s.bezierCurveTo(1.95, 0.52, 2.25, -0.2, 2.15, -0.92);
    s.bezierCurveTo(2.08, -1.55, 1.6, -1.75, 1.28, -1.32);
    s.bezierCurveTo(1.0, -0.92, 0.6, -0.62, 0, -0.62);
    s.bezierCurveTo(-0.6, -0.62, -1.0, -0.92, -1.28, -1.32);
    s.bezierCurveTo(-1.6, -1.75, -2.08, -1.55, -2.15, -0.92);
    s.bezierCurveTo(-2.25, -0.2, -1.95, 0.52, -1.2, 0.62);
    return s;
  }
  const padShape = controllerShape();
  const padGeo = new THREE.ExtrudeGeometry(padShape, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelSegments: 8, curveSegments: 40 });
  padGeo.translate(0, 0.25, -0.25); padGeo.computeVertexNormals();
  function buildController() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(padGeo, plastic(0x14131f, 0.28, 0.25)));
    const pts = padShape.getSpacedPoints(160).map((p) => new THREE.Vector3(p.x * 0.985, p.y * 0.985 + 0.25, 0.43));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 220, 0.028, 8, true), neon(C.pink, 3)));
    // face buttons
    const btn = new THREE.CylinderGeometry(0.13, 0.13, 0.12, 32); btn.rotateX(Math.PI / 2);
    [[0, 0.28, C.cyan], [0.28, 0, C.pink], [0, -0.28, C.lime], [-0.28, 0, C.yellow]].forEach(([x, y, c]) => g.add(mesh(btn, neon(c, 2.2), 1.28 + x, 0.2 + y, 0.45)));
    // d-pad
    const dm = plastic(0x2a2840, 0.4);
    g.add(mesh(RB(0.58, 0.18, 0.12, 0.04), dm, -1.28, 0.2, 0.45), mesh(RB(0.18, 0.58, 0.12, 0.04), dm, -1.28, 0.2, 0.45));
    // sticks
    const base = new THREE.CylinderGeometry(0.24, 0.26, 0.12, 40); base.rotateX(Math.PI / 2);
    const cap = new THREE.CylinderGeometry(0.2, 0.2, 0.14, 40); cap.rotateX(Math.PI / 2);
    [-0.58, 0.58].forEach((x) => {
      g.add(mesh(base, plastic(0x0a0a12, 0.5), x, -0.25, 0.44));
      g.add(mesh(cap, plastic(0x2a2840, 0.35), x, -0.25, 0.56));
      g.add(mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 48), neon(C.cyan, 2.4), x, -0.25, 0.64));
    });
    // light bar + centre buttons
    g.add(mesh(RB(0.9, 0.08, 0.06, 0.03), neon(C.cyan, 2.8), 0, 0.82, 0.32));
    g.add(mesh(RB(0.16, 0.08, 0.06, 0.03), plastic(0x2a2840), -0.32, 0.3, 0.44), mesh(RB(0.16, 0.08, 0.06, 0.03), plastic(0x2a2840), 0.32, 0.3, 0.44));
    // triggers
    g.add(mesh(RB(0.8, 0.22, 0.42, 0.08), plastic(0x1e1d2c), -1.25, 0.86, -0.1), mesh(RB(0.8, 0.22, 0.42, 0.08), plastic(0x1e1d2c), 1.25, 0.86, -0.1));
    return g;
  }
  const hero = new THREE.Group();
  const pad = buildController();
  hero.add(pad);
  const halo = mesh(new THREE.TorusGeometry(3.1, 0.03, 8, 160), neon(C.cyan, 2), 0, 0, -0.6); hero.add(halo);
  const halo2 = mesh(new THREE.TorusGeometry(3.5, 0.015, 8, 160), neon(C.pink, 2), 0, 0, -0.9); hero.add(halo2);
  // floating neon shapes around the controller
  const floaters = [];
  const fGeo = [new THREE.IcosahedronGeometry(0.28, 0), new THREE.OctahedronGeometry(0.3, 0), new THREE.TorusGeometry(0.22, 0.06, 12, 32), new THREE.BoxGeometry(0.36, 0.36, 0.36)];
  for (let i = 0; i < 10; i++) {
    const c = [C.cyan, C.pink, C.lime, C.yellow][i % 4];
    const m = new THREE.Mesh(fGeo[i % 4], i % 3 ? neon(c, 2) : new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2), wireframe: true, toneMapped: false }));
    const a = (i / 10) * Math.PI * 2, r = 3.4 + (i % 3) * 0.5;
    m.userData = { a, r, y: Math.sin(i * 2.1) * 1.6, s: 0.25 + (i % 4) * 0.08 };
    hero.add(m); floaters.push(m);
  }
  scene.add(hero);
  setPct(50);

  /* ---------- 2. stations: six consoles on a turning ring ---------- */
  const ST_CENTER = new THREE.Vector3(0, 0, -36), ST_R = 5.4;
  const ring = new THREE.Group(); ring.position.copy(ST_CENTER); scene.add(ring);
  const ringColors = [C.blue, C.lime, C.pink, C.cyan, C.yellow, C.orange];

  function screenTexture(a, b, label) {
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 288;
    const x = cv.getContext("2d");
    const gr = x.createLinearGradient(0, 0, 512, 288); gr.addColorStop(0, a); gr.addColorStop(1, b);
    x.fillStyle = gr; x.fillRect(0, 0, 512, 288);
    x.strokeStyle = "rgba(255,255,255,.18)"; x.lineWidth = 1;
    for (let i = 0; i < 512; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 288); x.stroke(); }
    for (let j = 0; j < 288; j += 32) { x.beginPath(); x.moveTo(0, j); x.lineTo(512, j); x.stroke(); }
    x.fillStyle = "#fff"; x.font = "900 64px Orbitron, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    x.shadowColor = "rgba(255,255,255,.8)"; x.shadowBlur = 24; x.fillText(label, 256, 144);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const screenMat = (a, b, label) => new THREE.MeshBasicMaterial({ map: screenTexture(a, b, label), toneMapped: false, color: new THREE.Color(1.35, 1.35, 1.35) });

  function ps5() {
    const g = new THREE.Group();
    g.add(mesh(RB(0.34, 1.7, 0.92, 0.05), plastic(0x0b0b10, 0.25), 0, 1.2, 0));
    [-1, 1].forEach((s) => {
      const p = mesh(RB(0.08, 1.9, 1.06, 0.035), plastic(0xb9bcc6, 0.35), s * 0.23, 1.22, 0); p.rotation.z = s * 0.06; g.add(p);
      g.add(mesh(new THREE.BoxGeometry(0.02, 1.55, 0.02), neon(C.blue, 3), s * 0.185, 1.2, 0.47));
    });
    return g;
  }
  function xbox() {
    const g = new THREE.Group();
    g.add(mesh(RB(0.95, 1.65, 0.95, 0.06), plastic(0x101012, 0.4), 0, 1.15, 0));
    const top = mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.03, 48), plastic(0x050506, 0.7), 0, 1.98, 0); g.add(top);
    const gl = mesh(new THREE.TorusGeometry(0.36, 0.02, 8, 64), neon(0x10ff60, 2.6), 0, 1.99, 0); gl.rotation.x = Math.PI / 2; g.add(gl);
    g.add(mesh(new THREE.CircleGeometry(0.05, 24), neon(0xffffff, 2), -0.32, 1.85, 0.481));
    return g;
  }
  function nswitch() {
    const g = new THREE.Group(), t = new THREE.Group();
    t.add(mesh(RB(1.25, 0.74, 0.09, 0.04), plastic(0x15151a, 0.3)));
    t.add(mesh(new THREE.PlaneGeometry(1.08, 0.6), screenMat("#ff3c28", "#22e6ff", "PLAY"), 0, 0, 0.047));
    t.add(mesh(RB(0.28, 0.74, 0.12, 0.11), plastic(0x00b4ff, 0.3), -0.77, 0, 0));
    t.add(mesh(RB(0.28, 0.74, 0.12, 0.11), plastic(0xff3c28, 0.3), 0.77, 0, 0));
    t.position.y = 1.35; t.rotation.x = -0.12; g.add(t);
    g.add(mesh(RB(1.05, 0.62, 0.32, 0.06), plastic(0x0e0e12, 0.4), 0, 0.72, -0.12));
    return g;
  }
  function pc() {
    const g = new THREE.Group();
    g.add(mesh(RB(1.9, 1.1, 0.07, 0.03), plastic(0x0c0c10, 0.3), -0.25, 1.55, 0));
    g.add(mesh(new THREE.PlaneGeometry(1.78, 0.98), screenMat("#22e6ff", "#ff2e88", "240 Hz"), -0.25, 1.55, 0.037));
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 16), metal(0x666a77), -0.25, 0.78, -0.06));
    g.add(mesh(RB(0.6, 0.04, 0.32, 0.015), metal(0x555866), -0.25, 0.33, -0.02));
    g.add(mesh(RB(1.1, 0.04, 0.34, 0.015), plastic(0x111116), -0.25, 0.34, 0.62));
    g.add(mesh(new THREE.BoxGeometry(1.12, 0.012, 0.36), neon(C.cyan, 1.8), -0.25, 0.315, 0.62));
    const tower = new THREE.Group();
    tower.add(mesh(RB(0.5, 1.1, 0.9, 0.04), plastic(0x0b0b10, 0.35)));
    [[0.3, C.pink], [0, C.cyan], [-0.3, C.lime]].forEach(([y, c]) => tower.add(mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 40), neon(c, 2.6), 0, y, 0.46)));
    tower.position.set(1.15, 0.86, -0.1); g.add(tower);
    return g;
  }
  function vr() {
    const g = new THREE.Group(), h = new THREE.Group();
    h.add(mesh(RB(1.0, 0.56, 0.52, 0.2), plastic(0xf2f3f6, 0.3)));
    h.add(mesh(RB(0.92, 0.48, 0.06, 0.16), plastic(0x08080c, 0.08, 0.3), 0, 0, 0.26));
    h.add(mesh(new THREE.BoxGeometry(0.7, 0.03, 0.02), neon(C.cyan, 2.4), 0, -0.12, 0.3));
    const strap = mesh(new THREE.TorusGeometry(0.52, 0.05, 10, 60), plastic(0x2a2a30, 0.6), 0, 0.05, -0.28); strap.rotation.x = Math.PI / 2; strap.scale.set(1, 1.15, 1); h.add(strap);
    h.position.y = 1.45; g.add(h);
    [-0.72, 0.72].forEach((x) => {
      const c = new THREE.Group();
      c.add(mesh(new THREE.TorusGeometry(0.17, 0.035, 10, 40), plastic(0xf2f3f6, 0.3)));
      c.add(mesh(new THREE.TorusGeometry(0.17, 0.008, 6, 40), neon(C.cyan, 2.4), 0, 0, 0.03));
      c.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.42, 16), plastic(0xf2f3f6, 0.3), 0, -0.3, 0));
      c.position.set(x, 0.85, 0.2); c.rotation.z = x > 0 ? -0.3 : 0.3; g.add(c);
    });
    return g;
  }
  function wheel() {
    const g = new THREE.Group();
    g.add(mesh(RB(0.75, 0.38, 0.6, 0.06), plastic(0x0f0f14, 0.4), 0, 0.52, -0.15));
    const w = new THREE.Group();
    w.add(mesh(new THREE.TorusGeometry(0.6, 0.075, 16, 80), plastic(0x121216, 0.55)));
    w.add(mesh(new THREE.TorusGeometry(0.6, 0.012, 6, 80), neon(C.orange, 2.6), 0, 0, 0.07));
    [0, 2.2, -2.2].forEach((a) => { const s = mesh(new THREE.BoxGeometry(0.08, 0.55, 0.05), metal(0x8a8f9c), 0, 0, 0); s.rotation.z = a; s.position.set(Math.sin(a) * -0.28, Math.cos(a) * 0.28, 0); w.add(s); });
    const hub = mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 32), plastic(0x1a1a20, 0.3)); hub.rotation.x = Math.PI / 2; w.add(hub);
    w.add(mesh(new THREE.CircleGeometry(0.08, 24), neon(C.orange, 2.4), 0, 0, 0.065));
    [-1, 1].forEach((s) => w.add(mesh(RB(0.08, 0.36, 0.03, 0.012), metal(0xc4c8d2), s * 0.32, 0.05, -0.12)));
    w.position.set(0, 1.25, 0.25); w.rotation.x = -0.25; g.add(w);
    return g;
  }
  const builders = [ps5, xbox, nswitch, pc, vr, wheel];
  const stands = [];
  builders.forEach((b, i) => {
    const a = (i / 6) * Math.PI * 2;
    const st = new THREE.Group();
    st.position.set(Math.sin(a) * ST_R, 0, Math.cos(a) * ST_R); st.rotation.y = a;
    st.add(mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 64), metal(0x15141f, 0.4), 0, 0.15, 0));
    const rg = mesh(new THREE.TorusGeometry(1.32, 0.035, 8, 96), neon(ringColors[i], 2.4), 0, 0.31, 0); rg.rotation.x = Math.PI / 2; st.add(rg);
    const beam = mesh(new THREE.CylinderGeometry(1.25, 1.25, 4.5, 48, 1, true), new THREE.MeshBasicMaterial({ color: ringColors[i], transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 2.55, 0);
    st.add(beam);
    const model = b(); st.add(model);
    ring.add(st);
    stands.push({ st, model, rg, beam });
  });
  setPct(65);

  /* ---------- 3. five original genre avatars ---------- */
  const GEN_Z = -66;
  const genre = new THREE.Group(); genre.position.set(0, 0, GEN_Z); scene.add(genre);
  const skin = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.55, sheen: 0.4 });
  const cloth = (c, r = 0.75) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
  const cap = (r, l, m, x, y, z, rz = 0, rx = 0) => { const o = mesh(new THREE.CapsuleGeometry(r, l, 6, 14), m, x, y, z); o.rotation.z = rz; o.rotation.x = rx; return o; };
  function avatarPad(c) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.2, 56), metal(0x15141f, 0.4), 0, 0.1, 0));
    const r = mesh(new THREE.TorusGeometry(0.97, 0.03, 8, 90), neon(c, 2.4), 0, 0.21, 0); r.rotation.x = Math.PI / 2; g.add(r);
    const holo = mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.2, 40, 1, true), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.025, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 1.8, 0);
    g.add(holo); return g;
  }
  // Ulfr: a horned-helmet berserker with a battle axe
  function berserker() {
    const g = new THREE.Group(), fur = cloth(0x5a4636, 0.95), leather = cloth(0x3b2a20, 0.7), steel = metal(0xa9adb8, 0.3), sk = skin(0xe0a882);
    g.add(cap(0.13, 0.42, cloth(0x2a2a30), -0.18, 0.42, 0), cap(0.13, 0.42, cloth(0x2a2a30), 0.18, 0.42, 0));
    g.add(mesh(RB(0.24, 0.16, 0.34, 0.05), leather, -0.18, 0.1, 0.05), mesh(RB(0.24, 0.16, 0.34, 0.05), leather, 0.18, 0.1, 0.05));
    g.add(mesh(RB(0.78, 0.8, 0.48, 0.14), cloth(0x6e2b22, 0.8), 0, 1.15, 0));
    g.add(mesh(RB(0.82, 0.1, 0.52, 0.04), metal(0xc9a23a, 0.35), 0, 0.82, 0));
    const mantle = mesh(new THREE.SphereGeometry(0.58, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2.2), fur, 0, 1.42, -0.02); mantle.scale.set(1.15, 0.55, 0.95); g.add(mantle);
    g.add(cap(0.12, 0.45, sk, -0.52, 1.1, 0, 0.25), cap(0.12, 0.45, sk, 0.55, 1.15, 0.05, -0.5));
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 16), leather, -0.6, 0.86, 0), mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 16), leather, 0.72, 0.95, 0.08));
    const head = new THREE.Group();
    head.add(mesh(RB(0.48, 0.5, 0.46, 0.18), sk));
    const beard = mesh(new THREE.ConeGeometry(0.24, 0.5, 20), cloth(0xc0571e, 0.9), 0, -0.3, 0.12); beard.rotation.x = Math.PI; head.add(beard);
    head.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), plastic(0x101015), -0.1, 0.03, 0.235), mesh(new THREE.SphereGeometry(0.035, 10, 8), plastic(0x101015), 0.1, 0.03, 0.235));
    head.add(mesh(new THREE.SphereGeometry(0.28, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0.1, 0));
    head.add(mesh(new THREE.BoxGeometry(0.05, 0.22, 0.05), steel, 0, 0.02, 0.25));
    [-1, 1].forEach((sd) => { const horn = mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(sd * 0.24, 0.2, 0), new THREE.Vector3(sd * 0.5, 0.25, 0), new THREE.Vector3(sd * 0.48, 0.6, -0.05)), 16, 0.05, 8), plastic(0xf1e6cf, 0.4)); head.add(horn); });
    head.position.y = 1.86; g.add(head);
    const axe = new THREE.Group();
    axe.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 12), cloth(0x6b4a2a, 0.8), 0, 0.2, 0));
    const blade = new THREE.Shape(); blade.moveTo(0, 0.2); blade.quadraticCurveTo(0.45, 0.35, 0.42, 0); blade.quadraticCurveTo(0.45, -0.35, 0, -0.2); blade.lineTo(0, 0.2);
    const bg = new THREE.ExtrudeGeometry(blade, { depth: 0.04, bevelEnabled: false }); bg.translate(0, 0, -0.02);
    [-1, 1].forEach((sd) => { const b = mesh(bg, steel, 0.03 * sd, 0.82, 0); b.scale.x = sd; axe.add(b); });
    axe.add(mesh(new THREE.TorusGeometry(0.42, 0.012, 6, 40, Math.PI * 0.6), neon(C.orange, 2.4), 0.03, 0.82, 0.03));
    axe.position.set(0.76, 0.8, 0.15); axe.rotation.z = -0.25; g.add(axe);
    g.userData = { anim: axe }; return g;
  }
  // Kilo: a tactical operator with night-vision goggles and rifle
  function operator() {
    const g = new THREE.Group(), olive = cloth(0x3d4a2e, 0.85), dark = cloth(0x1d1f22, 0.7), gear = cloth(0x2b2f25, 0.8);
    g.add(cap(0.13, 0.45, olive, -0.17, 0.45, 0), cap(0.13, 0.45, olive, 0.17, 0.45, 0));
    g.add(mesh(RB(0.24, 0.16, 0.32, 0.05), dark, -0.17, 0.1, 0.04), mesh(RB(0.24, 0.16, 0.32, 0.05), dark, 0.17, 0.1, 0.04));
    g.add(mesh(RB(0.72, 0.78, 0.44, 0.12), olive, 0, 1.15, 0));
    g.add(mesh(RB(0.76, 0.6, 0.5, 0.08), gear, 0, 1.2, 0.01));
    [-0.22, 0, 0.22].forEach((x) => g.add(mesh(RB(0.17, 0.2, 0.1, 0.03), olive, x, 1.05, 0.28)));
    g.add(cap(0.11, 0.42, olive, -0.48, 1.1, 0.12, 0.2, -0.6), cap(0.11, 0.42, olive, 0.45, 1.1, 0.2, -0.3, -0.9));
    const head = new THREE.Group();
    head.add(mesh(RB(0.42, 0.46, 0.42, 0.16), dark));
    head.add(mesh(new THREE.SphereGeometry(0.27, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), olive, 0, 0.06, 0));
    const rim = mesh(new THREE.TorusGeometry(0.27, 0.03, 8, 40), olive, 0, 0.06, 0); rim.rotation.x = Math.PI / 2; head.add(rim);
    [-0.08, 0.08].forEach((x) => { const t = mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.14, 16), dark, x, 0.12, 0.27); t.rotation.x = Math.PI / 2; head.add(t); head.add(mesh(new THREE.CircleGeometry(0.045, 16), neon(C.lime, 3), x, 0.12, 0.345)); });
    head.position.y = 1.82; g.add(head);
    const rifle = new THREE.Group();
    rifle.add(mesh(RB(0.12, 0.16, 0.9, 0.03), dark, 0, 0, 0));
    const barrel = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 10), metal(0x2c2f36), 0, 0.02, 0.65); barrel.rotation.x = Math.PI / 2; rifle.add(barrel);
    const scope = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 14), metal(0x2c2f36), 0, 0.13, 0.05); scope.rotation.x = Math.PI / 2; rifle.add(scope);
    rifle.add(mesh(new THREE.BoxGeometry(0.08, 0.22, 0.1), dark, 0, -0.16, 0.12));
    const laser = mesh(new THREE.CylinderGeometry(0.006, 0.006, 3, 6), neon(0xff2030, 3), 0.06, 0.02, 2.0); laser.rotation.x = Math.PI / 2; rifle.add(laser);
    rifle.position.set(0.12, 1.2, 0.42); rifle.rotation.y = -0.25; g.add(rifle);
    g.userData = { anim: rifle }; return g;
  }
  // Blaze: a street racer in a hoodie, cap and shades
  function racer() {
    const g = new THREE.Group(), hood = cloth(0xff7a1a, 0.8), denim = cloth(0x2f4e86, 0.85), sk = skin(0x8d5a3b);
    g.add(cap(0.13, 0.45, denim, -0.17, 0.45, 0), cap(0.13, 0.45, denim, 0.17, 0.45, 0));
    g.add(mesh(RB(0.26, 0.15, 0.36, 0.06), plastic(0xf5f5f5, 0.5), -0.17, 0.09, 0.05), mesh(RB(0.26, 0.15, 0.36, 0.06), plastic(0xf5f5f5, 0.5), 0.17, 0.09, 0.05));
    [-0.17, 0.17].forEach((x) => g.add(mesh(new THREE.BoxGeometry(0.27, 0.03, 0.37), neon(C.pink, 2.2), x, 0.02, 0.05)));
    g.add(mesh(RB(0.76, 0.82, 0.46, 0.18), hood, 0, 1.15, 0));
    g.add(mesh(RB(0.4, 0.16, 0.08, 0.05), cloth(0xd9620f), 0, 0.98, 0.24));
    const hd = mesh(new THREE.TorusGeometry(0.22, 0.09, 12, 30), hood, 0, 1.6, -0.12); hd.rotation.x = 0.4; g.add(hd);
    const chain = mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 40), metal(0xffcf4a, 0.2), 0, 1.4, 0.2); chain.rotation.x = 1.25; g.add(chain);
    g.add(cap(0.12, 0.42, hood, -0.5, 1.12, 0, 0.18), cap(0.12, 0.42, hood, 0.5, 1.12, 0, -0.18));
    g.add(mesh(new THREE.SphereGeometry(0.1, 14, 10), sk, -0.56, 0.78, 0), mesh(new THREE.SphereGeometry(0.1, 14, 10), sk, 0.56, 0.78, 0));
    const head = new THREE.Group();
    head.add(mesh(RB(0.44, 0.48, 0.44, 0.18), sk));
    head.add(mesh(RB(0.4, 0.09, 0.06, 0.03), plastic(0x050508, 0.05, 0.4), 0, 0.03, 0.22));
    head.add(mesh(new THREE.BoxGeometry(0.36, 0.02, 0.02), neon(C.cyan, 2), 0, 0.055, 0.255));
    const crown = mesh(new THREE.SphereGeometry(0.25, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), cloth(0x16161a, 0.6), 0, 0.12, 0); head.add(crown);
    const brim = mesh(RB(0.3, 0.03, 0.22, 0.012), cloth(0x16161a), 0, 0.13, -0.3); head.add(brim);
    head.position.y = 1.85; g.add(head);
    const keys = new THREE.Group(); keys.add(mesh(RB(0.08, 0.14, 0.03, 0.02), plastic(0x111111)), mesh(new THREE.TorusGeometry(0.05, 0.01, 6, 20), metal(0xd0d4dc), 0, 0.1, 0));
    keys.position.set(0.56, 0.62, 0.05); g.add(keys);
    g.userData = { anim: keys }; return g;
  }
  // Nova: a space trooper in white and orange armour with a jetpack
  function trooper() {
    const g = new THREE.Group(), white = plastic(0x8a93a3, 0.6, 0.15), orange = plastic(0xff8a1f, 0.4), dark = plastic(0x22252c, 0.4);
    g.add(mesh(RB(0.26, 0.55, 0.3, 0.1), white, -0.18, 0.4, 0), mesh(RB(0.26, 0.55, 0.3, 0.1), white, 0.18, 0.4, 0));
    g.add(mesh(RB(0.28, 0.14, 0.36, 0.05), dark, -0.18, 0.08, 0.04), mesh(RB(0.28, 0.14, 0.36, 0.05), dark, 0.18, 0.08, 0.04));
    g.add(mesh(RB(0.74, 0.78, 0.48, 0.16), white, 0, 1.15, 0));
    g.add(mesh(new THREE.CircleGeometry(0.09, 24), neon(C.cyan, 2.6), 0, 1.25, 0.245));
    g.add(mesh(RB(0.76, 0.12, 0.5, 0.05), dark, 0, 0.82, 0));
    g.add(mesh(RB(0.32, 0.26, 0.44, 0.1), orange, -0.5, 1.48, 0), mesh(RB(0.32, 0.26, 0.44, 0.1), orange, 0.5, 1.48, 0));
    g.add(cap(0.11, 0.4, white, -0.52, 1.1, 0, 0.1), cap(0.11, 0.4, white, 0.52, 1.1, 0.1, -0.4));
    const pack = new THREE.Group(), flames = [];
    [-0.15, 0.15].forEach((x) => { pack.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.6, 20), dark, x, 0, 0)); const f = mesh(new THREE.ConeGeometry(0.09, 0.35, 16), neon(C.orange, 3), x, -0.48, 0); f.rotation.x = Math.PI; pack.add(f); flames.push(f); });
    pack.position.set(0, 1.15, -0.36); g.add(pack);
    const head = new THREE.Group();
    head.add(mesh(RB(0.52, 0.5, 0.52, 0.22), white));
    const visor = mesh(new THREE.SphereGeometry(0.27, 32, 16, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.32, Math.PI * 0.3), new THREE.MeshPhysicalMaterial({ color: 0x0a2a3a, roughness: 0.05, metalness: 0.6, clearcoat: 1, emissive: 0x0a5a7a, emissiveIntensity: 0.6 }), 0, 0.02, 0.02); head.add(visor);
    head.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 8), dark, 0.2, 0.32, 0), mesh(new THREE.SphereGeometry(0.03, 10, 8), neon(C.orange, 2.4), 0.2, 0.44, 0));
    head.position.y = 1.86; g.add(head);
    const gun = new THREE.Group(); gun.add(mesh(RB(0.1, 0.12, 0.36, 0.03), dark), mesh(new THREE.BoxGeometry(0.02, 0.02, 0.3), neon(C.cyan, 2.4), 0, 0.07, 0.02));
    gun.position.set(0.58, 0.95, 0.25); g.add(gun);
    g.userData = { anim: gun, flames }; return g;
  }
  // Titan-X: a heavy mech with shoulder cannons
  function mech() {
    const g = new THREE.Group(), gun = metal(0x3a4048, 0.55), teal = plastic(0x14a8a0, 0.45, 0.2), dark = metal(0x1c1f24, 0.6);
    [-0.24, 0.24].forEach((x) => { g.add(mesh(RB(0.3, 0.6, 0.36, 0.06), gun, x, 0.45, 0)); g.add(mesh(RB(0.34, 0.16, 0.5, 0.05), dark, x, 0.09, 0.06)); g.add(mesh(RB(0.32, 0.18, 0.1, 0.04), teal, x, 0.62, 0.2)); });
    g.add(mesh(RB(1.0, 0.82, 0.62, 0.1), gun, 0, 1.2, 0));
    g.add(mesh(RB(0.56, 0.46, 0.08, 0.06), teal, 0, 1.24, 0.31));
    const core = mesh(new THREE.OctahedronGeometry(0.11, 0), neon(C.yellow, 2.8), 0, 1.24, 0.37); g.add(core);
    [-1, 1].forEach((sd) => {
      g.add(mesh(RB(0.36, 0.34, 0.5, 0.08), teal, sd * 0.68, 1.5, 0));
      g.add(mesh(RB(0.24, 0.62, 0.3, 0.06), gun, sd * 0.7, 0.98, 0.05));
      g.add(mesh(RB(0.3, 0.26, 0.32, 0.06), dark, sd * 0.7, 0.58, 0.08));
      const can = mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.6, 16), dark, sd * 0.68, 1.78, 0.12); can.rotation.x = Math.PI / 2; g.add(can);
      g.add(mesh(new THREE.CircleGeometry(0.05, 16), neon(C.yellow, 2.4), sd * 0.68, 1.78, 0.425));
    });
    const head = new THREE.Group();
    head.add(mesh(RB(0.38, 0.28, 0.36, 0.06), gun));
    head.add(mesh(new THREE.BoxGeometry(0.3, 0.05, 0.02), neon(C.yellow, 3), 0, 0.02, 0.19));
    head.add(mesh(new THREE.BoxGeometry(0.03, 0.22, 0.12), teal, 0, 0.2, 0));
    head.position.y = 1.78; g.add(head);
    g.scale.setScalar(1.08);
    g.userData = { anim: head, core }; return g;
  }
  const avatarDefs = [[berserker, C.orange], [operator, C.lime], [racer, C.pink], [trooper, C.cyan], [mech, C.yellow]];
  const avatars = avatarDefs.map(([f, c]) => {
    const holder = new THREE.Group();
    holder.add(avatarPad(c));
    const m = f(); m.position.y = 0.2; holder.add(m);
    genre.add(holder);
    return { holder, m };
  });

  /* ---------- hero squad: the five original heroes on a neon stage ---------- */
  const squad = new THREE.Group(); scene.add(squad);
  const stage = new THREE.Group(); squad.add(stage);
  stage.add(mesh(new THREE.CylinderGeometry(3.6, 3.8, 0.24, 96), metal(0x110f1c, 0.35), 0, 0.12, 0));
  [[3.62, C.pink, 0.25], [2.8, C.cyan, 0.251], [1.9, C.yellow, 0.252]].forEach(([r, c, y]) => { const t = mesh(new THREE.TorusGeometry(r, r > 3 ? 0.04 : 0.018, 8, 160), neon(c, 2.6), 0, y, 0); t.rotation.x = Math.PI / 2; stage.add(t); });
  const stageGlow = mesh(new THREE.CircleGeometry(3.5, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.pink).multiplyScalar(0.5), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0.255, 0);
  stageGlow.rotation.x = -Math.PI / 2; stage.add(stageGlow);
  // back light beams
  [-1.6, 0, 1.6].forEach((x, i) => {
    const b = mesh(new THREE.CylinderGeometry(0.05, 0.9, 9, 24, 1, true), new THREE.MeshBasicMaterial({ color: [C.cyan, C.pink, C.cyan][i], transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), x, 4.6, -2.4);
    stage.add(b);
  });
  const rimP = new THREE.PointLight(C.pink, 16, 10, 2), rimC = new THREE.PointLight(C.cyan, 16, 10, 2), front = new THREE.PointLight(0xffffff, 5, 12, 2);
  rimP.position.set(-2.5, 3.2, -2.5); rimC.position.set(2.5, 3.2, -2.5); front.position.set(0, 2.5, 4);
  squad.add(rimP, rimC, front);
  // rigged, animated characters (three.js example models: Soldier and Xbot from Adobe Mixamo, RobotExpressive CC0 by Quaternius)
  const MODEL_URLS = window.JOYPIT_MODELS || { soldier: "assets/models/soldier-v2.glb", robot: "assets/models/robot-v2.glb" };
  const squadDefs = [
    { key: "soldier", clip: "Idle",  x: -1.1,  z: 0.2,  h: 3.0,  ry: 0.3, flip: true },
    { key: "robot",   clip: "Dance", x: 1.1,   z: 0.0,  h: 2.7,  ry: -0.2 },
  ];
  const mixers = [];
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let modelsLoaded = 0;
  const heroes = squadDefs.map((d, i) => {
    const holder = new THREE.Group(); holder.position.set(d.x, 0.24, d.z); holder.rotation.y = d.ry;
    holder.userData = { ry: d.ry, start: -1, ready: false };
    squad.add(holder);
    gltf.load(MODEL_URLS[d.key], (g) => {
      const m = g.scene;
      m.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m, true), size = box.getSize(new THREE.Vector3());
      const k = d.h / size.y; m.scale.setScalar(k);
      m.position.y = -box.min.y * k;
      m.traverse((o) => {
        if (o.isMesh) {
          o.frustumCulled = false;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((mt) => { if (mt.envMapIntensity !== undefined) mt.envMapIntensity = 0.8; if (d.key === "xbot" && mt.color) { mt.color.multiplyScalar(0.55); mt.roughness = 0.6; } });
        }
      });
      if (d.flip) m.rotation.y = Math.PI;
      holder.add(m);
      const mixer = new THREE.AnimationMixer(m);
      const clip = g.animations.find((c) => c.name === d.clip) || g.animations[0];
      if (clip) mixer.clipAction(clip).play();
      mixers.push(mixer);
      holder.userData.ready = true;
      modelsLoaded++;
    }, undefined, () => { modelsLoaded++; });
    return holder;
  });
    setPct(72);

  /* ---------- 3b. the disc shelf: 2026 out now, 2027 coming ---------- */
  const SHELF_Z = -96;
  const shelf = new THREE.Group(); scene.add(shelf);
  const GAMES = [
    { t: "GRAND THEFT AUTO VI", d: "OUT NOW", y: "2026", a: ["#ff2e88", "#ff9a3d"] },
    { t: "RESIDENT EVIL REQUIEM", d: "OUT NOW", y: "2026", a: ["#5a0a12", "#d01e2e"] },
    { t: "007 FIRST LIGHT", d: "OUT NOW", y: "2026", a: ["#0d1b2a", "#c9a23a"] },
    { t: "SAROS", d: "OUT NOW", y: "2026", a: ["#3a0d0d", "#ff6a3d"] },
    { t: "NIOH 3", d: "OUT NOW", y: "2026", a: ["#12081e", "#d04a8a"] },
    { t: "DOOM: THE DARK AGES REVELATIONS", d: "OUT NOW", y: "2026", a: ["#1a0a04", "#ff4a1a"] },
    { t: "UNTIL DAWN 2", d: "JAN 28", y: "2027", a: ["#05060c", "#5a7a9a"] },
    { t: "GOD OF WAR LAUFEY", d: "FEB 16", y: "2027", a: ["#0a1a2a", "#7ad0ff"] },
    { t: "TOMB RAIDER: LEGACY OF ATLANTIS", d: "EARLY 2027", y: "2027", a: ["#062a2a", "#2ad0a0"] },
    { t: "METRO 2039", d: "EARLY 2027", y: "2027", a: ["#0e0e0e", "#9aa04a"] },
    { t: "FINAL FANTASY VII REVELATION", d: "APR 8", y: "2027", a: ["#0a0f2a", "#4a8aff"] },
    { t: "INTERGALACTIC: THE HERETIC PROPHET", d: "2027", y: "2027", a: ["#1a0a2a", "#22e6ff"] },
  ];
  function wrapText(x, text, maxW) {
    const words = text.split(" "), lines = []; let line = "";
    words.forEach((w) => { const test = line ? line + " " + w : w; if (x.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test; });
    lines.push(line); return lines;
  }
  function coverTexture(gm, i) {
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 640; const x = cv.getContext("2d");
    const gr = x.createLinearGradient(0, 0, 512, 640); gr.addColorStop(0, gm.a[0]); gr.addColorStop(1, gm.a[1]);
    x.fillStyle = gr; x.fillRect(0, 0, 512, 640);
    // original abstract art: rings, rays and a low grid
    x.globalCompositeOperation = "lighter";
    for (let k = 0; k < 6; k++) { x.strokeStyle = `rgba(255,255,255,${0.05 + k * 0.02})`; x.lineWidth = 2 + k; x.beginPath(); x.arc(256 + Math.sin(i + k) * 60, 330, 60 + k * 34, 0, Math.PI * 2); x.stroke(); }
    for (let k = 0; k < 14; k++) { x.strokeStyle = "rgba(255,255,255,.06)"; x.beginPath(); x.moveTo(256, 330); const a = (k / 14) * Math.PI * 2 + i; x.lineTo(256 + Math.cos(a) * 600, 330 + Math.sin(a) * 600); x.stroke(); }
    x.globalCompositeOperation = "source-over";
    const shade = x.createLinearGradient(0, 380, 0, 640); shade.addColorStop(0, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,.85)"); x.fillStyle = shade; x.fillRect(0, 380, 512, 260);
    // top band
    x.fillStyle = gm.y === "2027" ? "#ff2e88" : "#0f1220"; x.fillRect(0, 0, 512, 62);
    x.fillStyle = "#fff"; x.font = "800 30px Inter, sans-serif"; x.textBaseline = "middle"; x.fillText("PS5", 24, 32);
    x.textAlign = "right"; x.font = "800 24px Inter, sans-serif"; x.fillText(gm.y === "2027" ? "COMING " + gm.d : "OUT NOW", 488, 32); x.textAlign = "left";
    // title
    x.font = "900 54px Orbitron, Inter, sans-serif"; x.textBaseline = "alphabetic";
    const lines = wrapText(x, gm.t, 460).slice(0, 4);
    x.shadowColor = "rgba(0,0,0,.7)"; x.shadowBlur = 18; x.fillStyle = "#fff";
    lines.forEach((l, k) => x.fillText(l, 26, 600 - (lines.length - 1 - k) * 60));
    x.shadowBlur = 0;
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  const caseBody = plastic(0x0d1236, 0.4, 0.1);
  const cases = [];
  function spineTexture(gm) {
    const cv = document.createElement("canvas"); cv.width = 128; cv.height = 960; const x = cv.getContext("2d");
    const gr = x.createLinearGradient(0, 0, 0, 960); gr.addColorStop(0, gm.a[0]); gr.addColorStop(1, gm.a[1]);
    x.fillStyle = gr; x.fillRect(0, 0, 128, 960);
    x.fillStyle = gm.y === "2027" ? "#ff2e88" : "#14183a"; x.fillRect(0, 0, 128, 150);
    x.fillStyle = "#fff"; x.font = "800 40px Inter, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("PS5", 64, 60);
    x.font = "700 22px Inter, sans-serif"; x.fillText(gm.y, 64, 112);
    x.save(); x.translate(64, 560); x.rotate(-Math.PI / 2);
    let fs = 64; x.font = `900 ${fs}px Orbitron, Inter, sans-serif`;
    while (x.measureText(gm.t).width > 760 && fs > 26) { fs -= 2; x.font = `900 ${fs}px Orbitron, Inter, sans-serif`; }
    x.shadowColor = "rgba(0,0,0,.7)"; x.shadowBlur = 10; x.fillStyle = "#fff"; x.textAlign = "center"; x.fillText(gm.t, 0, 4);
    x.restore();
    x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(0, 900, 128, 60);
    x.fillStyle = "#fff"; x.font = "700 20px Inter, sans-serif"; x.textAlign = "center"; x.fillText(gm.d, 64, 930);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  let featured = null, featIdx = 0, featTimer = 0;
  const coverTex = [];
  function buildShelf() {
    // the stand
    const standW = 5.4;
    shelf.add(mesh(RB(standW, 0.85, 2.3, 0.08), plastic(0x0a0a0e, 0.55, 0.2), 0, 0.43, 0));
    shelf.add(mesh(new THREE.BoxGeometry(standW - 0.3, 0.06, 2.0), plastic(0x050507, 0.8), 0, 0.86, 0));
    // the four shapes on its front
    const shapes = new THREE.Group();
    const tri = new THREE.Shape(); tri.moveTo(0, 0.26); tri.lineTo(0.24, -0.16); tri.lineTo(-0.24, -0.16); tri.lineTo(0, 0.26);
    const triHole = new THREE.Path(); triHole.moveTo(0, 0.14); triHole.lineTo(-0.13, -0.09); triHole.lineTo(0.13, -0.09); triHole.lineTo(0, 0.14); tri.holes.push(triHole);
    const ext = (sh) => new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
    shapes.add(mesh(ext(tri), neon(C.cyan, 2.4), -0.9, 0, 0));
    shapes.add(mesh(new THREE.TorusGeometry(0.19, 0.055, 12, 48), neon(C.pink, 2.4), -0.3, 0.02, 0.04));
    const cr = new THREE.Group(); [Math.PI / 4, -Math.PI / 4].forEach((r) => { const bx = mesh(RB(0.52, 0.11, 0.09, 0.04), neon(C.lime, 2.4)); bx.rotation.z = r; cr.add(bx); }); cr.position.set(0.32, 0.02, 0.04); shapes.add(cr);
    const sq = new THREE.Shape(); sq.moveTo(-0.2, -0.2); sq.lineTo(0.2, -0.2); sq.lineTo(0.2, 0.2); sq.lineTo(-0.2, 0.2); sq.lineTo(-0.2, -0.2);
    const sqh = new THREE.Path(); sqh.moveTo(-0.1, -0.1); sqh.lineTo(-0.1, 0.1); sqh.lineTo(0.1, 0.1); sqh.lineTo(0.1, -0.1); sqh.lineTo(-0.1, -0.1); sq.holes.push(sqh);
    shapes.add(mesh(ext(sq), neon(C.yellow, 2.4), 0.95, 0.02, 0));
    shapes.position.set(0, 0.43, 1.16); shelf.add(shapes);
    // the discs standing spine-out
    const n = GAMES.length, gap = 0.39, x0 = -((n - 1) * gap) / 2;
    GAMES.forEach((gm, i) => {
      const c = new THREE.Group();
      c.add(mesh(RB(0.34, 2.45, 1.95, 0.03), caseBody));
      c.add(mesh(new THREE.PlaneGeometry(0.31, 2.38), new THREE.MeshBasicMaterial({ map: spineTexture(gm), toneMapped: false, color: new THREE.Color(1.1, 1.1, 1.1) }), 0, 0, 0.977));
      c.position.set(x0 + i * gap, 0.86 + 1.225, 0.05);
      c.userData = { base: c.position.z, ph: i * 0.6 };
      shelf.add(c); cases.push(c);
      coverTex.push(coverTexture(gm, i));
    });
    // the featured case floats above and flips through the covers
    featured = new THREE.Group();
    featured.add(mesh(RB(1.4, 1.76, 0.15, 0.03), caseBody));
    const front = mesh(new THREE.PlaneGeometry(1.32, 1.66), new THREE.MeshBasicMaterial({ map: coverTex[0], toneMapped: false, color: new THREE.Color(1.15, 1.15, 1.15) }), 0, 0, 0.077);
    const back = mesh(new THREE.PlaneGeometry(1.32, 1.66), new THREE.MeshBasicMaterial({ map: coverTex[1], toneMapped: false, color: new THREE.Color(1.15, 1.15, 1.15) }), 0, 0, -0.077); back.rotation.y = Math.PI;
    featured.add(front, back); featured.userData = { front, back };
    featured.position.set(0, 5.0, 0.6); shelf.add(featured);
    const ring = mesh(new THREE.TorusGeometry(1.25, 0.02, 8, 120), neon(C.pink, 2.4), 0, 5.0, 0.6); shelf.add(ring); featured.userData.ring = ring;
  }
  setPct(80);

  /* ---------- 4. prices: a swarm of mini controllers and coins ---------- */
  const PR_Z = -122;
  const swarm = new THREE.Group(); scene.add(swarm);
  const SW = 36, CO = 34;
  const swPads = new THREE.InstancedMesh(padGeo, plastic(0xffffff, 0.3, 0.2), SW);
  const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 40), metal(0xc9a23a, 0.4), CO);
  const swData = [];
  const neonList = [C.pink, C.cyan, C.lime, C.yellow, C.blue, C.orange];
  for (let i = 0; i < SW + CO; i++) swData.push({ r: 1.6 + Math.random() * 3.2, a: Math.random() * 6.28, y: (Math.random() - 0.5) * 4, sp: 0.15 + Math.random() * 0.35, rx: Math.random() * 6, ry: Math.random() * 6, s: 0.14 + Math.random() * 0.1 });
  for (let i = 0; i < SW; i++) swPads.setColorAt(i, new THREE.Color(neonList[i % 6]).multiplyScalar(0.9));
  swarm.add(swPads, coins);
  const swCore = mesh(new THREE.IcosahedronGeometry(0.9, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.yellow).multiplyScalar(1.4), wireframe: true, toneMapped: false }));
  swarm.add(swCore);

  const CUP_Z = -152; // end-of-path reference for the finale camera

  /* ---------- night racer: an original armored car that tears across the background ---------- */
  const ncRig = new THREE.Group(); scene.add(ncRig);
  const car = new THREE.Group(); ncRig.add(car);           // car points along local +x
  const shell = plastic(0x101018, 0.42, 0.25), glass = metal(0x0a0a10, 0.08), rubber = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.9 });
  const amber = neon(C.yellow, 2.6), ember = neon(C.orange, 3);
  car.add(mesh(RB(4.3, 0.5, 2.0, 0.12), shell, 0, 0.62, 0));                       // chassis
  const nose = mesh(new THREE.BoxGeometry(1.5, 0.22, 1.9), shell, 1.85, 0.86, 0); nose.rotation.z = -0.2; car.add(nose);
  const cabin = mesh(RB(1.7, 0.46, 1.45, 0.14), glass, -0.35, 1.08, 0); car.add(cabin);
  const screen = mesh(new THREE.BoxGeometry(0.9, 0.06, 1.35), glass, 0.62, 1.02, 0); screen.rotation.z = -0.55; car.add(screen);
  car.add(mesh(RB(1.1, 0.16, 2.06, 0.05), shell, -1.75, 1.0, 0));                     // rear deck
  const wing = mesh(RB(0.5, 0.06, 2.2, 0.02), shell, -2.05, 1.32, 0); car.add(wing);
  [-0.85, 0.85].forEach((z) => car.add(mesh(new THREE.BoxGeometry(0.06, 0.3, 0.06), shell, -2.05, 1.16, z)));
  [-1, 1].forEach((s) => {
    car.add(mesh(new THREE.BoxGeometry(0.5, 0.06, 0.32), amber, 2.12, 0.74, s * 0.68));      // headlights
    car.add(mesh(new THREE.BoxGeometry(3.4, 0.035, 0.03), amber, 0.05, 0.42, s * 1.01));     // side light line
    car.add(mesh(new THREE.BoxGeometry(0.05, 0.1, 0.7), ember, -2.16, 0.78, s * 0.55));      // tail lights
    const flare = mesh(new THREE.ConeGeometry(0.16, 1.1, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.orange).multiplyScalar(2), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), -2.7, 0.55, s * 0.4);
    flare.rotation.z = Math.PI / 2; flare.userData.flare = true; car.add(flare);
  });
  const beam = mesh(new THREE.ConeGeometry(2.6, 9, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.yellow), transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 6.6, 0.6, 0);
  beam.rotation.z = Math.PI / 2; car.add(beam);
  const ncWheels = [];
  [[1.35, 1], [1.35, -1], [-1.3, 1], [-1.3, -1]].forEach(([x, s]) => {
    const w = new THREE.Group(); w.position.set(x, 0.44, s * 0.98);
    const tyre = mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.36, 28), rubber); tyre.rotation.x = Math.PI / 2; w.add(tyre);
    const rim = mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 28), amber, 0, 0, s * 0.19); w.add(rim);
    for (let k = 0; k < 5; k++) { const sp = mesh(new THREE.BoxGeometry(0.5, 0.05, 0.03), metal(0x2a2a33, 0.3), 0, 0, s * 0.19); sp.rotation.z = k * Math.PI / 5; w.add(sp); }
    car.add(w); ncWheels.push(w);
  });
  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,210,59,.9)"); r.addColorStop(1, "rgba(255,210,59,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const pool = mesh(new THREE.PlaneGeometry(7, 3.2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 0.6, 0.02, 0);
  pool.rotation.x = -Math.PI / 2; car.add(pool);
  const ncStreaks = [];
  for (let i = 0; i < 6; i++) { const s = mesh(new THREE.BoxGeometry(3 + Math.random() * 3, 0.025, 0.025), neon(i % 2 ? C.yellow : C.orange, 2), 0, 0.35 + Math.random() * 0.9, (Math.random() - 0.5) * 1.8); ncRig.add(s); ncStreaks.push(s); }
  ncRig.visible = !reduce;
  const RACE = { period: 6, speed: 17 };

  /* ---------- 6. finale: a giant neon knot over the arena ---------- */
  const knot = new THREE.Group(); knot.position.set(0, 8, -198); scene.add(knot);
  knot.add(new THREE.Mesh(new THREE.TorusKnotGeometry(3.4, 0.22, 300, 20, 2, 3), neon(C.pink, 2.2)));
  knot.add(new THREE.Mesh(new THREE.TorusKnotGeometry(3.4, 0.05, 300, 8, 3, 4), neon(C.cyan, 2.4)));
  setPct(88);

  /* ---------- layout per screen size ---------- */
  function layout() {
    const m = isMobile();
    hero.position.set(m ? 0 : 3.6, m ? 3.0 : 5.6, m ? -2.2 : -2.6);
    hero.scale.setScalar(m ? 0.3 : 0.5);
    squad.position.set(m ? 0 : 3.6, 0, m ? -0.6 : 0);
    squad.scale.setScalar(m ? 0.5 : 1);
    const gap = m ? 0.95 : 2.55, sc = m ? 0.5 : 1;
    avatars.forEach((o, i) => { o.holder.position.set((i - 2) * gap, 0, 0); o.holder.scale.setScalar(sc); });
    shelf.position.set(m ? 0 : 4.3, m ? 2.2 : 0, SHELF_Z + 1);
    shelf.rotation.y = m ? 0 : -0.25;
    shelf.scale.setScalar(m ? 0.62 : 1.0);
    swarm.position.set(m ? 0 : 3.6, m ? 5.0 : 3.0, PR_Z);
  }
  layout();

  /* ---------- camera path keyed to sections ---------- */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const shots = {
    hero:     (m) => m ? { p: V(0, 2.4, 9.5), t: V(0, -1.6, 0) } : { p: V(0, 2.6, 10.6), t: V(1.2, 2.5, 0) },
    stations: (m) => m ? { p: V(0, 3.0, ST_CENTER.z + 14.5), t: V(0, 0.5, ST_CENTER.z + ST_R) } : { p: V(-1.9, 2.7, ST_CENTER.z + 12.6), t: V(-1.9, 1.5, ST_CENTER.z + ST_R) },
    genres:   (m) => m ? { p: V(0, 2.2, GEN_Z + 11), t: V(0, 0.55, GEN_Z) } : { p: V(0, 2.4, GEN_Z + 10.6), t: V(0, 1.6, GEN_Z) },
    shelf:    (m) => m ? { p: V(0, 3.0, SHELF_Z + 12), t: V(0, 1.6, SHELF_Z) } : { p: V(0, 3.0, SHELF_Z + 11.5), t: V(2.4, 2.8, SHELF_Z) },
    lounge:   (m) => ({ p: V(0, 4.5, -128), t: V(0, 11, -170) }),
    prices:   (m) => m ? { p: V(0, 3.2, PR_Z + 12), t: V(0, 2.8, PR_Z) } : { p: V(0, 3.0, PR_Z + 10.5), t: V(1.6, 3.0, PR_Z) },
    book:     (m) => ({ p: V(0, 13, CUP_Z - 8), t: V(0, 6, -176) }),
  };
  let anchors = [];
  function measure() {
    const m = isMobile();
    anchors = [];
    document.querySelectorAll("[data-cam]").forEach((el) => {
      const key = el.dataset.cam, shot = shots[key](m);
      anchors.push({ y: el.offsetTop, shot });
      if (key === "stations") anchors.push({ y: el.offsetTop + el.offsetHeight - innerHeight, shot });
    });
  }
  measure();
  const want = { p: new THREE.Vector3(), t: new THREE.Vector3() }, look = new THREE.Vector3(0, 2, 0);
  const ease = (x) => x * x * (3 - 2 * x);
  function cameraFor(y) {
    if (y <= anchors[0].y) return anchors[0].shot;
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i], b = anchors[i + 1];
      if (y >= a.y && y < b.y) {
        const k = ease((y - a.y) / Math.max(1, b.y - a.y));
        want.p.lerpVectors(a.shot.p, b.shot.p, k); want.t.lerpVectors(a.shot.t, b.shot.t, k);
        if (a.shot !== b.shot) want.p.y += Math.sin(k * Math.PI) * 1.4;
        return want;
      }
    }
    return anchors[anchors.length - 1].shot;
  }
  const first = cameraFor(scrollY); camera.position.copy(first.p); look.copy(first.t);

  /* ---------- post-processing ---------- */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  let useComposer = Q.bloom > 0;
  const bloomDiv = Q.bloom || 4;
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / bloomDiv, innerHeight / bloomDiv), 0.75, 0.5, 0.92);
  composer.addPass(bloom);
  const draw = () => { if (useComposer) composer.render(); else renderer.render(scene, camera); };
  const fx = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uAb: { value: 0.0016 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uT, uAb; varying vec2 vUv;
      float r(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){
        vec2 d = vUv - 0.5; float l = length(d);
        vec2 o = d * uAb * (1.0 + l * 4.0);
        vec3 c = vec3(texture2D(tDiffuse, vUv + o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - o).b);
        c += (r(vUv * 900.0 + uT) - 0.5) * 0.035;
        c *= 0.96 + 0.04 * sin(vUv.y * 900.0);
        c *= 1.0 - smoothstep(0.45, 0.95, l) * 0.55;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  composer.addPass(fx);
  composer.addPass(new OutputPass());

  addEventListener("resize", () => {
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(innerWidth, innerHeight); composer.setPixelRatio(pixelRatio()); composer.setSize(innerWidth, innerHeight);
    bloom.resolution.set(innerWidth / bloomDiv, innerHeight / bloomDiv);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    layout(); measure();
  });
  addEventListener("load", measure);

  /* ---------- animate ---------- */
  // small frame timer (THREE.Clock is deprecated in current three.js)
  const clock = { last: performance.now(), elapsedTime: 0, getDelta() { const n = performance.now(), d = (n - this.last) / 1000; this.last = n; this.elapsedTime += d; return d; } };
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Vector3();
  let ringAngle = 0;
  let visible = true;
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; });

  // adaptive quality: watch real frame times and step down (sharpness, then bloom, then a 30 fps cap) if the device struggles
  const gov = { n: 0, sum: 0, last: performance.now(), cap30: TIER === 0, acc: 0, settled: false };
  function govern(now) {
    const ft = now - gov.last; gov.last = now;
    if (gov.settled || ft > 250) return;              // ignore tab switches / long stalls
    gov.n++; gov.sum += ft;
    if (gov.n < 60) return;
    const avg = gov.sum / gov.n; gov.n = 0; gov.sum = 0;
    const target = gov.cap30 ? 40 : 24;                // ms per frame we accept
    if (avg <= target) { gov.good = (gov.good || 0) + 1; if (gov.good >= 4) gov.settled = true; return; }
    gov.good = 0;
    if (prScale > 0.7) { prScale = Math.max(0.7, prScale - 0.15); renderer.setPixelRatio(pixelRatio()); composer.setPixelRatio(pixelRatio()); composer.setSize(innerWidth, innerHeight); }
    else if (useComposer) { useComposer = false; }
    else if (!gov.cap30) { gov.cap30 = true; }
    else gov.settled = true;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) { gov.last = now; return; }
    if (gov.cap30) { gov.acc += now - (gov.prev || now); gov.prev = now; if (gov.acc < 30) return; gov.acc = gov.acc % 33; }
    govern(now);
    const dt = Math.min(clock.getDelta(), 0.05), t = reduce ? 0 : clock.elapsedTime;
    const mx = J.mouse.x, my = J.mouse.y;

    // camera
    const shot = cameraFor(scrollY);
    tmp.copy(shot.p); tmp.x += mx * 0.8; tmp.y -= my * 0.5;
    camera.position.lerp(tmp, reduce ? 1 : 1 - Math.pow(0.0015, dt));
    look.lerp(shot.t, reduce ? 1 : 1 - Math.pow(0.0015, dt));
    camera.lookAt(look);
    key.position.copy(camera.position).add(tmp.set(4, 8, 4)); key.target.position.copy(look);
    lp.position.set(camera.position.x - 6, 4, camera.position.z - 6);
    lc.position.set(camera.position.x + 6, 3, camera.position.z - 8);
    floorMat.uniforms.uT.value = t; floorMat.uniforms.uCam.value.copy(camera.position);

    // hero
    pad.rotation.y = Math.sin(t * 0.6) * 0.35 + mx * 0.7;
    pad.rotation.x = Math.sin(t * 0.8) * 0.12 + my * 0.4 - 0.1;
    pad.position.y = Math.sin(t * 1.2) * 0.15;
    halo.rotation.z = t * 0.2; halo2.rotation.z = -t * 0.15;
    floaters.forEach((f, i) => {
      const u = f.userData, a = u.a + t * u.s;
      f.position.set(Math.cos(a) * u.r, u.y + Math.sin(t + i) * 0.3, Math.sin(a) * u.r * 0.6 - 0.4);
      f.rotation.x = t * (0.5 + i * 0.05); f.rotation.y = t * 0.7;
    });

    // hero squad: each model rises in once loaded, then plays its own animation and leans toward the cursor
    mixers.forEach((mx2) => mx2.update(dt));
    heroes.forEach((h, i) => {
      const u = h.userData; if (!u.ready) return;
      if (u.start < 0) u.start = clock.elapsedTime + i * 0.15;
      const k = reduce ? 1 : THREE.MathUtils.clamp((clock.elapsedTime - u.start) / 1.1, 0, 1), e = 1 - Math.pow(1 - k, 3);
      h.scale.setScalar(0.55 + 0.45 * e);
      h.position.y = 0.24 - (1 - e) * 1.4;
      h.rotation.y = u.ry + mx * 0.45;
    });
    stage.rotation.y = t * 0.05;
    stageGlow.material.opacity = 0.1 + Math.sin(t * 2) * 0.03;

    // stations: turn the ring so the chosen console faces the camera
    const target = -(J.station || 0) * (Math.PI * 2 / 6);
    ringAngle += (target - ringAngle) * (reduce ? 1 : 1 - Math.pow(0.002, dt));
    ring.rotation.y = ringAngle;
    const active = Math.round(J.station || 0);
    stands.forEach((s, i) => {
      s.model.rotation.y = Math.sin(t * 0.5 + i) * 0.35;
      const on = i === active;
      s.rg.scale.setScalar(THREE.MathUtils.lerp(s.rg.scale.x, on ? 1.06 : 1, 0.1));
      s.beam.material.opacity = THREE.MathUtils.lerp(s.beam.material.opacity, on ? 0.12 : 0.02, 0.1);
      s.model.position.y = on ? 0.12 + Math.sin(t * 2) * 0.05 : THREE.MathUtils.lerp(s.model.position.y, 0, 0.1);
    });

    // avatars
    avatars.forEach((o, i) => {
      o.m.position.y = 0.2 + Math.sin(t * 1.6 + i) * 0.05;
      o.m.rotation.y = Math.sin(t * 0.6 + i * 1.3) * 0.35 + mx * 0.5;
      const u = o.m.userData; if (u.anim) u.anim.rotation.x = Math.sin(t * 1.8 + i) * 0.12;
      if (u.flames) u.flames.forEach((f, k) => f.scale.y = 0.8 + Math.abs(Math.sin(t * 20 + k)) * 0.5);
      if (u.core) u.core.rotation.y = t * 2;
    });
    // shelf
    cases.forEach((c, i) => { const u = c.userData; c.position.z = u.base + Math.max(0, Math.sin(t * 0.9 - i * 0.45)) * 0.25; });
    if (featured) {
      featured.rotation.y += dt * 0.9; featured.position.y = 5.0 + Math.sin(t * 1.3) * 0.12;
      featured.userData.ring.rotation.z = t * 0.4; featured.userData.ring.position.y = featured.position.y;
      // swap the hidden face's cover each half turn
      const half = Math.floor((featured.rotation.y + Math.PI / 2) / Math.PI);
      if (half !== featTimer) { featTimer = half; featIdx = (featIdx + 1) % coverTex.length; const u = featured.userData; (half % 2 ? u.front : u.back).material.map = coverTex[(featIdx + 1) % coverTex.length]; }
    }
    skyMat.uniforms.uT.value = t;
    dust.rotation.y = Math.sin(t * 0.05) * 0.02;
    fx.uniforms.uT.value = t;

    // swarm
    swData.forEach((d, i) => {
      const a = d.a + t * d.sp;
      dummy.position.set(Math.cos(a) * d.r, d.y + Math.sin(t * 0.8 + i) * 0.3, Math.sin(a) * d.r);
      dummy.rotation.set(d.rx + t * 0.6, d.ry + t * 0.9, 0);
      if (i < SW) { dummy.scale.setScalar(d.s); dummy.updateMatrix(); swPads.setMatrixAt(i, dummy.matrix); }
      else { dummy.scale.setScalar(1); dummy.rotation.x = Math.PI / 2 + t * 1.5; dummy.updateMatrix(); coins.setMatrixAt(i - SW, dummy.matrix); }
    });
    swPads.instanceMatrix.needsUpdate = true; coins.instanceMatrix.needsUpdate = true;
    swCore.rotation.set(t * 0.3, t * 0.4, 0);

    // night racer: crosses the screen in the distance, alternating direction each run
    if (ncRig.visible) {
      const m = isMobile(), dist = m ? 12 : 17;
      const half = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect + 6;
      const run = Math.floor(t / RACE.period), local = t - run * RACE.period, dir = run % 2 ? -1 : 1;
      const travel = (2 * half) / RACE.speed;
      const x = local < travel ? -half + local * RACE.speed : half + 50;
      ncRig.position.set(camera.position.x + dir * x, 0, camera.position.z - dist);
      ncRig.rotation.y = dir > 0 ? 0 : Math.PI;
      ncRig.scale.setScalar(m ? 0.8 : 1.25);
      car.position.y = Math.sin(t * 40) * 0.015;
      car.rotation.z = Math.sin(t * 23) * 0.006;
      ncWheels.forEach((w) => { w.rotation.z = -t * RACE.speed / 0.44; });
      car.children.forEach((o) => { if (o.userData.flare) o.scale.y = 0.8 + Math.random() * 0.5; });
      ncStreaks.forEach((s, i) => { s.position.x = -3.5 - s.geometry.parameters.width / 2 - ((t * 9 + i * 1.7) % 4); });
    }

    knot.rotation.set(t * 0.15, t * 0.2, 0);
    arches.forEach((a, i) => { a.rotation.z = Math.sin(t * 0.3 + i) * 0.05; });
    stars.rotation.y = t * 0.004;

    draw();
  }

  // compile, then reveal
  (async () => {
    try { await Promise.all([document.fonts.load("900 54px Orbitron"), document.fonts.load("800 30px Inter")]); await document.fonts.ready; } catch (e) {}
    buildShelf();
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);
    // don't hold the page for the characters: they rise in on their own when they arrive
    const t0 = performance.now(), wait = TIER === 2 ? 1500 : 600;
    while (modelsLoaded < squadDefs.length && performance.now() - t0 < wait) { setPct(88 + (modelsLoaded / squadDefs.length) * 12); await new Promise((r) => setTimeout(r, 100)); }
    setPct(100);
    draw();
    document.body.classList.add("world-ready");
    requestAnimationFrame(frame);
    setTimeout(finish, 250);
  })();
}
