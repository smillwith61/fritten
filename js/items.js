// ===== Food items: data model + detailed voxel meshes =====
// A food item is a plain object:
//   { type:'fries'|'wurst'|'schnitzel'|'drink', cook:'raw'|'under'|'perfect'|'burnt',
//     sliced:bool (wurst), sauces:['ketchup','mayo','curry',...], onions:bool, drink:'spezi'|... }
// The player's hand holds either {kind:'item', item} or {kind:'tray', contents:[items]}.
//
// Meshes are built voxel-by-voxel (hundreds of tiny cubes with per-voxel color
// variation) and rendered as ONE InstancedMesh per item via buildVoxels().
// Each item carries a persistent `seed`, so its random voxel layout stays
// identical across rebuilds (cook-state changes, added sauces, ...).
import * as THREE from 'three';
import { vox, buildVoxels } from './voxel.js';
import { getModel, modelTopY } from './models.js';

export const SAUCES = {
  ketchup: { label: 'Ketchup', color: 0xd62828 },
  mayo:    { label: 'Mayo',    color: 0xfff3d6 },
  curry:   { label: 'Currysoße', color: 0xe07b00 },
};

export const DRINKS = {
  spezi:  { label: 'Spezi',  color: 0x6b3e1e, cap: 0xff8c00, price: 2.5 },
  brause: { label: 'Brause', color: 0xff5a8a, cap: 0xffffff, price: 2.0 },
  bier:   { label: 'Bier (alkoholfrei!)', color: 0xf2b630, cap: 0x2a7a2a, price: 3.0 },
};

export const COOK_LABEL = { raw: 'roh', under: 'halbgar', perfect: 'perfekt', burnt: 'VERBRANNT' };

export function newItem(type, extra = {}) {
  return {
    type, cook: 'raw', sliced: false, sauces: [], onions: false,
    seed: Math.floor(Math.random() * 1e9), ...extra,
  };
}

/** Which sauce/topping can go on which item? */
export function canSauce(item, sauce) {
  if (sauce === 'onions') return item.type === 'fries';
  if (item.type === 'fries') return item.sauces.length < 4;
  if (item.type === 'wurst' && item.sliced) return item.sauces.length < 3;
  return false;
}

// ---------------------------------------------------------------------------
// voxel-building utilities
// ---------------------------------------------------------------------------

/** Small deterministic RNG so an item keeps its exact look across rebuilds. */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _c = new THREE.Color();
/** Per-voxel color variation – this is what makes the items look hand-crafted. */
function shade(hex, rnd, amt = 0.05) {
  _c.set(hex);
  _c.offsetHSL(0, (rnd() - 0.5) * 0.02, (rnd() - 0.5) * amt * 2);
  return _c.getHex();
}

/** Zig-zag sauce drizzle across the top of an item (very Imbiss!). */
function drizzle(cubes, rnd, color, { y = 0.17, len = 0.28, zOff = 0, phase = 0 } = {}) {
  const n = 13;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i / (n - 1)) * len;
    const z = zOff + Math.sin(i * 1.5 + phase) * 0.05;
    cubes.push({
      x, y: y + Math.sin(i * 0.8 + phase) * 0.015 + rnd() * 0.008, z,
      s: 0.032, sy: 0.02, c: shade(color, rnd, 0.04),
    });
  }
}

/** Sauce drizzles to sit on top of a (model or voxel) food item. (Onions use a model.) */
function toppers(item, rnd, topY, halfX = 0.3) {
  const cubes = [];
  item.sauces.forEach((sc, i) =>
    drizzle(cubes, rnd, SAUCES[sc]?.color ?? 0xffffff, { y: topY + i * 0.012, len: halfX, zOff: -0.02 + i * 0.03, phase: i * 1.9 }));
  return cubes.length ? buildVoxels(cubes) : null;
}

/** Onions clump model, nestled a bit INTO the food so it doesn't float as a ball. */
function addOnions(group, rnd, topY) {
  const o = getModel('onions', null);
  if (!o) return;
  o.position.set((rnd() - 0.5) * 0.06, topY - 0.045, (rnd() - 0.5) * 0.06); // sink ~half into the meal
  o.rotation.y = rnd() * Math.PI;
  group.add(o);
}

