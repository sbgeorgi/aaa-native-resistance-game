import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface GameAssets {
  arayaRoot: T.Group;
  tideborn: {
    amana: T.Group;
    villager: T.Group;
    expedition: T.Group;
    caravel: T.Group;
    caravelLod: T.Group;
    launch: T.Group;
    canoe: T.Group;
    bohio: T.Group;
    bohioLod: T.Group;
    temple: T.Group;
    stall: T.Group;
    column: T.Group;
    fire: T.Group;
    pier: T.Group;
  };
  textures: {
    sand: T.Texture;
    grass: T.Texture;
    rock: T.Texture;
    timber: T.Texture;
    leaves: T.Texture;
    swell: T.Texture;
    craft: T.Texture;
    woven: T.Texture;
    clouds: T.Texture;
    sky: T.Texture;
    sea: T.Texture;
    banana: T.Texture;
    fern: T.Texture;
    frond: T.Texture;
    grassTuft: T.Texture;
    tree: T.Texture;
    fortStone: T.Texture;
    thatch: T.Texture;
    obsidian: T.Texture;
    carvedZemi: T.Texture;
    // Synthesized PBR normal maps
    sandNormal: T.Texture;
    rockNormal: T.Texture;
    fortNormal: T.Texture;
    thatchNormal: T.Texture;
    obsidianNormal: T.Texture;
    zemiNormal: T.Texture;
    timberNormal: T.Texture;
    // Utility sprites
    glow: T.Texture;
    softShadow: T.Texture;
    spark: T.Texture;
  };
  materials: {
    arayaProp: T.MeshStandardMaterial;
    arayaActor: T.MeshStandardMaterial;
    tideProp: T.MeshStandardMaterial;
    tideActor: T.MeshStandardMaterial;
    fortStone: T.MeshStandardMaterial;
    thatch: T.MeshStandardMaterial;
    timber: T.MeshStandardMaterial;
    obsidian: T.MeshStandardMaterial;
    carvedZemi: T.MeshStandardMaterial;
    gold: T.MeshStandardMaterial;
    iron: T.MeshStandardMaterial;
    crimsonCloth: T.MeshStandardMaterial;
  };
}

