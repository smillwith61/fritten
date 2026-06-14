// ===== Cooking stations =====
// Every station registers invisible hitboxes via game.addInteract(hit, handler).
// A handler is { prompt():string|null, interact():void, action?():void }.
// E = interact (pick up / place), left click = action (flip / chop / shoo).
// Adding a new station = new class here + one line in createStations().
import * as THREE from 'three';
import { vox, voxGroup, hitbox, textPlane, clearGroup } from './voxel.js';
import { makeItemMesh, makeTrayMesh, newItem, canSauce, SAUCES, DRINKS, itemLabel } from './items.js';
import { getModel } from './models.js';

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

// ---------------------------------------------------------------- crates ---

/**
 * The food-crates model holds three compartments (fries / sausage / schnitzel)
 * with the raw food built into the model. We sit it on a low base and add three
 * top-pickup hitboxes, one per compartment along the model's long (local Z) axis.
 * Slots are defined in the model's own frame, then the whole group is rotated so
 * the row runs along the back wall.
 */
class FoodCrate {
  constructor(game, x, z, rotation = Math.PI / 2) {
    this.game = game;
    const g = new THREE.Group();
    const body = getModel('foodcrates', null);
    if (body) g.add(body); // crate sits directly on the ground

    // compartments along local +Z … -Z = fries, sausage, schnitzel (as authored)
    const SP = 0.62;            // compartment spacing (≈0.33 × scale 1.9)
    const defs = [
      { oz: SP,  label: 'Rohe Pommes',    make: () => newItem('fries') },
      { oz: 0,   label: 'Rohe Bratwurst', make: () => newItem('wurst') },
      { oz: -SP, label: 'Rohes Schnitzel', make: () => newItem('schnitzel') },
    ];
    for (const d of defs) {
      const hit = hitbox(0.95, 0.7, 0.55, 0, 0.4, d.oz); // reach in from the top
      g.add(hit);
      game.addInteract(hit, {
        prompt: () => (game.player.held ? null : `${d.label} nehmen [E]`),
        interact: () => {
          if (game.player.held) { game.ui.toast('Erst die Hände frei machen!'); return; }
          game.player.setHeld({ kind: 'item', item: d.make() });
          game.sounds.pop();
        },
      });
    }

    g.position.set(x, 0, z);
    g.rotation.y = rotation; // long axis runs along the back wall
    game.scene.add(g);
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
    // counter for the countertop fryer to stand on (long side runs along the wall)
    g.add(vox(0.62, 0.82, 0.95, 0x8a5a33, 0, 0.41, 0));
    g.add(vox(0.62, 0.06, 0.95, 0xb98b54, 0, 0.82, 0));
    // fryer model on top, turned so its long side sits against the wall
    const body = getModel('fryer', null);
    if (body) { body.position.set(0, 0.85, 0); body.rotation.y = 0; g.add(body); }
    this.slots = [];
    this.addSlot(g, 0); // single basket
    g.position.set(x, 0, z);
    game.scene.add(g);
    this.group = g;
    this._partT = 0;
  }

