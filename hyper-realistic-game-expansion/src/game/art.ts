import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Progress = (p: number, label: string) => void;
export const up = new T.Vector3(0, 1, 0);
export type Loadout = 'low' | 'balanced' | 'high';
export class Art {
  readonly models: Record<string, T.Object3D> = {};
  readonly textures: Record<string, T.Texture> = {};
  readonly shapes: Record<string, T.BufferGeometry> = {};
  readonly woven = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  readonly relief = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.82,
    metalness: 0.024,
    normalScale: new T.Vector2(0.38, 0.38),
  });
  readonly glow = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    color: 0x80fff8,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  async load(progress: Progress) {
    const gltf = new GLTFLoader(),
      bitmap = new T.TextureLoader();
    let done = 0;
    const update = () => {
      done++;
      progress(
        0.07 + (0.66 * done) / 13,
        done < 5 ? 'Reading the currents' : done < 9 ? 'Growing the canopy' : 'Calling the fleet',
      );
    };
    await Promise.all([
      ...['weave', 'relief', 'meadow', 'trail', 'cliff', 'beach', 'botany', 'swell', 'sky', 'karst'].map(
        async (k) => {
          const tex = await bitmap.loadAsync(`/art/${k}.webp`);
          tex.colorSpace = ['sky', 'swell', 'relief'].includes(k) ? T.NoColorSpace : T.SRGBColorSpace;
          if (k === 'weave' || k === 'relief') tex.flipY = false;
          if (!['weave', 'relief', 'botany', 'sky'].includes(k)) tex.wrapS = tex.wrapT = T.RepeatWrapping;
          tex.anisotropy = ['weave', 'trail', 'meadow', 'botany', 'beach'].includes(k) ? 4 : 2;
          this.textures[k] = tex;
          update();
        },
      ),
      ...['people', 'islands', 'wildlife'].map(async (k) => {
        const { scene } = await gltf.loadAsync(`/models/${k}.glb`);
        for (const obj of scene.children) {
          this.models[obj.name] = obj;
          obj.traverse((n) => {
            if (n instanceof T.Mesh) {
              n.material = this.woven;
              n.castShadow = true;
              n.receiveShadow = true;
            }
          });
          if (obj instanceof T.Mesh && obj.children.length === 0) this.shapes[obj.name] = obj.geometry;
        }
        update();
      }),
    ]);
    this.relief.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 sunEye=normalize((viewMatrix*vec4(.29,.64,-.87,0.)).xyz);
        float fresnel=pow(clamp(1.-dot(normal,normalize(vViewPosition)),0.,1.),2.8);
        float rim=smoothstep(-.52,.35,dot(normal,sunEye));
        outgoingLight+=vec3(1.,.672,.262)*(.088+.73*rim)*fresnel*min(1.,.057+diffuseColor.g*15.);
        #include <opaque_fragment>
      `,
      );
    };
    this.woven.map = this.relief.map = this.textures.weave;
    this.relief.normalMap = this.textures.relief;
  }
  shape(name: string) {
    if (!this.shapes[name]) {
      const root = this.models[name];
      root.updateMatrixWorld(true);
      const pieces: T.BufferGeometry[] = [];
      root.traverse((o) => {
        if (o instanceof T.Mesh) pieces.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
      });
      this.shapes[name] = mergeGeometries(pieces);
      pieces.forEach((p) => p.dispose());
    }
    return this.shapes[name];
  }
  dispose() {
    const geometries = new Set(Object.values(this.shapes));
    for (const m of Object.values(this.models))
      m.traverse((o) => {
        if (o instanceof T.Mesh) geometries.add(o.geometry);
      });
    geometries.forEach((x) => x.dispose());
    Object.values(this.textures).forEach((x) => x.dispose());
    this.relief.dispose();
    this.glow.dispose();
    this.woven.dispose();
  }
}

const temp = new T.Object3D();
/** A reusable instance buffer; fill only when the player crosses a streaming cell. */
export class Batch {
  mesh: T.InstancedMesh;
  constructor(
    parent: T.Object3D,
    shape: T.BufferGeometry,
    material: T.Material,
    readonly max: number,
    shadow = false,
  ) {
    const m = (this.mesh = new T.InstancedMesh(shape, material, max));
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.count = 0;
    parent.add(m);
  }
  clear() {
    this.mesh.count = 0;
  }
  add(x: number, y: number, z: number, yaw: number, sc: number, h = sc, w = sc, tint?: T.Color) {
    const m = this.mesh;
    if (m.count >= this.max) return;
    temp.position.set(x, y, z);
    temp.scale.set(sc, h, w);
    temp.rotation.set(0, yaw, 0);
    temp.updateMatrix();
    m.setMatrixAt(m.count, temp.matrix);
    if (tint) m.setColorAt(m.count, tint);
    m.count++;
  }
  commit() {
    const m = this.mesh;
    m.visible = m.count > 0;
    if (!m.visible) return;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }
}
export function dotTexture(hard = false) {
  const el = document.createElement('canvas');
  el.width = el.height = 96;
  const ctx = el.getContext('2d')!;
  const grad = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(hard ? 0.46 : 0.21, hard ? '#fffe' : '#ffffff8f');
  grad.addColorStop(1, '#fff0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 96, 96);
  return new T.CanvasTexture(el);
}
