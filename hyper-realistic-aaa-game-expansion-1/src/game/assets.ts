import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type TidebornModelName =
  | "amana"
  | "villager"
  | "expedition"
  | "caravel"
  | "caravel-lod"
  | "launch"
  | "canoe"
  | "bohio"
  | "temple"
  | "stall"
  | "column"
  | "fire"
  | "pier";

export interface GameAssets {
  arayaScene: T.Group;
  tideborn: Record<TidebornModelName, T.Group>;
  textures: {
    craft: T.Texture;
    woven: T.Texture;
    sand: T.Texture;
    grass: T.Texture;
    rock: T.Texture;
    volcanic: T.Texture;
    stoneTemple: T.Texture;
    fortWall: T.Texture;
    thatchRoof: T.Texture;
    barkPalm: T.Texture;
    timber: T.Texture;
    leaves: T.Texture;
    swell: T.Texture;
    sea: T.Texture;
    sky: T.Texture;
    clouds: T.Texture;
    frond: T.Texture;
    banana: T.Texture;
    fern: T.Texture;
    grassTuft: T.Texture;
    tree: T.Texture;
    sandBump: T.Texture;
    glow: T.Texture;
    glowSharp: T.Texture;
    shadow: T.Texture;
    ring: T.Texture;
  };
  materials: {
    arayaPbr: T.MeshStandardMaterial;
    tidebornWorld: T.MeshStandardMaterial;
    tidebornActor: T.MeshStandardMaterial;
    stoneTemple: T.MeshStandardMaterial;
    fortWall: T.MeshStandardMaterial;
    thatchRoof: T.MeshStandardMaterial;
    barkPalm: T.MeshStandardMaterial;
    timber: T.MeshStandardMaterial;
    volcanic: T.MeshStandardMaterial;
  };
}

function makeCanvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): T.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  draw(ctx, size);
  const tex = new T.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeProceduralBump(size = 256): T.CanvasTexture {
  return makeCanvasTex(size, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    let seed = 1337;
    const rnd = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < s * s; i++) {
      const x = i % s;
      const y = Math.floor(i / s);
      const wave = Math.sin(x * 0.18 + Math.cos(y * 0.14) * 1.4) * 24;
      const v = Math.max(0, Math.min(255, Math.round(128 + wave + (rnd() - 0.5) * 90)));
      const k = i * 4;
      img.data[k] = v;
      img.data[k + 1] = v;
      img.data[k + 2] = v;
      img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
}

export function applyGoldenRim(mat: T.MeshStandardMaterial, strength = 0.42, color = "vec3(1.0, 0.72, 0.36)") {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      float rimEdge = 1.0 - max(0.0, dot(normalize(vViewPosition), normalize(normal)));
      float rimSun = max(0.0, dot(normalize(normal), normalize(mat3(viewMatrix) * vec3(0.55, 0.48, -0.68))));
      outgoingLight += ${color} * pow(rimEdge, 3.0) * (0.06 + rimSun * ${strength.toFixed(2)});
      #include <opaque_fragment>
      `
    );
  };
}

const TB_MODELS: TidebornModelName[] = [
  "amana",
  "villager",
  "expedition",
  "caravel",
  "caravel-lod",
  "launch",
  "canoe",
  "bohio",
  "temple",
  "stall",
  "column",
  "fire",
  "pier",
];

let cachedAssets: GameAssets | null = null;

export async function loadGameAssets(
  onProgress?: (ratio: number, label: string) => void
): Promise<GameAssets> {
  if (cachedAssets) {
    onProgress?.(1, "Ready");
    return cachedAssets;
  }

  const gltf = new GLTFLoader();
  const texLoader = new T.TextureLoader();

  const texSpecs: Array<{
    key: keyof GameAssets["textures"];
    url: string;
    srgb?: boolean;
    repeat?: boolean;
    flipY?: boolean;
    aniso?: number;
  }> = [
    { key: "craft", url: "/textures/craft.webp", srgb: true, flipY: false, aniso: 8 },
    { key: "woven", url: "/textures/woven.jpg", srgb: true, flipY: false, aniso: 8 },
    { key: "sand", url: "/textures/sand.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "grass", url: "/textures/grass.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "rock", url: "/textures/rock.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "volcanic", url: "/textures/volcanic-rock.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "stoneTemple", url: "/textures/stone-temple.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "fortWall", url: "/textures/fort-wall.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "thatchRoof", url: "/textures/thatch-roof.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "barkPalm", url: "/textures/bark-palm.jpg", srgb: true, repeat: true, aniso: 8 },
    { key: "timber", url: "/textures/timber.webp", srgb: true, repeat: true, aniso: 8 },
    { key: "leaves", url: "/textures/leaves.webp", srgb: true, repeat: true, aniso: 4 },
    { key: "swell", url: "/textures/swell.webp", srgb: false, repeat: true, aniso: 4 },
    { key: "sea", url: "/textures/sea.jpg", srgb: false, repeat: true, aniso: 4 },
    { key: "sky", url: "/textures/sky.jpg", srgb: true, repeat: true, aniso: 4 },
    { key: "clouds", url: "/art/clouds.jpg", srgb: true, repeat: true, aniso: 4 },
    { key: "frond", url: "/textures/frond.webp", srgb: true, aniso: 4 },
    { key: "banana", url: "/textures/banana.webp", srgb: true, aniso: 4 },
    { key: "fern", url: "/textures/fern.webp", srgb: true, aniso: 4 },
    { key: "grassTuft", url: "/textures/grassTuft.webp", srgb: true, aniso: 2 },
    { key: "tree", url: "/textures/tree.webp", srgb: true, aniso: 4 },
  ];

  const total = 1 + TB_MODELS.length + texSpecs.length;
  let done = 0;
  const tick = (label: string) => {
    done++;
    onProgress?.(Math.min(1, done / total), label);
  };

  const textures = {} as GameAssets["textures"];
  const tideborn = {} as Record<TidebornModelName, T.Group>;

  const [arayaGltf] = await Promise.all([
    gltf.loadAsync("/models/araya/araya.glb").then((g) => {
      tick("Loading Araya models…");
      return g;
    }),
    ...TB_MODELS.map(async (name) => {
      const g = await gltf.loadAsync(`/models/tideborn/${name}.glb`);
      tideborn[name] = g.scene;
      tick(`Loading ${name}…`);
    }),
    ...texSpecs.map(async (spec) => {
      const t = await texLoader.loadAsync(spec.url);
      if (spec.srgb) t.colorSpace = T.SRGBColorSpace;
      if (spec.flipY === false) t.flipY = false;
      if (spec.repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
      if (spec.aniso) t.anisotropy = spec.aniso;
      textures[spec.key] = t;
      tick(`Streaming ${spec.key} texture…`);
    }),
  ]);

  const sandBump = makeProceduralBump(256);
  sandBump.wrapS = sandBump.wrapT = T.RepeatWrapping;
  textures.sandBump = sandBump;

  textures.glow = makeCanvasTex(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.82)");
    g.addColorStop(0.6, "rgba(255,255,255,0.28)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  textures.glowSharp = makeCanvasTex(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.18, "rgba(255,255,255,0.55)");
    g.addColorStop(0.5, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  textures.shadow = makeCanvasTex(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(12, 8, 4, 0.72)");
    g.addColorStop(0.55, "rgba(12, 8, 4, 0.28)");
    g.addColorStop(1, "rgba(12, 8, 4, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  textures.ring = makeCanvasTex(128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.28, s / 2, s / 2, s * 0.48);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.95)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  // Upgraded PBR materials (replacing old Phong/Lambert in both source games)
  const arayaPbr = new T.MeshStandardMaterial({
    map: textures.craft,
    bumpMap: textures.craft,
    bumpScale: 0.035,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.72,
    metalness: 0.08,
  });
  applyGoldenRim(arayaPbr, 0.36);

  const tidebornWorld = new T.MeshStandardMaterial({
    map: textures.woven,
    bumpMap: textures.woven,
    bumpScale: 0.04,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.78,
    metalness: 0.04,
  });

  const tidebornActor = new T.MeshStandardMaterial({
    map: textures.woven,
    bumpMap: textures.woven,
    bumpScale: 0.025,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.66,
    metalness: 0.08,
  });
  applyGoldenRim(tidebornActor, 0.48);

  const stoneTemple = new T.MeshStandardMaterial({
    map: textures.stoneTemple,
    bumpMap: textures.stoneTemple,
    bumpScale: 0.14,
    roughness: 0.82,
    metalness: 0.05,
  });
  const fortWall = new T.MeshStandardMaterial({
    map: textures.fortWall,
    bumpMap: textures.fortWall,
    bumpScale: 0.16,
    roughness: 0.86,
    metalness: 0.04,
  });
  const thatchRoof = new T.MeshStandardMaterial({
    map: textures.thatchRoof,
    bumpMap: textures.thatchRoof,
    bumpScale: 0.18,
    roughness: 0.92,
    metalness: 0.0,
    side: T.DoubleSide,
  });
  textures.barkPalm.repeat.set(1, 5);
  const barkPalm = new T.MeshStandardMaterial({
    map: textures.barkPalm,
    bumpMap: textures.barkPalm,
    bumpScale: 0.12,
    roughness: 0.9,
    metalness: 0.0,
  });
  const timber = new T.MeshStandardMaterial({
    map: textures.timber,
    bumpMap: textures.timber,
    bumpScale: 0.08,
    roughness: 0.8,
    metalness: 0.04,
  });
  const volcanic = new T.MeshStandardMaterial({
    map: textures.volcanic,
    bumpMap: textures.volcanic,
    bumpScale: 0.18,
    roughness: 0.85,
    metalness: 0.12,
  });

  arayaGltf.scene.traverse((obj) => {
    if (obj instanceof T.Mesh) {
      obj.material = arayaPbr;
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  for (const name of TB_MODELS) {
    const isActor = name === "amana" || name === "villager" || name === "expedition";
    tideborn[name].traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.material = isActor ? tidebornActor : tidebornWorld;
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  cachedAssets = {
    arayaScene: arayaGltf.scene,
    tideborn,
    textures,
    materials: {
      arayaPbr,
      tidebornWorld,
      tidebornActor,
      stoneTemple,
      fortWall,
      thatchRoof,
      barkPalm,
      timber,
      volcanic,
    },
  };
  return cachedAssets;
}

export function cloneArayaNode(assets: GameAssets, name: string): T.Object3D {
  const found = assets.arayaScene.getObjectByName(name);
  if (!found) {
    return new T.Group();
  }
  const cloned = found.clone(true);
  cloned.position.set(0, 0, 0);
  cloned.rotation.set(0, 0, 0);
  cloned.scale.set(1, 1, 1);
  return cloned;
}
