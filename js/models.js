// ===== glTF model loader + cook-state tinting =====
// Loads the GLB food models once at boot, caches geometry+material, and hands
// out lightweight instances on demand. Each instance gets its OWN cloned
// material so we can tint it for the cooking state (raw→under→perfect→burnt)
// without touching the shared texture. Geometry is shared (cheap).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_FILES = {
  fries:     'models/fries.glb',
  sausage:   'models/sausage.glb',
  schnitzel: 'models/schnitzel.glb',
  ketchup:   'models/ketchup.glb',
  mayo:      'models/mayo.glb',
  curry:     'models/curry.glb',
  onions:    'models/onions.glb',
  fryer:     'models/fryer.glb',
  grill:     'models/grill.glb',
  fridge:    'models/fridge.glb',
  cuttingboard:   'models/cuttingboard.glb',
  foodcrates:     'models/foodcrates.glb',
  assemblyisland: 'models/assemblyisland.glb',
  saucestation:   'models/saucestation.glb',
  trashcan:       'models/trashcan.glb',
};

// uniform scale applied to each (models are normalised to ~1 unit)
const SCALE = {
  fries: 0.46, sausage: 0.42, schnitzel: 0.32, ketchup: 0.34, mayo: 0.34, curry: 0.34, onions: 0.22,
  // structural station props (tuned to world units)
  fryer: 0.9, grill: 1.15, fridge: 2.0,
  cuttingboard: 0.95, foodcrates: 1.9, assemblyisland: 2.1, saucestation: 1.3, trashcan: 1.0,
};
// extra rotation (radians, Y) so long items lie along X like the old voxel ones
const ROT_Y = { sausage: Math.PI / 2 };

// Cooking tint = per-channel multiplier over the supplied texture (which the
// AI models render already golden/browned ≈ "perfect"). Values >1 brighten,
// so raw/under read as paler & less browned; burnt darkens hard.
//   raw  → bright, desaturated (pale)      perfect → texture as authored
//   under→ slightly pale                   burnt   → very dark
export const COOK_TINT = {
  raw:     [1.50, 1.45, 1.34],   // pale, washed-out
  under:   [1.24, 1.10, 0.84],   // light gold
  perfect: [1.08, 0.86, 0.50],   // rich appetising amber
  burnt:   [0.30, 0.20, 0.13],   // dark char
};

const cache = {};      // name → { geometry, material }
let loaded = false;
export const modelsReady = () => loaded;
export const hasModel = (name) => !!cache[name];

export async function preloadModels(onProgress) {
  const loader = new GLTFLoader();
  const names = Object.keys(MODEL_FILES);
  let done = 0;
  await Promise.all(names.map(async (name) => {
    const gltf = await loader.loadAsync(MODEL_FILES[name]);
    let mesh = null;
    gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    if (mesh) {
      mesh.geometry.computeVertexNormals?.();
      cache[name] = { geometry: mesh.geometry, material: mesh.material };
    }
    onProgress?.(++done, names.length);
  }));
  loaded = true;
}

/**
 * Build a ready-to-place mesh for `name`, tinted for cooking `cook` state.
 * Returns null if the model isn't loaded (caller falls back to voxels).
 */
export function getModel(name, cook = 'raw') {
  const entry = cache[name];
  if (!entry) return null;
  const mat = entry.material.clone();        // shares the texture, own color
  const t = COOK_TINT[cook] ?? [1, 1, 1];
  mat.color.setRGB(t[0], t[1], t[2]);        // multiplies the texture per-channel
  if (cook === 'perfect') mat.roughness = Math.min(mat.roughness, 0.55); // appetising sheen
  const mesh = new THREE.Mesh(entry.geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.scale.setScalar(SCALE[name] ?? 0.4);
  if (ROT_Y[name]) mesh.rotation.y = ROT_Y[name];
  mesh.userData.tintMat = mat;               // so callers can dispose it
  return mesh;
}

/** Approximate world-space height of a placed model (for stacking toppings). */
export function modelTopY(name) {
  // raw normalised heights from inspection × scale
  const H = { fries: 0.338, sausage: 0.299, schnitzel: 0.193, ketchup: 0.998, mayo: 0.998 };
  return (H[name] ?? 0.3) * (SCALE[name] ?? 0.4);
}
