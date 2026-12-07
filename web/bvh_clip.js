// Joue une capture de mouvement BVH (squelette CMU) sur un rig V1, quelle que soit sa pose de repos (T ou A).
// Pour chaque os : W(t) = Qcapture(t) · Qcapture_repos⁻¹ · A, où A aligne la direction de l'os au repos
// (vers son enfant) sur celle de l'os de la capture au repos. La torsion vient de la capture.
// Le bassin garde la hauteur de la capture (mise à l'échelle des jambes, pied le plus bas de la capture = pied le plus bas au repos) ; l'avance est retirée (marche sur place),
// la capture est tournée pour avancer vers +Z, et la fin de boucle est fondue dans le début (pas de saut d'image).
import * as THREE from 'three';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';

// os V1 -> os de la capture CMU (cgspeed)
const MAP = { Hips: 'Hips', Spine: 'LowerBack', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Neck', Head: 'Head' };
for (const s of ['Left', 'Right']) for (const b of ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase']) MAP[s + b] = s + b;
const CHILD = { Hips: null, LowerBack: 'Spine', Spine: 'Spine1', Spine1: 'Neck', Neck: 'Head', Head: null };
for (const s of ['Left', 'Right']) Object.assign(CHILD, { [s + 'Shoulder']: s + 'Arm', [s + 'Arm']: s + 'ForeArm', [s + 'ForeArm']: s + 'Hand', [s + 'Hand']: s + 'FingerBase',
  [s + 'UpLeg']: s + 'Leg', [s + 'Leg']: s + 'Foot', [s + 'Foot']: s + 'ToeBase', [s + 'ToeBase']: null });

export function parseBVH(text, name = '') {
  const { skeleton, clip } = new BVHLoader().parse(text);
  const root = new THREE.Group(); root.add(skeleton.bones[0]);
  const by = new Map(skeleton.bones.map(b => [b.name, b]));
  const mixer = new THREE.AnimationMixer(root); mixer.clipAction(clip).play();
  // l'image 0 des BVH CMU est une pose T de calibrage : on démarre à la 2e image
  const t0 = clip.tracks[0].times.length > 2 ? clip.tracks[0].times[1] : 0;
  const dur = clip.duration - t0, fps = 30, nF = Math.max(2, Math.round(dur * fps));
  const sample = t => { mixer.setTime(t0 + t); root.updateMatrixWorld(true); };
  // repos : toutes rotations nulles
  const restQ = new Map(), restP = new Map();
  for (const b of skeleton.bones) { b.userData.q0 = b.quaternion.clone(); b.userData.p0 = b.position.clone(); }
  const toRest = () => { for (const b of skeleton.bones) { b.quaternion.identity(); if (b !== skeleton.bones[0]) b.position.copy(b.userData.p0); else b.position.set(0, 0, 0); } root.updateMatrixWorld(true); };
  toRest();
  for (const b of skeleton.bones) { restQ.set(b, b.getWorldQuaternion(new THREE.Quaternion())); restP.set(b, b.getWorldPosition(new THREE.Vector3())); }
  const hipsRestY = -Math.min(...['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].filter(n => by.has(n)).map(n => restP.get(by.get(n)).y));
  const legLen = s => restP.get(by.get(s + 'UpLeg')).distanceTo(restP.get(by.get(s + 'Leg'))) + restP.get(by.get(s + 'Leg')).distanceTo(restP.get(by.get(s + 'Foot')));
  const mocapLeg = (legLen('Left') + legLen('Right')) / 2;
  // pré-calcul de toutes les images : quaternions monde par os, position du bassin
  const hips = by.get('Hips'), frames = [], feet = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].filter(n => by.has(n)).map(n => by.get(n));
  const face = new THREE.Vector3(), lr = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let ground = Infinity;
  for (let f = 0; f < nF; f++) { sample(f / fps);
    const Q = {}; for (const nm in MAP) { const b = by.get(MAP[nm]); if (b) Q[nm] = b.getWorldQuaternion(new THREE.Quaternion()); }
    for (const b of feet) ground = Math.min(ground, b.getWorldPosition(lr).y);
    // regard du corps = (hanche gauche - hanche droite) × haut
    lr.subVectors(by.get('LeftUpLeg').getWorldPosition(new THREE.Vector3()), by.get('RightUpLeg').getWorldPosition(new THREE.Vector3()));
    face.add(lr.cross(UP).setY(0).normalize());
    frames.push({ Q, p: hips.getWorldPosition(new THREE.Vector3()) }); }
  // regard moyen du corps -> +Z (pas la direction d'avance : un saut ou une danse avancent peu ou à reculons), avance retirée
  const yaw = Math.atan2(face.x, face.z), turn = new THREE.Quaternion().setFromAxisAngle(UP, -yaw);
  for (let f = 0; f < nF; f++) { const fr = frames[f];
    const lin = new THREE.Vector3().copy(frames[0].p).lerp(frames[nF - 1].p, f / (nF - 1));
    fr.p.set(fr.p.x - lin.x, fr.p.y, fr.p.z - lin.z).applyQuaternion(turn);
    for (const nm in fr.Q) fr.Q[nm].premultiply(turn); }
  const restDir = nm => { const b = by.get(MAP[nm]), c = CHILD[MAP[nm]] && by.get(CHILD[MAP[nm]]); return c ? new THREE.Vector3().subVectors(restP.get(c), restP.get(b)).normalize() : null; };
  return { name, duration: (nF - 1) / fps, frames, restQ: Object.fromEntries(Object.keys(MAP).filter(nm => by.get(MAP[nm])).map(nm => [nm, restQ.get(by.get(MAP[nm]))])),
    restDir: Object.fromEntries(Object.keys(MAP).map(nm => [nm, by.get(MAP[nm]) ? restDir(nm) : null])), hipsRestY, ground, mocapLeg };
}

// J : articulations du rig (tableaux ou Vector3), SEG : os -> enfant principal (rig_v1)
export function makeBVHDriver(clip, J, PARENT, SEG) {
  const v = nm => J[nm] ? new THREE.Vector3(...(J[nm].isVector3 ? J[nm].toArray() : J[nm])) : null;
  const A = {}, invRest = {};
  for (const nm in clip.restQ) {
    invRest[nm] = clip.restQ[nm].clone().invert();
    const our = SEG[nm] && v(SEG[nm]) ? new THREE.Vector3().subVectors(v(SEG[nm]), v(nm)).normalize() : null, mc = clip.restDir[nm];
    // direction de la capture exprimée au repos (repère monde) ; A tourne notre os sur elle
    A[nm] = our && mc ? new THREE.Quaternion().setFromUnitVectors(our, mc) : new THREE.Quaternion();
  }
  const ourLeg = s => v(s + 'UpLeg').distanceTo(v(s + 'Leg')) + v(s + 'Leg').distanceTo(v(s + 'Foot'));
  const k = (ourLeg('Left') + ourLeg('Right')) / 2 / clip.mocapLeg;
  const ourGround = Math.min(...['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].filter(n => J[n]).map(n => v(n).y));
  const fps = 30, nF = clip.frames.length, fade = Math.min(0.3, clip.duration / 4);
  const worldAt = (f, nm) => clip.frames[f].Q[nm].clone().multiply(invRest[nm]).multiply(A[nm]);
  // calage au sol mesuré sur NOTRE squelette : les proportions (jambes courtes, grands pieds de cartoon)
  // changent la hauteur des pieds ; on joue la boucle une fois et on décale le bassin pour que le pied le plus bas touche le sol
  let lift = null;
  const FEET = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].filter(n => J[n]);
  const calibrate = (ours, hipsRest) => { lift = 0; let low = Infinity; const h = new THREE.Vector3(), p = new THREE.Vector3();
    for (let t = 0; t < clip.duration; t += 1 / 15) { pose(t, ours, hipsRest); ours.Hips.updateMatrixWorld(true); ours.Hips.getWorldPosition(h);
      for (const n of FEET) if (ours[n]) low = Math.min(low, ours[n].getWorldPosition(p).y - h.y + ours.Hips.position.y); }
    if (isFinite(low)) lift = ourGround - low; };
  const driver = { name: clip.name, duration: clip.duration, drive(t, ours, hipsRest) { if (lift === null) calibrate(ours, hipsRest); pose(t, ours, hipsRest); ours.Hips.position.y += lift; } };
  function pose(t, ours, hipsRest) {
    // boucle avec fondu : les dernières `fade` s se mélangent au début
    const L = clip.duration - fade, u = ((t % L) + L) % L, blend = u < fade ? 1 - u / fade : 0;
    const at = (time) => { const x = Math.min(nF - 1, time * fps), f0 = Math.floor(x), f1 = Math.min(nF - 1, f0 + 1); return [f0, f1, x - f0]; };
    const [a0, a1, af] = at(u), [b0, b1, bf] = at(u + L);
    // la fin de boucle est tournée (autour de la verticale) pour regarder comme le début : une danse qui pivote ne fait pas de demi-tour au raccord
    const yawOf = q => { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q); return Math.atan2(f.x, f.z); };
    const spin = blend > 0 ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawOf(worldAt(a0, 'Hips')) - yawOf(worldAt(b0, 'Hips'))) : null;
    const W = {}, q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), pA = new THREE.Vector3(), pB = new THREE.Vector3();
    for (const nm in ours) {
      const par = PARENT[nm];
      if (clip.restQ[nm]) {
        q1.copy(worldAt(a0, nm)).slerp(worldAt(a1, nm), af);
        if (blend > 0) { q2.copy(worldAt(b0, nm)).slerp(worldAt(b1, nm), bf).premultiply(spin); q1.slerp(q2, blend); }
        W[nm] = q1.clone();
      } else W[nm] = par ? W[par].clone() : new THREE.Quaternion();
      ours[nm].quaternion.copy(par ? W[par].clone().invert().multiply(W[nm]) : W[nm]);
    }
    pA.copy(clip.frames[a0].p).lerp(clip.frames[a1].p, af);
    if (blend > 0) { pB.copy(clip.frames[b0].p).lerp(clip.frames[b1].p, bf).applyQuaternion(spin); pA.lerp(pB, blend); }
    ours.Hips.position.set(hipsRest.x + pA.x * k, ourGround + (pA.y - clip.ground) * k, hipsRest.z + pA.z * k);
  }
  return driver;
}
