// ===== Cooking stations =====
// Every station registers invisible hitboxes via game.addInteract(hit, handler).
// A handler is { prompt():string|null, interact():void, action?():void }.
// E = interact (pick up / place), left click = action (flip / chop / shoo).
// Adding a new station = new class here + one line in createStations().
import * as THREE from 'three';
import { vox, voxGroup, hitbox, textPlane, clearGroup } from './voxel.js';
import { makeItemMesh, makeTrayMesh, newItem, canSauce, SAUCES, DRINKS, itemLabel } from './items.js';

/** Cooking progress t → doneness. Perfect window is 0.8 .. 1.3. */
function classify(t) {
  if (t < 0.3) return 'raw';
  if (t < 0.8) return 'under';
  if (t <= 1.3) return 'perfect';
  return 'burnt';
}

/** Small 3D progress bar floating above a cooking slot. */
function makeProgressBar() {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0x222222 }));
  const fillMat = new THREE.MeshBasicMaterial({ color: 0x58c45c });
  const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 0.04, 0.025), fillMat);
  g.add(bg, fill);
  g.visible = false;
  return {
    group: g,
    set(t) {
      const f = Math.min(t / 1.3, 1);
      fill.scale.x = Math.max(0.39 * f, 0.001);
      fill.position.x = -0.195 + 0.195 * f;
      fillMat.color.set(t < 0.8 ? 0xe8a020 : t <= 1.3 ? 0x58c45c : 0xe0432e);
    },
  };
}

// ---------------------------------------------------------------- shelves ---

/** Crate/fridge that hands out one raw ingredient. */
class IngredientShelf {
  constructor(game, { x, z, label, color, makeIt, deco }) {
    this.game = game;
    this.label = label;
    this.makeIt = makeIt;
    const g = voxGroup([
      [0.9, 0.9, 0.7, 0x8a5a33, 0, 0.45, 0],
      [0.8, 0.5, 0.62, color, 0, 0.85, 0],
    ]);
    if (deco) deco(g);
    g.position.set(x, 0, z);
    game.scene.add(g);
    const hit = hitbox(1, 1.3, 0.9, 0, 0.65, 0);
    g.add(hit);
    game.addInteract(hit, {
      prompt: () => (game.player.held ? null : `${label} nehmen [E]`),
      interact: () => {
        if (game.player.held) { game.ui.toast('Erst die Hände frei machen!'); return; }
        game.player.setHeld({ kind: 'item', item: this.makeIt() });
        game.sounds.pop();
      },
    });
  }
}

class TrayStack {
  constructor(game, x, z) {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) g.add(vox(0.74, 0.06, 0.48, i % 2 ? 0xa5682f : 0xb5783f, 0, 0.93 + i * 0.07, 0));
    g.add(vox(0.9, 0.9, 0.7, 0x7a4a28, 0, 0.45, 0));
    g.position.set(x, 0, z);
    game.scene.add(g);
    const hit = hitbox(1, 1.4, 0.9, 0, 0.7, 0);
    g.add(hit);
    game.addInteract(hit, {
      prompt: () => (game.player.held ? null : 'Tablett nehmen [E]'),
      interact: () => {
        if (game.player.held) { game.ui.toast('Erst die Hände frei machen!'); return; }
        game.player.setHeld({ kind: 'tray', contents: [] });
        game.sounds.pop();
      },
    });
  }
}

// ----------------------------------------------------------------- fryer ----

export class Fryer {
  constructor(game, x, z) {
    this.game = game;
    this.baseRate = 0.11; // doneness units per second → perfect after ~7-12s
    const g = new THREE.Group();
    g.add(vox(1.6, 1.0, 1.0, 0x9aa3ad, 0, 0.5, 0));
    g.add(vox(1.6, 0.1, 1.0, 0x7d8893, 0, 1.02, 0));
    const label = textPlane(['FRITTEUSE'], { w: 1.2, h: 0.3, bg: '#5a646e', fg: '#ffe9b0', font: 40 });
    label.position.set(0, 0.55, 0.51);
    g.add(label);
    this.slots = [];
    for (let i = 0; i < 2; i++) this.addSlot(g, -0.4 + i * 0.8);
    g.position.set(x, 0, z);
    g.rotation.y = Math.PI / 2; // oil baskets face into the room (fryer on left wall)
    game.scene.add(g);
    this.group = g;
    this._partT = 0;
  }

