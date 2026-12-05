// Batcave Gaming Lounge world: one fixed WebGL scene behind the page, a dark cave arena lit in gold and ember.
// The camera moves along a path keyed to the page's sections as you scroll: fight stage (hero), station
// carousel, warriors hall, garage turntable, coin fall, cave roof and exit.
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
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";

const J = window.JOYPIT || (window.JOYPIT = { station: 0, mouse: { x: 0, y: 0 } });
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pctEl = document.getElementById("loadPct");
const barEl = document.getElementById("loadBar");
const setPct = (p) => { if (pctEl) pctEl.textContent = Math.round(p); if (barEl) barEl.style.width = p + "%"; };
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
  { pr: 1.0, embers: 260, rocks: 40, oct: 2, seg: 2, bloom: 0, sky: [24, 14], physical: false },
  { pr: 1.25, embers: 520, rocks: 70, oct: 3, seg: 3, bloom: 4, sky: [36, 22], physical: false },
  { pr: 1.6, embers: 1000, rocks: 110, oct: 4, seg: 4, bloom: 2, sky: [48, 32], physical: true },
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
  scene.background = new THREE.Color(0x070605);
  scene.fog = new THREE.FogExp2(0x060403, 0.034);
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
  // palette: gold and ember lead; the old neon names are kept (re-tinted warm) so the console and warrior models read in the cave
  const C = { gold: 0xf6c514, ember: 0xff4a17, pink: 0xff4a17, cyan: 0xffb23b, lime: 0xf6c514, yellow: 0xf6c514, blue: 0xff8a2a, orange: 0xff6a2d };

  /* ---------- lights ---------- */
  scene.add(new THREE.AmbientLight(0xffe2c0, 0.16));
  scene.add(new THREE.HemisphereLight(0xffc68a, 0x0a0503, 0.3));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.4); scene.add(key, key.target);
  const lp = new THREE.PointLight(C.ember, 38, 24, 2), lc = new THREE.PointLight(C.gold, 28, 24, 2);
  scene.add(lp, lc);

  /* ---------- the cave: stone floor with gold seams, rock columns, smoke sky, rising embers ---------- */
  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW; uniform float uT; uniform vec3 uCam;
      float grid(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main(){
        vec2 p = mat2(0.7071, -0.7071, 0.7071, 0.7071) * vW.xz;
        float a = grid(p, 3.0);
        float fade = exp(-distance(vW.xz, uCam.xz) * 0.06);
        float pulse = 0.55 + 0.45 * sin(uT * 1.4 - length(vW.xz - vec2(0.0, uCam.z - 9.0)) * 0.45);
        vec3 col = vec3(0.03, 0.022, 0.016) + vec3(0.96, 0.66, 0.06) * a * 0.2 * fade * pulse;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const floor = mesh(new THREE.PlaneGeometry(90, 340), floorMat, 0, 0, -120); floor.rotation.x = -Math.PI / 2; scene.add(floor);

  // rock columns and hanging stalactites down both sides of the path
  const rockGeo = new THREE.CylinderGeometry(0.35, 1.5, 1, 7, 1); rockGeo.translate(0, 0.5, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.95, metalness: 0.05, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, Q.rocks * 2);
  const dummy = new THREE.Object3D();
  rockMat.color.set(0x120e0b);
  for (let i = 0; i < Q.rocks * 2; i++) {
    const up = i < Q.rocks, side = i % 2 ? 1 : -1;
    const z = 14 - Math.random() * 290, h = up ? 5 + Math.random() * 16 : 3 + Math.random() * 7;
    dummy.position.set(side * (9 + Math.random() * 12), up ? 0 : 24, z);
    dummy.rotation.set(up ? 0 : Math.PI, Math.random() * 6, (Math.random() - 0.5) * 0.15);
    dummy.scale.set(0.7 + Math.random() * 1.3, h, 0.7 + Math.random() * 1.3);
    dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix);
  }
  scene.add(rocks);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, defines: { OCT: Q.oct },
    uniforms: { uT: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vP; uniform float uT;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int k = 0; k < OCT; k++){ v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vP);
        float s = fbm(d.xz * 2.5 / (0.35 + abs(d.y)) + vec2(uT * 0.015, uT * 0.008));
        vec3 col = mix(vec3(0.010, 0.007, 0.005), vec3(0.045, 0.018, 0.007), smoothstep(0.3, -0.05, d.y));
        col += vec3(0.75, 0.22, 0.04) * pow(s, 3.0) * 0.16 * smoothstep(0.45, -0.1, d.y);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(320, Q.sky[0], Q.sky[1]), skyMat); scene.add(sky);

  const EN = Q.embers, ePos = new Float32Array(EN * 3), eSeed = new Float32Array(EN);
  for (let i = 0; i < EN; i++) { ePos[i * 3] = (Math.random() - 0.5) * 28; ePos[i * 3 + 1] = Math.random() * 14; ePos[i * 3 + 2] = 12 - Math.random() * 280; eSeed[i] = Math.random(); }
  const eGeo = new THREE.BufferGeometry(); eGeo.setAttribute("position", new THREE.BufferAttribute(ePos, 3)); eGeo.setAttribute("aSeed", new THREE.BufferAttribute(eSeed, 1));
  const emberMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uPx: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute float aSeed; uniform float uT, uPx; varying float vA; varying vec3 vC;
      void main(){
        vec3 p = position; float sp = 0.35 + fract(aSeed * 7.3) * 0.9;
        p.y = mod(p.y + uT * sp, 14.0); p.x += sin(uT * 0.7 + aSeed * 20.0) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (2.0 + fract(aSeed * 13.1) * 3.5) * uPx * (16.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
        vA = (0.55 + 0.45 * sin(uT * 6.0 + aSeed * 40.0)) * smoothstep(0.0, 2.0, p.y) * smoothstep(14.0, 9.0, p.y);
        vC = mix(vec3(1.0, 0.29, 0.09), vec3(0.96, 0.77, 0.08), fract(aSeed * 3.7));
      }`,
    fragmentShader: `varying float vA; varying vec3 vC;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(vC * 2.2 * a, a); }`,
  });
  const embers = new THREE.Points(eGeo, emberMat); embers.frustumCulled = false; scene.add(embers);
  setPct(35);

  /* ---------- 1. hero: an octagon fight stage with two sparring fighters ---------- */
  const arena = new THREE.Group(); scene.add(arena);
  const octGeo = new THREE.CylinderGeometry(5.2, 5.6, 0.5, 8);
  const oct = mesh(octGeo, metal(0x15100b, 0.5), 0, 0.25, 0); oct.rotation.y = Math.PI / 8; arena.add(oct);
  const octRim = new THREE.LineSegments(new THREE.EdgesGeometry(octGeo), new THREE.LineBasicMaterial({ color: new THREE.Color(C.gold).multiplyScalar(2.2), toneMapped: false }));
  octRim.position.y = 0.25; octRim.rotation.y = Math.PI / 8; arena.add(octRim);
  [[2.4, C.gold, 0.035], [1.3, C.ember, 0.02]].forEach(([r, c, w]) => { const t = mesh(new THREE.TorusGeometry(r, w, 8, 128), neon(c, 2.4), 0, 0.51, 0); t.rotation.x = Math.PI / 2; arena.add(t); });
  const stageGlow = mesh(new THREE.CircleGeometry(4.6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.ember).multiplyScalar(0.6), transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0.515, 0);
  stageGlow.rotation.x = -Math.PI / 2; arena.add(stageGlow);
  // four corner posts with glowing tips
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2, x = Math.cos(a) * 4.9, z = Math.sin(a) * 4.9;
    arena.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.5, 12), metal(0x2a2118, 0.4), x, 1.25, z));
    arena.add(mesh(new THREE.SphereGeometry(0.14, 16, 12), neon(k % 2 ? C.gold : C.ember, 2.6), x, 2.05, z));
  }
  // light shafts from the cave roof
  [[-2.2, C.ember], [2.2, C.gold]].forEach(([x, c]) => arena.add(mesh(new THREE.CylinderGeometry(0.2, 2.2, 16, 24, 1, true), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), x, 8.3, -1.5)));
  const rimE = new THREE.PointLight(C.ember, 26, 12, 2), rimG = new THREE.PointLight(C.gold, 22, 12, 2), front = new THREE.PointLight(0xffe7c4, 7, 14, 2);
  rimE.position.set(-3, 3.5, -2.5); rimG.position.set(3, 3.5, -2.5); front.position.set(0, 3, 5);
  arena.add(rimE, rimG, front);
  // impact flash where the fighters meet
  const flashTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,240,200,1)"); r.addColorStop(0.3, "rgba(255,170,40,.7)"); r.addColorStop(1, "rgba(255,74,23,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flash.position.set(0, 2.5, 0.2); arena.add(flash);

  // fighters: rigged, animated models (swap in the files listed here; they are loaded once and cloned)
  const MODEL_URLS = window.JOYPIT_MODELS || { fighter: "assets/models/soldier-v2.glb" };
  const fighterDefs = [
    { side: -1, tint: null, clip: "Idle" },
    { side: 1, tint: new THREE.Color(1.0, 0.55, 0.38), clip: "Idle" },
  ];
  const mixers = [];
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let modelsLoaded = 0;
  const fighters = fighterDefs.map((d) => {
    const holder = new THREE.Group(); holder.userData = { side: d.side, start: -1, ready: false };
    arena.add(holder); return holder;
  });
  gltf.load(MODEL_URLS.fighter, (g) => {
    const copies = fighterDefs.map((_, i) => (i === 0 ? null : cloneSkinned(g.scene)));   // copy before any scaling
    fighterDefs.forEach((d, i) => {
      const m = i === 0 ? g.scene : copies[i];
      m.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m, true), size = box.getSize(new THREE.Vector3());
      const k = 3.4 / size.y; m.scale.setScalar(k); m.position.y = -box.min.y * k;
      m.rotation.y = Math.PI;                       // the model faces away by default
      m.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        if (d.tint) { o.material = o.material.clone(); o.material.color.multiply(d.tint); }
        if (o.material.envMapIntensity !== undefined) o.material.envMapIntensity = 0.7;
      });
      fighters[i].add(m);
      const mixer = new THREE.AnimationMixer(m);
      const clip = g.animations.find((c) => c.name === d.clip) || g.animations[0];
      if (clip) { const a = mixer.clipAction(clip); a.time = i * 0.7; a.play(); }
      mixers.push(mixer);
      const bone = (n) => m.getObjectByName("mixamorig" + n);
      fighters[i].userData.rig = {
        hips: bone("Hips"), spine: bone("Spine1"), chest: bone("Spine2"), head: bone("Head"),
        lArm: bone("LeftArm"), lFore: bone("LeftForeArm"), lHand: bone("LeftHand"),
        rArm: bone("RightArm"), rFore: bone("RightForeArm"), rHand: bone("RightHand"),
        lUp: bone("LeftUpLeg"), lLeg: bone("LeftLeg"), lFoot: bone("LeftFoot"),
        rUp: bone("RightUpLeg"), rLeg: bone("RightLeg"), rFoot: bone("RightFoot"),
      };
      fighters[i].userData.ready = true;
    });
    modelsLoaded = 1;
  }, undefined, () => { modelsLoaded = 1; });
  setPct(50);

  /* ---------- fight choreography: bones are aimed by direction in each fighter's own frame ---------- */
  // F = toward the opponent, U = up, Rt = the fighter's right. Directions are mixed from these, so a jab
  // really points at the other fighter's head whatever way the model's bones are oriented internally.
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion();
  function aim(bone, child, dir, w) {
    if (!bone || !child || w <= 0) return;
    bone.getWorldPosition(_a); child.getWorldPosition(_b);
    _b.sub(_a).normalize();
    _q.setFromUnitVectors(_b, _d.copy(dir).normalize());
    bone.getWorldQuaternion(_q2); _q2.premultiply(_q);                    // wanted world rotation
    bone.parent.getWorldQuaternion(_pq).invert(); _q2.premultiply(_pq);   // back to local
    bone.quaternion.slerp(_q2, Math.min(1, w));
    bone.updateMatrixWorld(true);
  }
  function turnWorld(bone, axis, ang) {
    if (!bone || !ang) return;
    _q.setFromAxisAngle(axis, ang);
    bone.getWorldQuaternion(_q2); _q2.premultiply(_q);
    bone.parent.getWorldQuaternion(_pq).invert(); _q2.premultiply(_pq);
    bone.quaternion.copy(_q2); bone.updateMatrixWorld(true);
  }
  const pulse = (p, a, b) => { const x = (p - a) / (b - a); return x <= 0 || x >= 1 ? 0 : Math.sin(x * Math.PI); };
  const mix3 = (out, F, U, Rt, f, u, r) => out.set(0, 0, 0).addScaledVector(F, f).addScaledVector(U, u).addScaledVector(Rt, r);
  const vF = new THREE.Vector3(), vU = new THREE.Vector3(0, 1, 0), vR = new THREE.Vector3(), vT = new THREE.Vector3();
  // one exchange lasts ROUND seconds; fighters take turns attacking. Moves: jab-cross combo, or a high kick.
  const ROUND = 2.6;
  function fightPose(h, t, attacker, move, p) {
    const r = h.userData.rig; if (!r) return { lunge: 0, hit: 0 };
    h.updateMatrixWorld(true);
    vF.set(0, 0, 1).applyQuaternion(h.getWorldQuaternion(_pq)).setY(0).normalize();
    vR.crossVectors(vF, vU).normalize();
    const breathe = Math.sin(t * 5) * 0.04;
    // bladed fighting stance: chest turned a little, chin down
    turnWorld(r.hips, vU, -0.35);
    turnWorld(r.chest, vU, 0.15);
    let jab = 0, cross = 0, kick = 0, block = 0, hit = 0, lunge = 0;
    if (attacker) {
      if (move === 0) { jab = pulse(p, 0.12, 0.34); cross = pulse(p, 0.36, 0.6); lunge = Math.max(jab * 0.6, cross); }
      else { kick = pulse(p, 0.15, 0.62); lunge = kick * 0.7; }
    } else {
      block = Math.min(1, pulse(p, 0.05, 0.7) * 1.6);
      hit = move === 0 ? pulse(p, 0.44, 0.66) : pulse(p, 0.32, 0.56);
    }
    // torso: rotate into punches, rock back when hit
    turnWorld(r.chest, vU, cross * 0.55 - jab * 0.2);
    turnWorld(r.spine, vR, -hit * 0.35 + kick * 0.25);
    // arms: guard by default (fists up by the chin), straight out for punches
    const guardUp = 0.55 + block * 0.25;
    [["l", -1, jab], ["r", 1, cross]].forEach(([k, side, strike]) => {
      const arm = r[k + "Arm"], fore = r[k + "Fore"], hand = r[k + "Hand"];
      aim(arm, fore, mix3(vT, vF, vU, vR, 0.55, -0.55 + breathe, side * 0.42), 1);
      aim(fore, hand, mix3(vT, vF, vU, vR, 0.5, guardUp, -side * 0.38), 1);
      if (strike > 0) {
        aim(arm, fore, mix3(vT, vF, vU, vR, 1, 0.08, -side * 0.06), strike);
        aim(fore, hand, mix3(vT, vF, vU, vR, 1, 0.1, -side * 0.08), strike);
      }
    });
    // legs: a wide stance; the right leg snaps up and out for a kick
    aim(r.lUp, r.lLeg, mix3(vT, vF, vU, vR, 0.32, -1, -0.12), 0.9);
    aim(r.lLeg, r.lFoot, mix3(vT, vF, vU, vR, 0.05, -1, -0.05), 0.9);
    aim(r.rUp, r.rLeg, mix3(vT, vF, vU, vR, -0.3, -1, 0.14), 0.9);
    aim(r.rLeg, r.rFoot, mix3(vT, vF, vU, vR, -0.25, -1, 0.05), 0.9);
    if (kick > 0) {
      aim(r.rUp, r.rLeg, mix3(vT, vF, vU, vR, 1, 0.35, 0.1), kick);
      aim(r.rLeg, r.rFoot, mix3(vT, vF, vU, vR, 1, 0.45, 0.05), kick);
    }
    return { lunge, hit: Math.max(jab > 0.85 ? jab : 0, cross > 0.85 ? cross : 0, kick > 0.85 ? kick : 0) };
  }

  /* ---------- 2. stations: six consoles on a turning ring ---------- */
  const ST_CENTER = new THREE.Vector3(0, 0, -40), ST_R = 5.4;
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
    x.fillStyle = "#fff"; x.font = "900 72px SairaX, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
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
    t.add(mesh(new THREE.PlaneGeometry(1.08, 0.6), screenMat("#ff4a17", "#f6c514", "PLAY"), 0, 0, 0.047));
    t.add(mesh(RB(0.28, 0.74, 0.12, 0.11), plastic(0x00b4ff, 0.3), -0.77, 0, 0));
    t.add(mesh(RB(0.28, 0.74, 0.12, 0.11), plastic(0xff3c28, 0.3), 0.77, 0, 0));
    t.position.y = 1.35; t.rotation.x = -0.12; g.add(t);
    g.add(mesh(RB(1.05, 0.62, 0.32, 0.06), plastic(0x0e0e12, 0.4), 0, 0.72, -0.12));
    return g;
  }
  function pc() {
    const g = new THREE.Group();
    g.add(mesh(RB(1.9, 1.1, 0.07, 0.03), plastic(0x0c0c10, 0.3), -0.25, 1.55, 0));
    g.add(mesh(new THREE.PlaneGeometry(1.78, 0.98), screenMat("#f6c514", "#ff4a17", "240 Hz"), -0.25, 1.55, 0.037));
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
    st.add(mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 64), metal(0x17120d, 0.45), 0, 0.15, 0));
    const rg = mesh(new THREE.TorusGeometry(1.32, 0.035, 8, 96), neon(ringColors[i], 2.4), 0, 0.31, 0); rg.rotation.x = Math.PI / 2; st.add(rg);
    const beam = mesh(new THREE.CylinderGeometry(1.25, 1.25, 4.5, 48, 1, true), new THREE.MeshBasicMaterial({ color: ringColors[i], transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 2.55, 0);
    st.add(beam);
    const model = b(); st.add(model);
    ring.add(st);
    stands.push({ st, model, rg, beam });
  });
  setPct(65);

  /* ---------- 3. warriors hall: armoured warriors built from code ---------- */
  const GEN_Z = -80;
  const genre = new THREE.Group(); genre.position.set(0, 0, GEN_Z); scene.add(genre);
  const skin = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.55, sheen: 0.4 });
  const cloth = (c, r = 0.75) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
  const cap = (r, l, m, x, y, z, rz = 0, rx = 0) => { const o = mesh(new THREE.CapsuleGeometry(r, l, 6, 14), m, x, y, z); o.rotation.z = rz; o.rotation.x = rx; return o; };
  function avatarPad(c) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.2, 56), metal(0x17120d, 0.45), 0, 0.1, 0));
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
  const avatarDefs = [[berserker, C.ember], [mech, C.gold], [trooper, C.orange]];
  const avatars = avatarDefs.map(([f, c]) => {
    const holder = new THREE.Group();
    holder.add(avatarPad(c));
    const m = f(); m.position.y = 0.2; holder.add(m);
    genre.add(holder);
    return { holder, m };
  });


  /* ---------- 4. garage: an original armoured racer on a turntable ---------- */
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
  
  const RACE = { period: 6, speed: 17 };

  // garage turntable
  const GAR_Z = -120;
  const garage = new THREE.Group(); garage.position.set(0, 0, GAR_Z); scene.add(garage);
  const turn = new THREE.Group(); garage.add(turn);
  turn.add(mesh(new THREE.CylinderGeometry(4, 4.2, 0.3, 64), metal(0x17120d, 0.35), 0, 0.15, 0));
  const turnRing = mesh(new THREE.TorusGeometry(4.02, 0.04, 8, 128), neon(C.gold, 2.4), 0, 0.31, 0); turnRing.rotation.x = Math.PI / 2; turn.add(turnRing);
  garage.add(mesh(new THREE.CylinderGeometry(0.3, 3.6, 12, 32, 1, true), new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 6.2, 0));
  const garLight = new THREE.PointLight(0xffe2b0, 30, 12, 2); garLight.position.set(0, 6, 2); garage.add(garLight);
  scene.remove(ncRig); turn.add(ncRig); ncRig.position.set(0, 0.3, 0); ncRig.visible = true;
  ncStreaks.forEach((s) => (s.visible = false));

  /* ---------- 5. prices: gold coins falling through the dark ---------- */
  const PR_Z = -160;
  const CO = TIER === 0 ? 14 : 26;
  const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 32), metal(0xe2b21a, 0.3), CO);
  const coinData = [];
  for (let i = 0; i < CO; i++) coinData.push({ x: (Math.random() - 0.5) * 6, z: -5 - Math.random() * 5, y0: Math.random() * 12, sp: 0.5 + Math.random() * 0.8, rx: Math.random() * 6, rs: 1 + Math.random() * 2 });
  const coinRig = new THREE.Group(); coinRig.position.set(0, 0, PR_Z); coinRig.add(coins); scene.add(coinRig);

  /* ---------- 6. exit: an ember glow at the end of the cave ---------- */
  const EXIT_Z = -240;
  const exitLight = new THREE.PointLight(C.ember, 40, 30, 2); exitLight.position.set(0, 6, EXIT_Z - 8); scene.add(exitLight);
  setPct(88);

  /* ---------- layout per screen size ---------- */
  function layout() {
    const m = isMobile(), tab = innerWidth < 1000;
    arena.scale.setScalar(m ? 0.82 : 1);
    arena.position.x = m ? 0 : tab ? 1.6 : 3.0;
    const gap = m ? 1.25 : 2.2;
    avatars.forEach((o, i) => { o.holder.position.set(m ? (i - 1) * gap : 2.6 + i * gap * 1.2, 0, m ? 0 : -i * 0.6); o.holder.scale.setScalar(m ? 0.62 : 1.25); });
    garage.position.x = m ? 0 : tab ? 2.5 : 4.2;
    garage.scale.setScalar(m ? 0.62 : 1);
    coinRig.position.set(m ? 0 : -5.5, 0, PR_Z - (m ? 7 : 0));
    coinRig.scale.setScalar(m ? 0.7 : 1);
  }
  layout();

  /* ---------- camera path keyed to sections ---------- */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const shots = {
    hero:     (m) => m ? { p: V(0, 2.6, 12.8), t: V(0, -1.2, 0) } : { p: V(0.8, 2.2, 10.2), t: V(1.4, 1.55, 0) },
    stations: (m) => m ? { p: V(0, 2.2, ST_CENTER.z + 15), t: V(0, -1.6, ST_CENTER.z + ST_R) } : { p: V(0, 2.0, ST_CENTER.z + 13.5), t: V(0, -0.6, ST_CENTER.z + ST_R) },
    games:    (m) => m ? { p: V(0, 2.4, GEN_Z + 9), t: V(0, -1.7, GEN_Z) } : { p: V(0, 2.4, GEN_Z + 10.5), t: V(0, 0.4, GEN_Z) },
    garage:   (m) => m ? { p: V(0, 3.4, GAR_Z + 9), t: V(0, -1.2, GAR_Z) } : { p: V(-1, 3.0, GAR_Z + 10), t: V(0.5, 0.6, GAR_Z) },
    prices:   (m) => m ? { p: V(0, 4.5, PR_Z + 10), t: V(0, 5.5, PR_Z) } : { p: V(0, 4, PR_Z + 10), t: V(0, 4.5, PR_Z) },
    lounge:   (m) => ({ p: V(0, 4, -196), t: V(0, 14, -226) }),
    visit:    (m) => m ? { p: V(0, 5, EXIT_Z + 8), t: V(0, 13, EXIT_Z - 16) } : { p: V(0, 5, EXIT_Z + 6), t: V(0, 9.5, EXIT_Z - 16) },
  };
  let anchors = [];
  function measure() {
    const m = isMobile();
    anchors = [];
    document.querySelectorAll("[data-cam]").forEach((el) => anchors.push({ y: el.offsetTop, shot: shots[el.dataset.cam](m) }));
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
        if (a.shot !== b.shot) want.p.y += Math.sin(k * Math.PI) * 1.2;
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
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / bloomDiv, innerHeight / bloomDiv), 0.7, 0.55, 0.9);
  composer.addPass(bloom);
  const draw = () => { if (useComposer) composer.render(); else renderer.render(scene, camera); };
  const fx = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; varying vec2 vUv;
      float r(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        c += (r(vUv * 900.0 + uT) - 0.5) * 0.03;
        float l = length(vUv - 0.5); c *= 1.0 - smoothstep(0.4, 0.95, l) * 0.65;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  composer.addPass(fx);
  composer.addPass(new OutputPass());

  addEventListener("resize", () => {
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(innerWidth, innerHeight); composer.setPixelRatio(pixelRatio()); composer.setSize(innerWidth, innerHeight);
    bloom.resolution.set(innerWidth / bloomDiv, innerHeight / bloomDiv);
    emberMat.uniforms.uPx.value = renderer.getPixelRatio();
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    layout(); measure();
  });
  addEventListener("load", measure);
  new ResizeObserver(measure).observe(document.body);

  /* ---------- animate ---------- */
  const clock = { last: performance.now(), elapsedTime: 0, getDelta() { const n = performance.now(), d = (n - this.last) / 1000; this.last = n; this.elapsedTime += d; return d; } };
  const tmp = new THREE.Vector3();
  let ringAngle = 0, visible = true;
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; });

  // adaptive quality: watch real frame times and step down (sharpness, then bloom, then a 30 fps cap) if the device struggles
  const gov = { n: 0, sum: 0, last: performance.now(), cap30: TIER === 0, acc: 0, settled: false };
  function govern(now) {
    const ft = now - gov.last; gov.last = now;
    if (gov.settled || ft > 250) return;
    gov.n++; gov.sum += ft;
    if (gov.n < 60) return;
    const avg = gov.sum / gov.n; gov.n = 0; gov.sum = 0;
    const target = gov.cap30 ? 40 : 24;
    if (avg <= target) { gov.good = (gov.good || 0) + 1; if (gov.good >= 4) gov.settled = true; return; }
    gov.good = 0;
    if (prScale > 0.7) { prScale = Math.max(0.7, prScale - 0.15); renderer.setPixelRatio(pixelRatio()); composer.setPixelRatio(pixelRatio()); composer.setSize(innerWidth, innerHeight); emberMat.uniforms.uPx.value = renderer.getPixelRatio(); }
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
    skyMat.uniforms.uT.value = t; emberMat.uniforms.uT.value = t; fx.uniforms.uT.value = t;

    // fighters: rise in when loaded, face each other square-on and trade blows
    mixers.forEach((m2) => m2.update(dt));
    const ft = J.fightT !== undefined ? J.fightT : t;          // J.fightT freezes the fight for testing
    const round = Math.floor(ft / ROUND), p = (ft % ROUND) / ROUND, move = Math.floor(round / 2) % 2;
    let impact = 0;
    fighters.forEach((h, i) => {
      const u = h.userData; if (!u.ready) return;
      if (u.start < 0) u.start = clock.elapsedTime + i * 0.2;
      const k = reduce ? 1 : THREE.MathUtils.clamp((clock.elapsedTime - u.start) / 1.0, 0, 1), e = 1 - Math.pow(1 - k, 3);
      const attacker = round % 2 === i;
      h.rotation.set(0, -u.side * Math.PI / 2, 0);              // square on to the opponent
      h.scale.setScalar(0.6 + 0.4 * e);
      const res = fightPose(h, ft, attacker, move, p);
      const bounce = Math.abs(Math.sin(ft * 5 + i)) * 0.06;
      const push = attacker ? res.lunge * 0.55 : -(move === 0 ? pulse(p, 0.44, 0.75) : pulse(p, 0.32, 0.65)) * 0.35;
      h.position.set(u.side * (1.85 - push), 0.5 - (1 - e) * 1.5 + bounce, 0);
      impact = Math.max(impact, attacker ? res.hit : 0);
    });
    flash.material.opacity = impact > 0 ? (impact - 0.85) * 4 : 0;
    flash.scale.setScalar(0.5 + impact * 1.1);
    stageGlow.material.opacity = 0.12 + impact * 0.15;

    // stations: turn the ring so the chosen console faces the camera
    let target = -(J.station || 0) * (Math.PI * 2 / 6);
    while (target - ringAngle > Math.PI) target -= Math.PI * 2;
    while (target - ringAngle < -Math.PI) target += Math.PI * 2;
    ringAngle += (target - ringAngle) * (reduce ? 1 : 1 - Math.pow(0.004, dt));
    ring.rotation.y = ringAngle;
    const active = Math.round(J.station || 0);
    stands.forEach((s, i) => {
      s.model.rotation.y = Math.sin(t * 0.5 + i) * 0.35;
      const on = i === active;
      s.rg.scale.setScalar(THREE.MathUtils.lerp(s.rg.scale.x, on ? 1.06 : 1, 0.1));
      s.beam.material.opacity = THREE.MathUtils.lerp(s.beam.material.opacity, on ? 0.12 : 0.02, 0.1);
      s.model.position.y = on ? 0.12 + Math.sin(t * 2) * 0.05 : THREE.MathUtils.lerp(s.model.position.y, 0, 0.1);
    });

    // warriors
    avatars.forEach((o, i) => {
      o.m.position.y = 0.2 + Math.sin(t * 1.6 + i) * 0.05;
      o.m.rotation.y = -0.35 + Math.sin(t * 0.6 + i * 1.3) * 0.3 + mx * 0.5;
      const u = o.m.userData; if (u.anim) u.anim.rotation.x = Math.sin(t * 1.8 + i) * 0.12;
      if (u.flames) u.flames.forEach((f, k) => f.scale.y = 0.8 + Math.abs(Math.sin(t * 20 + k)) * 0.5);
      if (u.core) u.core.rotation.y = t * 2;
    });

    // garage: slow turntable, idling engine
    turn.rotation.y = -0.6 + t * 0.25;
    car.position.y = Math.sin(t * 30) * 0.008;
    ncWheels.forEach((w) => { w.rotation.z = -t * 0.8; });
    car.children.forEach((o) => { if (o.userData.flare) o.scale.y = 0.5 + Math.random() * 0.3; });

    // coins
    coinData.forEach((d, i) => {
      dummy.position.set(d.x, 12 - ((d.y0 + t * d.sp) % 12), d.z);
      dummy.rotation.set(d.rx + t * d.rs, t * 0.7 + i, 0.3);
      dummy.scale.setScalar(1); dummy.updateMatrix(); coins.setMatrixAt(i, dummy.matrix);
    });
    coins.instanceMatrix.needsUpdate = true;

    exitLight.intensity = 34 + Math.sin(t * 3) * 6;
    draw();
  }

  // compile, then reveal
  (async () => {
    try { await Promise.all([document.fonts.load("900 54px SairaX"), document.fonts.load("400 17px Saira")]); } catch (e) {}
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);
    const t0 = performance.now(), wait = TIER === 2 ? 1500 : 600;
    while (!modelsLoaded && performance.now() - t0 < wait) await new Promise((r) => setTimeout(r, 100));
    setPct(100);
    draw();
    document.body.classList.add("world-ready");
    requestAnimationFrame(frame);
    setTimeout(finish, 250);
  })();
}
