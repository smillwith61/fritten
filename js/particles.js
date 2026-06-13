// ===== Simple pooled particle system =====
// One THREE.Points cloud, recycled slots. Good enough for steam, oil bubbles,
// smoke, sauce splashes and confetti.
import * as THREE from 'three';

const HIDDEN_Y = -999;

export class Particles {
  constructor(scene, max = 600) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = HIDDEN_Y;

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({
      size: 0.09, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._tmpColor = new THREE.Color();
  }

  emit({ x, y, z, color = 0xffffff, count = 6, spread = 0.08, vy = 0.8, vSpread = 0.4, life = 0.9, gravity = -0.3 }) {
    this._tmpColor.set(color);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      this.pos[i * 3] = x + (Math.random() - 0.5) * spread * 2;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * spread * 2;
      this.vel[i * 3] = (Math.random() - 0.5) * vSpread;
      this.vel[i * 3 + 1] = vy * (0.6 + Math.random() * 0.8);
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * vSpread;
      this.life[i] = life * (0.6 + Math.random() * 0.8);
      this.grav[i] = gravity;
      // slight per-particle color variation keeps clouds lively
      const v = 0.85 + Math.random() * 0.3;
      this.col[i * 3] = Math.min(1, this._tmpColor.r * v);
      this.col[i * 3 + 1] = Math.min(1, this._tmpColor.g * v);
      this.col[i * 3 + 2] = Math.min(1, this._tmpColor.b * v);
    }
  }

  // convenience emitters
  steam(p)            { this.emit({ ...p, color: 0xeeeeee, count: 2, vy: 0.7, vSpread: 0.15, life: 1.1 }); }
  bubbles(p)          { this.emit({ ...p, color: 0xffe9a8, count: 2, vy: 0.4, vSpread: 0.1, life: 0.4, spread: 0.12 }); }
  smoke(p)            { this.emit({ ...p, color: 0x444444, count: 3, vy: 0.9, vSpread: 0.2, life: 1.6 }); }
  splash(p, color)    { this.emit({ ...p, color, count: 10, vy: 0.9, vSpread: 0.9, life: 0.5, gravity: -3 }); }
  confetti(p) {
    for (const c of [0xff5a5a, 0xffd95e, 0x6ee76e, 0x6ec8ff, 0xff8ce0])
      this.emit({ ...p, color: c, count: 5, vy: 2.2, vSpread: 1.6, life: 1.1, gravity: -3.5 });
  }
  poof(p)             { this.emit({ ...p, color: 0xbbbbbb, count: 12, vy: 0.6, vSpread: 0.8, life: 0.6 }); }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = HIDDEN_Y; continue; }
      this.vel[i * 3 + 1] += this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