  addSlot(g, ox) {
    const slot = { item: null, t: 0, lastClass: 'raw', meshHolder: new THREE.Group() };
    // oil basin + basket
    g.add(vox(0.66, 0.06, 0.7, 0x6b5510, ox, 1.05, 0));
    const basket = voxGroup([
      [0.5, 0.04, 0.5, 0x444444, 0, 0, 0],
      [0.5, 0.18, 0.04, 0x444444, 0, 0.1, -0.23],
      [0.5, 0.18, 0.04, 0x444444, 0, 0.1, 0.23],
      [0.04, 0.18, 0.5, 0x444444, -0.23, 0.1, 0],
      [0.04, 0.18, 0.5, 0x444444, 0.23, 0.1, 0],
      [0.04, 0.04, 0.34, 0x222222, 0.32, 0.22, 0],
    ]);
    basket.position.set(ox, 1.08, 0);
    g.add(basket);
    slot.meshHolder.position.set(ox, 1.1, 0);
    g.add(slot.meshHolder);
    slot.bar = makeProgressBar();
    slot.bar.group.position.set(ox, 1.55, 0);
    g.add(slot.bar.group);
    slot.worldPos = new THREE.Vector3();
    slot.holderRef = slot.meshHolder;

    const hit = hitbox(0.7, 0.7, 0.8, ox, 1.2, 0);
    g.add(hit);
    const game = this.game;
    game.addInteract(hit, {
      prompt: () => {
        const held = game.player.held;
        if (slot.item) return held ? null : `${itemLabel(slot.item)} herausnehmen [E]`;
        if (held?.kind === 'item' && held.item.cook === 'raw' &&
            (held.item.type === 'fries' || held.item.type === 'schnitzel'))
          return 'In die Fritteuse [E]';
        return held ? null : 'Fritteuse (leer)';
      },
      interact: () => {
        const held = game.player.held;
        if (slot.item) {
          if (held) { game.ui.toast('Hände frei machen zum Rausnehmen!'); return; }
          slot.item.cook = classify(slot.t);
          game.player.setHeld({ kind: 'item', item: slot.item });
          game.sounds.pop();
          this.clearSlot(slot);
        } else if (held?.kind === 'item' && held.item.cook === 'raw' &&
                   (held.item.type === 'fries' || held.item.type === 'schnitzel')) {
          slot.item = held.item;
          slot.t = 0;
          slot.lastClass = 'raw';
          game.player.setHeld(null);
          this.refreshMesh(slot);
          slot.bar.group.visible = true;
          game.sounds.fry();
        } else {
          game.ui.toast('Hier kommen nur rohe Pommes oder Schnitzel rein!');
        }
      },
    });
    this.slots.push(slot);
  }

  clearSlot(slot) {
    slot.item = null;
    slot.t = 0;
    clearGroup(slot.meshHolder);
    slot.bar.group.visible = false;
  }

  refreshMesh(slot) {
    clearGroup(slot.meshHolder);
    if (slot.item) {
      const preview = { ...slot.item, cook: classify(slot.t) };
      const m = makeItemMesh(preview);
      m.scale.setScalar(0.9);
      slot.meshHolder.add(m);
    }
  }

  rate() {
    const g = this.game;
    return this.baseRate * g.upgrades.fryerSpeed * (g.flags.overheatT > 0 ? 1.9 : 1);
  }

