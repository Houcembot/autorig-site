// Animations de test pour un rig V1 (os à l'identité au repos : l'axe d'une rotation s'exprime dans le repère de repos).
// marche, course, saut (pieds gardés au sol par le calcul de la hauteur du bassin), poings, gestes de la main.
import * as THREE from 'three';
const V3 = THREE.Vector3, X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
const q = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const SIDES = [['Left', 1], ['Right', -1]], FING = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

// ---------- gestes de la main (repris de la page de comparaison) ----------
const FULL = [1.45, 1.6, 1.15], ROLL_UP = -1.6;
const P_ = (c, s = 0) => ({ c, s }), curled = P_(FULL), straight = P_([0, 0, 0]);
const GESTES = [
  ['Main ouverte', { Thumb: { o: 0, c: [0, 0, 0] }, Index: straight, Middle: straight, Ring: straight, Pinky: straight }],
  ['Doigts écartés', { Thumb: { o: -0.4, c: [0, 0, 0] }, Index: P_([0, 0, 0], 0.3), Middle: straight, Ring: P_([0, 0, 0], 0.25), Pinky: P_([0, 0, 0], 0.5) }],
  ['Pouce rentré dans la paume', { Thumb: { o: 0.75, c: [0.52, 0.95, 0.74] }, Index: straight, Middle: straight, Ring: straight, Pinky: straight }],
  ['Poing, pouce à l’intérieur', { Thumb: { o: 0.75, c: [0.52, 0.95, 0.74] }, Index: curled, Middle: curled, Ring: curled, Pinky: curled }],
  ['Main ouverte', { Thumb: { o: 0, c: [0, 0, 0] }, Index: straight, Middle: straight, Ring: straight, Pinky: straight }],
  ['Victoire', { Thumb: { o: 0.6, c: [0.3, 0.54, 0.42] }, Index: P_([0, 0, 0], 0.22), Middle: P_([0, 0, 0], 0.18), Ring: curled, Pinky: curled }],
  ['Pouce levé', { roll: ROLL_UP, Thumb: { o: -0.4, c: [0, 0, 0] }, Index: curled, Middle: curled, Ring: curled, Pinky: curled }],
  ['Index pointé', { Thumb: { o: 0.6, c: [0.3, 0.54, 0.42] }, Index: straight, Middle: curled, Ring: curled, Pinky: curled }],
  ['OK', { Thumb: { o: 0, c: [0.45, 0.81, 0.63] }, Index: P_([1.0, 1.0, 0.7]), Middle: P_([0.1, 0.1, 0.05], -0.05), Ring: P_([0.15, 0.15, 0.1], 0.12), Pinky: P_([0.2, 0.2, 0.1], 0.3) }],
  ['Cornes', { Thumb: { o: 0.6, c: [0.3, 0.54, 0.42] }, Index: P_([0, 0, 0], 0.15), Middle: curled, Ring: curled, Pinky: P_([0, 0, 0], 0.3) }],
  ['Vague des doigts', 'wave'],
];
const HOLD = 1.0, MOVE = 0.9, STEP = HOLD + MOVE;
function gesturePose(time) {
  const T = time % (STEP * GESTES.length), i = Math.floor(T / STEP), local = T - i * STEP;
  const cur = GESTES[i], nxt = GESTES[(i + 1) % GESTES.length];
  const resolve = (g, tt) => {
    if (g[1] !== 'wave') return g[1];
    const out = { Thumb: { o: 0.3, c: [0.15, 0.27, 0.21] } };
    ['Pinky', 'Ring', 'Middle', 'Index'].forEach((f, k) => { const ph = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (tt - k * 0.25) / 0.9)))); out[f] = P_(FULL.map(x => x * ph)); });
    return out;
  };
  const a = resolve(cur, local), b = resolve(nxt, 0), w = local < HOLD || cur[1] === 'wave' ? 0 : smooth((local - HOLD) / MOVE);
  const mix = (x, y) => x + (y - x) * w, pose = {};
  for (const f of FING) { const A = a[f], B = b[f]; pose[f] = { c: A.c.map((x, k) => mix(x, B.c[k])), s: mix(A.s || 0, B.s || 0), o: mix(A.o || 0, B.o || 0) }; }
  pose.roll = mix(a.roll || 0, b.roll || 0);
  return { pose, nom: w > 0.5 ? nxt[0] : cur[0] };
}