/** Synthesize a tangent-space normal map from an albedo texture using a Sobel filter. */
function makeNormalFromTexture(src: T.Texture, strength = 2.2, size = 256): T.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = src.image as CanvasImageSource | undefined;
  if (img) {
    try {
      ctx.drawImage(img, 0, 0, size, size);
    } catch {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, size, size);
    }
  } else {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, size, size);
  }
  const srcData = ctx.getImageData(0, 0, size, size).data;
  const out = ctx.createImageData(size, size);
  const dst = out.data;
  const lum = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    const i = (wy * size + wx) * 4;
    return (srcData[i] * 0.299 + srcData[i + 1] * 0.587 + srcData[i + 2] * 0.114) / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = lum(x - 1, y - 1);
      const t = lum(x, y - 1);
      const tr = lum(x + 1, y - 1);
      const l = lum(x - 1, y);
      const r = lum(x + 1, y);
      const bl = lum(x - 1, y + 1);
      const b = lum(x, y + 1);
      const br = lum(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      dst[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function makeRadialTexture(stops: [number, string][], size = 128): T.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Inject subtle warm golden Fresnel rim-lighting & subsurface warmth into PBR materials. */
export function injectRimLight(mat: T.MeshStandardMaterial, rimColor = "vec3(1.0, 0.72, 0.36)", strength = 0.38) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      float rimEdge = pow(1.0 - max(0.0, dot(normalize(vViewPosition), normalize(normal))), 3.0);
      outgoingLight += ${rimColor} * rimEdge * ${strength.toFixed(3)};
      #include <opaque_fragment>
      `
    );
  };
  mat.customProgramCacheKey = () => `rim_hdr_${rimColor}_${strength}`;
}

export function cloneArayaNode(assets: GameAssets, name: string): T.Object3D {
  const found = assets.arayaRoot.getObjectByName(name);
  if (!found) {
    const g = new T.Group();
    g.name = name;
    return g;
  }
  return found.clone(true);
}

let cachedAssets: GameAssets | null = null;

export async function loadGameAssets(
  onProgress: (p: number, label: string) => void,
  maxAnisotropy = 8
): Promise<GameAssets> {
  if (cachedAssets) {
    onProgress(1, "Ready");
    return cachedAssets;
  }

  const gltf = new GLTFLoader();
  const texLoader = new T.TextureLoader();
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  const texSpecs: { key: string; url: string; srgb: boolean; repeat: boolean; flipY?: boolean }[] = [
    { key: "sand", url: "/world/sand.webp", srgb: true, repeat: true },
    { key: "grass", url: "/world/grass.webp", srgb: true, repeat: true },
    { key: "rock", url: "/world/rock.webp", srgb: true, repeat: true },
    { key: "timber", url: "/world/timber.webp", srgb: true, repeat: true },
    { key: "leaves", url: "/world/leaves.webp", srgb: true, repeat: true },
    { key: "swell", url: "/world/swell.webp", srgb: false, repeat: true },
    { key: "craft", url: "/world/craft.webp", srgb: true, repeat: true, flipY: false },
    { key: "woven", url: "/textures/woven.jpg", srgb: true, repeat: true, flipY: false },
    { key: "clouds", url: "/art/clouds.jpg", srgb: true, repeat: true },
    { key: "sky", url: "/textures/sky.jpg", srgb: true, repeat: true },
    { key: "sea", url: "/textures/sea.jpg", srgb: false, repeat: true },
    { key: "banana", url: "/textures/banana.webp", srgb: true, repeat: false },
    { key: "fern", url: "/textures/fern.webp", srgb: true, repeat: false },
    { key: "frond", url: "/textures/frond.webp", srgb: true, repeat: false },
    { key: "grassTuft", url: "/textures/grassTuft.webp", srgb: true, repeat: false },
    { key: "tree", url: "/textures/tree.webp", srgb: true, repeat: false },
    { key: "fortStone", url: "/textures/pbr-stone-fort.jpg", srgb: true, repeat: true },
    { key: "thatch", url: "/textures/pbr-thatch.jpg", srgb: true, repeat: true },
    { key: "obsidian", url: "/textures/pbr-obsidian.jpg", srgb: true, repeat: true },
    { key: "carvedZemi", url: "/textures/pbr-carved-zemi.jpg", srgb: true, repeat: true },
  ];

  const modelSpecs: { key: string; url: string }[] = [
    { key: "araya", url: "/models/araya.glb" },
    { key: "amana", url: "/models/amana.glb" },
    { key: "villager", url: "/models/villager.glb" },
    { key: "expedition", url: "/models/expedition.glb" },
    { key: "caravel", url: "/models/caravel.glb" },
    { key: "caravelLod", url: "/models/caravel-lod.glb" },
    { key: "launch", url: "/models/launch.glb" },
    { key: "canoe", url: "/models/canoe.glb" },
    { key: "bohio", url: "/models/bohio.glb" },
    { key: "bohioLod", url: "/models/bohio-lod.glb" },
    { key: "temple", url: "/models/temple.glb" },
    { key: "stall", url: "/models/stall.glb" },
    { key: "column", url: "/models/column.glb" },
    { key: "fire", url: "/models/fire.glb" },
    { key: "pier", url: "/models/pier.glb" },
  ];

  const total = texSpecs.length + modelSpecs.length + 1;
  let done = 0;
  const tick = (label: string) => {
    done++;
    onProgress(Math.min(0.99, done / total), label);
  };

  const loadedTex: Record<string, T.Texture> = {};
  const loadedMod: Record<string, T.Group> = {};

  await Promise.all([
    ...texSpecs.map(async (s) => {
      const t = await texLoader.loadAsync(s.url);
      if (s.srgb) t.colorSpace = T.SRGBColorSpace;
      if (s.repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
      if (s.flipY === false) t.flipY = false;
      t.anisotropy = s.key === "swell" || s.key === "sea" ? 2 : aniso;
      loadedTex[s.key] = t;
      tick(`Streaming texture · ${s.key}`);
    }),
    ...modelSpecs.map(async (m) => {
      const g = await gltf.loadAsync(m.url);
      loadedMod[m.key] = g.scene;
      tick(`Forging 3D mesh · ${m.key}`);
    }),
  ]);

  onProgress(0.94, "Synthesizing PBR normal maps…");
  const sandNormal = makeNormalFromTexture(loadedTex.sand, 1.4, 256);
  const rockNormal = makeNormalFromTexture(loadedTex.rock, 2.8, 256);
  const fortNormal = makeNormalFromTexture(loadedTex.fortStone, 2.6, 256);
  const thatchNormal = makeNormalFromTexture(loadedTex.thatch, 2.5, 256);
  const obsidianNormal = makeNormalFromTexture(loadedTex.obsidian, 3.0, 256);
  const zemiNormal = makeNormalFromTexture(loadedTex.carvedZemi, 2.9, 256);
  const timberNormal = makeNormalFromTexture(loadedTex.timber, 2.2, 256);
  const craftBump = loadedTex.craft;
  const wovenBump = loadedTex.woven;

  const glow = makeRadialTexture([
    [0, "rgba(255,255,255,1)"],
    [0.25, "rgba(255,255,255,0.72)"],
    [0.6, "rgba(255,255,255,0.18)"],
    [1, "rgba(255,255,255,0)"],
  ]);
  const softShadow = makeRadialTexture([
    [0, "rgba(18,10,4,0.68)"],
    [0.55, "rgba(18,10,4,0.28)"],
    [1, "rgba(18,10,4,0)"],
  ]);
  const spark = makeRadialTexture([
    [0, "rgba(255,255,240,1)"],
    [0.3, "rgba(255,210,120,0.85)"],
    [0.7, "rgba(255,120,30,0.2)"],
    [1, "rgba(255,80,0,0)"],
  ]);

  // Upgraded PBR materials replacing flat Phong/Lambert from the original builds
  const arayaProp = new T.MeshStandardMaterial({
    map: loadedTex.craft,
    bumpMap: craftBump,
    bumpScale: 0.035,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.78,
    metalness: 0.05,
    envMapIntensity: 0.75,
  });

  const arayaActor = new T.MeshStandardMaterial({
    map: loadedTex.craft,
    bumpMap: craftBump,
    bumpScale: 0.02,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.66,
    metalness: 0.08,
    envMapIntensity: 0.85,
  });
  injectRimLight(arayaActor, "vec3(1.0, 0.72, 0.38)", 0.34);

  const tideProp = new T.MeshStandardMaterial({
    map: loadedTex.woven,
    bumpMap: wovenBump,
    bumpScale: 0.035,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.79,
    metalness: 0.04,
    envMapIntensity: 0.75,
  });

  const tideActor = new T.MeshStandardMaterial({
    map: loadedTex.woven,
    bumpMap: wovenBump,
    bumpScale: 0.02,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.65,
    metalness: 0.08,
    envMapIntensity: 0.85,
  });
  injectRimLight(tideActor, "vec3(1.0, 0.74, 0.40)", 0.34);

  loadedMod.araya.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = arayaProp;
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  for (const k of Object.keys(loadedMod)) {
    if (k === "araya") continue;
    const isActor = k === "amana" || k === "villager" || k === "expedition";
    loadedMod[k].traverse((o) => {
      if (o instanceof T.Mesh) {
        o.material = isActor ? tideActor : tideProp;
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  const fortStone = new T.MeshStandardMaterial({
    map: loadedTex.fortStone,
    normalMap: fortNormal,
    normalScale: new T.Vector2(1.1, 1.1),
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.7,
  });
  const thatch = new T.MeshStandardMaterial({
    map: loadedTex.thatch,
    normalMap: thatchNormal,
    normalScale: new T.Vector2(1.2, 1.2),
    roughness: 0.92,
    metalness: 0.0,
    side: T.DoubleSide,
    envMapIntensity: 0.55,
  });
  const timber = new T.MeshStandardMaterial({
    map: loadedTex.timber,
    normalMap: timberNormal,
    normalScale: new T.Vector2(1.0, 1.0),
    roughness: 0.82,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });
  const obsidian = new T.MeshStandardMaterial({
    map: loadedTex.obsidian,
    normalMap: obsidianNormal,
    normalScale: new T.Vector2(1.3, 1.3),
    roughness: 0.42,
    metalness: 0.22,
    envMapIntensity: 1.0,
  });
  const carvedZemi = new T.MeshStandardMaterial({
    map: loadedTex.carvedZemi,
    normalMap: zemiNormal,
    normalScale: new T.Vector2(1.25, 1.25),
    roughness: 0.72,
    metalness: 0.08,
    envMapIntensity: 0.8,
  });
  const gold = new T.MeshStandardMaterial({
    color: 0xe5b55c,
    roughness: 0.26,
    metalness: 0.88,
    envMapIntensity: 1.25,
  });
  const iron = new T.MeshStandardMaterial({
    color: 0x3b4048,
    roughness: 0.42,
    metalness: 0.82,
    envMapIntensity: 1.0,
  });
  const crimsonCloth = new T.MeshStandardMaterial({
    color: 0x9b1c1c,
    roughness: 0.86,
    metalness: 0.02,
    side: T.DoubleSide,
  });

  tick("World ready");

  cachedAssets = {
    arayaRoot: loadedMod.araya,
    tideborn: {
      amana: loadedMod.amana,
      villager: loadedMod.villager,
      expedition: loadedMod.expedition,
      caravel: loadedMod.caravel,
      caravelLod: loadedMod.caravelLod,
      launch: loadedMod.launch,
      canoe: loadedMod.canoe,
      bohio: loadedMod.bohio,
      bohioLod: loadedMod.bohioLod,
      temple: loadedMod.temple,
      stall: loadedMod.stall,
      column: loadedMod.column,
      fire: loadedMod.fire,
      pier: loadedMod.pier,
    },
    textures: {
      sand: loadedTex.sand,
      grass: loadedTex.grass,
      rock: loadedTex.rock,
      timber: loadedTex.timber,
      leaves: loadedTex.leaves,
      swell: loadedTex.swell,
      craft: loadedTex.craft,
      woven: loadedTex.woven,
      clouds: loadedTex.clouds,
      sky: loadedTex.sky,
      sea: loadedTex.sea,
      banana: loadedTex.banana,
      fern: loadedTex.fern,
      frond: loadedTex.frond,
      grassTuft: loadedTex.grassTuft,
      tree: loadedTex.tree,
      fortStone: loadedTex.fortStone,
      thatch: loadedTex.thatch,
      obsidian: loadedTex.obsidian,
      carvedZemi: loadedTex.carvedZemi,
      sandNormal,
      rockNormal,
      fortNormal,
      thatchNormal,
      obsidianNormal,
      zemiNormal,
      timberNormal,
      glow,
      softShadow,
      spark,
    },
    materials: {
      arayaProp,
      arayaActor,
      tideProp,
      tideActor,
      fortStone,
      thatch,
      timber,
      obsidian,
      carvedZemi,
      gold,
      iron,
      crimsonCloth,
    },
  };

  return cachedAssets;
}
