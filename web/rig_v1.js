// AutoRig V1 — squelette façon Mixamo + poids de peau par diffusion de chaleur, 100 % dans le navigateur.
// Portage fidèle du laboratoire Python (lab/skeleton.py, lab/heat.py).
// Entrées : V (Float64Array 3n), F (Uint32Array 3m), maillage debout (Y en haut), de face (+Z), en cm ou autre unité.
// Règles (proportions) mesurées sur 4 personnages riggés par Mixamo : rig_rules.json.

const SIDES = [['Left', 1], ['Right', -1]];
export const SPINE = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'];
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

// ---------- géométrie ----------
function bounds(V) { let ymax = -Infinity; for (let i = 1; i < V.length; i += 3) if (V[i] > ymax) ymax = V[i]; return ymax; }

// tous les z où le rayon de face en (x, y) traverse le maillage, triés
export function rayZ(V, F, x, y) {
  const out = [];
  for (let t = 0; t < F.length; t += 3) {
    const a = F[t] * 3, b = F[t + 1] * 3, c = F[t + 2] * 3;
    const ax = V[a], ay = V[a + 1], bx = V[b], by = V[b + 1], cx = V[c], cy = V[c + 1];
    if ((x < ax && x < bx && x < cx) || (x > ax && x > bx && x > cx) || (y < ay && y < by && y < cy) || (y > ay && y > by && y > cy)) continue;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (d === 0) continue;
    const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
    if (l1 >= 0 && l2 >= 0 && l3 >= 0) out.push(l1 * V[a + 2] + l2 * V[b + 2] + l3 * V[c + 2]);
  }
  return out.sort((p, q) => p - q);
}
function depth(V, F, x, y, frac) { const z = rayZ(V, F, x, y); return z.length < 2 ? null : z[0] + frac * (z[z.length - 1] - z[0]); }

// entrejambe : en descendant depuis le bassin, dernière tranche touchée avant le premier vide entre les jambes.
// (en montant, un manteau ou une jupe qui pend entre les jambes donnait l'entrejambe 20 cm trop bas : Soldier)
export function crotch(V, F, x = 0) {
  const H = bounds(V); let last = null;
  for (let y = 0.62 * H; y > 0.30 * H; y -= 0.002 * H) {
    if (rayZ(V, F, x, y).length >= 2) last = y; else if (last != null) return last;
  }
  return last ?? 0.47 * H;
}
// hanche (UpLeg) : 0,0565·H au-dessus de l'entrejambe (4 rigs Mixamo : 0,043 à 0,063·H)
const HIP_DY = 0.0565;
function widthAt(V, y, tol, xmax) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < V.length; i += 3) if (Math.abs(V[i + 1] - y) < tol && Math.abs(V[i]) < xmax) { if (V[i] < lo) lo = V[i]; if (V[i] > hi) hi = V[i]; }
  return isFinite(lo) ? hi - lo : null;
}

// ---------- marqueurs automatiques (menton, entrejambe, poignets, coudes, genoux) ----------
export function autoMarkers(V, F, R) {
  const H = bounds(V), tol = 0.006 * H;
  // cou = rétrécissement sous la tête, juste au-dessus des épaules : on descend depuis le sommet,
  // on attend que la tête se rétrécisse (largeur < 0,8 × sa largeur max), puis on suit le minimum
  // jusqu'à ce que la largeur double presque (épaules). Marche pour une grosse tête de cartoon (cou à 0,69 H).
  let neckY = null;
  { let headMax = 0, narrowing = false, wMin = Infinity, yMin = null;
    for (let y = 0.98 * H; y > 0.5 * H; y -= 0.004 * H) {
      const w = widthAt(V, y, tol, 0.12 * H); if (w == null) continue;
      if (!narrowing) { headMax = Math.max(headMax, w); if (w < 0.8 * headMax) narrowing = true; else continue; }
      if (w < wMin) { wMin = w; yMin = y; }
      else if (w >= 1.8 * wMin) { neckY = yMin; break; }
    } }
  if (neckY == null) { neckY = 0.85 * H; let best = Infinity;   // repli : ancienne recherche entre 0,78 et 0,93 H
    for (let y = 0.78 * H; y < 0.93 * H; y += 0.004 * H) { const w = widthAt(V, y, tol, 0.12 * H) ?? 9e9; if (w < best) { best = w; neckY = y; } } }
  const chin = [0, neckY + R['chin.dy'] * H], groin = [0, crotch(V, F)];
  const m = { chin, groin };
  const shY = groin[1] + R['SShoulder.t'] * (chin[1] - groin[1]);
  for (const [s, sg] of SIDES) {
    const S0 = [sg * 0.10 * H, shY];
    let tip = null, bx = -Infinity;
    for (let i = 0; i < V.length; i += 3) if (V[i] * sg > 0.10 * H && V[i + 1] > groin[1] && V[i] * sg > bx) { bx = V[i] * sg; tip = [V[i], V[i + 1]]; }
    const L = Math.hypot(tip[0] - S0[0], tip[1] - S0[1]), u = [(tip[0] - S0[0]) / L, (tip[1] - S0[1]) / L], n = [-u[1], u[0]];
    for (const [name, key] of [['Wrist', 'wrist.f'], ['Elbow', 'elbow.f']]) {
      let q = [S0[0] + u[0] * R[key] * L, S0[1] + u[1] * R[key] * L];
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < V.length; i += 3) {
        if (!(V[i] * sg > 0.10 * H && V[i + 1] > groin[1])) continue;
        const dx = V[i] - q[0], dy = V[i + 1] - q[1], along = dx * u[0] + dy * u[1], across = dx * n[0] + dy * n[1];
        if (Math.abs(along) < 0.01 * H && Math.abs(across) < 0.06 * H) { if (across < lo) lo = across; if (across > hi) hi = across; }
      }
      if (isFinite(lo)) { const o = (lo + hi) / 2; q = [q[0] + n[0] * o, q[1] + n[1] * o]; }
      m[s + name] = q;
    }
    const prof = legProfile(V, F, sg, H), ay = ankleY(prof, H);
    const ky = kneeY(prof, ay, groin[1] + HIP_DY * H, H) ?? R['knee.y'] * H;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < V.length; i += 3) if (Math.abs(V[i + 1] - ky) < tol && V[i] * sg > 0.005 * H) { if (V[i] < lo) lo = V[i]; if (V[i] > hi) hi = V[i]; }
    m[s + 'Knee'] = [isFinite(lo) ? (lo + hi) / 2 : sg * 0.06 * H, ky];
  }
  return m;
}