// ---------------------------------------------------------------------------
// SCHALE – the classic red/cream "Pommesschale"
// Built from a 6-view reference: flared stepped walls, chamfered corners,
// cream rim + interior lining + floor, red outside with cream drips that run
// down from the rim at the corners and wall centers, red underside.
// ---------------------------------------------------------------------------

export function schaleVoxels({ s = 0.016, NY = 8, topHX = 11, topHZ = 7, seed = 1 } = {}) {
  const rnd = mulberry32(seed + 101);
  const cubes = [];
  const CH = 3;                                                        // corner chamfer
  const inset = (iy) => (iy < 2 ? 3 : iy < 4 ? 2 : iy < 6 ? 1 : 0);    // walls flare outward in 4 steps
  const inside = (ix, iz, iy) => {
    const hx = topHX - inset(iy), hz = topHZ - inset(iy);
    if (Math.abs(ix) > hx || Math.abs(iz) > hz) return false;
    return (hx - Math.abs(ix)) + (hz - Math.abs(iz)) >= CH;
  };

  /** Cream or red for an outer-wall cell? Drips narrow as they run down. */
  const isCream = (ix, iz, iy) => {
    if (iy === NY - 1) return true;                        // rim row
    const hx = topHX - inset(iy), hz = topHZ - inset(iy);
    const dxe = hx - Math.abs(ix), dze = hz - Math.abs(iz);
    const cornerD = dxe + dze - CH;                        // 0 on the chamfer diagonal
    const centerD = dze <= dxe ? Math.abs(ix) : Math.abs(iz); // distance from wall middle
    const depth = (NY - 1) - iy;                           // rows below the rim
    const jit = rnd() < 0.35 ? 1 : 0;                      // organic stepped edges
    if (cornerD <= 0) return true;                         // chamfer bevel: cream full height
    if (cornerD <= 1 && (depth <= 1 || (depth === 2 && jit))) return true; // corner shoulder
    if (centerD <= (depth <= 1 ? 2 : 1) - (depth >= 5 ? jit : 0)) return true; // center drip
    return false;
  };

  for (let iy = 0; iy < NY; iy++) {
    const hx = topHX - inset(iy), hz = topHZ - inset(iy);
    for (let ix = -hx; ix <= hx; ix++) {
      for (let iz = -hz; iz <= hz; iz++) {
        if (!inside(ix, iz, iy)) continue;
        const ring = !(inside(ix + 1, iz, iy) && inside(ix - 1, iz, iy) &&
                       inside(ix, iz + 1, iy) && inside(ix, iz - 1, iy));
        const y = (iy + 0.5) * s;
        if (ring) {
          const col = isCream(ix, iz, iy) ? SCHALE_CREAM : SCHALE_RED;
          cubes.push({ x: ix * s, y, z: iz * s, s, c: shade(col, rnd, 0.035) });
        } else if (iy === 0) {
          // cream floor – per-voxel shading gives the grid look from the top view
          cubes.push({ x: ix * s, y, z: iz * s, s, c: shade(SCHALE_CREAM, rnd, 0.04) });
        } else {
          // cream inner lining, one voxel thick (walls read as 2 voxels from above)
          const nextToRing = !(inside(ix + 2, iz, iy) && inside(ix - 2, iz, iy) &&
                               inside(ix, iz + 2, iy) && inside(ix, iz - 2, iy));
          if (nextToRing) cubes.push({ x: ix * s, y, z: iz * s, s, c: shade(SCHALE_CREAM, rnd, 0.03) });
        }
      }
    }
  }
  // red underside slab (bottom view is red with the cream corners peeking out)
  const bhx = topHX - inset(0) - 1, bhz = topHZ - inset(0) - 1;
  cubes.push({ x: 0, y: -0.2 * s, z: 0, sx: (2 * bhx + 1) * s, sy: s * 0.5, sz: (2 * bhz + 1) * s, c: SCHALE_RED });
  return cubes;
}

