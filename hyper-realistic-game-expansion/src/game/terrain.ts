import * as T from 'three';
import { Art, Batch, type Loadout } from './art';
import {
  altitude,
  clamp,
  dist,
  ease,
  noise,
  pathWeight,
  places,
  ports,
  towns,
  type Place,
  type Point,
} from './archipelago';

function soil(art: Art) {
  const mat = new T.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    for (const k of ['meadow', 'beach', 'karst', 'trail']) shader.uniforms[k] = { value: art.textures[k] };
    shader.vertexShader =
      `attribute vec3 splat; varying vec3 vBlend; varying vec3 vLand; varying vec3 vSlope;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvBlend=splat;vLand=position;vSlope=normal;`,
      );
    shader.fragmentShader =
      `varying vec3 vBlend; varying vec3 vLand; varying vec3 vSlope;
      uniform sampler2D meadow; uniform sampler2D beach; uniform sampler2D karst; uniform sampler2D trail;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec2 tile=vLand.xz;
      vec3 stoneColor=texture2D(karst,vec2(tile.x*.87+tile.y*.69,vLand.y+.06*tile.x-.081*tile.y)*.051).rgb;
      vec3 leaves=texture2D(meadow,tile*.36).rgb;
      vec3 dirt=texture2D(trail,tile*.255).rgb;
      vec3 shore=texture2D(beach,tile*.193).rgb;
      float wet=1.-smoothstep(-.16,.64,vLand.y+shore.r*.28);
      float rock=1.-smoothstep(.49,.86,vSlope.y+.19*leaves.g);
      float sand=clamp(vBlend.x+vBlend.x*(1.-vBlend.x)*(dirt.r-.34)*2.4,0.,1.);
      float track=clamp(vBlend.y+vBlend.y*(1.-vBlend.y)*(dirt.r-.38)*3.,0.,1.);
      vec3 base=mix(leaves*vec3(.62,.88,.66),dirt*vec3(.83,.77,.65),track);
      base=mix(base,shore*vec3(1.,.968,.93),sand);
      base=mix(base,stoneColor*vec3(.98,.99,.86),rock);
      vec3 cloud=texture2D(meadow,tile*.013+vec2(.37,.59)).rgb;
      float shade=smoothstep(.072,.28,cloud.g)*(1.-sand)*smoothstep(.3,.78,vSlope.y);
      base*=mix(1.,.63,wet)*vBlend.z*(vec3(.53,.621,.699)+vec3(.52,.44,.34)*shade);
      base+=smoothstep(.49,.73,dirt.r)*track*vec3(.047,.023,.008);
      diffuseColor.rgb*=base;
    `,
      );
  };
  return mat;
}
function surface(a: Place, close: boolean, load: Loadout) {
  const size = close
    ? load === 'low'
      ? 4.18
      : load === 'high'
        ? 1.56
        : 2.19
    : Math.max(4.3, a.rx / (load === 'low' ? 11 : 19));
  const nx = Math.ceil((a.rx * 2.44) / size),
    nz = Math.ceil((a.rz * 2.44) / size);
  const grid = new T.PlaneGeometry(a.rx * 2.44, a.rz * 2.44, nx, nz)
    .rotateX(-Math.PI / 2)
    .translate(a.x, 0, a.z);
  const p = grid.attributes.position,
    blend = new Float32Array(p.count * 3);
  const structures = towns[ports.indexOf(a)];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i);
    const y = altitude(a, x, z);
    p.setY(i, y);
    if (y < -1.2) continue;
    const n = noise(x * 0.036, z * 0.036);
    const path = pathWeight(a, x, z);
    let light = 0.7 + 0.35 * noise(x * 0.084, z * 0.084) + 0.18 * n;
    if (structures && Math.abs(x - a.harbor.x) < 65 && Math.abs(z - a.harbor.z) < 65) {
      for (const b of structures) {
        if (b.radius < 0.5 || Math.abs(x - b.x) > 8 || Math.abs(z - b.z) > 8) continue;
        light *=
          0.25 + 0.75 * ease(b.radius - 0.4, b.radius + 2.1, Math.hypot(b.x - x - 0.64, b.z - z + 1.5));
      }
    }
    blend[i * 3] = 1 - ease(0.9, 3.52, y + 0.8 * n - 0.44);
    blend[i * 3 + 1] = path;
    blend[i * 3 + 2] = clamp(light, 0.32, 1.3);
  }
  grid.setAttribute('splat', new T.BufferAttribute(blend, 3));
  grid.computeVertexNormals();
  grid.computeBoundingSphere();
  return grid;
}

