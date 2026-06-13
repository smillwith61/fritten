// ===== Player: first-person controls, raycast interaction, held item =====
import * as THREE from 'three';
import { makeHeldMesh, heldLabel } from './items.js';
import { clearGroup } from './voxel.js';

// the player can walk anywhere inside the shack
const BOUNDS = { minX: -4.3, maxX: 4.3, minZ: -1.3, maxZ: 3.3 };
const EYE = 1.62;
const SPEED = 3.6;
const REACH = 3.2;

export class Player {
  constructor(game) {
    this.game = game;
    this.camera = game.camera;
    this.yaw = 0;                // start looking toward the serving window (-z)
    this.pitch = 0;
    this.keys = {};
    this.held = null;
    this.hovered = null;         // currently looked-at interact handler
    this.hoveredHit = null;
    this.bobT = 0;

    this.camera.position.set(0, EYE, 1.8);
    this.camera.rotation.order = 'YXZ';

    // held item rendered as child of the camera (lower right of the view)
    this.heldGroup = new THREE.Group();
    this.heldGroup.position.set(0.32, -0.34, -0.75);
    this.heldGroup.rotation.set(0.3, -0.3, 0);
    this.camera.add(this.heldGroup);
    // small fill light so held food looks appetizing in the dim interior
    const handLight = new THREE.PointLight(0xfff2dd, 0.7, 3);
    handLight.position.set(0.2, 0.15, -0.3);
    this.camera.add(handLight);

    this.ray = new THREE.Raycaster();
    this.ray.far = REACH;

    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'KeyE' && game.state === 'playing' && this.hovered) this.hovered.interact();
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0 && game.state === 'playing' && this.hovered?.action) this.hovered.action();
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== game.renderer.domElement) return;
      this.yaw -= e.movementX * 0.0023;
      this.pitch -= e.movementY * 0.0023;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch));
    });
  }

  setHeld(held) {
    this.held = held;
    this.refreshHeldMesh();
  }

  /** Rebuild the in-hand mesh + HUD label (also after sauces are added). */
  refreshHeldMesh() {
    clearGroup(this.heldGroup);
    const m = makeHeldMesh(this.held);
    if (m) {
      m.scale.setScalar(0.55);
      this.heldGroup.add(m);
    }
    this.game.ui.setHeld(heldLabel(this.held));
  }

  update(dt) {
    const cam = this.camera;
    cam.rotation.set(this.pitch, this.yaw, 0);

    // --- WASD movement relative to view yaw ---
    let fwd = 0, str = 0;
    if (this.keys['KeyW']) fwd += 1;
    if (this.keys['KeyS']) fwd -= 1;
    if (this.keys['KeyA']) str -= 1;
    if (this.keys['KeyD']) str += 1;
    if (fwd || str) {
      const len = Math.hypot(fwd, str);
      fwd /= len; str /= len;
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      cam.position.x += (-sin * fwd + cos * str) * SPEED * dt;
      cam.position.z += (-cos * fwd - sin * str) * SPEED * dt;
      cam.position.x = Math.max(BOUNDS.minX, Math.min(BOUNDS.maxX, cam.position.x));
      cam.position.z = Math.max(BOUNDS.minZ, Math.min(BOUNDS.maxZ, cam.position.z));
      this.bobT += dt * 9;
    }
    cam.position.y = EYE + Math.sin(this.bobT) * 0.025;
    // gentle sway of the held item
    this.heldGroup.position.y = -0.34 + Math.sin(this.bobT * 0.9) * 0.012;

    // --- hover raycast against all interactables ---
    this.ray.setFromCamera({ x: 0, y: 0 }, cam);
    const hits = this.ray.intersectObjects(this.game.interactList, false);
    let handler = null, hit = null;
    for (const h of hits) {
      const cand = h.object.userData.handler;
      if (cand && cand.prompt() !== null) { handler = cand; hit = h.object; break; }
      if (cand && !handler) { handler = cand; hit = h.object; } // fallback: promptless hit blocks ray
    }
    if (hit !== this.hoveredHit) {
      if (this.hoveredHit?.userData.glow) this.hoveredHit.userData.glow.visible = false;
      this.hoveredHit = hit;
      this.hovered = handler;
      if (hit?.userData.glow) hit.userData.glow.visible = true;
    }
    this.game.ui.setPrompt(this.hovered ? this.hovered.prompt() : null);
  }
}