  update(dt) {
    this._partT -= dt;
    for (const slot of this.slots) {
      if (!slot.item) continue;
      slot.t += dt * this.rate();
      slot.bar.set(slot.t);
      const cls = classify(slot.t);
      if (cls !== slot.lastClass) {
        slot.lastClass = cls;
        this.refreshMesh(slot);
        if (cls === 'perfect') this.game.sounds.ding();
        if (cls === 'burnt') this.game.sounds.burnt();
      }
      // bubbles & steam (throttled)
      if (this._partT <= 0) {
        slot.meshHolder.getWorldPosition(slot.worldPos);
        const p = { x: slot.worldPos.x, y: slot.worldPos.y + 0.15, z: slot.worldPos.z };
        this.game.particles.bubbles(p);
        if (cls === 'perfect') this.game.particles.steam(p);
        if (cls === 'burnt') this.game.particles.smoke(p);
      }
    }
    if (this._partT <= 0) this._partT = 0.12;
  }
}

// ----------------------------------------------------------------- grill ----

export class Grill {
  constructor(game, x, z) {
    this.game = game;
    this.baseRate = 0.1;
    const g = new THREE.Group();
    g.add(vox(1.1, 1.0, 1.8, 0x4a4f55, 0, 0.5, 0));
    g.add(vox(1.0, 0.06, 1.7, 0x2a2d30, 0, 1.04, 0));
    for (let i = 0; i < 6; i++) g.add(vox(0.96, 0.03, 0.06, 0x111111, 0, 1.08, -0.7 + i * 0.28)); // grates
    this.group = g;
    this.slots = [];
    const slotZ = [-0.5, -0.05, 0.4, 0.85];
    for (let i = 0; i < 4; i++) this.addSlot(g, slotZ[i] - 0.18, i >= 2); // last 2 locked until upgrade
    g.position.set(x, 0, z);
    g.rotation.y = -Math.PI / 2; // grill along the right wall
    game.scene.add(g);
    this._partT = 0;
  }

  addSlot(g, oz, locked) {
    const slot = { item: null, t: 0, flipped: false, lastClass: 'raw', locked, meshHolder: new THREE.Group() };
    slot.meshHolder.position.set(0, 1.12, oz);
    g.add(slot.meshHolder);
    slot.bar = makeProgressBar();
    slot.bar.group.position.set(0, 1.55, oz);
    g.add(slot.bar.group);
    slot.worldPos = new THREE.Vector3();

    const hit = hitbox(0.9, 0.6, 0.4, 0, 1.25, oz);
    g.add(hit);
    const game = this.game;
    game.addInteract(hit, {
      prompt: () => {
        if (slot.locked && game.upgrades.grillSlots <= this.slots.indexOf(slot)) return null;
        const held = game.player.held;
        if (slot.item) {
          if (!held) return `Wurst nehmen [E]${slot.flipped ? '' : ' · Wenden [Klick]'}`;
          return slot.flipped ? null : 'Wenden [Klick]';
        }
        if (held?.kind === 'item' && held.item.type === 'wurst' && held.item.cook === 'raw')
          return 'Wurst auf den Grill [E]';
        return held ? null : 'Grill (frei)';
      },
      interact: () => {
        if (slot.locked && game.upgrades.grillSlots <= this.slots.indexOf(slot)) return;
        const held = game.player.held;
        if (slot.item) {
          if (held) { game.ui.toast('Hände frei machen!'); return; }
          slot.item.cook = classify(slot.t);
          // an unflipped wurst is never better than halbgar
          if (!slot.flipped && slot.item.cook === 'perfect') {
            slot.item.cook = 'under';
            game.ui.toast('Nicht gewendet – nur halbgar!');
          }
          game.player.setHeld({ kind: 'item', item: slot.item });
          game.sounds.pop();
          slot.item = null;
          slot.t = 0;
          slot.flipped = false;
          clearGroup(slot.meshHolder);
          slot.bar.group.visible = false;
        } else if (held?.kind === 'item' && held.item.type === 'wurst' && held.item.cook === 'raw') {
          slot.item = held.item;
          slot.t = 0;
          slot.flipped = false;
          slot.lastClass = 'raw';
          game.player.setHeld(null);
          this.refreshMesh(slot);
          slot.bar.group.visible = true;
          game.sounds.fry();
        } else {
          game.ui.toast('Auf den Grill kommt nur rohe Bratwurst!');
        }
      },
      action: () => {
        if (!slot.item || slot.flipped) return;
        slot.flipped = true;
        slot.meshHolder.rotation.x += Math.PI; // satisfying little flip
        slot.meshHolder.position.y = 1.2;
        setTimeout(() => { slot.meshHolder.position.y = 1.12; }, 90);
        game.sounds.pop();
        slot.meshHolder.getWorldPosition(slot.worldPos);
        game.particles.steam({ x: slot.worldPos.x, y: slot.worldPos.y + 0.1, z: slot.worldPos.z });
      },
    });
    this.slots.push(slot);
  }