function schaleMesh(item) {
  return buildVoxels(schaleVoxels({ seed: item.seed ?? 1 }));
}

// ---------------------------------------------------------------------------
// FRIES – the Schale above, piled with chunky voxel fries
// ---------------------------------------------------------------------------

const FRY_PALETTES = {
  raw:     [0xf7efc0, 0xefe4a8, 0xfaf3cf, 0xf2e7ae],
  under:   [0xf6dd8a, 0xefcf6e, 0xfae49b, 0xf2d478],
  perfect: [0xf7c948, 0xffd866, 0xf0a830, 0xfbbf3a, 0xf7c948, 0xffdf7e],
  burnt:   [0x553d22, 0x46341f, 0x6b4a26, 0x3a2a18],
};
const SCHALE_RED = 0xd0301f, SCHALE_CREAM = 0xf2e8d5;

function friesMesh(item) {
  const rnd = mulberry32((item.seed ?? 7) + 13);
  // --- real glTF fries model (cook-state tint) + procedural toppings on top ---
  // (Schale removed for now — the fries model & its serving dish are being reworked.)
  const model = getModel('fries', item.cook);
  if (model) {
    const g = new THREE.Group();
    g.add(model);
    if (item.onions) addOnions(g, rnd, modelTopY('fries'));
    const top = toppers(item, rnd, modelTopY('fries') + 0.02, 0.30); // sauce on top of onions
    if (top) g.add(top);
    return g;
  }
  // --- fallback: procedural voxel Schale + fries ---
  const cubes = schaleVoxels({ seed: item.seed ?? 7 });

  // --- the fries: rotated voxel sticks fanning up & outwards ---
  // Every segment gets its own palette color and a slightly different
  // cross-size, which creates the chunky stepped-voxel look.
  const pal = FRY_PALETTES[item.cook] ?? FRY_PALETTES.raw;
  const fs = 0.032;
  const addFry = (yaw, pitch, px, py, pz, segs) => {
    const dx = Math.cos(yaw) * Math.cos(pitch), dy = Math.sin(pitch), dz = Math.sin(yaw) * Math.cos(pitch);
    for (let k = 0; k < segs; k++) {
      const x = px + dx * fs * k, y = py + dy * fs * k, z = pz + dz * fs * k;
      if (Math.hypot(x, z) > 0.21 || y < 0.03) break;
      // below the rim the fry must stay INSIDE the Schale walls
      if (y < 0.15 && (Math.abs(x) > 0.14 || Math.abs(z) > 0.09)) break;
      const w = fs * (0.88 + rnd() * 0.22);            // per-segment width jitter
      let col = pal[Math.floor(rnd() * pal.length)];   // per-segment palette pick
      if (k === segs - 1 && item.cook === 'perfect' && rnd() < 0.6) col = 0xe08214; // toasted tip
      cubes.push({
        x, y, z, s: w, sx: fs * 1.04,
        ry: -yaw, rz: pitch, order: 'YZX', // align segment cubes with the fry axis
        c: shade(col, rnd, 0.04),
      });
    }
  };
  // dense low filler pile inside the Schale
  for (let f = 0; f < 8; f++)
    addFry(rnd() * Math.PI * 2, 0.05 + rnd() * 0.2,
      (rnd() - 0.5) * 0.18, 0.06 + rnd() * 0.04, (rnd() - 0.5) * 0.12, 4 + Math.floor(rnd() * 3));
  // the upward fan
  for (let f = 0; f < 16; f++)
    addFry(rnd() * Math.PI * 2, 0.3 + rnd() * 0.7,
      (rnd() - 0.5) * 0.17, 0.07 + rnd() * 0.05, (rnd() - 0.5) * 0.11, 6 + Math.floor(rnd() * 4));

  // --- toppings ---
  item.sauces.forEach((sc, i) => {
    drizzle(cubes, rnd, SAUCES[sc]?.color ?? 0xffffff, { y: 0.19 + i * 0.014, zOff: -0.03 + i * 0.035, phase: i * 1.7 });
  });
  if (item.onions) {
    for (let i = 0; i < 9; i++) {
      cubes.push({
        x: (rnd() - 0.5) * 0.22, y: 0.16 + rnd() * 0.05, z: (rnd() - 0.5) * 0.14,
        s: 0.02, c: shade(0xf8f3e0, rnd, 0.04),
      });
    }
  }
  return buildVoxels(cubes);
}

