// GNM Miroir — prototype minimal : tête 3D GNM pilotée par la webcam.
// Modèle + solveur repris tels quels de xrblocks/samples/avatar_lab/gnm (Apache-2.0).
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GNMHeadModel} from './GNMModel.js';
import {FaceRetargeter, fitIdentity} from './FaceFit.js';
import {Avatar2D} from './avatar2d.js';
import {FaceTracker, openCamera, closeCamera, getVideoDevices, decodeImage} from './FaceTracking.js';

const CDN = 'https://rawcdn.githack.com/xrblocks/assets-gnm/35ab2adcfd38ebc8741b89c8fa96b19e39076cf8';
const ASSETS = new URLSearchParams(location.search).has('local') ? './assets-local' : CDN;

const COLORS = ['#d9a183', '#f2eddc', '#c4726b', '#b44f48', '#f4f2ec', '#5d4630', '#100e0d'];
const HEAD = 1, EYES = [2, 3], MAX_GAZE = 0.5;
const BUDGET = {left_eye_region: 8, right_eye_region: 8, lower_face_region: 4, tongue: 0, pupils: 0};

const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; };

let model, mesh, geometry, posAttr, renderer, scene, camera, controls;
let tracker = null, trackerLoading = null, retargeter = null;
let video = null, facing = 'user', deviceId = null, lastTime = -1, lastFrame = null;
const gazeS = {x: 0, y: 0};
let view = '2d', avatar = null, lastLoop = performance.now();

async function boot() {
  avatar = new Avatar2D($('avatar'));
  const idleLoop = () => { if (!renderer) { avatar.idle(16); requestAnimationFrame(idleLoop); } };
  idleLoop();
  const bar = document.querySelector('#loading .bar div');
  model = await GNMHeadModel.load(`${ASSETS}/gnm_head_web.bin`, (p) => { bar.style.width = `${Math.round(p * 100)}%`; });
  build3D();
  $('loading').remove();
  window.gnm = {model, camera, controls, avatar};
  if (!video) status('Prêt. Démarre la caméra.');
}

function build3D() {
  const canvas = $('three');
  renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffa227');
  camera = new THREE.PerspectiveCamera(30, 1, 0.01, 10);

  scene.add(new THREE.HemisphereLight(0xfff4ea, 0x202028, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(0.7, 0.8, 0.9); scene.add(key);
  const fill = new THREE.DirectionalLight(0xbfd4ff, 0.7); fill.position.set(-1.1, -0.1, 0.4); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffd2b8, 1.2); rim.position.set(-0.2, 0.4, -1.4); scene.add(rim);

  geometry = new THREE.BufferGeometry();
  posAttr = new THREE.BufferAttribute(new Float32Array(model.numRenderVertices * 3), 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  const pal = COLORS.map((c) => new THREE.Color(c));
  const col = new Float32Array(model.numRenderVertices * 3);
  for (let v = 0; v < model.numRenderVertices; v++) {
    const c = pal[model.materialId[v]] ?? pal[0];
    col.set([c.r, c.g, c.b], v * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setIndex(new THREE.BufferAttribute(Uint16Array.from(model.triangles), 1));
  mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.58, metalness: 0.02}));
  mesh.frustumCulled = false;
  scene.add(mesh);
  refresh();

  geometry.computeBoundingSphere();
  const {center, radius} = geometry.boundingSphere;
  controls = new OrbitControls(camera, canvas);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.enablePan = false;
  camera.position.set(center.x, center.y, center.z + radius * 4.2);
  controls.minDistance = radius * 1.6;
  controls.maxDistance = radius * 10;

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return; // vue masquée
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
    // Portrait (téléphone) : reculer pour que la tête tienne en largeur.
    const d = (radius * 4.2) / Math.min(1, camera.aspect * 1.25);
    const dir = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, d);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  renderer.setAnimationLoop(loop);
}

function refresh() {
  model.computeVertices(posAttr.array);
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();
}

function loop() {
  const now = performance.now();
  tick();
  avatar.idle(now - lastLoop);
  lastLoop = now;
  if (view !== '3d') return; // la vue 3D ne calcule et n'affiche rien quand elle est masquée
  if (model.dirty) refresh();
  controls.update();
  renderer.render(scene, camera);
}