export function makeAnimator(J) {
  const P = nm => J[nm] ? new V3(...(J[nm].isVector3 ? J[nm].toArray() : J[nm])) : null;
  // longueurs de jambe : la hauteur du bassin suit la jambe d'appui pour garder le pied au sol
  const legs = {};
  for (const [s] of SIDES) { const h = P(s + 'UpLeg'), k = P(s + 'Leg'), a = P(s + 'Foot'); legs[s] = { lt: h.distanceTo(k), ls: k.distanceTo(a) }; }
  const Lh = (legs.Left.lt + legs.Left.ls + legs.Right.lt + legs.Right.ls) / 2;
  const legHeight = (s, hip, knee) => { const { lt, ls } = legs[s]; return lt * Math.cos(hip) + ls * Math.cos(hip - knee); };
  const drop = (s, hip, knee) => legs[s].lt + legs[s].ls - legHeight(s, -hip, knee);   // hip < 0 = cuisse en avant
  const fwd = (s, hip, knee) => legs[s].lt * Math.sin(-hip) + legs[s].ls * Math.sin(-hip - knee);   // avance du pied devant la hanche
  // bras : angle de repos sous l'horizontale, pour descendre les bras le long du corps quelle que soit la pose (T ou A)
  const armRest = {}; for (const [s] of SIDES) { const a = P(s + 'Arm'), e = P(s + 'ForeArm'); armRest[s] = Math.atan2(e.y - a.y, Math.abs(e.x - a.x)); }
  const down = (s, sg, target) => q(Z, sg * (target - armRest[s]));     // target : angle sous l'horizontale (rad, négatif = vers le bas)
  const foreAxis = {}; for (const [s] of SIDES) { const e = P(s + 'ForeArm'), w = P(s + 'Hand'); foreAxis[s] = new V3().subVectors(w, e).normalize().cross(Z).normalize(); }
  // repères des mains et axes de flexion des doigts (calculés au repos)
  const AX = {}, HF = {};
  for (const [s] of SIDES) {
    AX[s] = {}; const h = P(s + 'Hand'), i1 = P(s + 'HandIndex1'), p1 = P(s + 'HandPinky1') || P(s + 'HandRing1'), m1 = P(s + 'HandMiddle1'), t1 = P(s + 'HandThumb1'), t2 = P(s + 'HandThumb2'), t3 = P(s + 'HandThumb3');
    if (!h || !i1 || !p1 || !m1) continue;
    const u = new V3().subVectors(m1, h).normalize(), n = new V3().subVectors(i1, p1).cross(u).normalize();
    if (t3 && new V3().subVectors(t3, m1).dot(n) < 0) n.negate();
    for (const f of FING) { const a = P(s + 'Hand' + f + '1'), b = P(s + 'Hand' + f + '2'); if (a && b) AX[s][f] = new V3().subVectors(b, a).normalize().cross(n).normalize(); }
    const tip = f => P(s + 'Hand' + f + '3'), base = f => P(s + 'Hand' + f + '1'), spreadSign = {};
    for (const f of ['Index', 'Ring', 'Pinky']) { if (!tip(f) || !base(f) || !tip('Middle')) continue;
      const v = new V3().subVectors(tip(f), base(f)).applyAxisAngle(n, 0.2).add(base(f)); spreadSign[f] = v.distanceTo(tip('Middle')) > tip(f).distanceTo(tip('Middle')) ? 1 : -1; }
    let thumb = null;
    if (t1 && t2) { const t3b = t3 || t2, pc = h.clone().add(m1).multiplyScalar(0.5).add(n.clone().multiplyScalar(0.02 * Lh));
      const d1 = new V3().subVectors(t2, t1).normalize(), d2 = new V3().subVectors(t3b, t2).normalize();
      thumb = { opp: d1.clone().cross(new V3().subVectors(p1, t1)).normalize(), flex1: d1.clone().cross(new V3().subVectors(pc, t1)).normalize(), flex2: d2.clone().cross(new V3().subVectors(pc, t2)).normalize() }; }
    HF[s] = { n, spreadSign, thumb };
  }
  const handsInFront = R => {   // avant-bras levés devant le torse pour bien voir les mains
    for (const [s, sg] of SIDES) { R[s + 'Arm'] = q(X, -0.5).multiply(down(s, sg, -1.25)); R[s + 'ForeArm'] = q(foreAxis[s], 1.6); }
  };

  return function pose(name, t) {
    const R = {}, hips = new V3(); let label = '';
    if (name === 'walk' || name === 'run') {
      const run = name === 'run', per = run ? 0.72 : 1.1, p = 2 * Math.PI * t / per;
      const A = run ? 0.7 : 0.42, KN = run ? 1.4 : 0.75;
      const leg = {}, ph = { Left: 0, Right: Math.PI };
      for (const [s] of SIDES) {
        const pp = p + ph[s], hip = -A * Math.sin(pp);                                    // < 0 : cuisse vers l'avant
        const swing = Math.max(0, Math.cos(pp));                                          // phase où la jambe revient vers l'avant
        const knee = (run ? 0.35 : 0.08) + KN * Math.pow(swing, 1.4) + (run ? 0.3 * Math.max(0, -Math.cos(pp)) : 0);
        const foot = (run ? 0.35 : 0.25) * Math.sin(pp - 0.6) - 0.15 * swing;            // talon à l'attaque, pointe à la poussée
        R[s + 'UpLeg'] = q(X, hip); R[s + 'Leg'] = q(X, knee); R[s + 'Foot'] = q(X, foot);
        R[s + 'ToeBase'] = q(X, -0.5 * Math.max(0, Math.sin(pp - 2.2)));                // orteils pliés en fin d'appui
        leg[s] = drop(s, hip, knee);
      }
      const stance = Math.min(leg.Left, leg.Right);
      hips.y = run ? -stance + 0.06 * Lh * Math.abs(Math.cos(p)) : -stance;              // course : phase de vol
      for (const [s, sg] of SIDES) {
        const sw = (run ? 0.75 : 0.35) * Math.sin(p + ph[s]);                             // bras opposé à la jambe
        R[s + 'Arm'] = q(X, sw).multiply(down(s, sg, -1.35));
        R[s + 'ForeArm'] = q(foreAxis[s], run ? 1.5 : 0.35 + 0.15 * Math.max(0, -Math.sin(p + ph[s])));
      }
      R.Spine = q(X, run ? 0.22 : 0.04).multiply(q(Y, (run ? 0.12 : 0.07) * Math.sin(p)));
      R.Spine2 = q(Y, -(run ? 0.1 : 0.05) * Math.sin(p));
      R.Head = q(X, run ? -0.15 : 0);
      label = run ? 'Course' : 'Marche';
    } else if (name === 'jump') {
      const per = 2.4, u = t % per;
      // 0-0,7 s : flexion ; 0,7-0,9 : impulsion ; 0,9-1,5 : vol ; 1,5-1,75 : réception ; 1,75-2,4 : retour debout
      let c = 0, air = 0, tuck = 0, armUp = 0;
      if (u < 0.7) { c = smooth(u / 0.7); armUp = -0.6 * c; }
      else if (u < 0.9) { const k = (u - 0.7) / 0.2; c = 1 - smooth(k); armUp = -0.6 + 3.2 * smooth(k); }
      else if (u < 1.5) { const k = (u - 0.9) / 0.6; air = 4 * k * (1 - k); tuck = Math.sin(Math.PI * k); armUp = 2.6 - 1.6 * k; }
      else if (u < 1.75) { c = 0.85 * smooth((u - 1.5) / 0.25); armUp = 1.0 - 1.3 * smooth((u - 1.5) / 0.25); }
      else { const k = smooth((u - 1.75) / 0.65); c = 0.85 * (1 - k); armUp = -0.3 * (1 - k); }
      const hip = -1.15 * c - 0.9 * tuck, knee = 2.0 * c + 1.5 * tuck, foot = air > 0 ? 0.5 * tuck : -(hip + knee);   // au sol : plante à plat
      for (const [s, sg] of SIDES) {
        R[s + 'UpLeg'] = q(X, hip); R[s + 'Leg'] = q(X, knee); R[s + 'Foot'] = q(X, foot);
        R[s + 'Arm'] = q(X, -armUp).multiply(down(s, sg, -1.4)); R[s + 'ForeArm'] = q(foreAxis[s], 0.3 + 0.4 * c);
      }
      R.Spine = q(X, 0.45 * c + 0.2 * tuck); R.Head = q(X, -0.3 * c);
      hips.y = air > 0 ? 0.45 * Lh * air - drop('Left', hip, knee) : -drop('Left', hip, knee);
      hips.z = -fwd('Left', hip, knee);                                                   // pieds immobiles au sol
      label = u < 0.9 ? 'Saut : flexion / impulsion' : u < 1.5 ? 'Saut : en l’air' : 'Saut : réception';
    } else if (name === 'fist') {
      const c = 0.5 - 0.5 * Math.cos(t * Math.PI);
      handsInFront(R);
      for (const [s] of SIDES) for (const f in AX[s]) for (const k of [1, 2, 3]) R[s + 'Hand' + f + k] = q(AX[s][f], (f === 'Thumb' ? [0.35, 0.5, 0.6] : [1.35, 1.55, 1.0])[k - 1] * c);
      label = 'Poings';
    } else if (name === 'hand') {
      const { pose: G, nom } = gesturePose(t); label = nom;
      handsInFront(R);
      for (const [s, sg] of SIDES) {
        const fr = HF[s]; if (!fr) continue;
        for (const f of FING) { if (!AX[s][f]) continue; const g = G[f];
          for (const k of [1, 2, 3]) {
            let r = f === 'Thumb' && fr.thumb ? q(k === 1 ? fr.thumb.flex1 : fr.thumb.flex2, g.c[k - 1]) : q(AX[s][f], g.c[k - 1]);
            if (f === 'Thumb' && fr.thumb && k === 1) r = q(fr.thumb.opp, g.o).multiply(r);
            if (k === 1 && fr.spreadSign[f]) r = q(fr.n, fr.spreadSign[f] * g.s).multiply(r);
            R[s + 'Hand' + f + k] = r;
          } }
        if (G.roll) { const e = P(s + 'ForeArm'), w = P(s + 'Hand'); R[s + 'Hand'] = q(new V3().subVectors(w, e).normalize(), sg * G.roll); }
      }
    }
    return { R, hips, label };
  };
}