// ---------------------------------------------------------------------------
// WURST – voxel cylinder with grill stripes; sliced version with curry drizzle
// ---------------------------------------------------------------------------

const WURST_PALETTES = {
  raw:     [0xdf9b96, 0xe8a8a0, 0xd68e88],
  under:   [0xc07a4a, 0xcb8656, 0xb87042],
  perfect: [0x9c5526, 0xa75f2c, 0x8e4a20, 0xb06832],
  burnt:   [0x38271a, 0x2e2015, 0x453021],
};
const CROSS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]; // plus-shaped cross-section

function wurstMesh(item) {
  const rnd = mulberry32((item.seed ?? 7) + 31);
  // --- real glTF sausage model; sliced currywurst adds curry sauce on top ---
  const model = getModel('sausage', item.cook);
  if (model) {
    const g = new THREE.Group();
    g.add(model);
    if (item.sliced) {
      const ty = modelTopY('sausage');
      const t = [];
      item.sauces.forEach((sc, i) =>
        drizzle(t, rnd, SAUCES[sc]?.color ?? 0xffffff, { y: ty + 0.01 + i * 0.012, len: 0.34, zOff: -0.02 + i * 0.03, phase: i * 2.1 }));
      if (item.sauces.includes('curry'))
        for (let k = 0; k < 12; k++)
          t.push({ x: (rnd() - 0.5) * 0.34, y: ty + 0.02 + rnd() * 0.02, z: (rnd() - 0.5) * 0.1, s: 0.011, c: shade(0x8a3c10, rnd, 0.06) });
      if (t.length) g.add(buildVoxels(t));
    }
    return g;
  }
  // --- fallback: procedural voxel wurst ---
  const cubes = [];
  const pal = WURST_PALETTES[item.cook] ?? WURST_PALETTES.raw;

  if (!item.sliced) {
    const s = 0.03, L = 12, yC = 0.06;
    for (let i = 0; i < L; i++) {
      const x = (i - (L - 1) / 2) * s;
      const bend = Math.sin((i / (L - 1)) * Math.PI) * 0.012; // slight banana curve
      for (const [u, w] of CROSS) {
        let col = pal[Math.floor(rnd() * pal.length)];
        // dark grill stripes on top once it has seen the grill
        if (item.cook !== 'raw' && u === 1 && i % 3 === 1) col = 0x4a2c12;
        cubes.push({ x, y: yC + bend + u * s, z: w * s, s, c: shade(col, rnd, 0.05) });
      }
    }
    // the "Zipfel" ends
    cubes.push({ x: -(L / 2) * s, y: yC, z: 0, s: s * 0.7, c: shade(pal[0], rnd) });
    cubes.push({ x: (L / 2) * s, y: yC, z: 0, s: s * 0.7, c: shade(pal[0], rnd) });
  } else {
    // paper tray
    cubes.push({ x: 0, y: 0.012, z: 0, sx: 0.36, sy: 0.024, sz: 0.22, c: 0xfdf6e8 });
    cubes.push({ x: 0, y: 0.03, z: -0.105, sx: 0.36, sy: 0.02, sz: 0.014, c: 0xefe2c8 });
    cubes.push({ x: 0, y: 0.03, z: 0.105, sx: 0.36, sy: 0.02, sz: 0.014, c: 0xefe2c8 });
    // slices: chunky discs (3×3 cube faces), slightly tilted, lighter core
    const s = 0.034;
    for (let i = 0; i < 7; i++) {
      const x = -0.15 + i * 0.05;
      const ry = (rnd() - 0.5) * 0.3, rx = (rnd() - 0.5) * 0.15;
      for (let u = -1; u <= 1; u++) {
        for (let w = -1; w <= 1; w++) {
          if (Math.abs(u) + Math.abs(w) === 2 && rnd() < 0.6) continue; // round the corners
          const core = u === 0 && w === 0;
          const col = core ? 0xc98a5a : pal[Math.floor(rnd() * pal.length)];
          cubes.push({
            x, y: 0.065 + u * s * 0.95, z: w * s * 0.95,
            sx: s * 0.8, sy: s, sz: s, rx, ry, c: shade(col, rnd, 0.05),
          });
        }
      }
    }
    // sauces: drizzle + curry powder specks
    item.sauces.forEach((sc, i) => {
      drizzle(cubes, rnd, SAUCES[sc]?.color ?? 0xffffff, { y: 0.115 + i * 0.012, len: 0.3, zOff: -0.02 + i * 0.03, phase: i * 2.1 });
      if (sc === 'curry') {
        for (let k = 0; k < 10; k++) {
          cubes.push({
            x: (rnd() - 0.5) * 0.3, y: 0.12 + rnd() * 0.02, z: (rnd() - 0.5) * 0.12,
            s: 0.011, c: shade(0x8a3c10, rnd, 0.06),
          });
        }
      }
    });
  }
  return buildVoxels(cubes);
}