  refreshMesh(slot) {
    const rot = slot.meshHolder.rotation.x;
    clearGroup(slot.meshHolder);
    if (slot.item) {
      const m = makeItemMesh({ ...slot.item, cook: classify(slot.t) });
      m.scale.setScalar(0.95);
      slot.meshHolder.add(m);
      slot.meshHolder.rotation.x = rot;
    }
  }

  update(dt) {
    this._partT -= dt;
    for (const slot of this.slots) {
      if (!slot.item) continue;
      slot.t += dt * this.baseRate;
      slot.bar.set(slot.t);
      const cls = classify(slot.t);
      if (cls !== slot.lastClass) {
        slot.lastClass = cls;
        this.refreshMesh(slot);
        if (cls === 'perfect') this.game.sounds.ding();
        if (cls === 'burnt') this.game.sounds.burnt();
      }
      if (this._partT <= 0) {
        slot.meshHolder.getWorldPosition(slot.worldPos);
        const p = { x: slot.worldPos.x, y: slot.worldPos.y + 0.1, z: slot.worldPos.z };
        if (cls === 'burnt') this.game.particles.smoke(p);
        else this.game.particles.steam(p);
      }
    }
    if (this._partT <= 0) this._partT = 0.18;
  }
}

// ---------------------------------------------------------- cutting board ---

export class CuttingBoard {
  constructor(game, x, z) {
    this.game = game;
    this.item = null;
    this.chops = 0;
    const g = new THREE.Group();
    g.add(vox(0.9, 0.9, 0.8, 0x8a5a33, 0, 0.45, 0));
    g.add(vox(0.7, 0.06, 0.5, 0xd9c79a, 0, 0.93, 0));
    g.add(vox(0.06, 0.04, 0.3, 0x999999, 0.3, 0.97, 0.15)); // knife
    g.add(vox(0.05, 0.05, 0.12, 0x5a3a1a, 0.3, 0.97, 0.34));
    this.holder = new THREE.Group();
    this.holder.position.set(-0.05, 0.96, 0);
    g.add(this.holder);
    g.position.set(x, 0, z);
    game.scene.add(g);
    this.worldPos = new THREE.Vector3();

    const hit = hitbox(0.9, 0.7, 0.8, 0, 0.9, 0);
    g.add(hit);
    game.addInteract(hit, {
      prompt: () => {
        const held = game.player.held;
        if (this.item) {
          if (this.item.sliced) return held ? null : 'Currywurst nehmen [E]';
          return `Schneiden [Klick] (${this.chops}/3)` + (held ? '' : ' · Nehmen [E]');
        }
        if (held?.kind === 'item' && held.item.type === 'wurst' && !held.item.sliced && held.item.cook !== 'raw')
          return 'Wurst aufs Brett [E]';
        return held ? null : 'Schneidebrett – für Currywurst!';
      },
      interact: () => {
        const held = game.player.held;
        if (this.item) {
          if (held) { game.ui.toast('Hände frei machen!'); return; }
          game.player.setHeld({ kind: 'item', item: this.item });
          game.sounds.pop();
          this.item = null;
          this.chops = 0;
          clearGroup(this.holder);
        } else if (held?.kind === 'item' && held.item.type === 'wurst' && !held.item.sliced && held.item.cook !== 'raw') {
          this.item = held.item;
          this.chops = 0;
          game.player.setHeld(null);
          this.refresh();
        } else if (held?.kind === 'item' && held.item.type === 'wurst' && held.item.cook === 'raw') {
          game.ui.toast('Erst grillen, dann schneiden!');
        }
      },
      action: () => {
        if (!this.item || this.item.sliced) return;
        this.chops++;
        game.sounds.chop();
        this.holder.getWorldPosition(this.worldPos);
        game.particles.splash({ x: this.worldPos.x, y: this.worldPos.y + 0.15, z: this.worldPos.z }, 0x9c5526);
        if (this.chops >= 3) {
          this.item.sliced = true;
          game.sounds.ding();
          game.ui.toast('🔪 Zack – Currywurst-Basis! Jetzt noch Currysoße drauf.');
        }
        this.refresh();
      },
    });
  }

