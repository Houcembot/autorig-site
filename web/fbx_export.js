// Export FBX binaire (7.4) d'un personnage riggé : maillages + squelette mixamorig:* + poids de peau + pose de liaison.
// Structure calquée sur un FBX téléchargé de Mixamo (Model LimbNode, NodeAttribute, Skin/Cluster, BindPose) ;
// en-tête et pied de fichier comme l'exporteur FBX de Blender. Unités : centimètres (comme Mixamo), Y en haut, face +Z.
// Entrée : meshes = [{ name, geometry (position, index?, normal?, uv?, skinIndex, skinWeight) }],
//          bones = [{ name, parent (index ou -1), pos [x,y,z] monde au repos, mètres }] (os à l'identité au repos).

const enc = new TextEncoder();
const FILE_ID = [0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1];
const FOOT_ID = [0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e];
const FOOT_MAGIC = [0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b];
const VERSION = 7400;

// propriétés typées : ['I', v] ['L', bigint] ['D', v] ['C', bool] ['S', str] ['R', bytes] ['d'|'i'|'l'|'f', array]
const N = (name, props = [], children = []) => ({ name, props, children });
const S = s => ['S', s], I = v => ['I', v], L = v => ['L', BigInt(v)], D = v => ['D', v], C = v => ['C', v ? 1 : 0];
const P = (name, type, label, flags, ...vals) => N('P', [S(name), S(type), S(label), S(flags), ...vals]);
const props70 = list => N('Properties70', [], list);
const objName = (name, cls) => S(name + '\x00\x01' + cls);

function propSize(p) {
  const [t, v] = p;
  switch (t) {
    case 'Y': return 3; case 'C': return 2; case 'I': case 'F': return 5; case 'D': case 'L': return 9;
    case 'S': return 5 + enc.encode(v).length; case 'R': return 5 + v.length;
    default: return 13 + v.length * ({ d: 8, l: 8, f: 4, i: 4, b: 1 }[t]);
  }
}
function nodeSize(n) {
  let s = 13 + enc.encode(n.name).length; for (const p of n.props) s += propSize(p);
  for (const c of n.children) s += nodeSize(c);
  if (n.children.length || !n.props.length) s += 13;    // enregistrement nul de fin de liste
  return s;
}
function writeNode(dv, u8, o, n) {
  const start = o, nameB = enc.encode(n.name);
  let plen = 0; for (const p of n.props) plen += propSize(p);
  const end = start + nodeSize(n);
  dv.setUint32(o, end, true); dv.setUint32(o + 4, n.props.length, true); dv.setUint32(o + 8, plen, true); o += 12;
  u8[o++] = nameB.length; u8.set(nameB, o); o += nameB.length;
  for (const [t, v] of n.props) {
    u8[o++] = t.charCodeAt(0);
    switch (t) {
      case 'Y': dv.setInt16(o, v, true); o += 2; break;
      case 'C': u8[o++] = v; break;
      case 'I': dv.setInt32(o, v, true); o += 4; break;
      case 'F': dv.setFloat32(o, v, true); o += 4; break;
      case 'D': dv.setFloat64(o, v, true); o += 8; break;
      case 'L': dv.setBigInt64(o, v, true); o += 8; break;
      case 'S': case 'R': { const b = t === 'S' ? enc.encode(v) : v; dv.setUint32(o, b.length, true); o += 4; u8.set(b, o); o += b.length; break; }
      default: {
        const sz = { d: 8, l: 8, f: 4, i: 4, b: 1 }[t];
        dv.setUint32(o, v.length, true); dv.setUint32(o + 4, 0, true); dv.setUint32(o + 8, v.length * sz, true); o += 12;
        for (let k = 0; k < v.length; k++, o += sz) {
          if (t === 'd') dv.setFloat64(o, v[k], true); else if (t === 'f') dv.setFloat32(o, v[k], true);
          else if (t === 'i') dv.setInt32(o, v[k], true); else if (t === 'l') dv.setBigInt64(o, BigInt(v[k]), true); else u8[o] = v[k] ? 1 : 0;
        }
      }
    }
  }
  for (const c of n.children) o = writeNode(dv, u8, o, c);
  if (n.children.length || !n.props.length) o += 13;
  if (o !== end) throw new Error('FBX : taille de nœud incohérente (' + n.name + ')');
  return o;
}
function serialize(top) {
  let size = 27; for (const n of top) size += nodeSize(n);
  size += 13 + 16 + 4; const pad = ((size + 15) & ~15) - size || 16; size += pad + 4 + 120 + 16;
  const buf = new ArrayBuffer(size), dv = new DataView(buf), u8 = new Uint8Array(buf);
  u8.set(enc.encode('Kaydara FBX Binary  '), 0); u8[20] = 0; u8[21] = 0x1a; u8[22] = 0; dv.setUint32(23, VERSION, true);
  let o = 27; for (const n of top) o = writeNode(dv, u8, o, n);
  o += 13; u8.set(FOOT_ID, o); o += 16 + 4 + pad; dv.setUint32(o, VERSION, true); o += 4 + 120; u8.set(FOOT_MAGIC, o);
  return buf;
}

