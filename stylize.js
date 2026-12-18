// stylize.js — habille la tête GNM façon illustration : aplats crème / bleu nuit,
// cheveux avec banane, barbe, moustache, gros sourcils, lunettes rondes, contour.
// Tout est calculé une fois sur le visage neutre (template) : les zones suivent
// ensuite le maillage quand il se déforme (identité, expressions, rotation).
import * as THREE from 'three';
import {FACE_CORRESPONDENCE as C} from './FaceCorrespondence.js';

export const PALETTE = {bg: '#ffa02a', skin: '#ffe3ba', shade: '#f5c99a', ink: '#172331'};

const lmIndex = new Map(Array.from(C.landmarks).map((l, i) => [l, C.vertices[i]]));
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function templateNormals(model) {
  const T = model.template, tri = model.triangles, N = new Float32Array(T.length);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = T[b] - T[a], uy = T[b + 1] - T[a + 1], uz = T[b + 2] - T[a + 2];
    const vx = T[c] - T[a], vy = T[c + 1] - T[a + 1], vz = T[c + 2] - T[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += nx; N[i + 1] += ny; N[i + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
  }
  return N;
}

// Distance 2D (x, y : vue de face) d'un point à une polyligne de landmarks.
function polyDist(T, x, y, ids) {
  const P = ids.filter((i) => lmIndex.has(i)).map((i) => { const v = lmIndex.get(i) * 3; return [T[v], T[v + 1]]; });
  let d = Infinity;
  for (let k = 0; k + 1 < P.length; k++) {
    const [ax, ay] = P[k], [bx, by] = P[k + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return d;
}

// Sourcils : milieu entre le bord haut et le bord bas MediaPipe.
const BROWS = [
  [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55]],
  [[300, 293, 334, 296, 336], [276, 283, 282, 295, 285]],
];
const LIP_LINE = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
// Ailes du nez (contour narines), comme le trait du dessin.
const NOSE_LINES = [[188, 114, 217, 198, 209, 49, 64, 98, 97, 2], [412, 343, 437, 420, 429, 279, 294, 327, 326, 2]];

/**
 * Calcule pour chaque sommet un « taux d'encre » continu (0 = peau, 1 = encre) :
 * interpolé sur les triangles puis seuillé à 0,5 au pixel, il donne des bords
 * nets et lisses malgré la résolution du maillage. Ajoute aussi du volume aux
 * cheveux / barbe en modifiant le template.
 */
export function stylizeModel(model) {
  const T = model.template, V = model.numVertices, N = templateNormals(model);
  const ink = new Float32Array(V);
  const lift = new Float32Array(V);
  const protect = new Set(C.vertices);
  const soft = (sd, w = 0.0025) => smooth(-w, w, sd);
  const mix = (a, b, t) => a + (b - a) * t;

  const browPts = BROWS.map(([up, lo]) => up.map((u, k) => {
    const a = lmIndex.get(u) * 3, b = lmIndex.get(lo[k]) * 3;
    return [(T[a] + T[b]) / 2, (T[a + 1] + T[b + 1]) / 2];
  }));
  const segDist = (P, x, y) => {
    let d = Infinity;
    for (let k = 0; k + 1 < P.length; k++) {
      const [ax, ay] = P[k], [bx, by] = P[k + 1];
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
      d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return d;
  };

  // Yeux : grosse pastille sombre autour de l'iris (comme le dessin), le reste crème.
  const eyes = [1, 2].map((comp) => {
    const c = [0, 0, 0], ir = [0, 0, 0]; let n = 0, m = 0;
    for (let v = 0; v < V; v++) {
      if (model.componentId[v] !== comp) continue;
      for (let k = 0; k < 3; k++) c[k] += T[v * 3 + k]; n++;
      if (model.materialId[v] === 5 || model.materialId[v] === 6) { for (let k = 0; k < 3; k++) ir[k] += T[v * 3 + k]; m++; }
    }
    const ctr = c.map((x) => x / n), f = ir.map((x, k) => x / m - ctr[k]), l = Math.hypot(...f);
    return {ctr, fwd: f.map((x) => x / l)};
  });

  for (let v = 0; v < V; v++) {
    const mat = model.materialId[v], comp = model.componentId[v];
    const x = T[v * 3], y = T[v * 3 + 1], z = T[v * 3 + 2], ax = Math.abs(x);
    if (comp === 1 || comp === 2) {
      const e = eyes[comp - 1], d = [x - e.ctr[0], y - e.ctr[1], z - e.ctr[2]], l = Math.hypot(...d);
      const cos = (d[0] * e.fwd[0] + d[1] * e.fwd[1] + d[2] * e.fwd[2]) / l;
      ink[v] = smooth(0.62, 0.68, cos);
      continue;
    }
    if (mat !== 0) { ink[v] = 1; continue; } // dents, gencives, langue : intérieur de bouche sombre

    const ear = Math.min(soft(ax - 0.068), soft(y - 0.232), soft(0.322 - y), soft(z + 0.03), soft(0.055 - z));

    // Cheveux : ligne frontale haute, descend aux tempes, puis jusqu'à la nuque.
    const frontY = 0.352 - 0.05 * smooth(0.035, 0.075, ax);
    const hairY = mix(mix(0.15, 0.27, smooth(-0.02, 0.01, z)), frontY, smooth(0.045, 0.075, z));
    const hair = Math.min(soft(y - hairY, 0.004), 1 - ear);

    // Barbe : joues sous la diagonale patte -> coin de bouche, mâchoire, cou, pattes.
    const cheekLine = Math.min(0.278, 0.198 + (ax - 0.036) * (0.08 / 0.035));
    const beard = Math.min(1 - ear, Math.max(
      Math.min(soft(z), soft(cheekLine - y, 0.0035), soft(ax - 0.034, 0.0035)),
      Math.min(soft(0.197 - y), soft(z + 0.03)),
      Math.min(soft(z - 0.02), soft(0.075 - z), soft(ax - 0.055), soft(0.31 - y)),
    ));

    // Moustache épaisse, tombante aux coins.
    const mTop = 0.2515 - 0.006 * (ax / 0.03) ** 2;
    const mBot = 0.2385 - 0.017 * smooth(0.012, 0.03, ax);
    const moustache = Math.min(soft(z - 0.105), soft(0.032 - ax, 0.0015), soft(mTop - y, 0.0012), soft(y - mBot, 0.0012));

    // Mouche sous la lèvre (petit triangle pointe en bas).
    const patch = Math.min(soft(z - 0.11), soft(y - 0.205, 0.001), soft(0.2185 - y, 0.001),
      soft(0.0008 + 0.0065 * (y - 0.205) / 0.0135 - ax, 0.001));

    const brow = Math.min(soft(z - 0.085), soft(0.0068 - Math.min(segDist(browPts[0], x, y), segDist(browPts[1], x, y)), 0.0015));
    const lip = Math.min(soft(z - 0.11), soft(0.0011 - polyDist(T, x, y, LIP_LINE), 0.0007), soft(0.021 - ax, 0.002));

    const nose = Math.min(soft(z - 0.105), soft(0.001 - Math.min(polyDist(T, x, y, NOSE_LINES[0]), polyDist(T, x, y, NOSE_LINES[1])), 0.0006), soft(y - 0.248, 0.002));
    ink[v] = Math.max(hair, beard, moustache, patch, brow, lip, nose);

    if (!protect.has(v)) {
      const q = Math.exp(-(((x + 0.03) / 0.045) ** 2 + ((y - 0.375) / 0.035) ** 2 + ((z - 0.11) / 0.04) ** 2));
      lift[v] = hair * smooth(0, 0.015, y - hairY) * (0.006 + 0.03 * q)
        + (1 - hair) * (beard * 0.0035 * smooth(0, 0.012, 0.278 - y) + moustache * 0.002);
    }
  }
  for (let v = 0; v < V; v++) {
    const l = lift[v];
    if (!l) continue;
    T[v * 3] += N[v * 3] * l; T[v * 3 + 1] += N[v * 3 + 1] * l; T[v * 3 + 2] += N[v * 3 + 2] * l;
  }
  model.dirty = true;
  return {ink};
}

/** Taux d'encre par sommet de rendu (attribut « ink »). */
export function styleInk(model, ink) {
  const out = new Float32Array(model.numRenderVertices);
  for (let v = 0; v < model.numRenderVertices; v++) out[v] = ink[v < model.numVertices ? v : model.uvSource[v]];
  return out;
}

/** Index sans le bas du cou (la tête s'arrête sous la barbe, comme le dessin). */
export function styleIndex(model) {
  const T = model.template, tri = model.triangles, out = [];
  for (let t = 0; t < tri.length; t += 3) {
    let keep = false;
    for (let k = 0; k < 3; k++) if (T[tri[t + k] * 3 + 1] > 0.18) keep = true;
    if (keep) out.push(tri[t], tri[t + 1], tri[t + 2]);
  }
  return Uint16Array.from(out);
}

/** Matériau toon 2 tons : crème ou encre selon l'attribut « ink » seuillé au pixel. */
export function toonMaterial() {
  const data = new Uint8Array([170, 170, 170, 255, 255, 255, 255, 255]);
  const grad = new THREE.DataTexture(data, 2, 1, THREE.RGBAFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter;
  grad.needsUpdate = true;
  const m = new THREE.MeshToonMaterial({color: 0xffffff, gradientMap: grad});
  m.onBeforeCompile = (sh) => {
    sh.uniforms.skinCol = {value: new THREE.Color(PALETTE.skin)};
    sh.uniforms.inkCol = {value: new THREE.Color(PALETTE.ink)};
    sh.vertexShader = 'attribute float ink;\nvarying float vInk;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvInk = ink;');
    sh.fragmentShader = 'uniform vec3 skinCol;\nuniform vec3 inkCol;\nvarying float vInk;\n' +
      sh.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\nfloat aa = fwidth(vInk) * 0.75;\ndiffuseColor.rgb = mix(skinCol, inkCol, smoothstep(0.5 - aa, 0.5 + aa, vInk));');
  };
  return m;
}

/** Contour noir par « coque inversée » : même géométrie, gonflée, faces arrière. */
export function outlineMesh(geometry, width = 0.0022) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {color: {value: new THREE.Color(PALETTE.ink)}, width: {value: width}},
    vertexShader: `uniform float width;
      void main(){ vec3 p = position + normal * width;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }`,
    side: THREE.BackSide,
  });
  const m = new THREE.Mesh(geometry, mat);
  m.frustumCulled = false;
  return m;
}

