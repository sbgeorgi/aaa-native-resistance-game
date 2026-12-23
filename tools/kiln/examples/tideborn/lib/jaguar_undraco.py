"""One-off source conversion, CPython (not a kiln script): kiln cannot decode Draco and jaguar-source.glb is Draco.

  python -X utf8 examples/tideborn/lib/jaguar_undraco.py GAME_FOLDER

Decodes it with the decoder that ships in the game's three.js (node) into source/jaguar-source-raw.glb, the input of
jaguar.py, and adds the Jaw joint (kiln can edit the clips of a skin, not its joint list). Vertex values, textures and clips
are copied as they are; jaguar.py weights the jaw.
"""
import json
import pathlib
import struct
import subprocess
import sys

import numpy as np

SOURCE = pathlib.Path(__file__).resolve().parents[1] / 'source'
SRC = (SOURCE / 'jaguar-source.glb').as_posix()
DECODER = f'{sys.argv[1]}/node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js'
OUT = (SOURCE / 'jaguar-source-raw.glb').as_posix()

JS = r"""
const fs = require('fs'), [src, decoder, out] = process.argv.slice(1);
const mod = {exports: {}};
new Function('module', 'exports', 'require', '__dirname', fs.readFileSync(decoder, 'utf8'))(mod, mod.exports, require, '.');
const b = fs.readFileSync(src), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
mod.exports({}).then(d => {
  const parts = [bin]; let len = bin.length;
  const view = a => { const pad = -len & 3; parts.push(Buffer.alloc(pad), a); len += pad;
    j.bufferViews.push({buffer: 0, byteOffset: len, byteLength: a.length}); len += a.length; return j.bufferViews.length - 1; };
  const put = (acc, arr) => Object.assign(j.accessors[acc], {bufferView: view(Buffer.from(arr)), byteOffset: 0});
  const TYPES = {5120: ['DT_INT8', 1], 5121: ['DT_UINT8', 1], 5122: ['DT_INT16', 2], 5123: ['DT_UINT16', 2], 5125: ['DT_UINT32', 4], 5126: ['DT_FLOAT32', 4]};
  const size = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4};
  const read = (bytes, fill) => { const p = d._malloc(bytes); fill(p); const a = d.HEAPU8.slice(p, p + bytes); d._free(p); return a; };
  for (const mesh of j.meshes) for (const pr of mesh.primitives) {
    const x = pr.extensions.KHR_draco_mesh_compression, v = j.bufferViews[x.bufferView];
    const dec = new d.Decoder(), buf = new d.DecoderBuffer(), m = new d.Mesh();
    buf.Init(new Int8Array(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)), v.byteLength);
    const st = dec.DecodeBufferToMesh(buf, m);
    if (!st.ok()) throw new Error(st.error_msg());
    const np = m.num_points(), ni = m.num_faces() * 3, ia = j.accessors[pr.indices];
    for (const [name, id] of Object.entries(x.attributes)) {
      const acc = pr.attributes[name], a = j.accessors[acc], [dt, s] = TYPES[a.componentType], c = size[a.type];
      if (a.count !== np) throw new Error(name + ' count ' + a.count + ' != ' + np);
      const at = dec.GetAttributeByUniqueId(m, id), bytes = np * c * s;
      put(acc, read(bytes, p => dec.GetAttributeDataArrayForAllPoints(m, at, d[dt], bytes, p)));
    }
    if (ia.count !== ni) throw new Error('index count');
    ia.componentType = 5125;
    put(pr.indices, read(ni * 4, p => dec.GetTrianglesUInt32Array(m, ni * 4, p)));
    delete pr.extensions;
  }
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (j[k]) j[k] = j[k].filter(e => e !== 'KHR_draco_mesh_compression');
  const pad = (a, c) => Buffer.concat([a, Buffer.alloc(-a.length & 3, c)]);
  const body = pad(Buffer.concat(parts), 0); j.buffers = [{byteLength: body.length}];
  const head = pad(Buffer.from(JSON.stringify(j)), ' ');
  const u = (...w) => { const h = Buffer.alloc(w.length * 4); w.forEach((x, i) => h.writeUInt32LE(x, i * 4)); return h; };
  fs.writeFileSync(out, Buffer.concat([u(0x46546c67, 2, 28 + head.length + body.length, head.length, 0x4e4f534a), head, u(body.length, 0x004e4942), body]));
  console.log(out, fs.statSync(out).size);
});
"""

# Jaw bind frame in glTF space (y up, +z forward): hinge under the eye, +y to the tip of the chin, +z up
HINGE, CHIN = np.array([0.0, 0.826, 0.845]), np.array([0.0, 0.776, 0.968])


def add_jaw(path):
    b = pathlib.Path(path).read_bytes()
    n = struct.unpack_from('<I', b, 12)[0]
    j, body = json.loads(b[20:20 + n]), b[28 + n:]
    skin, names = j['skins'][0], [x.get('name') for x in j['nodes']]
    head = names.index('head')
    acc = j['accessors'][skin['inverseBindMatrices']]
    view = j['bufferViews'][acc['bufferView']]
    at = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    ibm = np.frombuffer(body, '<f4', 16 * acc['count'], at).reshape(-1, 4, 4).transpose(0, 2, 1)
    y = (CHIN - HINGE) / np.linalg.norm(CHIN - HINGE)
    z = np.array([0.0, 1.0, 0.0]) - y[1] * y
    z /= np.linalg.norm(z)
    world = np.eye(4)
    world[:3, :4] = np.column_stack([np.cross(y, z), y, z, HINGE])
    local = ibm[skin['joints'].index(head)].astype(float) @ world
    u, _, vt = np.linalg.svd(local[:3, :3])
    r = u @ vt
    w = np.sqrt(max(0.0, 1 + np.trace(r))) / 2
    q = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1], 4 * w * w]) / (4 * w)
    j['nodes'].append({'name': 'Jaw', 'translation': local[:3, 3].tolist(), 'rotation': (q / np.linalg.norm(q)).tolist()})
    j['nodes'][head].setdefault('children', []).append(len(j['nodes']) - 1)
    skin['joints'].append(len(j['nodes']) - 1)
    data = np.concatenate([ibm, np.linalg.inv(world)[None]]).transpose(0, 2, 1).astype('<f4').tobytes()
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(body), 'byteLength': len(data)})
    skin['inverseBindMatrices'] = len(j['accessors'])
    j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': acc['count'] + 1, 'type': 'MAT4'})
    body += data
    j['buffers'] = [{'byteLength': len(body)}]
    text = json.dumps(j, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    pathlib.Path(path).write_bytes(struct.pack('<5I', 0x46546C67, 2, 28 + len(text) + len(body), len(text), 0x4E4F534A)
                                   + text + struct.pack('<2I', len(body), 0x004E4942) + body)


if __name__ == '__main__':
    pathlib.Path(OUT).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['node', '-e', JS, SRC, DECODER, OUT], timeout=60, check=True)
    add_jaw(OUT)
