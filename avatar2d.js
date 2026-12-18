// avatar2d.js — ta tête (head.png, pupilles et bouche effacées, comme sur le
// portfolio) animée par le suivi du visage. Yeux et bouche sont redessinés en
// SVG avec les mêmes formes que le shader du portfolio (src/scripts/head.js) :
// pupilles qui regardent, trait de paupière fermée, lèvre effilée, sourire en
// coin, bouche « o ». Rien n'est découpé dans le dessin : pas de raccords.
export const COLORS = {bg: '#ffa227', ink: '#14232f'};
const NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// Coordonnées de l'image d'origine 1024×1024 (head.png en est un recadrage).
const EYES = [{c: [315.1, 495.7], r: [22, 29.5]}, {c: [507.6, 497.6], r: [23, 30.5]}];
const CROP = {x: 133, y: 133, size: 757};
// Barbichette et sourcils, tracés depuis le dessin d'origine (effacés de head.png).
const PATCH = 'M376.5 749.6C366.9 743.2 361.0 734.8 361.0 727.8C361.0 725.7 360.9 725.7 372.5 727.0C377.4 727.6 390.8 728.1 402.2 728.2C425.5 728.3 424.8 728.0 423.5 736.0C422.7 740.6 422.6 740.7 413.0 744.9C392.4 754.0 384.5 755.1 376.5 749.6Z';
const PATCH_C = [391.4, 737.6];
const BROWS = [{d: 'M341.0 441.9C327.5 431.4 311.3 426.0 293.5 426.0C288.0 426.0 281.7 426.5 279.5 427.0C277.3 427.5 275.4 427.7 275.2 427.5C274.9 427.2 276.4 408.5 277.6 398.8L278.2 394.2L284.4 393.1C299.4 390.5 318.6 392.5 333.5 398.2C339.6 400.6 342.6 402.5 346.6 406.4C353.2 413.1 354.9 418.9 353.0 429.1L351.8 436.0L356.5 441.5L361.2 447.0L354.4 446.9C347.7 446.9 347.3 446.7 341.0 441.9Z', c: [316.2, 414.0]},{d: 'M434.0 450.2C434.0 449.7 436.7 446.2 440.0 442.2L446.0 435.1L443.9 431.0C439.5 422.5 440.4 413.3 446.5 406.3C452.9 398.8 468.3 393.4 493.3 389.9C505.8 388.1 511.1 387.9 523.5 388.4C563.3 390.0 583.2 401.2 590.4 426.2C592.1 432.0 591.4 436.3 588.4 437.4C587.7 437.7 582.1 436.6 575.9 434.9C569.8 433.3 563.8 432.0 562.8 432.0C561.3 432.0 563.0 434.3 569.6 441.2L578.4 450.5L574.2 450.8C570.5 451.1 569.7 450.7 566.3 447.0C557.8 437.5 544.2 429.0 530.0 424.4C522.1 421.8 520.3 421.6 505.5 421.6C490.7 421.6 488.9 421.8 481.0 424.4C466.8 429.0 453.2 437.5 444.7 446.9C441.7 450.2 440.3 451.0 437.5 451.0C435.6 451.0 434.0 450.6 434.0 450.2Z', c: [515.7, 412.3]}];