// ---------- squelette façon Mixamo à partir des marqueurs ----------
export function placeSkeleton(V, F, m, R) {
  const H = bounds(V), g = m.groin, c = m.chin, T = c[1] - g[1], J = {};
  const P = (x, y, frac, fz = 0) => { const z = depth(V, F, x, y, frac); return [x, y, z ?? fz]; };
  const xs = (g[0] + c[0]) / 2;
  for (const b of SPINE) J[b] = P(xs, g[1] + R[b + '.t'] * T, R[b + '.d']);
  J.Head = P(c[0], c[1], R['Head.d']);
  J.HeadTop_End = [c[0], c[1] + R['HeadTop.t'] * (H - c[1]), J.Head[2]];
  for (const [s, sg] of SIDES) {
    const w = m[s + 'Wrist'], e = m[s + 'Elbow'], k = m[s + 'Knee'];
    const fore = Math.hypot(w[0] - e[0], w[1] - e[1]), u = [(e[0] - w[0]) / fore, (e[1] - w[1]) / fore], n = [-u[1] * sg, u[0] * sg];
    const a = [e[0] + u[0] * R['SArm.along'] * fore + n[0] * R['SArm.side'] * fore, e[1] + u[1] * R['SArm.along'] * fore + n[1] * R['SArm.side'] * fore];
    // marqueurs facultatifs placés par l'utilisateur : épaule (os Arm), hanche (UpLeg), cheville (Foot)
    const sh = m[s + 'Shoulder'], hp = m[s + 'Hip'], an = m[s + 'Ankle'];
    J[s + 'Arm'] = sh ? P(sh[0], sh[1], R['SArm.d'], J.Spine2[2]) : P(a[0], a[1], R['SArm.d'], J.Spine2[2]);
    J[s + 'Shoulder'] = P(sg * R['SShoulder.x'] * T, sh ? sh[1] + 0.04 * T : g[1] + R['SShoulder.t'] * T, R['SShoulder.d'], J.Spine2[2]);
    J[s + 'ForeArm'] = P(e[0], e[1], R['SForeArm.d'], J[s + 'Arm'][2]);
    J[s + 'Hand'] = P(w[0], w[1], R['SHand.d'], J[s + 'ForeArm'][2]);
    J[s + 'UpLeg'] = hp ? P(hp[0], hp[1], R['SUpLeg.d'], J.Hips[2]) : P(sg * R['SUpLeg.x'] * T, g[1] + HIP_DY * H, R['SUpLeg.d'], J.Hips[2]);
    J[s + 'Leg'] = P(k[0], k[1], R['SLeg.d'], J[s + 'UpLeg'][2]);
    const fy = an ? an[1] : ankleY(legProfile(V, F, sg, H), H) ?? R['SFoot.y'] * k[1];
    Object.assign(J, placeFoot(V, F, s, sg, k, fy, H, (x, y) => P(x, y, R['SFoot.d'], J[s + 'Leg'][2]), an ? an[0] : null));
    J[s + 'HandMiddle1'] = [w[0] - u[0] * 0.38 * fore, w[1] - u[1] * 0.38 * fore, J[s + 'Hand'][2]];
  }
  return J;
}