  refresh() {
    clearGroup(this.holder);
    if (!this.item) return;
    if (this.item.sliced) {
      this.holder.add(makeItemMesh(this.item));
    } else {
      // show progressive chop cuts
      const m = makeItemMesh(this.item);
      this.holder.add(m);
      for (let i = 0; i < this.chops; i++)
        this.holder.add(vox(0.02, 0.11, 0.12, 0x6e3a18, -0.1 + i * 0.1, 0.06, 0));
    }
  }
}

// ----------------------------------------------------------- sauce station --

export class SauceStation {
  constructor(game, x, z) {
    this.game = game;
    const g = new THREE.Group();
    g.add(vox(1.7, 0.9, 0.7, 0x8a5a33, 0, 0.45, 0));
    g.add(vox(1.7, 0.06, 0.7, 0xd9c79a, 0, 0.93, 0));
    g.position.set(x, 0, z);
    game.scene.add(g);

    const parts = [
      { key: 'ketchup', label: 'Ketchup', color: SAUCES.ketchup.color, ox: -0.6 },
      { key: 'mayo', label: 'Mayo', color: SAUCES.mayo.color, ox: -0.2 },
      { key: 'curry', label: 'Currysoße', color: SAUCES.curry.color, ox: 0.2 },
      { key: 'onions', label: 'Zwiebeln', color: 0xf8f3e0, ox: 0.6 },
    ];
    for (const p of parts) {
      if (p.key === 'onions') {
        g.add(vox(0.26, 0.1, 0.26, 0xb5783f, p.ox, 1.0, 0));
        for (let i = 0; i < 3; i++) g.add(vox(0.06, 0.05, 0.06, p.color, p.ox - 0.06 + i * 0.06, 1.08, 0));
      } else {
        g.add(vox(0.14, 0.34, 0.14, p.color, p.ox, 1.12, 0));
        g.add(vox(0.06, 0.1, 0.06, 0xcc2222, p.ox, 1.36, 0));
      }
      const hit = hitbox(0.36, 0.7, 0.5, p.ox, 1.2, 0);
      g.add(hit);
      hit.updateMatrixWorld(true);
      const wp = new THREE.Vector3();
      game.addInteract(hit, {
        prompt: () => {
          const held = game.player.held;
          if (!held) return `${p.label}-Station`;
          if (this.findTarget(held, p.key)) return `${p.label} drauf [E]`;
          return null;
        },
        interact: () => {
          const held = game.player.held;
          const target = held && this.findTarget(held, p.key);
          if (!target) { game.ui.toast(`${p.label} passt hier auf nichts!`); return; }
          if (p.key === 'onions') target.onions = true;
          else target.sauces.push(p.key);
          game.player.refreshHeldMesh();
          game.sounds.splat();
          hit.getWorldPosition(wp);
          game.particles.splash({ x: wp.x, y: wp.y + 0.2, z: wp.z }, p.color);
          game.ui.toast(`${p.label} auf ${itemLabel(target)}`.slice(0, 60));
        },
      });
    }
  }

  /** Sauce goes onto the LAST compatible item the player holds. */
  findTarget(held, key) {
    const items = held.kind === 'tray' ? held.contents : [held.item];
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (key === 'onions') { if (it.type === 'fries' && !it.onions) return it; }
      else if (canSauce(it, key)) return it;
    }
    return null;
  }
}

// ------------------------------------------------------------ drink fridge --

