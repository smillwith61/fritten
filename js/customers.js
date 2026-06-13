// ===== Customers: voxel people, queue logic, patience, reactions =====
import * as THREE from 'three';
import { vox, makeBillboard } from './voxel.js';
import { genOrder } from './orders.js';

const NAMES = ['Klaus', 'Uschi', 'Jürgen', 'Brigitte', 'Detlef', 'Gisela', 'Horst', 'Chantalle',
  'Kevin', 'Renate', 'Wolfgang', 'Heidi', 'Manni', 'Ingrid', 'Bernd', 'Jacqueline'];
const SHIRTS = [0xd9402a, 0x3a7bd5, 0x58a843, 0xe8a020, 0x8e5bb5, 0x2a9d8f, 0xd55a9b, 0x6d6875];
const PANTS = [0x33415c, 0x5a4632, 0x444444, 0x6b3e1e];
const SKINS = [0xf2c9a0, 0xe0ac7e, 0xc68950, 0x8c5a33];
const HAIRS = [0x2a1f14, 0x6b4a26, 0xd9c27a, 0x999999, 0xc92f1c];

// counter slots where customers stand and order (world coords)
export const SLOT_POS = [
  { x: -2, z: -3.1 },
  { x: 0, z: -3.1 },
  { x: 2, z: -3.1 },
];
const QUEUE_Z = -4.6;
const SPAWN_X = -15, EXIT_X = 15;

let nextId = 1;

function buildCustomerMesh() {
  const shirt = SHIRTS[Math.floor(Math.random() * SHIRTS.length)];
  const pants = PANTS[Math.floor(Math.random() * PANTS.length)];
  const skin = SKINS[Math.floor(Math.random() * SKINS.length)];
  const hair = HAIRS[Math.floor(Math.random() * HAIRS.length)];

  const g = new THREE.Group();
  const legL = vox(0.16, 0.5, 0.18, pants, -0.11, 0.25, 0);
  const legR = vox(0.16, 0.5, 0.18, pants, 0.11, 0.25, 0);
  const body = vox(0.46, 0.55, 0.28, shirt, 0, 0.78, 0);
  const armL = vox(0.12, 0.45, 0.14, shirt, -0.3, 0.8, 0);
  const armR = vox(0.12, 0.45, 0.14, shirt, 0.3, 0.8, 0);
  const head = vox(0.36, 0.36, 0.32, skin, 0, 1.27, 0);
  // face on +z side (customers face the shack, which is in +z from them)
  head.add(vox(0.06, 0.07, 0.03, 0x222222, -0.08, 0.03, 0.165));
  head.add(vox(0.06, 0.07, 0.03, 0x222222, 0.08, 0.03, 0.165));
  head.add(vox(0.12, 0.03, 0.03, 0x9c4a3c, 0, -0.09, 0.165));
  head.add(vox(0.38, 0.12, 0.34, hair, 0, 0.2, -0.01)); // hair
  if (Math.random() < 0.3) head.add(vox(0.42, 0.08, 0.38, 0x444444, 0, 0.27, 0)); // hat
  g.add(legL, legR, body, armL, armR, head);
  return { group: g, legL, legR, armL, armR, head, shirt };
}

const MOODS = {
  think: '🤔', happy: '😍', ok: '🙂', meh: '😕', angry: '😡', hungry: '😋', money: '💶',
};

export class Customer {
  constructor(game, order) {
    this.game = game;
    this.id = nextId++;
    this.name = NAMES[Math.floor(Math.random() * NAMES.length)];
    this.order = order;
    this.state = 'arriving';          // arriving | queueing | waiting | leaving
    this.slot = -1;                   // counter slot index, -1 while in queue
    this.queueIndex = 0;
    this.patienceMax = game.patienceSeconds();
    this.patience = this.patienceMax;
    this.walkT = 0;
    this.target = null;
    this.mood = 'think';
    this.leaveMood = 'ok';

    const built = buildCustomerMesh();
    this.mesh = built.group;
    this.parts = built;
    this.shirtColor = '#' + new THREE.Color(built.shirt).getHexString();
    this.mesh.position.set(SPAWN_X, 0, QUEUE_Z);

    this.bb = makeBillboard(160, 110, 0.85);
    this.bb.sprite.position.set(0, 1.95, 0);
    this.mesh.add(this.bb.sprite);
    this._bbTimer = 0;
    this.redrawBubble();
    game.scene.add(this.mesh);
  }

  redrawBubble() {
    const frac = Math.max(0, this.patience / this.patienceMax);
    const mood = this.mood;
    const showBar = this.state === 'waiting' || this.state === 'queueing';
    this.bb.redraw((ctx, w, h) => {
      // speech bubble
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.roundRect(20, 4, w - 40, 64, 14);
      ctx.fill();
      ctx.font = '44px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(MOODS[mood] ?? '🙂', w / 2, 38);
      if (showBar) {
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(30, 80, w - 60, 12);
        ctx.fillStyle = frac > 0.5 ? '#58c45c' : frac > 0.25 ? '#e8a020' : '#e0432e';
        ctx.fillRect(30, 80, (w - 60) * frac, 12);
      }
    });
  }

  setMood(m) { this.mood = m; this.redrawBubble(); }