type Tile = { isle: Place; mesh: T.Mesh; low: T.PlaneGeometry; full?: T.PlaneGeometry };
export class Land {
  private tiles: Tile[] = [];
  private material: T.Material;
  private props: Record<string, Batch> = {};
  private last: Point = { x: 1e6, z: 1e6 };
  constructor(
    private root: T.Scene,
    private art: Art,
    private load: Loadout,
  ) {
    this.material = soil(art);
    for (const a of places) {
      const low = surface(a, false, load),
        mesh = new T.Mesh(low, this.material);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      root.add(mesh);
      this.tiles.push({ isle: a, low, mesh });
    }
  }
  // Barycentric sample of the exact visible LOD, including the plane diagonal.
  // The simulation remains deterministic; only the display correction uses this.
  top = (x: number, z: number) => {
    let highest = -18;
    for (const t of this.tiles) {
      if (
        !t.mesh.visible ||
        Math.abs(x - t.isle.x) > 1.22 * t.isle.rx ||
        Math.abs(z - t.isle.z) > 1.22 * t.isle.rz
      )
        continue;
      const g = t.full || t.low,
        p = g.attributes.position;
      const nx = g.parameters.widthSegments,
        nz = g.parameters.heightSegments;
      const fx = ((x - t.isle.x) / g.parameters.width + 0.5) * nx,
        fz = ((z - t.isle.z) / g.parameters.height + 0.5) * nz;
      if (fx < 0 || fz < 0 || fx >= nx || fz >= nz) continue;
      const i = Math.floor(fx),
        j = Math.floor(fz),
        u = fx - i,
        v = fz - j,
        idx = j * (nx + 1) + i;
      const a = p.getY(idx),
        b = p.getY(idx + 1),
        c = p.getY(idx + nx + 1),
        d = p.getY(idx + nx + 2);
      highest = Math.max(
        highest,
        u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (b - d) * (1 - v) + (c - d) * (1 - u),
      );
    }
    return highest;
  };
  update(p: Point, load: Loadout) {
    const changed = this.load !== load;
    if (!changed && dist(p, this.last) < 16) return;
    this.last = { x: p.x, z: p.z };
    this.load = load;
    for (const t of this.tiles) {
      const d = dist(p, t.isle) - Math.max(t.isle.rx, t.isle.rz);
      t.mesh.visible = d < (load === 'low' ? 864 : 1320);
      if (changed || d > 324) {
        if (t.full) {
          t.mesh.geometry = t.low;
          t.full.dispose();
          t.full = undefined;
        }
      }
      if (d < (load === 'low' ? 65 : 129) && !t.full) {
        t.full = surface(t.isle, true, load);
        t.mesh.geometry = t.full;
      }
    }
    for (const group of Object.values(this.props)) group.clear();
    for (const buildings of towns)
      for (const b of buildings) {
        const d = dist(p, b);
        if (d > (load === 'low' ? 325 : 590)) continue;
        if (d > 181 && !['Hut', 'Hall', 'Gate', 'Tower', 'Signal', 'Customs'].includes(b.type)) continue;
        if (d > (load === 'low' ? 58 : 134) && ['Garden', 'Hammock', 'Freight', 'Stall'].includes(b.type))
          continue;
        const key = b.type === 'Hut' && d > (load === 'low' ? 28 : 92) ? 'HutFar' : b.type;
        if (!this.props[key])
          this.props[key] = new Batch(this.root, this.art.shape(key), this.art.woven, 384, key !== 'HutFar');
        const h = key === 'Pier' ? 0 : this.top(b.x, b.z);
        this.props[key].add(b.x, h, b.z, -b.yaw, b.scale);
      }
    for (const group of Object.values(this.props)) group.commit();
  }
  dispose() {
    this.tiles.forEach((t) => {
      t.low.dispose();
      t.full?.dispose();
    });
    this.material.dispose();
  }
}
