// ===== UI: HUD, order cards, toasts, banners, modals =====
import { componentLabel, orderPrice } from './orders.js';

const $ = (id) => document.getElementById(id);
export const euro = (n) => n.toFixed(2).replace('.', ',') + ' €';

export class UI {
  constructor() {
    this.el = {
      hud: $('hud'), money: $('hud-money'), score: $('hud-score'), rep: $('hud-rep'),
      day: $('hud-day'), clock: $('hud-clock'), orders: $('orders'), prompt: $('prompt'),
      held: $('held-label'), combo: $('combo'), banner: $('banner'), toasts: $('toasts'),
      menu: $('menu'), pause: $('pause'), summary: $('summary'), shop: $('shop'),
      summaryStats: $('summary-stats'), summaryTitle: $('summary-title'),
      shopItems: $('shop-items'), shopMoney: $('shop-money'),
    };
    this.cards = new Map(); // customer id → card element
    this.bannerTimer = null;
  }

  setMoney(v) { this.el.money.textContent = euro(v); }
  setScore(v) { this.el.score.textContent = '★ ' + Math.round(v); }
  setRep(v) {
    const full = Math.round(v);
    this.el.rep.textContent = '⭐'.repeat(Math.max(1, full)) + '·'.repeat(Math.max(0, 5 - full));
    this.el.rep.title = 'Ruf: ' + v.toFixed(1) + '/5';
  }
  setDay(d) { this.el.day.textContent = 'Tag ' + d; }
  setClock(text) { this.el.clock.textContent = text; }

  setPrompt(text) {
    this.el.prompt.classList.toggle('hidden', !text);
    if (text) this.el.prompt.textContent = text;
  }
  setHeld(html) { this.el.held.innerHTML = html; }

  setCombo(combo, mult) {
    this.el.combo.classList.toggle('hidden', combo < 2);
    if (combo >= 2) this.el.combo.textContent = `🔥 ${combo}x Combo (${mult.toFixed(2)}×)`;
  }

  toast(text, ms = 2200) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstChild.remove();
    setTimeout(() => t.remove(), ms);
  }

  banner(text, ms = 3500) {
    clearTimeout(this.bannerTimer);
    this.el.banner.textContent = text;
    this.el.banner.classList.remove('hidden');
    this.bannerTimer = setTimeout(() => this.el.banner.classList.add('hidden'), ms);
  }

  /** Sync order cards with the customers currently at the counter. */
  syncOrders(slots) {
    const active = new Set();
    slots.forEach((c, i) => {
      if (!c || c.state !== 'waiting') return;
      active.add(c.id);
      let card = this.cards.get(c.id);
      if (!card) {
        card = document.createElement('div');
        card.className = 'order-card';
        card.style.borderTopColor = c.shirtColor;
        const lines = c.order.components
          .map(comp => { const l = componentLabel(comp); return `<li>${l.icon} ${l.text}</li>`; })
          .join('');
        card.innerHTML =
          `<div class="cust-name"><span>${c.name}</span><span class="slot-num">Fenster ${c.slot + 1} · ${euro(orderPrice(c.order))}</span></div>` +
          `<ul>${lines}</ul><div class="patience"><div></div></div>`;
        this.cards.set(c.id, card);
      }
      // keep cards ordered by slot
      const desiredIndex = slots.filter((s, j) => j < i && s && s.state === 'waiting').length;
      if (this.el.orders.children[desiredIndex] !== card) {
        this.el.orders.insertBefore(card, this.el.orders.children[desiredIndex] ?? null);
      }
      const frac = Math.max(0, c.patience / c.patienceMax);
      const bar = card.querySelector('.patience');
      bar.classList.toggle('low', frac < 0.3);
      bar.firstElementChild.style.width = (frac * 100) + '%';
    });
    for (const [id, card] of this.cards) {
      if (!active.has(id)) { card.remove(); this.cards.delete(id); }
    }
  }

  // ---- overlays ----
  show(name) { for (const k of ['menu', 'pause', 'summary', 'shop']) this.el[k].classList.toggle('hidden', k !== name); }
  hideOverlays() { this.show('none'); }
  showHud(on) { this.el.hud.classList.toggle('hidden', !on); }

  showSummary(day, stats) {
    this.el.summaryTitle.textContent = `Feierabend! Tag ${day} geschafft 🎉`;
    const rows = [
      ['💶 Einnahmen', euro(stats.earned)],
      ['💸 Trinkgeld', euro(stats.tips)],
      ['😊 Kunden bedient', stats.served],
      ['😡 Falsche Bestellungen', stats.wrong],
      ['🔥 Verbranntes Essen', stats.burnt],
      ['🚶 Entnervt gegangen', stats.lost],
    ];
    this.el.summaryStats.innerHTML = rows
      .map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`).join('');
    this.show('summary');
  }

  showShop(items, money, onBuy) {
    this.el.shopMoney.textContent = euro(money);
    this.el.shopItems.innerHTML = '';
    for (const it of items) {
      const div = document.createElement('div');
      div.className = 'shop-item' + (it.owned ? ' owned' : '');
      div.innerHTML = `<h3>${it.icon} ${it.name}</h3><p>${it.desc}</p>`;
      const btn = document.createElement('button');
      btn.textContent = it.owned ? 'Gekauft ✓' : euro(it.cost);
      btn.disabled = it.owned || money < it.cost;
      btn.onclick = () => onBuy(it);
      div.appendChild(btn);
      this.el.shopItems.appendChild(div);
    }
    this.show('shop');
  }
}
