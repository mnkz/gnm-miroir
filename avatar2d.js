// avatar2d.js — l'illustration (tracée en SVG) animée par le suivi du visage.
// Pose de la tête, clignements, sourcils, bouche, sourire et regard viennent des
// 478 points et des 52 « blendshapes » de MediaPipe.
import {PARTS, CENTERS} from './avatar-paths.js';

export const COLORS = {bg: '#ffa227', ink: '#14232f', cream: '#ffe4bc'};
const NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth01 = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

export class Avatar2D {
  constructor(host) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '112 112 800 800');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Avatar dessiné animé');
    svg.innerHTML = `
      <g id="av-head">
        <path d="${PARTS.sil}" fill="${COLORS.cream}" fill-rule="evenodd"/>
        <ellipse id="av-mouth" cx="402" cy="688" rx="48" ry="0" fill="${COLORS.ink}"/>
        <path d="${PARTS.ink}" fill="${COLORS.ink}" fill-rule="evenodd"/>
        <g fill="${COLORS.ink}">
          <path id="av-eyeL" d="${PARTS.eyeL}"/>
          <path id="av-eyeR" d="${PARTS.eyeR}"/>
          <path id="av-browL" d="${PARTS.browL}"/>
          <path id="av-browR" d="${PARTS.browR}"/>
          <path id="av-lip" d="${PARTS.lip}"/>
          <path id="av-patch" d="${PARTS.patch}"/>
          <path id="av-must" d="${PARTS.must}"/>
        </g>
      </g>`;
    host.appendChild(svg);
    this.svg = svg;
    this.el = Object.fromEntries(['head', 'mouth', 'eyeL', 'eyeR', 'browL', 'browR', 'lip', 'patch', 'must']
      .map((k) => [k, svg.querySelector(`#av-${k}`)]));
    // État lissé.
    this.s = {roll: 0, yaw: 0, pitch: 0, blinkL: 0, blinkR: 0, browL: 0, browR: 0, jaw: 0, smile: 0, gx: 0, gy: 0};
    this.pitchBase = null;
    this.live = false;
    this._idleBlink = 0;
    this._nextBlink = 2000;
  }

  /** Recalibre la position neutre (tête droite) sur l'image courante. */
  calibrate() { this.pitchBase = null; }

  /**
   * Met à jour l'avatar depuis une image analysée.
   * @param {?Object} frame Résultat de FaceTracker (null = pas de visage).
   * @param {boolean} mirror Affichage miroir (caméra avant).
   * @param {boolean} symEyes Égaliser l'ouverture des yeux (sauf clin d'œil).
   */
  track(frame, mirror, symEyes) {
    if (!frame) return;
    this.live = true;
    const L = frame.landmarks, w = frame.width, h = frame.height;
    const P = (i) => ({x: L[i].x * w, y: L[i].y * h});
    const sx = mirror ? -1 : 1;
    const eR = P(33), eL = P(263), nose = P(1), cR = P(234), cL = P(454), chin = P(152);
    const roll = Math.atan2(eL.y - eR.y, eL.x - eR.x) * sx;
    const half = Math.max(1, Math.abs(cL.x - cR.x) / 2);
    const yaw = clamp((nose.x - (cL.x + cR.x) / 2) / half, -1, 1) * sx;
    const eyeMidY = (eR.y + eL.y) / 2;
    const pr = (nose.y - eyeMidY) / Math.max(1, chin.y - eyeMidY);
    if (this.pitchBase === null) this.pitchBase = pr;
    const pitch = clamp((pr - this.pitchBase) * 4, -1, 1);

    const b = frame.blendshapes ?? new Map(), g = (k) => b.get(k) ?? 0;
    // Gauche/droite côté écran : en miroir, l'œil gauche du sujet est à gauche.
    const [Ls, Rs] = mirror ? ['Left', 'Right'] : ['Right', 'Left'];
    let blinkL = g('eyeBlink' + Ls), blinkR = g('eyeBlink' + Rs);
    if (symEyes) {
      const k = 1 - smooth01(0.15, 0.4, Math.abs(blinkL - blinkR)); // pas de lissage pendant un clin d'œil
      const m = (blinkL + blinkR) / 2;
      blinkL += (m - blinkL) * k; blinkR += (m - blinkR) * k;
    }
    const browUp = g('browInnerUp');
    const browL = browUp * 0.6 + g('browOuterUp' + Ls) * 0.6 - g('browDown' + Ls) * 0.8;
    const browR = browUp * 0.6 + g('browOuterUp' + Rs) * 0.6 - g('browDown' + Rs) * 0.8;
    const jaw = clamp(g('jawOpen') * 1.4, 0, 1);
    const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
    const gaze = frame.gaze ? {x: (frame.gaze.left.x + frame.gaze.right.x) / 2 * sx, y: (frame.gaze.left.y + frame.gaze.right.y) / 2} : {x: 0, y: 0};

    this._ease({roll, yaw, pitch, blinkL, blinkR, browL, browR, jaw, smile, gx: clamp(gaze.x, -1, 1), gy: clamp(gaze.y, -1, 1)});
    this._draw();
  }

  _ease(t) {
    const s = this.s;
    for (const k in t) {
      // Clignements rapides, le reste plus doux.
      const a = k.startsWith('blink') ? 0.7 : k === 'gx' || k === 'gy' ? 0.3 : 0.45;
      s[k] += (t[k] - s[k]) * a;
    }
  }

  /** Animation au repos (pas de caméra) : respiration légère et clignements. */
  idle(dtMs) {
    if (this.live) return;
    const t = performance.now() / 1000, s = this.s;
    this._nextBlink -= dtMs;
    if (this._nextBlink <= 0) { this._idleBlink = 1; this._nextBlink = 2500 + Math.random() * 3000; }
    this._idleBlink = Math.max(0, this._idleBlink - dtMs / 160);
    const bl = Math.sin(this._idleBlink * Math.PI);
    Object.assign(s, {roll: Math.sin(t * 0.7) * 0.03, yaw: Math.sin(t * 0.45) * 0.12, pitch: Math.sin(t * 0.9) * 0.05,
      blinkL: bl, blinkR: bl, browL: 0, browR: 0, jaw: 0, smile: 0, gx: Math.sin(t * 0.45) * 0.2, gy: 0});
    this._draw();
  }

  stop() { this.live = false; }

  _draw() {
    const s = this.s, e = this.el, C = CENTERS;
    const deg = (r) => (r * 180) / Math.PI;
    // Tête : bascule autour du cou, glisse un peu avec le lacet et le tangage.
    e.head.setAttribute('transform',
      `translate(${(s.yaw * 34).toFixed(1)} ${(s.pitch * 28).toFixed(1)}) rotate(${deg(s.roll).toFixed(2)} 500 800) ` +
      `translate(500 512) scale(${(1 - Math.abs(s.yaw) * 0.06).toFixed(3)} 1) translate(-500 -512)`);
    // Yeux : écrasés verticalement pour cligner, décalés pour le regard.
    const eye = (el, c, blink) => {
      const sy = Math.max(0.1, 1 - clamp(blink, 0, 1) * 1.05);
      el.setAttribute('transform', `translate(${(s.gx * 9 + s.yaw * 6).toFixed(1)} ${(s.gy * 6).toFixed(1)}) ` +
        `translate(${c[0]} ${c[1]}) scale(1 ${sy.toFixed(3)}) translate(${-c[0]} ${-c[1]})`);
    };
    eye(e.eyeL, C.eyeL, s.blinkL);
    eye(e.eyeR, C.eyeR, s.blinkR);
    const brow = (el, v, side) => el.setAttribute('transform',
      `translate(0 ${(-clamp(v, -0.6, 1) * 24).toFixed(1)}) rotate(${(-side * clamp(v, -0.6, 1) * 4).toFixed(1)} ${C[side < 0 ? 'browL' : 'browR'].join(' ')})`);
    brow(e.browL, s.browL, -1);
    brow(e.browR, s.browR, 1);
    // Bouche : ouverture sombre sous la moustache, lèvre et mouche descendent.
    const drop = s.jaw * 42;
    e.mouth.setAttribute('ry', (s.jaw * 30).toFixed(1));
    e.mouth.setAttribute('cy', (690 + s.jaw * 12).toFixed(1));
    e.mouth.setAttribute('rx', (46 + s.smile * 10).toFixed(1));
    e.lip.setAttribute('transform', `translate(0 ${drop.toFixed(1)}) translate(${C.lip[0]} ${C.lip[1]}) scale(${(1 + s.smile * 0.25).toFixed(3)} 1) translate(${-C.lip[0]} ${-C.lip[1]})`);
    e.patch.setAttribute('transform', `translate(0 ${(drop * 1.05).toFixed(1)})`);
    e.must.setAttribute('transform', `translate(0 ${(s.jaw * 4 - s.smile * 5).toFixed(1)}) translate(${C.must[0]} ${C.must[1]}) scale(${(1 + s.smile * 0.08).toFixed(3)} 1) translate(${-C.must[0]} ${-C.must[1]})`);
  }
}