// ---------------------------------------------------------------------------
// SCHNITZEL – irregular golden crumb slab + lemon, on a paper plate
// ---------------------------------------------------------------------------

const SCHNITZEL_PALETTES = {
  raw:     [0xf3d2a6, 0xeec698, 0xf8dcb4],
  under:   [0xe7b96a, 0xdfae5c, 0xeec47a],
  perfect: [0xd3953b, 0xc8882f, 0xdfa44a, 0xba7c28],
  burnt:   [0x40301d, 0x352716, 0x4c3a24],
};

function schnitzelMesh(item) {
  const rnd = mulberry32((item.seed ?? 7) + 47);
  // --- real glTF model (cook-state tint) ---
  // Wrap in a Group so callers that do mesh.scale.setScalar(...) (fryer, tray,
  // hand) multiply the group and the model keeps its own SCALE underneath.
  const model = getModel('schnitzel', item.cook);
  if (model) { const g = new THREE.Group(); g.add(model); return g; }
  // --- fallback: procedural voxel schnitzel ---
  const cubes = [];
  const pal = SCHNITZEL_PALETTES[item.cook] ?? SCHNITZEL_PALETTES.raw;
  // paper plate
  cubes.push({ x: 0, y: 0.012, z: 0, sx: 0.34, sy: 0.024, sz: 0.26, c: 0xfdf6e8 });
  // crumbly slab: 2 voxel layers, corners nibbled away for an organic outline
  const s = 0.028, NX = 11, NZ = 8;
  for (let ix = 0; ix < NX; ix++) {
    for (let iz = 0; iz < NZ; iz++) {
      const ex = Math.min(ix, NX - 1 - ix), ez = Math.min(iz, NZ - 1 - iz);
      if (ex + ez === 0 && rnd() < 0.8) continue;     // drop most corners
      if (ex + ez === 1 && rnd() < 0.25) continue;    // rough the edge up
      const x = (ix - (NX - 1) / 2) * s, z = (iz - (NZ - 1) / 2) * s;
      cubes.push({ x, y: 0.038, z, s, c: shade(pal[Math.floor(rnd() * pal.length)], rnd, 0.05) });
      cubes.push({ x, y: 0.038 + s * 0.8, z, s, sy: s * 0.6, c: shade(pal[Math.floor(rnd() * pal.length)], rnd, 0.07) });
    }
  }
  // lemon slice
  for (const [u, w] of CROSS) {
    cubes.push({ x: 0.09 + u * 0.022, y: 0.085, z: 0.05 + w * 0.022, s: 0.022, sy: 0.014, c: u === 0 && w === 0 ? 0xfdf3b3 : 0xffe34d });
  }
  return buildVoxels(cubes);
}

// ---------------------------------------------------------------------------
// DRINK – voxel bottle with label band and cap
// ---------------------------------------------------------------------------