// ---------- pieds (tests/foot_bench.mjs, lab/js/try_feet.mjs) ----------
// Mesures sur 4 rigs Mixamo : la cheville (Foot) est au centre de la coupe de la jambe à sa hauteur ;
// ToeBase est à 0,71 du trajet talon -> pointe, à 0,38 de la largeur du pied depuis le bord intérieur, presque au sol ;
// Toe_End est au bout du pied, dans l'axe de ToeBase.
const TOE_ALONG = 0.71, TOE_INNER = 0.38, TOE_Y = 0.075, END_Y = 0.04, END_BACK = 0.002;
// coordonnée `out` des points où les arêtes coupent le plan axis = v (triangles dont les 3 sommets passent keep)
export function sliceAt(V, F, axis, v, out, keep) {
  const res = [];
  for (let t = 0; t < F.length; t += 3) {
    const a = F[t] * 3, b = F[t + 1] * 3, c = F[t + 2] * 3;
    if (!keep(a) || !keep(b) || !keep(c)) continue;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const d0 = V[p + axis] - v, d1 = V[q + axis] - v;
      if (d0 * d1 > 0 || d0 === d1) continue;
      const u = d0 / (d0 - d1); res.push(V[p + out] + u * (V[q + out] - V[p + out]));
    }
  }
  return res;
}
// profil de la jambe basse (côté sg) : [y, profondeur z, largeur x] par tranche horizontale exacte
const profCache = new WeakMap();
export function legProfile(V, F, sg, H) {
  const c = profCache.get(V) || {}; if (c[sg]) return c[sg];
  const side = i => V[i] * sg > 0.005 * H && V[i] * sg < 0.2 * H, out = [];
  for (let y = 0.02 * H; y <= 0.45 * H; y += 0.0025 * H) {
    const zs = sliceAt(V, F, 1, y, 2, side), xs = sliceAt(V, F, 1, y, 0, side);
    out.push([y, zs.length ? Math.max(...zs) - Math.min(...zs) : NaN, xs.length ? Math.max(...xs) - Math.min(...xs) : NaN]);
  }
  c[sg] = out; profCache.set(V, c); return out;
}
// cheville : en montant depuis le sol, première tranche où la profondeur du pied retombe à 1,25 x celle de la jambe fine
// (4 rigs Mixamo : écart 0,1 à 0,9 cm ; 2,7 cm sur Soldier à cause des bottes)
export function ankleY(prof, H) {
  const d = prof.filter(p => p[0] > 0.06 * H && p[0] < 0.15 * H && isFinite(p[1])).map(p => p[1]);
  if (!d.length) return null;
  const dmin = Math.min(...d), a = prof.find(p => p[1] <= 1.25 * dmin);
  return a ? a[0] : null;
}
// genou : Mixamo le met à 0,51 du trajet cheville -> hanche (0,47 à 0,56) ; on cherche autour de ce point
// le creux de largeur juste au-dessus du mollet (rotule), à ±0,05·H ; sans creux net, on garde l'estimation.
export function kneeY(prof, ay, hipY, H) {
  if (ay == null) return null;
  const est = ay + 0.51 * (hipY - ay), step = prof.length > 1 ? prof[1][0] - prof[0][0] : 1, r = Math.max(1, Math.round(0.01 * H / step));
  let best = null;
  for (let i = r; i < prof.length - r; i++) {
    const [y, , w] = prof[i]; if (Math.abs(y - est) > 0.05 * H || !isFinite(w)) continue;
    let isMin = true; for (let j = i - r; j <= i + r; j++) if (j !== i && !(prof[j][2] > w)) { isMin = false; break; }
    if (isMin && (best == null || Math.abs(y - est) < Math.abs(best - est))) best = y;
  }
  return best ?? est;
}
function placeFoot(V, F, s, sg, k, fy, H, P, fxGiven = null) {
  const J = {}, side = i => V[i] * sg > 0.005 * H && Math.abs(V[i] - k[0]) < 0.12 * H;
  // cheville : centre de la coupe horizontale de la jambe à y = fy
  const xs = sliceAt(V, F, 1, fy, 0, i => side(i) && V[i + 1] < 2 * fy);
  const fx = fxGiven ?? (xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : k[0]);
  J[s + 'Foot'] = P(fx, fy);
  // pied : sommets sous la mi-hauteur de cheville -> sol, talon, pointe
  let gy = Infinity, heel = Infinity, tip = -Infinity;
  for (let i = 0; i < V.length; i += 3) if (side(i) && V[i + 1] < 0.5 * fy) { gy = Math.min(gy, V[i + 1]); heel = Math.min(heel, V[i + 2]); tip = Math.max(tip, V[i + 2]); }
  if (!isFinite(gy)) { gy = 0; heel = J[s + 'Foot'][2] - 0.05 * H; tip = J[s + 'Foot'][2] + 0.1 * H; }
  const tz = heel + TOE_ALONG * (tip - heel);
  const ts = sliceAt(V, F, 2, tz, 0, i => side(i) && V[i + 1] < 0.5 * fy);
  let tx = fx;
  if (ts.length) { const lo = Math.min(...ts), hi = Math.max(...ts), inner = sg > 0 ? lo : hi; tx = inner + sg * TOE_INNER * (hi - lo); }
  J[s + 'ToeBase'] = [tx, gy + TOE_Y * (fy - gy), tz];
  J[s + 'Toe_End'] = [tx, gy + END_Y * (fy - gy), tip - END_BACK * H];
  return J;
}

// ---------- épaules par la silhouette (pour les marqueurs automatiques ; lab/try_armjoint*.py) ----------
// Avec des marqueurs auto, extrapoler l'épaule depuis le coude double l'erreur (jusqu'à 8 cm).
// Mixamo place l'épaule (Arm) à x = 0,219·T, 0,09·T sous le haut de la silhouette ; la clavicule 0,04·T plus haut.
const ARM_SIL_X = 0.219, ARM_SIL_DY = 0.09, CLAV_DY = 0.04;
// plus haut point de la surface sur la verticale x (vue de face), sous ymax
export function topAt(V, F, x, ymax) {
  let best = -Infinity;
  for (let t = 0; t < F.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = F[t + e] * 3, b = F[t + (e + 1) % 3] * 3, x0 = V[a], x1 = V[b];
    if ((x0 - x) * (x1 - x) > 0 || x0 === x1) continue;
    const y = V[a + 1] + (x - x0) / (x1 - x0) * (V[b + 1] - V[a + 1]);
    if (y < ymax && y > best) best = y;
  }
  return isFinite(best) ? best : null;
}
export function shouldersFromSilhouette(V, F, m, J, R) {
  const g = m.groin[1], c = m.chin[1], T = c - g;
  for (const [s, sg] of SIDES) {
    const x = sg * ARM_SIL_X * T, top = topAt(V, F, x, c); if (top == null) continue;
    const y = top - ARM_SIL_DY * T, z = depth(V, F, x, y, R['SArm.d']);
    J[s + 'Arm'] = [x, y, z ?? J[s + 'Arm'][2]];
    // coude : à mi-chemin épaule -> poignet (Mixamo : 0,49 à 0,53 du trajet, sur la ligne)
    const w = J[s + 'Hand'], ex = x + 0.497 * (w[0] - x), ey = y + 0.497 * (w[1] - y), ze = depth(V, F, ex, ey, R['SForeArm.d']);
    J[s + 'ForeArm'] = [ex, ey, ze ?? J[s + 'ForeArm'][2]];
    const sy = y + CLAV_DY * T, zs = depth(V, F, J[s + 'Shoulder'][0], sy, R['SShoulder.d']);
    J[s + 'Shoulder'] = [J[s + 'Shoulder'][0], sy, zs ?? J[s + 'Shoulder'][2]];
  }
  return J;
}