// ------------------------------------------------------ yeux symétriques --
// Égalise l'ouverture des deux yeux (sur les points MediaPipe, avant le calcul)
// tant que les deux yeux font à peu près la même chose. Un clin d'œil (grosse
// différence de clignement) désactive l'égalisation : il passe tel quel.
const EYE_RINGS = [
  {a: 33, b: 133, inner: [246, 161, 160, 159, 158, 157, 173, 7, 163, 144, 145, 153, 154, 155],
    outer: [247, 30, 29, 27, 28, 56, 190, 25, 110, 24, 23, 22, 26, 112], blink: 'eyeBlinkRight'},
  {a: 263, b: 362, inner: [466, 388, 387, 386, 385, 384, 398, 249, 390, 373, 374, 380, 381, 382],
    outer: [467, 260, 259, 257, 258, 286, 414, 255, 339, 254, 253, 252, 256, 341], blink: 'eyeBlinkLeft'},
];
let symEyes = true;
const smooth01 = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function eyeFrame(L, eye, aspect) {
  const A = L[eye.a], B = L[eye.b];
  const ax = A.x * aspect, bx = B.x * aspect;
  const w = Math.hypot(bx - ax, B.y - A.y) || 1e-6;
  const u = [(bx - ax) / w, (B.y - A.y) / w], n = [-u[1], u[0]];
  const m = [(ax + bx) / 2, (A.y + B.y) / 2];
  let open = 0;
  for (const i of eye.inner) open += Math.abs((L[i].x * aspect - m[0]) * n[0] + (L[i].y - m[1]) * n[1]);
  return {u, n, m, ratio: open / eye.inner.length / w};
}

function symmetrizeEyes(landmarks, aspect, blendshapes, force = false) {
  if (!symEyes) return landmarks;
  const L = landmarks.slice();
  const f = EYE_RINGS.map((e) => eyeFrame(L, e, aspect));
  const bl = EYE_RINGS.map((e) => blendshapes?.get?.(e.blink) ?? 0);
  // 1 = égaliser, 0 = laisser (clin d'œil franc).
  const w = force ? 1 : 1 - smooth01(0.15, 0.4, Math.abs(bl[0] - bl[1]));
  if (w <= 0) return landmarks;
  const target = (f[0].ratio + f[1].ratio) / 2;
  EYE_RINGS.forEach((eye, k) => {
    const {u, n, m, ratio} = f[k];
    const s = 1 + (target / Math.max(ratio, 1e-6) - 1) * w;
    const move = (i, g) => {
      const p = L[i], dx = p.x * aspect - m[0], dy = p.y - m[1];
      const along = dx * u[0] + dy * u[1], across = (dx * n[0] + dy * n[1]) * g;
      L[i] = {...p, x: (m[0] + along * u[0] + across * n[0]) / aspect, y: m[1] + along * u[1] + across * n[1]};
    };
    for (const i of eye.inner) move(i, s);
    for (const i of eye.outer) move(i, 1 + (s - 1) * 0.5);
  });
  return L;
}
window.__symmetrizeEyes = symmetrizeEyes;

// ---------------------------------------------------------------- tracking --

async function ensureTracker() {
  if (tracker) return tracker;
  trackerLoading ??= FaceTracker.create(status).then((t) => (tracker = t)).catch((e) => { trackerLoading = null; throw e; });
  return trackerLoading;
}

function rt() {
  retargeter ??= new FaceRetargeter(model, {regionBudget: BUDGET});
  return retargeter;
}

async function startCamera(opts = {}) {
  await ensureTracker();
  if (video) closeCamera(video);
  status(facing === 'environment' ? 'Ouverture caméra arrière…' : 'Ouverture caméra avant…');
  video = await openCamera({width: 960, height: 720, facingMode: facing, deviceId: opts.deviceId});
  const s = video.srcObject.getVideoTracks()[0]?.getSettings?.() ?? {};
  deviceId = s.deviceId ?? null;
  if (s.facingMode) facing = s.facingMode;
  await tracker.beginVideo();
  if (model) rt().reset();
  lastTime = -1;
  $('preview').classList.add('on');
  $('cam').textContent = 'Arrêter la caméra';
  $('fit').disabled = false;
  $('flip').disabled = false;
  status('Visage neutre face caméra, puis « Capturer mon visage ».');
}

function stopCamera() {
  if (video) closeCamera(video);
  video = null;
  $('preview').classList.remove('on');
  $('cam').textContent = 'Démarrer la caméra';
  $('fit').disabled = $('flip').disabled = true;
  model.resetPose();
  avatar.stop();
  status('Caméra arrêtée.');
}

async function flipCamera() {
  const devs = await getVideoDevices().catch(() => []);
  let next;
  if (devs.length > 1) {
    const i = devs.findIndex((d) => d.deviceId === deviceId);
    next = devs[(i + 1) % devs.length];
    const l = (next.label || '').toLowerCase();
    facing = /back|rear|arri|environment|world/.test(l) ? 'environment' : /front|avant|user|facetime|selfie/.test(l) ? 'user' : facing === 'user' ? 'environment' : 'user';
  } else {
    facing = facing === 'user' ? 'environment' : 'user';
  }
  await startCamera({deviceId: next?.deviceId});
}

function tick() {
  if (!video || !tracker || video.readyState < 2 || video.currentTime === lastTime) return;
  lastTime = video.currentTime;
  let frame = null;
  try { frame = tracker.detectVideo(video, performance.now()); } catch (e) { console.warn(e); return; }
  if (frame) {
    lastFrame = window.gnm.lastFrame = frame;
    avatar.track(frame, facing !== 'environment', symEyes);
    if (view === '3d' && model) apply(rt().solve(symmetrizeEyes(frame.landmarks, frame.aspect, frame.blendshapes), frame.aspect), frame);
  }
  drawPreview(video, video.videoWidth, video.videoHeight, frame, facing !== 'environment');
}