export class Avatar2D {
  constructor(host) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '112 112 800 800');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Avatar dessiné animé');
    svg.innerHTML = `
      <g id="av-head" fill="${COLORS.ink}" stroke="${COLORS.ink}">
        <image href="./head.png" x="${CROP.x}" y="${CROP.y}" width="${CROP.size}" height="${CROP.size}"/>
        <ellipse id="av-pL" stroke="none"/><ellipse id="av-pR" stroke="none"/>
        <path id="av-lL" fill="none" stroke-width="13" stroke-linecap="round"/>
        <path id="av-lR" fill="none" stroke-width="13" stroke-linecap="round"/>
        <path id="av-lip" stroke="none"/>
        <ellipse id="av-o" stroke="none"/>
        <path id="av-patch" stroke="none" d="${PATCH}"/>
        <path id="av-bL" stroke="none" d="${BROWS[0].d}"/><path id="av-bR" stroke="none" d="${BROWS[1].d}"/>
      </g>`;
    host.appendChild(svg);
    this.svg = svg;
    this.el = Object.fromEntries(['head', 'pL', 'pR', 'lL', 'lR', 'lip', 'o', 'patch', 'bL', 'bR'].map((k) => [k, svg.querySelector(`#av-${k}`)]));
    this.s = {roll: 0, yaw: 0, pitch: 0, browL: 0, browR: 0, openL: 1, openR: 1, mouthO: 0, smirk: 0, smile: 0, gx: 0, gy: 0};
    this.pitchBase = null;
    this.live = false;
    this._blink = 0;
    this._nextBlink = 2000;
    this._draw();
  }

  /** Recalibre la position neutre (tête droite) sur l'image courante. */
  calibrate() { this.pitchBase = null; }
  stop() { this.live = false; }

  /**
   * @param {?Object} frame Résultat de FaceTracker.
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
    // Œil gauche à l'écran = œil gauche du sujet en miroir, son œil droit sinon.
    const [Ls, Rs] = mirror ? ['Left', 'Right'] : ['Right', 'Left'];
    let blinkL = g('eyeBlink' + Ls), blinkR = g('eyeBlink' + Rs);
    if (symEyes) {
      const k = 1 - sstep(0.15, 0.4, Math.abs(blinkL - blinkR)); // un vrai clin d'œil passe
      const m = (blinkL + blinkR) / 2;
      blinkL += (m - blinkL) * k; blinkR += (m - blinkR) * k;
    }
    const openL = 1 - sstep(0.25, 0.65, blinkL), openR = 1 - sstep(0.25, 0.65, blinkR);
    const brow = (side) => clamp(g('browInnerUp') * 0.7 + g('browOuterUp' + side) * 0.6 - g('browDown' + side) * 1.1, -1, 1);
    const browL = brow(Ls), browR = brow(Rs);
    const mouthO = sstep(0.08, 0.6, g('jawOpen'));
    const smL = g('mouthSmile' + Ls), smR = g('mouthSmile' + Rs);
    const smirk = clamp((smR - smL) * 1.5, -1, 1);   // sourire en coin (côté qui monte)
    const smile = clamp(Math.min(smL, smR) * 1.4, 0, 1);
    const gx = frame.gaze ? clamp((frame.gaze.left.x + frame.gaze.right.x) / 2, -1, 1) * sx : 0;
    const gy = frame.gaze ? clamp((frame.gaze.left.y + frame.gaze.right.y) / 2, -1, 1) : 0;
    this._ease({roll, yaw, pitch, browL, browR, openL, openR, mouthO, smirk, smile, gx, gy});
    this._draw();
  }

  _ease(t) {
    for (const k in t) {
      const a = k.startsWith('open') ? 0.75 : k === 'gx' || k === 'gy' ? 0.3 : 0.45;
      this.s[k] += (t[k] - this.s[k]) * a;
    }
  }

  /** Au repos (sans caméra) : légère respiration, clignements, regard qui flâne. */
  idle(dtMs) {
    if (this.live) return;
    const t = performance.now() / 1000;
    this._nextBlink -= dtMs;
    if (this._nextBlink <= 0) { this._blink = 1; this._nextBlink = 2500 + Math.random() * 3000; }
    this._blink = Math.max(0, this._blink - dtMs / 180);
    const open = 1 - Math.sin(this._blink * Math.PI);
    Object.assign(this.s, {browL: 0, browR: 0, roll: Math.sin(t * 0.7) * 0.03, yaw: Math.sin(t * 0.45) * 0.12, pitch: Math.sin(t * 0.9) * 0.05,
      openL: open, openR: open, mouthO: 0, smirk: 0, smile: 0, gx: Math.sin(t * 0.45) * 0.4, gy: 0});
    this._draw();
  }

  _draw() {
    const s = this.s, e = this.el, f = (v) => v.toFixed(1);
    e.head.setAttribute('transform',
      `translate(${f(s.yaw * 34)} ${f(s.pitch * 28)}) rotate(${((s.roll * 180) / Math.PI).toFixed(2)} 500 800) ` +
      `translate(500 512) scale(${(1 - Math.abs(s.yaw) * 0.06).toFixed(3)} 1) translate(-500 -512)`);

    // Yeux : pupille ovale (écrasée en fermant) puis trait de paupière arqué.
    const look = [s.gx * 7 + s.yaw * 5, s.gy * 6];
    const lid = 0.4 + s.smile * 0.6; // paupière fermée en arc « heureux » quand on sourit
    [[e.pL, e.lL, s.openL, EYES[0]], [e.pR, e.lR, s.openR, EYES[1]]].forEach(([pup, line, open, E]) => {
      const o = Math.max(open, 0.03);
      pup.setAttribute('cx', f(E.c[0] + look[0])); pup.setAttribute('cy', f(E.c[1] + look[1]));
      pup.setAttribute('rx', f(E.r[0])); pup.setAttribute('ry', f(E.r[1] * o));
      pup.setAttribute('opacity', sstep(0.12, 0.3, open).toFixed(2));
      const hw = E.r[0] * 1.45, y0 = E.c[1] + E.r[1] * 0.15, peak = lid * E.r[1] * 0.6;
      line.setAttribute('d', `M${f(E.c[0] - hw)} ${f(y0)} Q${f(E.c[0])} ${f(y0 - 2 * peak)} ${f(E.c[0] + hw)} ${f(y0)}`);
      line.setAttribute('opacity', (1 - sstep(0.12, 0.3, open)).toFixed(2));
    });

    // Lèvre effilée (même profil que le shader), relevée d'un côté par le sourire en coin.
    const m = s.mouthO, top = [], bot = [];
    for (let i = 0; i <= 32; i++) {
      const x = 345 + (117 * i) / 32, dx = (x - 403.5) / 58.5;
      const off = -s.smirk * 13 * ((dx + 1) / 2) ** 2 + s.smirk * 3 * (1 - dx * dx) - s.smile * 8 * dx * dx;
      const y = 688 + 2 * (dx + 1) + off;
      const th = 6 + 14 * Math.sqrt(Math.max(0, 1 - ((x - 410) / 64) ** 2));
      top.push(`${f(x)} ${f(y)}`); bot.unshift(`${f(x)} ${f(y + th)}`);
    }
    e.lip.setAttribute('d', `M${top.join('L')}L${bot.join('L')}Z`);
    e.lip.setAttribute('opacity', (1 - sstep(0.02, 0.09, m)).toFixed(2));
    // Bouche « o ».
    e.o.setAttribute('cx', '400'); e.o.setAttribute('cy', f(699 + m * 6));
    e.o.setAttribute('rx', f(9 + 16 * m)); e.o.setAttribute('ry', f(7 + 21 * m));
    e.o.setAttribute('opacity', sstep(0.02, 0.09, m).toFixed(2));
    // Sourcils : montent (étonné) ou descendent en se penchant vers le nez (froncé).
    [[e.bL, s.browL, BROWS[0].c, 1], [e.bR, s.browR, BROWS[1].c, -1]].forEach(([el, v, c, side]) => {
      const dy = v > 0 ? -v * 20 : -v * 9;
      el.setAttribute('transform', `translate(0 ${f(dy)}) rotate(${f(side * v * (v > 0 ? 3 : 7))} ${c[0]} ${c[1]})`);
    });
    // Barbichette : descend avec la mâchoire, suit le coin qui sourit, s'étire un peu.
    const [px, py] = PATCH_C;
    e.patch.setAttribute('transform',
      `translate(${f(s.smirk * 4)} ${f(m * 26 - s.smile * 2)}) rotate(${f(-s.smirk * 6)} ${px} ${py}) ` +
      `translate(${px} ${py}) scale(${(1 - m * 0.12 + s.smile * 0.1).toFixed(3)} ${(1 + m * 0.18).toFixed(3)}) translate(${-px} ${-py})`);
  }
}