// hiérarchie et segments d'influence (os -> enfant principal), noms Mixamo
export const PARENT = { Hips: null, Spine: 'Hips', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Spine2', Head: 'Neck', HeadTop_End: 'Head' };
export const SEG = { Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', Head: 'HeadTop_End' };
for (const [s] of SIDES) {
  Object.assign(PARENT, { [s + 'Shoulder']: 'Spine2', [s + 'Arm']: s + 'Shoulder', [s + 'ForeArm']: s + 'Arm', [s + 'Hand']: s + 'ForeArm', [s + 'HandMiddle1']: s + 'Hand',
    [s + 'UpLeg']: 'Hips', [s + 'Leg']: s + 'UpLeg', [s + 'Foot']: s + 'Leg', [s + 'ToeBase']: s + 'Foot', [s + 'Toe_End']: s + 'ToeBase' });
  Object.assign(SEG, { [s + 'Shoulder']: s + 'Arm', [s + 'Arm']: s + 'ForeArm', [s + 'ForeArm']: s + 'Hand', [s + 'Hand']: s + 'HandMiddle1',
    [s + 'UpLeg']: s + 'Leg', [s + 'Leg']: s + 'Foot', [s + 'Foot']: s + 'ToeBase', [s + 'ToeBase']: s + 'Toe_End' });
  // doigts : HandX1 -> X2 -> X3 -> X4 (bout, sans poids)
  for (const f of FINGERS) {
    PARENT[s + 'Hand' + f + '1'] = s + 'Hand';
    for (const k of [2, 3, 4]) PARENT[s + 'Hand' + f + k] = s + 'Hand' + f + (k - 1);
    for (const k of [1, 2, 3]) SEG[s + 'Hand' + f + k] = s + 'Hand' + f + (k + 1);
  }
}

// ---------- doigts (lab/fingers.py) ----------
const BACK = 0.04;   // les distances partent de 4 % de la hauteur en arrière du poignet
// Dijkstra sur un graphe en listes d'adjacence (adj[i] = [[j, w], ...]) ; sources multiples ; rayon max optionnel
function dijkstra(adj, sources, limit = Infinity, wantPred = false) {
  const n = adj.length, dist = new Float64Array(n).fill(Infinity), pred = wantPred ? new Int32Array(n).fill(-1) : null;
  const heap = []; const push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (const s of sources) { dist[s] = 0; push(0, s); }
  while (heap.length) {
    const [d, i] = pop(); if (d > dist[i]) continue;
    for (const [j, w] of adj[i]) { const nd = d + w; if (nd < dist[j] && nd <= limit) { dist[j] = nd; if (pred) pred[j] = i; push(nd, j); } }
  }
  return { dist, pred };
}
// détecte les doigts d'une main et renvoie leurs articulations (noms Mixamo) ; {} si échec
export function detectFingers(V, F, J, R, s) {
  const H = bounds(V), w = J[s + 'Hand'], e = J[s + 'ForeArm'];
  let u = [w[0] - e[0], w[1] - e[1], w[2] - e[2]]; const ul = Math.hypot(...u); u = u.map(x => x / ul);
  const n = V.length / 3, loc = new Int32Array(n).fill(-1), idx = [], proj = [];
  for (let i = 0; i < n; i++) {
    const dx = V[i * 3] - w[0], dy = V[i * 3 + 1] - w[1], dz = V[i * 3 + 2] - w[2], pr = dx * u[0] + dy * u[1] + dz * u[2];
    if (Math.hypot(dx, dy, dz) < 0.18 * H && pr > -(BACK + 0.03) * H) { loc[i] = idx.length; idx.push(i); proj.push(pr); }
  }
  const m = idx.length, P = idx.map(i => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]), adj = Array.from({ length: m }, () => []);
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const seen = new Set();
  for (let t = 0; t < F.length; t += 3) {
    const a = loc[F[t]], b = loc[F[t + 1]], c = loc[F[t + 2]]; if (a < 0 || b < 0 || c < 0) continue;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p < q ? p * m + q : q * m + p; if (seen.has(k)) continue; seen.add(k); const d = dist3(P[p], P[q]); adj[p].push([q, d]); adj[q].push([p, d]); }
  }
  // maillage en plusieurs pièces : relier les sommets presque collés (grille de hachage)
  { const comp = new Int32Array(m).fill(-1); let nc = 0;
    for (let i = 0; i < m; i++) { if (comp[i] >= 0) continue; const st = [i]; comp[i] = nc; while (st.length) { const x = st.pop(); for (const [y] of adj[x]) if (comp[y] < 0) { comp[y] = nc; st.push(y); } } nc++; }
    if (nc > 1) { const r = 0.006 * H, cell = new Map(), key = p => p.map(x => Math.floor(x / r)).join(',');
      P.forEach((p, i) => { const k = key(p); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(i); });
      P.forEach((p, i) => { const c = p.map(x => Math.floor(x / r));
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) for (const j of cell.get([c[0] + a, c[1] + b, c[2] + d].join(',')) || [])
          if (j > i && comp[j] !== comp[i]) { const dd = dist3(p, P[j]); if (dd < r) { adj[i].push([j, dd]); adj[j].push([i, dd]); } } }); } }
  let seed = []; for (let i = 0; i < m; i++) if (proj[i] < -BACK * H) seed.push(i);
  if (seed.length < 3) seed = [...Array(m).keys()].sort((a, b) => proj[a] - proj[b]).slice(0, 8);
  const dw = dijkstra(adj, seed).dist; let dmax = 0; for (const d of dw) if (isFinite(d) && d > dmax) dmax = d;
  const order = [...Array(m).keys()].filter(i => isFinite(dw[i])).sort((a, b) => dw[b] - dw[a]);
  // maxima locaux de la distance au poignet, séparés d'au moins sepF·H
  const localMaxima = (sepF, limit) => {
    const out = [], sep = sepF * H;
    for (const i of order) {
      if (dw[i] < 0.35 * dmax) break;
      if (out.some(t => dist3(P[i], P[t]) < sep)) continue;
      const near = dijkstra(adj, [i], sep).dist; let ok = true;
      for (let j = 0; j < m; j++) if (isFinite(near[j]) && dw[j] > dw[i] + 1e-6) { ok = false; break; }
      if (!ok) continue;
      out.push(i); if (out.length === limit) break;
    }
    return out;
  };
  // largeur de l'anneau 1,5-2,5 %·H derrière un bout : un doigt reste étroit, un bord de paume s'élargit
  const tipWidth = i => {
    const d = dijkstra(adj, [i], 0.025 * H).dist, ring = [];
    for (let j = 0; j < m; j++) if (isFinite(d[j]) && d[j] >= 0.015 * H) ring.push(P[j]);
    if (ring.length < 3) return Infinity;
    const c = [0, 1, 2].map(k => ring.reduce((s, p) => s + p[k], 0) / ring.length);
    return 2 * Math.max(...ring.map(p => dist3(p, c)));
  };
  let tips = [];
  for (const i of localMaxima(0.005, 10)) {
    if (tipWidth(i) >= 0.031 * H) continue;
    const d = dijkstra(adj, [i], 0.03 * H).dist;      // même doigt qu'un bout gardé : chemin presque droit et court
    if (tips.some(k => isFinite(d[k]) && d[k] < 1.5 * dist3(P[i], P[k]))) continue;
    tips.push(i);
  }
  tips = tips.length >= 5 ? tips.slice(0, 5) : localMaxima(0.007, 5);   // repli : maillages en plusieurs pièces
  if (tips.length < 2) return {};
  const dir = t => { const v = [P[t][0] - w[0], P[t][1] - w[1], P[t][2] - w[2]], l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const spread = t => { const mm = [0, 0, 0]; for (const o of tips) if (o !== t) { const d = dir(o); mm[0] += d[0]; mm[1] += d[1]; mm[2] += d[2]; } const l = Math.hypot(...mm) || 1, d = dir(t); return -(d[0] * mm[0] + d[1] * mm[1] + d[2] * mm[2]) / l; };
  const th = tips.reduce((a, b) => spread(b) > spread(a) ? b : a);
  let a = [P[th][0] - w[0], P[th][1] - w[1], P[th][2] - w[2]]; const au = a[0] * u[0] + a[1] * u[1] + a[2] * u[2]; a = a.map((x, k) => x - au * u[k]); const al = Math.hypot(...a) || 1; a = a.map(x => x / al);
  const others = tips.filter(t => t !== th).sort((p, q) => ((P[q][0] - w[0]) * a[0] + (P[q][1] - w[1]) * a[1] + (P[q][2] - w[2]) * a[2]) - ((P[p][0] - w[0]) * a[0] + (P[p][1] - w[1]) * a[1] + (P[p][2] - w[2]) * a[2]));
  const names = ['Thumb', ...['Index', 'Middle', 'Ring', 'Pinky'].slice(0, others.length)];
  const out = {};
  [th, ...others].forEach((t, fi) => {
    const name = names[fi], { dist: dt, pred } = dijkstra(adj, [t], Infinity, true);
    let end = -1; for (const sI of seed) if (isFinite(dt[sI]) && (end < 0 || dt[sI] < dt[end])) end = sI;
    if (end < 0) return;
    const L = dt[end], path = []; for (let x = end; x >= 0; x = pred[x]) path.push(x);
    const rr = name === 'Thumb' ? R['finger.thumb'] : R['finger.other'];
    out[s + 'Hand' + name + '4'] = P[t].slice();
    [3, 2, 1].forEach((k, kk) => {
      const d = rr[kk] * L; let q = path[0]; for (const x of path) if (Math.abs(dt[x] - d) < Math.abs(dt[q] - d)) q = x;
      let c = [0, 0, 0], cnt = 0;
      for (let j = 0; j < m; j++) if (Math.abs(dt[j] - d) < 0.004 * H && dist3(P[j], P[q]) < 0.012 * H) { c[0] += P[j][0]; c[1] += P[j][1]; c[2] += P[j][2]; cnt++; }
      if (cnt < 3) { const best = [...Array(m).keys()].filter(j => isFinite(dt[j])).sort((x, y) => (Math.abs(dt[x] - d) + 10 * dist3(P[x], P[q])) - (Math.abs(dt[y] - d) + 10 * dist3(P[y], P[q]))).slice(0, 6); c = [0, 0, 0]; cnt = best.length; for (const j of best) { c[0] += P[j][0]; c[1] += P[j][1]; c[2] += P[j][2]; } }
      out[s + 'Hand' + name + k] = c.map(x => x / cnt);
    });
  });
  refineKnuckles(out, s, R['knuckle.r']);
  return out;
}
// jointure = moyenne (anneau, prolongement de la ligne 3->2 sur r·|2-3|), puis les 4 jointures
// index..auriculaire recalées sur leur droite commune (lab/knuckle.py) : phalanges droites et alignées
function refineKnuckles(out, s, kr = { Thumb: 1.1, Index: 1.08, Middle: 1.08, Ring: 1.07, Pinky: 1.26 }) {
  const mix = {};
  for (const f of FINGERS) {
    const a = out[s + 'Hand' + f + '1'], b = out[s + 'Hand' + f + '2'], c = out[s + 'Hand' + f + '3']; if (!a || !b || !c) continue;
    const L = Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]) || 1, d = [(b[0] - c[0]) / L, (b[1] - c[1]) / L, (b[2] - c[2]) / L], r = kr[f] ?? 1.1;
    mix[f] = [0, 1, 2].map(k => (b[k] + d[k] * r * L + a[k]) / 2);
  }
  const four = ['Index', 'Middle', 'Ring', 'Pinky'].filter(f => mix[f]);
  if (four.length >= 3) {
    // droite des moindres carrés : centre + direction principale (itération de puissance sur la covariance)
    const cen = [0, 1, 2].map(k => four.reduce((s2, f) => s2 + mix[f][k], 0) / four.length);
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const f of four) { const v = mix[f].map((x, k) => x - cen[k]); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += v[i] * v[j]; }
    let u = [1, 0.3, 0.1];
    for (let it = 0; it < 50; it++) { const w = [0, 1, 2].map(i => C[i][0] * u[0] + C[i][1] * u[1] + C[i][2] * u[2]); const l = Math.hypot(...w) || 1; u = w.map(x => x / l); }
    for (const f of four) { const v = mix[f].map((x, k) => x - cen[k]), t = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; mix[f] = cen.map((x, k) => x + t * u[k]); }
  }
  for (const f in mix) out[s + 'Hand' + f + '1'] = mix[f];
}