function apply(sol, frame) {
  model.setExpressionVector(sol.expression);
  const r = sol.headRotation;
  model.setJointRotation(HEAD, r[0], r[1], r[2]);
  if (frame?.gaze) {
    const c = (v) => Math.max(-1, Math.min(1, v));
    gazeS.x += (c((frame.gaze.left.x + frame.gaze.right.x) / 2) - gazeS.x) * 0.25;
    gazeS.y += (c((frame.gaze.left.y + frame.gaze.right.y) / 2) - gazeS.y) * 0.25;
    for (const j of EYES) model.setJointRotation(j, -gazeS.y * MAX_GAZE, gazeS.x * MAX_GAZE, 0);
  }
}

function setIdentity(id) {
  model.setIdentityVector(id);
  rt().setIdentity(id);
}

function fitFromFrame(frame, label) {
  if (!model) { status('Avatar recalé. (Modèle 3D encore en chargement.)'); return; }
  const fit = fitIdentity(model, symmetrizeEyes(frame.landmarks, frame.aspect, null, true), frame.aspect);
  setIdentity(fit.identity);
  status(`${label} : écart ${fit.rmsBefore.toFixed(1)} → ${fit.rmsAfter.toFixed(1)} mm sur ${fit.points} points.`);
}

function drawPreview(src, w, h, frame, mirror) {
  const cv = $('preview'), ctx = cv.getContext('2d');
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  ctx.save();
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, 0, 0, w, h);
  if (frame) {
    const r = Math.max(1, Math.round(Math.min(w, h) / 400));
    ctx.fillStyle = 'rgba(255,140,110,.85)';
    for (const p of frame.landmarks) { ctx.beginPath(); ctx.arc(p.x * w, p.y * h, r, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}

async function fitPhoto(file) {
  await ensureTracker();
  if (video) stopCamera();
  status('Analyse de la photo…');
  const bmp = await decodeImage(file);
  const frame = await tracker.detectImage(bmp, bmp.width, bmp.height);
  $('preview').classList.add('on');
  drawPreview(bmp, bmp.width, bmp.height, frame, false);
  if (!frame) { status('Aucun visage trouvé sur la photo.'); return; }
  fitFromFrame(frame, 'Photo');
  avatar.calibrate();
  avatar.track(frame, false, symEyes);
  if (!model) return;
  rt().reset();
  apply(rt().solve(symmetrizeEyes(frame.landmarks, frame.aspect, frame.blendshapes), frame.aspect), frame);
}

// --------------------------------------------------------------------- UI --

const guard = (fn) => async (...a) => {
  try { await fn(...a); } catch (e) {
    console.error(e);
    status(e?.name === 'NotAllowedError' ? 'Accès caméra refusé (autorise-le dans le navigateur).'
      : e?.name === 'NotFoundError' ? 'Aucune caméra trouvée.' : `Erreur : ${e.message}`);
  }
};

$('cam').addEventListener('click', guard(() => (video ? stopCamera() : startCamera())));
$('flip').addEventListener('click', guard(flipCamera));
$('fit').addEventListener('click', guard(() => {
  if (!lastFrame) throw new Error('aucun visage détecté pour l’instant');
  avatar.calibrate();
  fitFromFrame(lastFrame, 'Visage capturé');
}));
$('photo').addEventListener('change', guard(async (e) => { const f = e.target.files[0]; if (f) await fitPhoto(f); e.target.value = ''; }));
$('sym').addEventListener('click', () => {
  symEyes = !symEyes;
  $('sym').textContent = symEyes ? 'Yeux : égalisés' : 'Yeux : réels';
  $('sym').setAttribute('aria-pressed', String(symEyes));
  status(symEyes ? 'Ouverture des yeux égalisée (clins d’œil conservés). Recapture ton visage pour l’appliquer à la forme.' : 'Yeux réels, sans égalisation.');
});
$('view').addEventListener('click', () => {
  view = view === '2d' ? '3d' : '2d';
  document.body.dataset.view = view;
  $('view').textContent = view === '2d' ? 'Vue 3D GNM' : 'Vue avatar';
  if (view === '3d' && lastFrame) refresh();
});
$('reset').addEventListener('click', () => {
  avatar.calibrate();
  if (!model) return;
  setIdentity(new Float32Array(model.identityDim));
  model.resetExpression(); model.resetPose();
  status('Visage remis au modèle neutre.');
});

if (!window.isSecureContext) status('⚠ La caméra exige HTTPS (ou localhost).');
boot().catch((e) => { console.error(e); document.querySelector('#loading p').textContent = `Échec du chargement : ${e.message}`; });