  addSlot(g, ox) {
    const slot = { item: null, t: 0, lastClass: 'raw', meshHolder: new THREE.Group() };
    slot.meshHolder.position.set(ox, 1.16, 0); // low & centred in the fryer well
    g.add(slot.meshHolder);
    slot.bar = makeProgressBar();
    slot.bar.group.position.set(ox, 1.5, 0);
    g.add(slot.bar.group);
    slot.worldPos = new THREE.Vector3();

    const hit = hitbox(0.5, 0.55, 0.5, ox, 1.18, 0);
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

// Half-height of a grilled wurst in grill space (sausage model height ≈0.30 ×
// model scale 0.42 × grill scale 0.95 ≈ 0.12, so centre ≈0.06). Used as the
// flip pivot so wenden spins the wurst in place.
const GRILL_PIVOT = 0.06;
const GRILL_SURFACE_Y = 0.97; // resting height of a wurst on the grill grates

export class Grill {
  constructor(game, x, z) {
    this.game = game;
    this.baseRate = 0.1;
    const g = new THREE.Group();
    // full grill model (includes its own counter); right side (controls) against the wall
    const body = getModel('grill', null);
    if (body) { body.rotation.y = Math.PI; g.add(body); }
    else { g.add(vox(1.1, 1.0, 1.8, 0x4a4f55, 0, 0.5, 0)); g.add(vox(1.0, 0.06, 1.7, 0x2a2d30, 0, 1.04, 0)); }
    this.group = g;
    this.slots = [];
    // 3 cooking spots along Z, fitted onto the model's surface (reachable depth axis).
    const slotZ = [-0.24, 0, 0.24];
    for (const oz of slotZ) this.addSlot(g, oz);
    g.position.set(x, 0, z);
    game.scene.add(g);
    this._partT = 0;
  }

  addSlot(g, oz) {
    const slot = { item: null, t: 0, flipped: false, lastClass: 'raw', meshHolder: new THREE.Group() };
    slot.meshHolder.position.set(0, GRILL_SURFACE_Y, oz);  // sits on the grill model's surface
    // The wurst is parented to this pivot whose origin is at the wurst's CENTER,
    // so a 180° flip spins it in place instead of swinging it through the grill.
    slot.flip = new THREE.Group();
    slot.flip.position.y = GRILL_PIVOT;
    slot.meshHolder.add(slot.flip);
    g.add(slot.meshHolder);
    slot.bar = makeProgressBar();
    slot.bar.group.position.set(0, 1.45, oz);
    g.add(slot.bar.group);
    slot.worldPos = new THREE.Vector3();

    const hit = hitbox(0.7, 0.5, 0.18, 0, 1.1, oz);
    g.add(hit);
    const game = this.game;
    game.addInteract(hit, {
      prompt: () => {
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
          clearGroup(slot.flip);          // clear the wurst, keep the pivot group
          slot.flip.rotation.x = 0;
          slot.bar.group.visible = false;
        } else if (held?.kind === 'item' && held.item.type === 'wurst' && held.item.cook === 'raw') {
          slot.item = held.item;
          slot.t = 0;
          slot.flipped = false;
          slot.lastClass = 'raw';
          slot.flip.rotation.x = 0;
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
        slot.flip.rotation.x += Math.PI;                       // spins around the wurst's centre
        slot.meshHolder.position.y = GRILL_SURFACE_Y + 0.08;   // little hop
        setTimeout(() => { slot.meshHolder.position.y = GRILL_SURFACE_Y; }, 90);
        game.sounds.pop();
        slot.meshHolder.getWorldPosition(slot.worldPos);
        game.particles.steam({ x: slot.worldPos.x, y: slot.worldPos.y + 0.1, z: slot.worldPos.z });
      },
    });
    this.slots.push(slot);
  }

  refreshMesh(slot) {
    const rot = slot.flip.rotation.x;   // preserve flip state across re-builds
    clearGroup(slot.flip);
    if (slot.item) {
      const m = makeItemMesh({ ...slot.item, cook: classify(slot.t) });
      m.scale.setScalar(0.95);
      m.position.y = -GRILL_PIVOT;       // drop so the wurst rests on the grates
      slot.flip.add(m);
      slot.flip.rotation.x = rot;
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
    g.add(vox(0.9, 0.9, 0.85, 0x8a5a33, 0, 0.45, 0)); // counter the board rests on
    const board = getModel('cuttingboard', null);
    if (board) { board.position.set(0, 0.9, 0); g.add(board); }
    else { g.add(vox(0.7, 0.06, 0.5, 0xd9c79a, 0, 0.93, 0)); }
    this.holder = new THREE.Group();
    this.holder.position.set(0, 0.97, 0); // chopped wurst sits on the board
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
    const body = getModel('saucestation', null);
    if (body) g.add(body);
    else { g.add(vox(1.7, 0.9, 0.7, 0x8a5a33, 0, 0.45, 0)); g.add(vox(1.7, 0.06, 0.7, 0xd9c79a, 0, 0.93, 0)); }
    g.position.set(x, 0, z);
    g.rotation.y = Math.PI * 1.5; // rotated a further 180°
    game.scene.add(g);

    // 3 bottle circles on the back ledge (local -x, y≈1.27 after scale) along Z;
    // onions on the lower front work surface. (Positions measured from the model.)
    const LX = -0.39, LY = 1.27, SP = 0.36;
    const parts = [
      { key: 'ketchup', label: 'Ketchup', color: SAUCES.ketchup.color, pos: [LX, LY, SP] },
      { key: 'mayo', label: 'Mayo', color: SAUCES.mayo.color, pos: [LX, LY, 0] },
      { key: 'curry', label: 'Currysoße', color: SAUCES.curry.color, pos: [LX, LY, -SP] },
      { key: 'onions', label: 'Zwiebeln', color: 0xf8f3e0, pos: [0.12, 1.06, 0.34] },
    ];
    for (const p of parts) {
      if (p.key === 'onions') {
        // onions clump model on the counter (origin is centred → lift so it rests)
        const o = getModel('onions', null);
        if (o) { o.scale.setScalar(0.3); o.position.set(p.pos[0], p.pos[1] + 0.06, p.pos[2]); g.add(o); }
        else { g.add(vox(0.26, 0.1, 0.26, 0xb5783f, p.pos[0], p.pos[1], p.pos[2])); }
      } else {
        // ketchup / mayo / curry → real glTF bottle slotted into the back-ledge holes
        const bottle = getModel(p.key, null);
        if (bottle) { bottle.position.set(p.pos[0], p.pos[1], p.pos[2]); g.add(bottle); }
        else { g.add(vox(0.14, 0.34, 0.14, p.color, p.pos[0], p.pos[1] + 0.16, p.pos[2])); }
      }
      const hit = hitbox(0.7, 0.8, 0.3, p.pos[0] + 0.2, p.pos[1] - 0.05, p.pos[2]);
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
    const body = getModel('fridge', null);   // open-front cooler model
    if (body) g.add(body);
    else { g.add(vox(1.3, 2.0, 0.8, 0xe8e8e8, 0, 1.0, 0)); g.add(vox(1.1, 1.6, 0.1, 0xa8d8f0, 0, 1.1, 0.4)); }
    const drinks = Object.keys(DRINKS);
    drinks.forEach((key, i) => {
      const d = DRINKS[key];
      const oz = -0.19 + i * 0.19;            // 3 columns along Z (open shelf face is local +x)
      // colour-coded bottles on the shelves at the open +x face
      for (let row = 0; row < 3; row++) {
        g.add(vox(0.1, 0.2, 0.1, d.color, 0.26, 0.5 + row * 0.52, oz));
        g.add(vox(0.06, 0.05, 0.06, d.cap, 0.26, 0.63 + row * 0.52, oz));
      }
      const hit = hitbox(0.5, 1.9, 0.18, 0.25, 1.0, oz);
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
    g.rotation.y = Math.PI / 2; // open shelf face (+x) points toward the player
    game.scene.add(g);
  }
}

// --------------------------------------------------------- assembly island --

export class AssemblyIsland {
  constructor(game, x, z) {
    this.game = game;
    const g = new THREE.Group();
    const body = getModel('assemblyisland', null);
    if (body) g.add(body);
    else { g.add(vox(3.4, 0.9, 1.1, 0x8a5a33, 0, 0.45, 0)); g.add(vox(3.4, 0.08, 1.1, 0xd9c79a, 0, 0.94, 0)); }
    this.spots = [];
    const TOP = 1.4;              // model top surface height (≈0.678 × scale 2.1)
    const zs = [-0.7, 0, 0.7];    // 3 tray spots along the model's long (local Z) axis
    for (const oz of zs) {
      const spot = { tray: null, holder: new THREE.Group() };
      spot.holder.position.set(0, TOP, oz);
      g.add(spot.holder);
      const hit = hitbox(0.9, 0.6, 0.45, 0, TOP + 0.2, oz);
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
    g.rotation.y = Math.PI + Math.PI / 2; // rotated 180° from before; runs left-right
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
    const g = new THREE.Group();
    const body = getModel('trashcan', null);
    if (body) g.add(body);
    else { g.add(vox(0.6, 0.8, 0.6, 0x4a4f55, 0, 0.4, 0)); g.add(vox(0.7, 0.1, 0.7, 0x3a3f45, 0, 0.85, 0)); }
    g.position.set(x, 0, z);
    g.rotation.y = Math.PI / 2; // rotated 90°
    game.scene.add(g);
    const wp = new THREE.Vector3(x, 1.0, z);
    const hit = hitbox(0.6, 1.1, 0.65, 0, 0.55, 0);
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
  // back wall: food crates (fries/sausage/schnitzel) + trays + drinks
  new FoodCrate(game, -3.0, 3.15);
  new TrayStack(game, -0.5, 3.2);
  const fridge = new DrinkFridge(game, 3.9, 3.3);

  const fryer1 = new Fryer(game, -4.4, 0.25);
  const fryer2 = new Fryer(game, -4.4, 1.45);
  const grill = new Grill(game, 4.25, 0.3);
  const board = new CuttingBoard(game, 4.3, 1.9);
  const sauce = new SauceStation(game, -3.0, -1.4);
  const island = new AssemblyIsland(game, 0, 0.6);
  const serve = new ServeCounter(game);
  const trash = new TrashBin(game, 1.8, 3.2);

  return { fryers: [fryer1, fryer2], grill, board, sauce, island, serve, trash, fridge };
}