// ---------- poids de peau : diffusion de chaleur (Baran & Popović 2007) ----------
function segDist(px, py, pz, a, b, out) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], l2 = abx * abx + aby * aby + abz * abz || 1e-12;
  let t = ((px - a[0]) * abx + (py - a[1]) * aby + (pz - a[2]) * abz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = a[0] + t * abx; out[1] = a[1] + t * aby; out[2] = a[2] + t * abz;
  return Math.hypot(px - out[0], py - out[1], pz - out[2]);
}
// matrice creuse symétrique (CSR) : laplacien cotangent + aires de Voronoï approchées
function cotLaplacian(V, F, n, extra = null) {
  const rows = Array.from({ length: n }, () => new Map()), area = new Float64Array(n), diag = new Float64Array(n);
  // arêtes ajoutées entre morceaux séparés du maillage (poids fixe) : la chaleur passe d'un morceau à l'autre
  if (extra) for (let e = 0; e < extra.length; e += 2) { const i = extra[e], j = extra[e + 1], w = 1;
    rows[i].set(j, (rows[i].get(j) || 0) - w); rows[j].set(i, (rows[j].get(i) || 0) - w); diag[i] += w; diag[j] += w; }
  for (let t = 0; t < F.length; t += 3) {
    const idx = [F[t], F[t + 1], F[t + 2]];
    const p = idx.map(i => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]);
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ta = Math.hypot(cr[0], cr[1], cr[2]) / 2; for (const i of idx) area[i] += ta / 3;
    for (let k = 0; k < 3; k++) {
      const i = idx[k], j = idx[(k + 1) % 3], o = p[(k + 2) % 3], pi = p[k], pj = p[(k + 1) % 3];
      const u = [pi[0] - o[0], pi[1] - o[1], pi[2] - o[2]], v = [pj[0] - o[0], pj[1] - o[1], pj[2] - o[2]];
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const cot = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(c[0], c[1], c[2]) + 1e-12), w = 0.5 * cot;
      rows[i].set(j, (rows[i].get(j) || 0) - w); rows[j].set(i, (rows[j].get(i) || 0) - w); diag[i] += w; diag[j] += w;
    }
  }
  let nnz = 0; for (const r of rows) nnz += r.size;
  const ptr = new Int32Array(n + 1), col = new Int32Array(nnz), val = new Float64Array(nnz); let q = 0;
  for (let i = 0; i < n; i++) { ptr[i] = q; for (const [j, w] of rows[i]) { col[q] = j; val[q++] = w; } } ptr[n] = q;
  return { ptr, col, val, diag, area };
}
function vertexNormals(V, F, n) {
  const N = new Float64Array(n * 3);
  for (let t = 0; t < F.length; t += 3) {
    const a = F[t] * 3, b = F[t + 1] * 3, c = F[t + 2] * 3;
    const e1 = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]], e2 = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const i of [a, b, c]) { N[i] += cr[0]; N[i + 1] += cr[1]; N[i + 2] += cr[2]; }
  }
  for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}