export class DrinkFridge {
  constructor(game, x, z) {
    const g = new THREE.Group();
    g.add(vox(1.3, 2.0, 0.8, 0xe8e8e8, 0, 1.0, 0));
    g.add(vox(1.1, 1.6, 0.1, 0xa8d8f0, 0, 1.1, 0.4));
    const drinks = Object.keys(DRINKS);
    drinks.forEach((key, i) => {
      const d = DRINKS[key];
      const ox = -0.38 + i * 0.38;
      for (let row = 0; row < 3; row++) {
        g.add(vox(0.12, 0.26, 0.12, d.color, ox, 0.55 + row * 0.5, 0.3));
        g.add(vox(0.07, 0.05, 0.07, d.cap, ox, 0.7 + row * 0.5, 0.3));
      }
      const hit = hitbox(0.36, 1.9, 0.7, ox, 1.0, 0.2);
      g.add(hit);
      game.addInteract(hit, {
        prompt: () => {
          const held = game.player.held;
          if (!held) return `${d.label} nehmen [E]`;
          if (held.kind === 'tray' && held.contents.length < 4) return `${d.label} aufs Tablett [E]`;
          return null;
        },
        interact: () => {
          const held = game.player.held;
          const item = newItem('drink', { drink: key, cook: 'perfect' });
          if (!held) {
            game.player.setHeld({ kind: 'item', item });
          } else if (held.kind === 'tray' && held.contents.length < 4) {
            held.contents.push(item);
            game.player.refreshHeldMesh();
          } else {
            game.ui.toast('Kein Platz!');
            return;
          }
          game.sounds.click();
        },
      });
    });
    g.position.set(x, 0, z);
    g.rotation.y = Math.PI; // door faces into the room from the back wall
    game.scene.add(g);
  }
}

// --------------------------------------------------------- assembly island --

export class AssemblyIsland {
  constructor(game, x, z) {
    this.game = game;
    const g = new THREE.Group();
    g.add(vox(3.4, 0.9, 1.1, 0x8a5a33, 0, 0.45, 0));
    g.add(vox(3.4, 0.08, 1.1, 0xd9c79a, 0, 0.94, 0));
    this.spots = [];
    const xs = [-1.1, 0, 1.1];
    for (const ox of xs) {
      const spot = { tray: null, holder: new THREE.Group() };
      g.add(vox(0.8, 0.02, 0.54, 0xc4b288, ox, 0.99, 0)); // marked spot
      spot.holder.position.set(ox, 1.0, 0);
      g.add(spot.holder);
      const hit = hitbox(0.95, 0.6, 0.9, ox, 1.2, 0);
      g.add(hit);
      game.addInteract(hit, {
        prompt: () => {
          const held = game.player.held;
          if (!held) return spot.tray ? 'Tablett nehmen [E]' : null;
          if (held.kind === 'tray') return spot.tray ? null : 'Tablett abstellen [E]';
          if (spot.tray) return spot.tray.contents.length < 4 ? 'Aufs Tablett legen [E]' : 'Tablett ist voll!';
          return 'Erst ein Tablett abstellen!';
        },
        interact: () => {
          const held = game.player.held;
          if (!held && spot.tray) {
            game.player.setHeld(spot.tray);
            spot.tray = null;
            clearGroup(spot.holder);
            game.sounds.pop();
          } else if (held?.kind === 'tray' && !spot.tray) {
            spot.tray = held;
            game.player.setHeld(null);
            this.refresh(spot);
            game.sounds.click();
          } else if (held?.kind === 'item' && spot.tray) {
            if (spot.tray.contents.length >= 4) { game.ui.toast('Tablett ist voll!'); return; }
            spot.tray.contents.push(held.item);
            game.player.setHeld(null);
            this.refresh(spot);
            game.sounds.click();
          } else if (held?.kind === 'item') {
            game.ui.toast('Erst ein Tablett abstellen!');
          }
        },
      });
      this.spots.push(spot);
    }
    g.position.set(x, 0, z);
    game.scene.add(g);
  }

  refresh(spot) {
    clearGroup(spot.holder);
    if (spot.tray) spot.holder.add(makeTrayMesh(spot.tray.contents));
  }

