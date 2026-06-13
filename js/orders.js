// ===== Orders: generation, pricing, matching =====
// An order is { components: [...] } where each component is one of:
//   { kind:'fries', sauces:[sorted], onions:bool }
//   { kind:'bratwurst' } | { kind:'currywurst' } | { kind:'schnitzel' }
//   { kind:'drink', drink:'spezi'|'brause'|'bier' }
// New dishes = add a kind here + a matcher below. Stations stay untouched.
import { DRINKS } from './items.js';

const rnd = (a) => a[Math.floor(Math.random() * a.length)];

const FRY_SAUCE_COMBOS = [
  { sauces: [], w: 2 },
  { sauces: ['ketchup'], w: 5 },
  { sauces: ['mayo'], w: 3 },
  { sauces: ['ketchup', 'mayo'], w: 4 },   // the classic "rot-weiß"
  { sauces: ['curry'], w: 2 },
];

function pickWeighted(list) {
  const total = list.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of list) { r -= e.w; if (r <= 0) return e; }
  return list[list.length - 1];
}

export function genOrder({ day = 1, extraMayo = false, schnitzelUnlocked = false } = {}) {
  const components = [];
  let count = 1 + (Math.random() < 0.55 ? 1 : 0) + (day >= 2 && Math.random() < 0.35 ? 1 : 0);
  count = Math.min(count, 3);
  let hasDrink = false;

  for (let i = 0; i < count; i++) {
    const pool = [
      { kind: 'fries', w: 4 },
      { kind: 'currywurst', w: 3 },
      { kind: 'bratwurst', w: 2 },
    ];
    if (schnitzelUnlocked) pool.push({ kind: 'schnitzel', w: 1.5 });
    if (!hasDrink) pool.push({ kind: 'drink', w: 2 });
    const pick = pickWeighted(pool);

    if (pick.kind === 'fries') {
      const combo = pickWeighted(FRY_SAUCE_COMBOS);
      components.push({
        kind: 'fries',
        sauces: [...combo.sauces].sort(),
        onions: Math.random() < 0.15,
      });
    } else if (pick.kind === 'drink') {
      hasDrink = true;
      components.push({ kind: 'drink', drink: rnd(Object.keys(DRINKS)) });
    } else {
      components.push({ kind: pick.kind });
    }
  }

  // funny event: "EXTRA VIEL Mayo!" – double mayo on fries
  if (extraMayo) {
    const f = components.find(c => c.kind === 'fries');
    const target = f ?? { kind: 'fries', onions: false };
    if (!f) components.unshift(target);
    target.sauces = ['mayo', 'mayo'];
    target.extraMayo = true;
  }
  return { components };
}

// ---------- pricing ----------

export function componentPrice(c) {
  switch (c.kind) {
    case 'fries': return 3.5 + 0.4 * c.sauces.length + (c.onions ? 0.4 : 0);
    case 'bratwurst': return 4.0;
    case 'currywurst': return 4.8;
    case 'schnitzel': return 6.5;
    case 'drink': return DRINKS[c.drink]?.price ?? 2.5;
  }
  return 3;
}

export const orderPrice = (order) => order.components.reduce((s, c) => s + componentPrice(c), 0);

// ---------- labels for UI cards ----------

export function componentLabel(c) {
  switch (c.kind) {
    case 'fries': {
      let txt = 'Pommes';
      const s = c.sauces.join('+');
      if (c.extraMayo) txt += ' – EXTRA VIEL Mayo!';
      else if (s === 'ketchup') txt += ' rot';
      else if (s === 'mayo') txt += ' weiß';
      else if (s === 'ketchup+mayo') txt += ' rot-weiß';
      else if (s === 'curry') txt += ' mit Currysoße';
      else if (s === '') txt += ' pur';
      if (c.onions) txt += ' + Zwiebeln';
      return { icon: '🍟', text: txt };
    }
    case 'bratwurst': return { icon: '🌭', text: 'Bratwurst' };
    case 'currywurst': return { icon: '🍛', text: 'Currywurst' };
    case 'schnitzel': return { icon: '🍖', text: 'Schnitzel' };
    case 'drink': return { icon: '🥤', text: DRINKS[c.drink]?.label ?? 'Getränk' };
  }
  return { icon: '❓', text: '???' };
}

// ---------- matching tray contents against an order ----------

const sameSauces = (a, b) => {
  const x = [...a].sort(), y = [...b].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

function itemMatches(c, item) {
  switch (c.kind) {
    case 'fries':
      return item.type === 'fries' && sameSauces(item.sauces, c.sauces) && !!item.onions === !!c.onions;
    case 'bratwurst':
      return item.type === 'wurst' && !item.sliced && item.sauces.length === 0;
    case 'currywurst':
      return item.type === 'wurst' && item.sliced && sameSauces(item.sauces, ['curry']);
    case 'schnitzel':
      return item.type === 'schnitzel' && item.sauces.length === 0;
    case 'drink':
      return item.type === 'drink' && item.drink === c.drink;
  }
  return false;
}

/**
 * Greedy match of order components to tray items.
 * Returns { ok, quality (0..1), reason } – burnt/raw food fails, halbgar
 * is accepted with reduced quality, leftover extra items fail the order.
 */
export function matchTray(order, contents) {
  const used = new Array(contents.length).fill(false);
  let quality = 1;

  for (const c of order.components) {
    let found = -1;
    for (let i = 0; i < contents.length; i++) {
      if (!used[i] && itemMatches(c, contents[i])) { found = i; break; }
    }
    if (found === -1) return { ok: false, quality: 0, reason: 'Da fehlt was…' };
    const item = contents[found];
    if (item.type !== 'drink') {
      if (item.cook === 'burnt') return { ok: false, quality: 0, reason: 'Igitt, verbrannt!' };
      if (item.cook === 'raw') return { ok: false, quality: 0, reason: 'Das ist ja noch roh!' };
      if (item.cook === 'under') quality = Math.min(quality, 0.6);
    }
    used[found] = true;
  }
  if (used.some(u => !u)) return { ok: false, quality: 0, reason: 'Das habe ich nicht bestellt!' };
  return { ok: true, quality, reason: '' };
}