// gradient conjugué préconditionné (Jacobi) pour A x = b, A = Lc + diag(dg)
function pcg(M, dg, b, x, tol = 1e-8, maxIt = 4000) {
  const n = b.length, r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), Ap = new Float64Array(n), Dinv = new Float64Array(n);
  for (let i = 0; i < n; i++) Dinv[i] = 1 / (M.diag[i] + dg[i]);
  const mul = (v, out) => { for (let i = 0; i < n; i++) { let s = (M.diag[i] + dg[i]) * v[i]; for (let q = M.ptr[i]; q < M.ptr[i + 1]; q++) s += M.val[q] * v[M.col[q]]; out[i] = s; } };
  mul(x, Ap); let bn = 0; for (let i = 0; i < n; i++) { r[i] = b[i] - Ap[i]; z[i] = r[i] * Dinv[i]; p[i] = z[i]; bn += b[i] * b[i]; }
  bn = Math.sqrt(bn) || 1; let rz = 0; for (let i = 0; i < n; i++) rz += r[i] * z[i];
  let it = 0;
  for (; it < maxIt; it++) {
    mul(p, Ap); let pAp = 0; for (let i = 0; i < n; i++) pAp += p[i] * Ap[i];
    const al = rz / pAp; let rn = 0;
    for (let i = 0; i < n; i++) { x[i] += al * p[i]; r[i] -= al * Ap[i]; rn += r[i] * r[i]; }
    if (Math.sqrt(rn) / bn < tol) break;
    let rz2 = 0; for (let i = 0; i < n; i++) { z[i] = r[i] * Dinv[i]; rz2 += r[i] * z[i]; }
    const be = rz2 / rz; rz = rz2; for (let i = 0; i < n; i++) p[i] = z[i] + be * p[i];
  }
  return it;
}
// renvoie { names, W (n x nb, Float32Array) }
// groinY : hauteur de l'entrejambe (marqueur). hipsDown, uplegCut : règles du bassin (lab/try_cut.py)
// clavStart, boneScale : règles des épaules (lab/try_clav*.py) — la clavicule et le haut du bras prenaient
// trop de poitrine et de dos ; on raccourcit le segment de la clavicule et on les fait compter « plus loin ».
// ---------- maillages en plusieurs morceaux (corps, tête, bras, cheveux, yeux séparés) ----------
// Chaque sommet est relié au sommet le plus proche d'un AUTRE morceau s'il est à moins de r : la diffusion de chaleur
// traverse les coutures. Les morceaux restés isolés (dents, yeux au fond de la tête) prennent ensuite les poids
// du sommet le plus proche du morceau principal.
export function components(F, n) {
  const par = Int32Array.from({ length: n }, (_, i) => i), find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) par[ra] = rb; };
  for (let t = 0; t < F.length; t += 3) { join(F[t], F[t + 1]); join(F[t + 1], F[t + 2]); }
  return { find, join };
}
function nearestGrid(V, cell) {
  const g = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
  for (let i = 0; i < V.length / 3; i++) { const k = key(Math.floor(V[i * 3] / cell), Math.floor(V[i * 3 + 1] / cell), Math.floor(V[i * 3 + 2] / cell)); let a = g.get(k); if (!a) g.set(k, a = []); a.push(i); }
  // plus proche sommet j de i (dans un rayon d'une cellule) qui passe ok(j)
  return (i, ok, r) => {
    const cx = Math.floor(V[i * 3] / cell), cy = Math.floor(V[i * 3 + 1] / cell), cz = Math.floor(V[i * 3 + 2] / cell); let best = -1, bd = r * r;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const a = g.get(key(cx + dx, cy + dy, cz + dz)); if (!a) continue;
      for (const j of a) { if (!ok(j)) continue; const d = (V[j * 3] - V[i * 3]) ** 2 + (V[j * 3 + 1] - V[i * 3 + 1]) ** 2 + (V[j * 3 + 2] - V[i * 3 + 2]) ** 2; if (d < bd) { bd = d; best = j; } }
    }
    return best;
  };
}
export function bridgePieces(V, F, r) {
  const n = V.length / 3, C = components(F, n), comp = Int32Array.from({ length: n }, (_, i) => C.find(i));
  const nComp = new Set(comp).size; if (nComp < 2) return { edges: null, orphan: null, nComp };
  const near = nearestGrid(V, r), edges = [];
  for (let i = 0; i < n; i++) { const j = near(i, j => comp[j] !== comp[i], r); if (j >= 0) { edges.push(i, j); C.join(i, j); } }
  // groupe principal = celui qui a le plus de sommets après les ponts
  const cnt = new Map(); for (let i = 0; i < n; i++) { const k = C.find(i); cnt.set(k, (cnt.get(k) || 0) + 1); }
  let main = -1, mc = -1; for (const [k, c] of cnt) if (c > mc) { mc = c; main = k; }
  const orphan = new Int32Array(n).fill(-1), inMain = j => C.find(j) === main;
  let far = null;
  for (let i = 0; i < n; i++) if (!inMain(i)) {
    let j = -1; for (let rr = 2 * r; j < 0 && rr < 64 * r; rr *= 2) { far = far && far.r === rr ? far : { r: rr, f: nearestGrid(V, rr) }; j = far.f(i, inMain, rr); }
    orphan[i] = j;
  }
  return { edges: Uint32Array.from(edges), orphan, nComp, isolated: n - mc };
}

