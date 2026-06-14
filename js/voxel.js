// ===== Voxel building helpers =====
// Everything in the game is built from simple boxes ("voxels") using these
// helpers. Geometries and materials are cached so hundreds of blocks stay cheap.
import * as THREE from 'three';

const geoCache = new Map();
const matCache = new Map();

export function geo(w, h, d) {
  const k = w + '|' + h + '|' + d;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(k);
}

export function mat(color) {
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshLambertMaterial({ color }));
  return matCache.get(color);
}

/** One voxel block; position is the CENTER of the block. */
export function vox(w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Build many voxels at once: parts = [[w,h,d,color,x,y,z], ...] */
export function voxGroup(parts) {
  const g = new THREE.Group();
  for (const p of parts) g.add(vox(...p));
  return g;
}

/** Invisible but raycastable interaction volume. */
export function hitbox(w, h, d, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(
    geo(w, h, d),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  m.position.set(x, y, z);
  return m;
}

/** Attach a yellow hover glow as a child of a hitbox (toggled by the player). */
export function addGlow(hit, scale = 1.05) {
  const p = hit.geometry.parameters;
  const g = new THREE.Mesh(
    geo(p.width * scale, p.height * scale, p.depth * scale),
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.28, depthWrite: false })
  );
  g.visible = false;
  hit.add(g);
  return g;
}

// --- detailed voxel models -------------------------------------------------
// Builds ONE InstancedMesh from a list of small cubes – hundreds of voxels per
// food item for a single draw call. Cube spec:
//   { x,y,z, c:color, s?:size, sx?,sy?,sz?, rx?,ry?,rz?, order? }
const unitGeo = new THREE.BoxGeometry(1, 1, 1);
const instMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

export function buildVoxels(cubes) {
  const mesh = new THREE.InstancedMesh(unitGeo, instMat, cubes.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const sv = new THREE.Vector3(), pv = new THREE.Vector3(), col = new THREE.Color();
  cubes.forEach((cu, i) => {
    const s = cu.s ?? 0.024;
    sv.set(cu.sx ?? s, cu.sy ?? s, cu.sz ?? s);
    e.set(cu.rx ?? 0, cu.ry ?? 0, cu.rz ?? 0, cu.order ?? 'XYZ');
    q.setFromEuler(e);
    pv.set(cu.x, cu.y, cu.z);
    m.compose(pv, q, sv);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.set(cu.c));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Clear a holder group AND free GPU buffers of instanced voxel models. */
export function clearGroup(g) {
  g.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();               // frees instance buffers (shared geo/mat untouched)
    if (o.userData && o.userData.tintMat) o.userData.tintMat.dispose(); // per-item cloned model material
  });
  g.clear();
}

/** Canvas-backed sprite – used for emoji bubbles + patience bars above customers. */
export function makeBillboard(w = 160, h = 110, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
  sprite.scale.set((w / h) * scale, scale, 1);
  return {
    canvas, ctx, texture, sprite,
    redraw(fn) { ctx.clearRect(0, 0, w, h); fn(ctx, w, h); texture.needsUpdate = true; }
  };
}

/** Flat plane with rendered text – used for signs and the menu board. */
export function textPlane(lines, { w = 2, h = 1, bg = '#262626', fg = '#ffffff', font = 30 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.max(64, Math.round(512 * h / w));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + font + 'px "Segoe UI", sans-serif';
  const lh = font * 1.35;
  const y0 = canvas.height / 2 - lh * (lines.length - 1) / 2;
  lines.forEach((t, i) => ctx.fillText(t, canvas.width / 2, y0 + i * lh));
  const tex = new THREE.CanvasTexture(canvas);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}