  /** Walk toward a point; returns true when arrived. */
  walkTo(x, z, dt, speed = 2.2) {
    const p = this.mesh.position;
    const dx = x - p.x, dz = z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return true;
    const step = Math.min(dist, speed * dt);
    p.x += (dx / dist) * step;
    p.z += (dz / dist) * step;
    this.mesh.rotation.y = Math.atan2(dx, dz); // face walking direction (+z forward)
    // leg/arm swing
    this.walkT += dt * 9;
    const s = Math.sin(this.walkT) * 0.5;
    this.parts.legL.rotation.x = s;
    this.parts.legR.rotation.x = -s;
    this.parts.armL.rotation.x = -s * 0.7;
    this.parts.armR.rotation.x = s * 0.7;
    return false;
  }

  standStill(dt) {
    this.parts.legL.rotation.x *= 0.8;
    this.parts.legR.rotation.x *= 0.8;
    this.parts.armL.rotation.x *= 0.8;
    this.parts.armR.rotation.x *= 0.8;
    // idle bob
    this.walkT += dt * 2;
    this.parts.head.position.y = 1.27 + Math.sin(this.walkT) * 0.015;
  }

  update(dt) {
    const g = this.game;
    switch (this.state) {
      case 'arriving': {
        // walk along the sidewalk, then up to the counter slot
        const t = this.target;
        const alongDone = Math.abs(this.mesh.position.x - t.x) < 0.08;
        if (!alongDone) this.walkTo(t.x, QUEUE_Z, dt);
        else if (this.walkTo(t.x, t.z, dt)) {
          this.state = this.slot >= 0 ? 'waiting' : 'queueing';
          this.mesh.rotation.y = 0; // face the shack
          this.setMood('hungry');
          if (this.slot >= 0) g.onCustomerAtCounter(this);
        }
        break;
      }
      case 'queueing': {
        this.patience -= dt * 0.45 * g.patienceDrain(); // queue is more relaxed
        this.standStill(dt);
        break;
      }
      case 'waiting': {
        this.patience -= dt * g.patienceDrain();
        this.standStill(dt);
        if (this.patience / this.patienceMax < 0.3 && this.mood !== 'angry' && this.mood !== 'meh') this.setMood('meh');
        if (this.patience <= 0) g.customerGaveUp(this);
        break;
      }
      case 'leaving': {
        const p = this.mesh.position;
        const backDone = p.z < QUEUE_Z + 0.1;
        if (!backDone) this.walkTo(p.x, QUEUE_Z, dt, this.leaveMood === 'angry' ? 3.4 : 2.2);
        else if (this.walkTo(EXIT_X, QUEUE_Z, dt, this.leaveMood === 'angry' ? 3.4 : 2.2)) {
          this.done = true;
        }
        // happy customers do a little hop
        if (this.leaveMood === 'happy') this.mesh.position.y = Math.abs(Math.sin(this.walkT * 0.7)) * 0.12;
        break;
      }
    }
    // throttled patience-bar redraw
    this._bbTimer -= dt;
    if (this._bbTimer <= 0 && (this.state === 'waiting' || this.state === 'queueing')) {
      this._bbTimer = 0.25;
      this.redrawBubble();
    }
  }

  leave(mood) {
    this.leaveMood = mood;
    this.state = 'leaving';
    this.setMood(mood === 'happy' ? 'happy' : mood === 'angry' ? 'angry' : 'ok');
  }

  dispose() {
    this.game.scene.remove(this.mesh);
  }
}

export class CustomerManager {
  constructor(game) {
    this.game = game;
    this.slots = [null, null, null]; // customers standing at the counter
    this.queue = [];                 // customers waiting behind
    this.all = [];
  }

  get count() { return this.all.length; }

  atSlot(i) {
    const c = this.slots[i];
    return c && c.state === 'waiting' ? c : null;
  }

  spawn(orderOpts) {
    if (this.all.length >= 8) return null;
    const c = new Customer(this.game, genOrder(orderOpts));
    this.all.push(c);
    this.assign(c);
    return c;
  }

  /** Send a customer to a free counter slot or the back of the queue. */
  assign(c) {
    const free = this.slots.findIndex(s => s === null);
    if (free !== -1) {
      this.slots[free] = c;
      c.slot = free;
      c.target = { ...SLOT_POS[free] };
    } else {
      c.slot = -1;
      c.queueIndex = this.queue.length;
      this.queue.push(c);
      c.target = { x: -6 - c.queueIndex * 1.2, z: QUEUE_Z };
    }
    if (c.state !== 'arriving') c.state = 'arriving';
  }

  remove(c) {
    if (c.slot >= 0 && this.slots[c.slot] === c) this.slots[c.slot] = null;
    const qi = this.queue.indexOf(c);
    if (qi !== -1) this.queue.splice(qi, 1);
    // promote the first queued customer to the freed slot
    const free = this.slots.findIndex(s => s === null);
    if (free !== -1 && this.queue.length) {
      const next = this.queue.shift();
      next.slot = free;
      this.slots[free] = next;
      next.target = { ...SLOT_POS[free] };
      next.state = 'arriving';
      // re-target remaining queue positions
      this.queue.forEach((q, i) => {
        q.queueIndex = i;
        if (q.state === 'queueing' || q.state === 'arriving') {
          q.target = { x: -6 - i * 1.2, z: QUEUE_Z };
          q.state = 'arriving';
        }
      });
    }
  }

  update(dt) {
    for (const c of this.all) c.update(dt);
    for (let i = this.all.length - 1; i >= 0; i--) {
      const c = this.all[i];
      if (c.done) {
        c.dispose();
        this.all.splice(i, 1);
      }
    }
  }
}