function drinkMesh(item) {
  const rnd = mulberry32((item.seed ?? 7) + 61);
  const cubes = [];
  const d = DRINKS[item.drink] ?? DRINKS.spezi;
  const s = 0.026;
  for (let iy = 0; iy < 9; iy++) {
    const isLabel = iy === 4 || iy === 5;
    for (const [u, w] of CROSS) {
      const col = isLabel ? 0xf6f0de : d.color;
      cubes.push({ x: u * s, y: (iy + 0.5) * s, z: w * s, s, c: shade(col, rnd, 0.04) });
    }
  }
  cubes.push({ x: 0, y: 9.5 * s, z: 0, s, c: shade(d.color, rnd, 0.03) });          // shoulder
  cubes.push({ x: 0, y: 10.5 * s, z: 0, s: s * 0.8, c: shade(d.color, rnd, 0.03) }); // neck
  cubes.push({ x: 0, y: 11.3 * s, z: 0, s: s * 0.9, sy: s * 0.7, c: d.cap });        // cap
  return buildVoxels(cubes);
}

// ---------------------------------------------------------------------------

export function makeItemMesh(item) {
  switch (item.type) {
    case 'schale': return schaleMesh(item);
    case 'fries': return friesMesh(item);
    case 'wurst': return wurstMesh(item);
    case 'schnitzel': return schnitzelMesh(item);
    case 'drink': return drinkMesh(item);
  }
  return new THREE.Group();
}

const TRAY_SLOTS = [[-0.21, 0], [0.17, -0.12], [0.17, 0.12], [-0.02, 0.14]];

/** Wooden serving tray (two-tone planks) with all its contents. */
export function makeTrayMesh(contents) {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++)
    g.add(vox(0.74, 0.04, 0.092, i % 2 ? 0xa5682f : 0x9a5f2a, 0, 0.02, -0.184 + i * 0.092));
  g.add(vox(0.74, 0.05, 0.04, 0x8a5526, 0, 0.05, -0.22));
  g.add(vox(0.74, 0.05, 0.04, 0x8a5526, 0, 0.05, 0.22));
  g.add(vox(0.04, 0.05, 0.48, 0x8a5526, -0.35, 0.05, 0));
  g.add(vox(0.04, 0.05, 0.48, 0x8a5526, 0.35, 0.05, 0));
  contents.forEach((item, i) => {
    const m = makeItemMesh(item);
    const s = TRAY_SLOTS[i % TRAY_SLOTS.length];
    m.position.set(s[0], 0.04, s[1]);
    m.scale.setScalar(0.85);
    g.add(m);
  });
  return g;
}

/** Mesh for whatever the player is holding. */
export function makeHeldMesh(held) {
  if (!held) return null;
  if (held.kind === 'tray') return makeTrayMesh(held.contents);
  return makeItemMesh(held.item);
}

// ---------- labels for the HUD ----------

export function itemLabel(item) {
  let base;
  switch (item.type) {
    case 'schale': return 'Pommesschale (leer)';
    case 'fries': base = 'Pommes'; break;
    case 'wurst': base = item.sliced ? 'Currywurst-Basis' : 'Bratwurst'; break;
    case 'schnitzel': base = 'Schnitzel'; break;
    case 'drink': return DRINKS[item.drink]?.label ?? 'Getränk';
    default: base = '???';
  }
  if (item.cook && item.cook !== 'raw') base += ` (${COOK_LABEL[item.cook]})`;
  else if (item.type !== 'drink') base += ' (roh)';
  const extras = item.sauces.map(s => SAUCES[s]?.label ?? s);
  if (item.onions) extras.push('Zwiebeln');
  if (extras.length) base += ' + ' + extras.join(', ');
  return base;
}

export function heldLabel(held) {
  if (!held) return 'Hände frei';
  if (held.kind === 'tray') {
    if (!held.contents.length) return '<b>Tablett</b> (leer)';
    return '<b>Tablett:</b> ' + held.contents.map(itemLabel).join(' · ');
  }
  return '<b>' + itemLabel(held.item) + '</b>';
}
