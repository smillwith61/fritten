// ===== Game: state machine, economy, days, events =====
import * as THREE from 'three';
import { buildWorld } from './world.js';
import { Particles } from './particles.js';
import { Sounds } from './audio.js';
import { Player } from './player.js';
import { UI, euro } from './ui.js';
import { CustomerManager } from './customers.js';
import { createStations } from './stations.js';
import { matchTray, orderPrice } from './orders.js';
import { vox, hitbox, addGlow } from './voxel.js';

const DAY_START_HOUR = 11, DAY_END_HOUR = 20;

export class Game {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 100);
    this.scene.add(this.camera);

    this.ui = new UI();
    this.sounds = new Sounds();
    this.particles = new Particles(this.scene);
    this.interactList = [];

    buildWorld(this.scene);

    // --- persistent state ---
    this.state = 'menu';   // menu | playing | paused | summary | shop
    this.money = 20;
    this.score = 0;
    this.rep = 3;
    this.day = 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.upgrades = { fryerSpeed: 1, grillSlots: 2, patience: 1, tip: 1, schnitzel: false };
    this.flags = { overheatT: 0, extraMayo: false };
    this.stats = this.freshStats();
    this.pigeon = null;

    this.customers = new CustomerManager(this);
    this.player = new Player(this);
    this.stations = createStations(this);

    this.ui.setMoney(this.money);
    this.ui.setScore(0);
    this.ui.setRep(this.rep);
  }

  freshStats() { return { earned: 0, tips: 0, served: 0, wrong: 0, burnt: 0, lost: 0 }; }

  /** Register an interactable hitbox; handler = {prompt, interact, action?}. */
  addInteract(hit, handler) {
    hit.userData.handler = handler;
    hit.userData.glow = addGlow(hit);
    this.interactList.push(hit);
  }

  removeInteract(hit) {
    const i = this.interactList.indexOf(hit);
    if (i !== -1) this.interactList.splice(i, 1);
  }

  // ------------------------------------------------------------- balance ---

  patienceSeconds() { return Math.max(26, (46 - this.day * 2)) * this.upgrades.patience; }
  patienceDrain() { return 1; }
  spawnInterval() {
    let base = Math.max(3.4, 9.5 - this.day * 0.8 - (this.rep - 3) * 0.9);
    if (this.rush.active) base /= 2.4;
    return base * (0.8 + Math.random() * 0.4);
  }
  comboMult() { return 1 + Math.max(0, this.combo - 1) * 0.25; }

  // -------------------------------------------------------------- day flow --

  startDay() {
    this.state = 'playing';
    this.dayLen = Math.min(240, 160 + this.day * 12);
    this.dayTime = 0;
    this.spawnTimer = 2.5;
    this.stats = this.freshStats();
    this.combo = 0;
    this.flags.overheatT = 0;
    this.flags.extraMayo = false;
    if (this.day >= 2) this.upgrades.schnitzel = true;
    this.rush = { at: this.dayLen * 0.45, dur: 32, active: false, done: false };
    // schedule 2 random funny events
    const types = ['overheat', 'pigeon', 'extraMayo'].sort(() => Math.random() - 0.5);
    this.events = [
      { t: this.dayLen * (0.2 + Math.random() * 0.2), type: types[0], fired: false },
      { t: this.dayLen * (0.55 + Math.random() * 0.25), type: types[1], fired: false },
    ];
    this.ui.setDay(this.day);
    this.ui.showHud(true);
    this.ui.show('none');
    this.ui.banner(`☀️ Tag ${this.day} – Bude auf!` + (this.day === 2 ? ' Neu auf der Karte: Schnitzel! 🍖' : ''), 3000);
    this.sounds.bell();
  }

  endDay() {
    this.state = 'summary';
    document.exitPointerLock?.();
    this.ui.showHud(false);
    this.ui.showSummary(this.day, this.stats);
    this.sounds.happy();
  }

  shopItems() {
    return [
      { id: 'fryer', icon: '⚡', name: 'Turbo-Fritteuse', cost: 80, desc: 'Frittiert 35% schneller. Zeit ist Geld!', owned: this.upgrades.fryerSpeed > 1, apply: () => (this.upgrades.fryerSpeed = 1.35) },
      { id: 'grill', icon: '🔥', name: 'XXL-Grill', cost: 100, desc: '4 Würste gleichzeitig statt 2.', owned: this.upgrades.grillSlots > 2, apply: () => (this.upgrades.grillSlots = 4) },
      { id: 'radio', icon: '📻', name: 'Schlager-Radio', cost: 60, desc: 'Kunden warten 30% entspannter.', owned: this.upgrades.patience > 1, apply: () => (this.upgrades.patience = 1.3) },
      { id: 'deko', icon: '🌻', name: 'Blumendeko', cost: 70, desc: '+50% Trinkgeld. Hach, wie hübsch!', owned: this.upgrades.tip > 1, apply: () => (this.upgrades.tip = 1.5) },
      { id: 'werbung', icon: '📣', name: 'Werbeschild', cost: 90, desc: 'Ruf +1 Stern – mehr Kundschaft.', owned: this._adBought, apply: () => { this._adBought = true; this.rep = Math.min(5, this.rep + 1); this.ui.setRep(this.rep); } },
    ];
  }

  openShop() {
    this.state = 'shop';
    this.ui.showShop(this.shopItems(), this.money, (item) => {
      if (this.money < item.cost || item.owned) return;
      this.money -= item.cost;
      item.apply();
      this.ui.setMoney(this.money);
      this.sounds.cash();
      this.openShop(); // re-render with updated money/ownership
    });
  }

  nextDay() {
    this.day++;
    this.startDay();
  }

  // -------------------------------------------------------------- serving ---

  serve(slotIdx) {
    const c = this.customers.atSlot(slotIdx);
    if (!c) { this.ui.toast('Da wartet gerade niemand.'); return; }
    const held = this.player.held;
    if (!held || held.kind !== 'tray') { this.ui.toast('Du brauchst ein Tablett mit der Bestellung!'); return; }

    const res = matchTray(c.order, held.contents);
    if (res.ok) {
      const price = orderPrice(c.order);
      const mult = this.comboMult();
      const pay = price * (res.quality >= 1 ? 1 : 0.75);
      const tip = Math.max(0, (c.patience / c.patienceMax) * price * 0.45 * this.upgrades.tip * mult);
      this.money += pay + tip;
      this.score += Math.round((60 + price * 10) * res.quality * mult);
      this.stats.earned += pay;
      this.stats.tips += tip;
      this.stats.served++;
      this.combo = Math.min(8, this.combo + 1);
      this.comboTimer = 20;
      this.rep = Math.min(5, this.rep + (res.quality >= 1 ? 0.07 : 0.02));
      this.player.setHeld(null);
      this.sounds.cash();
      if (res.quality >= 1) this.sounds.happy();
      const p = c.mesh.position;
      this.particles.confetti({ x: p.x, y: 1.6, z: p.z + 0.4 });
      this.ui.toast(res.quality >= 1
        ? `😍 ${c.name}: "Lecker!" +${euro(pay)} & ${euro(tip)} Trinkgeld!`
        : `😕 ${c.name}: "Naja, halbgar…" +${euro(pay)}`);
      c.leave(res.quality >= 1 ? 'happy' : 'ok');
      this.customers.remove(c);
    } else {
      this.sounds.angry();
      this.combo = 0;
      this.stats.wrong++;
      this.rep = Math.max(1, this.rep - 0.15);
      c.patience -= c.patienceMax * 0.25;
      c.setMood('angry');
      this.ui.toast(`😡 ${c.name}: "${res.reason}"`);
      // player keeps the tray and can fix the order
    }
    this.ui.setMoney(this.money);
    this.ui.setScore(this.score);
    this.ui.setRep(this.rep);
    this.ui.setCombo(this.combo, this.comboMult());
  }

  onCustomerAtCounter(c) {
    this.sounds.bell();
  }

  customerGaveUp(c) {
    this.stats.lost++;
    this.rep = Math.max(1, this.rep - 0.25);
    this.ui.setRep(this.rep);
    this.ui.toast(`💨 ${c.name} ist entnervt gegangen!`);
    this.sounds.buzz();
    c.leave('angry');
    this.customers.remove(c);
  }

  // -------------------------------------------------------------- events ----

  fireEvent(type) {
    if (type === 'overheat') {
      this.flags.overheatT = 18;
      this.ui.banner('🔥 FRITTEUSE ÜBERHITZT! Alles gart fast doppelt so schnell!', 4000);
      this.sounds.burnt();
    } else if (type === 'extraMayo') {
      this.flags.extraMayo = true;
      this.ui.banner('🥫 Stammkunde im Anmarsch: "EXTRA VIEL MAYO!!"', 4000);
    } else if (type === 'pigeon') {
      this.spawnPigeon();
    }
  }

  spawnPigeon() {
    if (this.pigeon) return;
    const g = new THREE.Group();
    g.add(vox(0.22, 0.16, 0.3, 0x8d99ae, 0, 0.12, 0));      // body
    g.add(vox(0.13, 0.13, 0.13, 0x6d7a8e, 0, 0.26, 0.12));  // head
    g.add(vox(0.05, 0.04, 0.08, 0xe8a020, 0, 0.26, 0.22));  // beak
    const wingL = vox(0.06, 0.12, 0.22, 0x7d8aa0, -0.14, 0.16, 0);
    const wingR = vox(0.06, 0.12, 0.22, 0x7d8aa0, 0.14, 0.16, 0);
    g.add(wingL, wingR);
    const x = (Math.random() - 0.5) * 4;
    g.position.set(x, 4, -2.1);
    g.rotation.y = Math.PI; // face into the shack, eyeing the fries
    this.scene.add(g);
    const hit = hitbox(0.8, 0.8, 0.8, 0, 0.2, 0);
    g.add(hit);
    const pigeon = { group: g, hit, wingL, wingR, t: 0, state: 'landing', timer: 9 };
    this.addInteract(hit, {
      prompt: () => (pigeon.state === 'sitting' ? '🐦 Taube verscheuchen! [E/Klick]' : null),
      interact: () => this.shooPigeon(),
      action: () => this.shooPigeon(),
    });
    this.pigeon = pigeon;
    this.ui.banner('🐦 Eine Taube hat es auf deine Pommes abgesehen!', 3000);
    this.sounds.coo();
  }

  shooPigeon() {
    if (!this.pigeon || this.pigeon.state !== 'sitting') return;
    this.pigeon.state = 'fleeing';
    this.sounds.coo();
    this.particles.poof(this.pigeon.group.position);
    this.ui.toast('Husch! Taube verscheucht. 🐦💨');
    this.score += 25;
    this.ui.setScore(this.score);
  }

  updatePigeon(dt) {
    const p = this.pigeon;
    if (!p) return;
    p.t += dt;
    const flap = Math.sin(p.t * 18) * 0.9;
    if (p.state === 'landing') {
      p.group.position.y -= dt * 2.2;
      p.wingL.rotation.z = flap; p.wingR.rotation.z = -flap;
      if (p.group.position.y <= 1.1) { p.group.position.y = 1.1; p.state = 'sitting'; }
    } else if (p.state === 'sitting') {
      p.timer -= dt;
      p.group.position.y = 1.1 + Math.abs(Math.sin(p.t * 3)) * 0.03; // hopping
      p.wingL.rotation.z = 0; p.wingR.rotation.z = 0;
      if (p.timer <= 0) {
        // steal! prefers fries from trays parked on the assembly island
        const stole = this.stations.island.stealFries();
        this.rep = Math.max(1, this.rep - 0.2);
        this.ui.setRep(this.rep);
        this.ui.banner(stole ? '🐦 Die Taube hat Pommes vom Tablett geklaut!' : '🐦 Die Taube hat den Tresen vollgesaut! Ruf -', 3500);
        this.sounds.angry();
        p.state = 'fleeing';
      }
    } else if (p.state === 'fleeing') {
      p.group.position.y += dt * 3.5;
      p.group.position.z -= dt * 3;
      p.wingL.rotation.z = flap; p.wingR.rotation.z = -flap;
      if (p.group.position.y > 6) {
        this.removeInteract(p.hit);
        this.scene.remove(p.group);
        this.pigeon = null;
      }
    }
  }

  // --------------------------------------------------------------- update ---

  clockText() {
    const frac = Math.min(1, this.dayTime / this.dayLen);
    const h = DAY_START_HOUR + frac * (DAY_END_HOUR - DAY_START_HOUR);
    const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  update(dt) {
    if (this.state !== 'playing') return;

    this.dayTime += dt;
    this.flags.overheatT = Math.max(0, this.flags.overheatT - dt);

    // combo decay
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.ui.setCombo(0, 1);
      }
    }

    // rush hour
    if (!this.rush.done && this.dayTime >= this.rush.at) {
      this.rush.active = true;
      this.rush.done = true;
      this.rush.until = this.dayTime + this.rush.dur;
      this.ui.banner('🚨 RUSH HOUR! Halb Wanne-Eickel hat Hunger!', 4000);
      this.sounds.bell();
    }
    if (this.rush.active && this.dayTime > this.rush.until) {
      this.rush.active = false;
      this.ui.banner('😮‍💨 Rush Hour überstanden!', 2500);
    }

    // scheduled events
    for (const ev of this.events) {
      if (!ev.fired && this.dayTime >= ev.t) { ev.fired = true; this.fireEvent(ev.type); }
    }

    // customer spawning until closing time
    if (this.dayTime < this.dayLen) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = this.spawnInterval();
        const c = this.customers.spawn({
          day: this.day,
          extraMayo: this.flags.extraMayo,
          schnitzelUnlocked: this.upgrades.schnitzel,
        });
        if (c && this.flags.extraMayo) this.flags.extraMayo = false;
      }
    } else if (this.customers.count === 0) {
      this.endDay();
      return;
    }

    this.customers.update(dt);
    this.stations.fryer.update(dt);
    this.stations.grill.update(dt);
    this.updatePigeon(dt);
    this.particles.update(dt);
    this.player.update(dt);
    this.ui.syncOrders(this.customers.slots);
    this.ui.setClock(this.dayTime >= this.dayLen ? 'Feierabend!' : this.clockText());
  }

  render() { this.renderer.render(this.scene, this.camera); }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}
