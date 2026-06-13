// ===== World: street, shack ("die Bude"), props, lighting =====
// Layout: the shack interior is x ∈ [-4.5, 4.5], z ∈ [-1.5, 3.5].
// The counter/serving window is at z = -2, customers stand outside at z ≈ -3.1
// on the sidewalk and walk along the street further out (-z).
import * as THREE from 'three';
import { vox, voxGroup, textPlane } from './voxel.js';

export function buildWorld(scene) {
  // --- sky & fog ---
  scene.background = new THREE.Color(0x8fd0ef);
  scene.fog = new THREE.Fog(0x8fd0ef, 28, 60);

  // --- lights ---
  scene.add(new THREE.HemisphereLight(0xfff4e0, 0x5e7050, 1.1));
  const sun = new THREE.DirectionalLight(0xffeac2, 1.4);
  sun.position.set(10, 14, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 45 });
  scene.add(sun);
  const warm = new THREE.PointLight(0xffc873, 1.3, 11); // cozy light inside the shack
  warm.position.set(0, 2.5, 0.8);
  scene.add(warm);

  // --- ground / street / sidewalk ---
  const grass = vox(60, 0.1, 60, 0x6fae54, 0, -0.05, 0);
  grass.receiveShadow = true;
  scene.add(grass);
  scene.add(vox(40, 0.12, 3.4, 0x4a4d52, 0, 0, -6.4));   // street
  scene.add(vox(40, 0.14, 2.6, 0x9b9b93, 0, 0, -3.8));   // sidewalk
  for (let i = -5; i <= 5; i++)                            // street markings
    scene.add(vox(1.2, 0.13, 0.16, 0xe8e8d8, i * 3.4, 0.01, -6.4));

  // --- shack shell ---
  const wallC = 0xf2dfba, woodC = 0x8a5a33, roofC = 0xb14a36;
  const shack = new THREE.Group();
  shack.add(vox(10.4, 0.18, 6.4, 0xb98b54, 0, 0.09, 0.75));      // wood floor
  shack.add(vox(0.25, 3, 6.2, wallC, -5, 1.5, 0.75));            // left wall
  shack.add(vox(0.25, 3, 6.2, wallC, 5, 1.5, 0.75));             // right wall
  shack.add(vox(10.4, 3, 0.25, wallC, 0, 1.5, 3.85));            // back wall
  // front wall with serving window (opening x -3..3, y 1..2.3)
  shack.add(vox(2.2, 3, 0.25, wallC, -3.9, 1.5, -2.25));
  shack.add(vox(2.2, 3, 0.25, wallC, 3.9, 1.5, -2.25));
  shack.add(vox(6.2, 1.0, 0.25, wallC, 0, 0.5, -2.25));          // under window
  shack.add(vox(6.2, 0.7, 0.25, wallC, 0, 2.65, -2.25));         // above window
  shack.add(vox(11, 0.3, 7.4, roofC, 0, 3.1, 0.7));              // roof
  shack.add(vox(6.6, 0.16, 0.9, woodC, 0, 1.0, -2.15));          // counter top

  // striped awning above the window
  for (let i = 0; i < 8; i++) {
    const a = vox(0.8, 0.1, 1.4, i % 2 ? 0xe8e3d5 : 0xd9402a, -2.8 + i * 0.8, 2.42, -3.0);
    a.rotation.x = 0.35;
    shack.add(a);
  }
  // string lights under the awning (emissive-looking basic material)
  for (let i = 0; i < 9; i++) {
    const bulb = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.09, 0.09),
      new THREE.MeshBasicMaterial({ color: 0xffe27a })
    );
    bulb.position.set(-3.2 + i * 0.8, 2.18, -2.45);
    shack.add(bulb);
  }
  scene.add(shack);

  // --- big roof sign ---
  const sign = textPlane(['🍟 FRITTEN-FRITZ 🌭'], { w: 6, h: 1.1, bg: '#c92f1c', fg: '#ffe9b0', font: 52 });
  sign.position.set(0, 3.85, -2.3);
  scene.add(sign);
  scene.add(vox(6.3, 1.3, 0.18, 0x7a2417, 0, 3.85, -2.42));

  // --- menu board on the back wall ---
  const menu = textPlane([
    '— SPEISEKARTE —',
    'Pommes rot/weiß ... 3,50',
    'Bratwurst ......... 4,00',
    'Currywurst ........ 4,80',
    'Schnitzel ......... 6,50',
    'Getränke ab ....... 2,00',
  ], { w: 2.6, h: 2, bg: '#2e2a26', fg: '#ffe9b0', font: 30 });
  menu.position.set(-1.4, 1.9, 3.7);
  menu.rotation.y = Math.PI;
  scene.add(menu);

  // --- outdoor props ---
  scene.add(makeTree(-9, 1.5));
  scene.add(makeTree(9.5, 2.5));
  scene.add(makeStehtisch(-6.5, -1.8));
  scene.add(makeStehtisch(7, -1.6));
  scene.add(makeLamp(-4.8, -3.2));
  scene.add(makeLamp(4.8, -3.2));
  // giant decorative currywurst on the roof, because of course
  const bigWurst = voxGroup([
    [2.2, 0.45, 0.45, 0x9c5526, 0, 0, 0],
    [0.5, 0.18, 0.5, 0xe07b00, -0.5, 0.3, 0],
    [0.5, 0.18, 0.5, 0xe07b00, 0.4, 0.3, 0],
  ]);
  bigWurst.position.set(3.6, 3.6, 0.5);
  bigWurst.rotation.y = 0.5;
  scene.add(bigWurst);

  return { sun };
}

function makeTree(x, z) {
  const t = voxGroup([
    [0.4, 1.6, 0.4, 0x7a522e, 0, 0.8, 0],
    [1.6, 1.2, 1.6, 0x4e8c3a, 0, 2.0, 0],
    [1.1, 0.8, 1.1, 0x5fa047, 0, 2.8, 0],
  ]);
  t.position.set(x, 0, z);
  return t;
}

function makeStehtisch(x, z) {
  const t = voxGroup([
    [0.16, 1.1, 0.16, 0x666666, 0, 0.55, 0],
    [1.0, 0.08, 1.0, 0xd9d2c0, 0, 1.12, 0],
    [0.1, 1.2, 0.1, 0x8a5a33, 0, 1.75, 0],          // umbrella pole
    [1.6, 0.12, 1.6, 0xd9402a, 0, 2.35, 0],          // umbrella
    [1.0, 0.12, 1.0, 0xe8e3d5, 0, 2.46, 0],
  ]);
  t.position.set(x, 0, z);
  return t;
}

function makeLamp(x, z) {
  const l = voxGroup([
    [0.14, 2.6, 0.14, 0x3a3f45, 0, 1.3, 0],
    [0.34, 0.3, 0.34, 0xffe27a, 0, 2.7, 0],
  ]);
  l.position.set(x, 0, z);
  return l;
}
