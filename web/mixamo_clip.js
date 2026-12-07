// Joue une animation Mixamo (.fbx téléchargé de mixamo.com, os mixamorig*) sur un rig V1 :
// chaque os prend la même rotation (dans le monde, par rapport à la pose de liaison) que l'os Mixamo du même nom.
// Même transfert que la page de comparaison (tests/compare_mixamo.html).
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { SEG } from './rig_v1.js';

export async function loadMixamoClip(url) {
  const fbx = await new FBXLoader().loadAsync(url);
  if (!fbx.animations.length) throw new Error('ce FBX ne contient pas d’animation');
  let sm = null; fbx.traverse(o => { if (!sm && o.isSkinnedMesh) sm = o; });
  const bones = []; fbx.traverse(o => { if (o.isBone) bones.push(o); });
  const byName = new Map(bones.map(b => [b.name.replace(/^mixamorig\d*:?/, ''), b]));
  if (!byName.has('Hips')) throw new Error('pas d’os mixamorig:Hips dans ce FBX');
  const mixer = new THREE.AnimationMixer(fbx), action = mixer.clipAction(fbx.animations[0]); action.play();
  fbx.updateMatrixWorld(true);
  // pose de liaison (monde) : depuis le maillage riggé s'il existe, sinon la pose au temps 0
  const bindQ = new Map(), bindP = new Map();
  if (sm) {
    const toW = new THREE.Matrix4().copy(sm.bindMatrix).invert().premultiply(sm.matrixWorld);
    sm.skeleton.bones.forEach((b, k) => { const m = new THREE.Matrix4().copy(sm.skeleton.boneInverses[k]).invert().premultiply(toW);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(); m.decompose(p, q, new THREE.Vector3()); bindQ.set(b, q); bindP.set(b, p); });
  }
  for (const b of bones) if (!bindQ.has(b)) { bindQ.set(b, b.getWorldQuaternion(new THREE.Quaternion())); bindP.set(b, b.getWorldPosition(new THREE.Vector3())); }
  const hipsM = byName.get('Hips'), hipsBind = bindP.get(hipsM).clone();
  let A = null, Afor = null;   // calculé au 1er appel pour chaque squelette, quand il est encore au repos
  const qa = new THREE.Quaternion(), dur = fbx.animations[0].duration;

  // ours : { nom: THREE.Bone } (os à l'identité au repos), PARENT : { nom: parent }, hipsRest : position de repos du bassin
  return { duration: dur, name: fbx.animations[0].name, drive(t, ours, PARENT, hipsRest) {
    // alignement de pose de repos : notre os (bras à l'horizontale, jambes écartées…) est d'abord tourné
    // sur la direction de l'os Mixamo dans sa pose de liaison, sinon un perso en T marche les bras levés
    if (Afor !== ours) { A = {}; Afor = ours;
      for (const nm in ours) { const m = byName.get(nm), c = SEG[nm], mc = c && byName.get(c);
        if (!m || !mc || !ours[c]) { A[nm] = new THREE.Quaternion(); continue; }
        const our = ours[c].getWorldPosition(new THREE.Vector3()).sub(ours[nm].getWorldPosition(new THREE.Vector3())).normalize();
        const their = bindP.get(mc).clone().sub(bindP.get(m)).normalize();
        A[nm] = our.lengthSq() && their.lengthSq() ? new THREE.Quaternion().setFromUnitVectors(our, their) : new THREE.Quaternion(); } }
    mixer.setTime(t % dur); fbx.updateMatrixWorld(true);
    const W = {};
    for (const nm in ours) {          // parents avant enfants : PARENT suit l'ordre de la hiérarchie
      const m = byName.get(nm), par = PARENT[nm];
      W[nm] = m ? m.getWorldQuaternion(qa).clone().multiply(bindQ.get(m).clone().invert()).multiply(A[nm]) : (par ? W[par].clone() : new THREE.Quaternion());
      ours[nm].quaternion.copy(par ? W[par].clone().invert().multiply(W[nm]) : W[nm]);
    }
    const k = hipsRest.y / (hipsBind.y || 1), d = hipsM.getWorldPosition(new THREE.Vector3()).sub(hipsBind).multiplyScalar(k);
    ours.Hips.position.copy(hipsRest).add(d);
  } };
}