const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const trans = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];   // colonne par colonne, comme FBX

export function exportFBX(meshes, bones, { scale = 100, creator = 'AutoRig Étudiant' } = {}) {
  let nextId = 1000000; const id = () => nextId++;
  const objects = [], conns = [], cOO = (child, parent) => conns.push(N('C', [S('OO'), L(child), L(parent)]));
  const counts = { Model: 0, Geometry: 0, NodeAttribute: 0, Deformer: 0, Pose: 0 };
  // squelette
  const bIds = bones.map(() => id()), bPos = bones.map(b => b.pos.map(x => x * scale)), poseNodes = [];
  bones.forEach((b, k) => {
    const p = bPos[k], pp = b.parent >= 0 ? bPos[b.parent] : [0, 0, 0], attr = id();
    objects.push(N('NodeAttribute', [L(attr), objName('', 'NodeAttribute'), S('LimbNode')], [N('Properties70', [], [P('Size', 'double', 'Number', '', D(1))]), N('TypeFlags', [S('Skeleton')])]));
    objects.push(N('Model', [L(bIds[k]), objName(b.name, 'Model'), S('LimbNode')], [N('Version', [I(232)]),
      props70([P('RotationActive', 'bool', '', '', I(1)), P('InheritType', 'enum', '', '', I(1)), P('DefaultAttributeIndex', 'int', 'Integer', '', I(0)),
        P('Lcl Translation', 'Lcl Translation', '', 'A', D(p[0] - pp[0]), D(p[1] - pp[1]), D(p[2] - pp[2]))]),
      N('Shading', [C(true)]), N('Culling', [S('CullingOff')])]));
    cOO(attr, bIds[k]); cOO(bIds[k], b.parent >= 0 ? bIds[b.parent] : 0);
    poseNodes.push(N('PoseNode', [], [N('Node', [L(bIds[k])]), N('Matrix', [['d', trans(...p)]])]));
    counts.Model++; counts.NodeAttribute++;
  });
  // maillages
  for (const m of meshes) {
    const g = m.geometry, pos = g.attributes.position, n = pos.count, idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
    const verts = new Float64Array(n * 3); for (let i = 0; i < n; i++) { verts[i * 3] = pos.getX(i) * scale; verts[i * 3 + 1] = pos.getY(i) * scale; verts[i * 3 + 2] = pos.getZ(i) * scale; }
    const pvi = new Int32Array(idx.length); for (let t = 0; t < idx.length; t += 3) { pvi[t] = idx[t]; pvi[t + 1] = idx[t + 1]; pvi[t + 2] = -idx[t + 2] - 1; }
    const kids = [N('Vertices', [['d', verts]]), N('PolygonVertexIndex', [['i', pvi]]), N('GeometryVersion', [I(124)])], layer = [];
    if (g.attributes.normal) {
      const nr = g.attributes.normal, nn = new Float64Array(idx.length * 3);
      for (let c = 0; c < idx.length; c++) { nn[c * 3] = nr.getX(idx[c]); nn[c * 3 + 1] = nr.getY(idx[c]); nn[c * 3 + 2] = nr.getZ(idx[c]); }
      kids.push(N('LayerElementNormal', [I(0)], [N('Version', [I(101)]), N('Name', [S('')]), N('MappingInformationType', [S('ByPolygonVertex')]), N('ReferenceInformationType', [S('Direct')]), N('Normals', [['d', nn]])]));
      layer.push(N('LayerElement', [], [N('Type', [S('LayerElementNormal')]), N('TypedIndex', [I(0)])]));
    }
    if (g.attributes.uv) {
      const uv = g.attributes.uv, uu = new Float64Array(n * 2); for (let i = 0; i < n; i++) { uu[i * 2] = uv.getX(i); uu[i * 2 + 1] = uv.getY(i); }
      kids.push(N('LayerElementUV', [I(0)], [N('Version', [I(101)]), N('Name', [S('UVMap')]), N('MappingInformationType', [S('ByPolygonVertex')]), N('ReferenceInformationType', [S('IndexToDirect')]),
        N('UV', [['d', uu]]), N('UVIndex', [['i', Int32Array.from(idx)]])]));
      layer.push(N('LayerElement', [], [N('Type', [S('LayerElementUV')]), N('TypedIndex', [I(0)])]));
    }
    if (layer.length) kids.push(N('Layer', [I(0)], [N('Version', [I(100)]), ...layer]));
    const gId = id(), mId = id(), skin = id();
    objects.push(N('Geometry', [L(gId), objName(m.name, 'Geometry'), S('Mesh')], kids));
    objects.push(N('Model', [L(mId), objName(m.name, 'Model'), S('Mesh')], [N('Version', [I(232)]), props70([P('DefaultAttributeIndex', 'int', 'Integer', '', I(0))]), N('Shading', [C(true)]), N('Culling', [S('CullingOff')])]));
    cOO(mId, 0); cOO(gId, mId); counts.Model++; counts.Geometry++;
    poseNodes.push(N('PoseNode', [], [N('Node', [L(mId)]), N('Matrix', [['d', ident()]])]));
    // peau : un cluster par os qui a au moins un sommet
    objects.push(N('Deformer', [L(skin), objName('Skin', 'Deformer'), S('Skin')], [N('Version', [I(101)]), N('Link_DeformAcuracy', [D(50)])]));
    cOO(skin, gId); counts.Deformer++;
    const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, per = bones.map(() => [[], []]);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > 0) { const b = si.getComponent(i, c); per[b][0].push(i); per[b][1].push(w); } }
    per.forEach(([ix, ws], k) => {
      if (!ix.length) return;
      const cl = id(), p = bPos[k];
      objects.push(N('Deformer', [L(cl), objName('', 'SubDeformer'), S('Cluster')], [N('Version', [I(100)]), N('UserData', [S(''), S('')]),
        N('Indexes', [['i', Int32Array.from(ix)]]), N('Weights', [['d', Float64Array.from(ws)]]),
        N('Transform', [['d', trans(-p[0], -p[1], -p[2])]]), N('TransformLink', [['d', trans(...p)]])]));
      cOO(cl, skin); cOO(bIds[k], cl); counts.Deformer++;
    });
  }
  const pose = id();
  objects.push(N('Pose', [L(pose), objName('BindPose', 'Pose'), S('BindPose')], [N('Type', [S('BindPose')]), N('Version', [I(100)]), N('NbPoseNodes', [I(poseNodes.length)]), ...poseNodes]));
  counts.Pose++;
  const total = Object.values(counts).reduce((a, b) => a + b, 0) + 1;
  const d = new Date(), top = [
    N('FBXHeaderExtension', [], [N('FBXHeaderVersion', [I(1003)]), N('FBXVersion', [I(VERSION)]), N('EncryptionType', [I(0)]),
      N('CreationTimeStamp', [], [N('Version', [I(1000)]), N('Year', [I(d.getFullYear())]), N('Month', [I(d.getMonth() + 1)]), N('Day', [I(d.getDate())]),
        N('Hour', [I(d.getHours())]), N('Minute', [I(d.getMinutes())]), N('Second', [I(d.getSeconds())]), N('Millisecond', [I(0)])]),
      N('Creator', [S(creator)])]),
    N('FileId', [['R', Uint8Array.from(FILE_ID)]]), N('CreationTime', [S('1970-01-01 10:00:00:000')]), N('Creator', [S(creator)]),
    N('GlobalSettings', [], [N('Version', [I(1000)]), props70([
      P('UpAxis', 'int', 'Integer', '', I(1)), P('UpAxisSign', 'int', 'Integer', '', I(1)), P('FrontAxis', 'int', 'Integer', '', I(2)), P('FrontAxisSign', 'int', 'Integer', '', I(1)),
      P('CoordAxis', 'int', 'Integer', '', I(0)), P('CoordAxisSign', 'int', 'Integer', '', I(1)), P('OriginalUpAxis', 'int', 'Integer', '', I(1)), P('OriginalUpAxisSign', 'int', 'Integer', '', I(1)),
      P('UnitScaleFactor', 'double', 'Number', '', D(1)), P('OriginalUnitScaleFactor', 'double', 'Number', '', D(1)),
      P('TimeMode', 'enum', '', '', I(6)), P('TimeSpanStart', 'KTime', 'Time', '', L(0)), P('TimeSpanStop', 'KTime', 'Time', '', L(46186158000))])]),
    N('Documents', [], [N('Count', [I(1)]), N('Document', [L(id()), S('Scene'), S('Scene')], [props70([P('SourceObject', 'object', '', ''), P('ActiveAnimStackName', 'KString', '', '', S(''))]), N('RootNode', [L(0)])])]),
    N('References', []),
    N('Definitions', [], [N('Version', [I(100)]), N('Count', [I(total)]), N('ObjectType', [S('GlobalSettings')], [N('Count', [I(1)])]),
      ...Object.entries(counts).filter(([, c]) => c).map(([k, c]) => N('ObjectType', [S(k)], [N('Count', [I(c)])]))]),
    N('Objects', [], objects),
    N('Connections', [], conns),
  ];
  return serialize(top);
}