export function heatWeights(V, F, J, { c = 4, facing = 0.4, ntry = 4, tol = 1e-6, groinY = null, hipsDown = 1.0, uplegCut = 0.5,
  clavStart = 0.5, boneScale = { Shoulder: 1.3, Arm: 1.2 }, fingStart = 0.5, toeBack = 0, bridge = 0.007 } = {}) {
  const n = V.length / 3, names = Object.keys(SEG).filter(b => J[b] && J[SEG[b]]), nb = names.length;
  const D = new Float64Array(n * nb), PR = new Float64Array(n * nb * 3), tmp = [0, 0, 0];
  const legY = Math.min(J.LeftUpLeg[1], J.RightUpLeg[1]);
  // l'os du bassin couvre aussi le bas du bassin : son segment part sous les hanches
  const hipsA = [J.Hips[0], legY - hipsDown * (J.Spine[1] - J.Hips[1]), J.Hips[2]];
  // au-dessus de cette hauteur, la cuisse ne peut pas être la source de chaleur (la peau va au bassin)
  const cutY = groinY == null ? Infinity : legY - uplegCut * (legY - groinY);
  const start = names.map(nm => {
    if (nm === 'Hips' && hipsDown) return hipsA;
    // 1re phalange : son influence commence à mi-chemin (la paume garde ses bords, lab/try_palm.py)
    if (/Hand(Thumb|Index|Middle|Ring|Pinky)1$/.test(nm) && fingStart) { const a = J[nm], b = J[SEG[nm]]; return [a[0] + fingStart * (b[0] - a[0]), a[1] + fingStart * (b[1] - a[1]), a[2] + fingStart * (b[2] - a[2])]; }
    if (nm.endsWith('Shoulder') && clavStart) { const a = J[nm], b = J[SEG[nm]]; return [a[0] + clavStart * (b[0] - a[0]), a[1] + clavStart * (b[1] - a[1]), a[2] + clavStart * (b[2] - a[2])]; }
    // orteils : chez Mixamo l'os ToeBase tire la peau jusqu'à quelques cm derrière son articulation
    if (nm.endsWith('ToeBase') && toeBack) { const a = J[nm], f = J[PARENT[nm]]; return [a[0] + toeBack * (f[0] - a[0]), a[1] + toeBack * (f[1] - a[1]), a[2] + toeBack * (f[2] - a[2])]; }
    return J[nm];
  });
  const scale = names.map(nm => { for (const k in boneScale) if (nm === k || nm === 'Left' + k || nm === 'Right' + k) return boneScale[k]; return 1; });
  for (let i = 0; i < n; i++) for (let j = 0; j < nb; j++) {
    const nm = names[j];
    D[i * nb + j] = scale[j] * segDist(V[i * 3], V[i * 3 + 1], V[i * 3 + 2], start[j], J[SEG[nm]], tmp);
    if (nm.endsWith('UpLeg') && V[i * 3 + 1] > cutY) D[i * nb + j] = 1e9;
    PR.set(tmp, (i * nb + j) * 3);
  }
  const N = vertexNormals(V, F, n), near = new Int32Array(n), dn = new Float64Array(n), ord = new Int32Array(nb);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < nb; j++) ord[j] = j;
    const row = D.subarray(i * nb, i * nb + nb); Array.prototype.sort.call(ord, (a, b) => row[a] - row[b]);
    let pick = ord[0];
    for (let r = 0; r < ntry; r++) {
      const j = ord[r], o = (i * nb + j) * 3;
      const dx = V[i * 3] - PR[o], dy = V[i * 3 + 1] - PR[o + 1], dz = V[i * 3 + 2] - PR[o + 2], l = Math.hypot(dx, dy, dz) || 1;
      if ((dx * N[i * 3] + dy * N[i * 3 + 1] + dz * N[i * 3 + 2]) / l > facing) { pick = j; break; }
    }
    near[i] = pick; dn[i] = D[i * nb + pick];
  }
  let H = -Infinity; for (let i = 1; i < V.length; i += 3) H = Math.max(H, V[i]);
  const BR = bridge ? bridgePieces(V, F, bridge * H) : { edges: null, orphan: null };
  const M = cotLaplacian(V, F, n, BR.edges), dg = new Float64Array(n), Hs = new Float64Array(n);
  for (let i = 0; i < n; i++) { Hs[i] = c / (dn[i] * dn[i] + 1e-8); dg[i] = Hs[i] * M.area[i]; }
  const W = new Float32Array(n * nb), x = new Float64Array(n), b = new Float64Array(n); let iters = 0;
  for (let j = 0; j < nb; j++) {
    for (let i = 0; i < n; i++) { b[i] = near[i] === j ? dg[i] : 0; x[i] = near[i] === j ? 1 : 0; }
    iters += pcg(M, dg, b, x, tol);
    for (let i = 0; i < n; i++) W[i * nb + j] = x[i] > 0 ? x[i] : 0;
  }
  for (let i = 0; i < n; i++) {
    // comme le labo : seuil 0,01 sur les valeurs brutes (dont la somme vaut ~1), puis normalisation
    let s = 0; for (let j = 0; j < nb; j++) { if (W[i * nb + j] < 0.01) W[i * nb + j] = 0; s += W[i * nb + j]; }
    for (let j = 0; j < nb; j++) W[i * nb + j] /= s || 1;
  }
  if (BR.orphan) for (let i = 0; i < n; i++) { const j = BR.orphan[i]; if (j >= 0) for (let k = 0; k < nb; k++) W[i * nb + k] = W[j * nb + k]; }
  return { names, W, iters, pieces: BR.nComp || 1, isolated: BR.isolated || 0 };
}