  /** The pigeon event steals fries from trays parked here. */
  stealFries() {
    for (const spot of this.spots) {
      if (!spot.tray) continue;
      const i = spot.tray.contents.findIndex(it => it.type === 'fries');
      if (i !== -1) {
        spot.tray.contents.splice(i, 1);
        this.refresh(spot);
        return true;
      }
    }
    return false;
  }
}

// ---------------------------------------------------------- serving window --

export class ServeCounter {
  constructor(game) {
    this.game = game;
    // three serve points on the counter, lined up with the customer slots
    [-2, 0, 2].forEach((x, i) => {
      const hit = hitbox(1.3, 0.7, 0.9, x, 1.3, -2.15);
      game.scene.add(hit);
      game.addInteract(hit, {
        prompt: () => {
          const c = game.customers.atSlot(i);
          if (!c) return null;
          const held = game.player.held;
          if (held?.kind === 'tray') return `An ${c.name} servieren [E]`;
          return `${c.name} wartet…`;
        },
        interact: () => game.serve(i),
      });
    });
  }
}

// ------------------------------------------------------------------ trash ---

export class TrashBin {
  constructor(game, x, z) {
    const g = voxGroup([
      [0.6, 0.8, 0.6, 0x4a4f55, 0, 0.4, 0],
      [0.7, 0.1, 0.7, 0x3a3f45, 0, 0.85, 0],
    ]);
    g.position.set(x, 0, z);
    game.scene.add(g);
    const wp = new THREE.Vector3(x, 1.1, z);
    const hit = hitbox(0.8, 1.2, 0.8, 0, 0.6, 0);
    g.add(hit);
    game.addInteract(hit, {
      prompt: () => (game.player.held ? 'Wegwerfen [E]' : 'Mülleimer'),
      interact: () => {
        const held = game.player.held;
        if (!held) return;
        const items = held.kind === 'tray' ? held.contents : [held.item];
        for (const it of items) if (it.cook === 'burnt') game.stats.burnt++;
        game.player.setHeld(null);
        game.sounds.splat();
        game.particles.poof(wp);
        game.ui.toast('Weg damit! 🗑️');
      },
    });
  }
}

// ------------------------------------------------------------- factory ------

export function createStations(game) {
  // back wall: ingredient shelves + trays + drinks
  new IngredientShelf(game, {
    x: -4.2, z: 3.2, label: 'Rohe Pommes', color: 0xf7eebc,
    makeIt: () => newItem('fries'),
    deco: (g) => { for (let i = 0; i < 5; i++) g.add(vox(0.05, 0.22, 0.05, 0xf7eebc, -0.2 + i * 0.1, 1.18, 0)); },
  });
  new IngredientShelf(game, {
    x: -3.0, z: 3.2, label: 'Rohe Bratwurst', color: 0xdf9b96,
    makeIt: () => newItem('wurst'),
    deco: (g) => { g.add(vox(0.5, 0.1, 0.12, 0xdf9b96, 0, 1.16, 0)); g.add(vox(0.5, 0.1, 0.12, 0xdf9b96, 0.05, 1.16, 0.18)); },
  });
  new IngredientShelf(game, {
    x: -1.8, z: 3.2, label: 'Rohes Schnitzel', color: 0xf3d2a6,
    makeIt: () => newItem('schnitzel'),
    deco: (g) => g.add(vox(0.45, 0.06, 0.35, 0xf3d2a6, 0, 1.14, 0)),
  });
  new TrayStack(game, -0.5, 3.2);
  const fridge = new DrinkFridge(game, 3.9, 3.3);

  const fryer = new Fryer(game, -4.4, 0.6);
  const grill = new Grill(game, 4.4, 0.3);
  const board = new CuttingBoard(game, 4.3, 1.9);
  const sauce = new SauceStation(game, -3.0, -1.4);
  const island = new AssemblyIsland(game, 0, 0.6);
  const serve = new ServeCounter(game);
  const trash = new TrashBin(game, 1.8, 3.2);

  return { fryer, grill, board, sauce, island, serve, trash, fridge };
}