/** Lunettes rondes, recalées à chaque image sur les yeux du maillage. */
export class Glasses {
  constructor() {
    const ink = new THREE.MeshBasicMaterial({color: PALETTE.ink});
    this.group = new THREE.Group();
    this.rings = [0, 1].map(() => {
      const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.075, 10, 48), ink);
      this.group.add(r);
      return r;
    });
    const cyl = () => { const c = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), ink); this.group.add(c); return c; };
    this.bridge = cyl();
    this.arms = [cyl(), cyl()];
    this.ids = ['33', '133', '263', '362', '168', '234', '454', '10', '152'].map((s) => lmIndex.get(+s));
    this._v = Array.from({length: 12}, () => new THREE.Vector3());
  }

  _p(pos, i, out) { const v = this.ids[i] * 3; return out.set(pos[v], pos[v + 1], pos[v + 2]); }

  _stick(mesh, a, b, r) {
    const d = this._v[11].subVectors(b, a);
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.scale.set(r, d.length(), r);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }

  update(pos) {
    const [r0, r1, l0, l1, bridge, earR, earL, top, chin, X, Y, Z] = this._v;
    this._p(pos, 0, r0); this._p(pos, 1, r1); this._p(pos, 2, l0); this._p(pos, 3, l1);
    this._p(pos, 4, bridge); this._p(pos, 5, earR); this._p(pos, 6, earL); this._p(pos, 7, top); this._p(pos, 8, chin);
    const cR = r0.clone().add(r1).multiplyScalar(0.5), cL = l0.clone().add(l1).multiplyScalar(0.5);
    X.subVectors(cL, cR); const eyeDist = X.length(); X.normalize();
    Y.subVectors(top, chin).normalize(); Z.crossVectors(X, Y).normalize(); Y.crossVectors(Z, X);
    const basis = new THREE.Matrix4().makeBasis(X, Y, Z);
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    const R = eyeDist * 0.45; // rayon des verres
    const fwd = Z.clone().multiplyScalar(eyeDist * 0.2), up = Y.clone().multiplyScalar(eyeDist * 0.02);
    const centers = [cR.add(fwd).add(up), cL.add(fwd).add(up)];
    this.rings.forEach((ring, k) => {
      ring.position.copy(centers[k]); ring.quaternion.copy(q); ring.scale.setScalar(R);
    });
    const tube = R * 0.075;
    const inR = centers[0].clone().addScaledVector(X, R), inL = centers[1].clone().addScaledVector(X, -R);
    this._stick(this.bridge, inR, inL, tube);
    const outR = centers[0].clone().addScaledVector(X, -R), outL = centers[1].clone().addScaledVector(X, R);
    const earTip = (ear, side) => ear.clone().addScaledVector(Y, eyeDist * 0.25).addScaledVector(X, side * eyeDist * 0.08);
    this._stick(this.arms[0], outR, earTip(earR, -1), tube);
    this._stick(this.arms[1], outL, earTip(earL, 1), tube);
  }
}
