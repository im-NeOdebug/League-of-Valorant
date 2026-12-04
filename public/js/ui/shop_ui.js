import { WEAPON_LIST, WEAPONS } from '../config/weapons.js';
import { soundEngine } from '../engine/audio.js';
import {
  ITEMS,
  ITEM_MAP,
  LEFT_RAIL_CONSUMABLES,
  LEFT_RAIL_BOOTS,
  getEffectiveItemPurchase,
  getBuildsInto,
} from '../config/items.js';

const ROLE_RECOMMENDED = {
  tank: new Set(['doran_shield', 'boots_steel', 'boots_merc', 'sunfire', 'thornmail', 'warmog', 'kaenic', 'sterak', 'jaksho', 'heartsteel', 'spirit_visage']),
  marksman: new Set(['doran_blade', 'boots_greaves', 'kraken', 'infinity_edge', 'bloodthirster', 'ldr', 'botrk', 'phantom_dancer', 'collector']),
  assassin: new Set(['doran_blade', 'boots_lucidity', 'youmuu', 'collector', 'infinity_edge', 'guardian_angel', 'black_cleaver']),
  mage: new Set(['doran_ring', 'boots_sorc', 'luden', 'rabadon', 'liandry', 'zhonya', 'void_staff', 'shadowflame', 'lich_bane', 'riftmaker']),
  support: new Set(['doran_ring', 'boots_lucidity', 'boots_swift', 'redemption', 'locket', 'ardent', 'shurelya', 'staff_water', 'mikael']),
};

const CLASS_SETS = [
  {
    title: 'BỘ XẠ THỦ (CHÍ MẠNG & TỐC ĐÁNH)',
    role: 'marksman',
    items: ['doran_blade', 'boots_greaves', 'kraken', 'infinity_edge', 'phantom_dancer', 'ldr', 'bloodthirster'],
  },
  {
    title: 'BỘ SÁT THỦ (SÁT LỰC & DỒN SÁT THƯƠNG)',
    role: 'assassin',
    items: ['doran_blade', 'boots_lucidity', 'youmuu', 'collector', 'infinity_edge', 'guardian_angel', 'black_cleaver'],
  },
  {
    title: 'BỘ PHÁP SƯ (AP & XUYÊN KHÁNG PHÉP)',
    role: 'mage',
    items: ['doran_ring', 'boots_sorc', 'luden', 'shadowflame', 'rabadon', 'zhonya', 'void_staff'],
  },
  {
    title: 'BỘ CHỐNG CHỊU (MÁU, GIÁP & KHÁNG PHÉP)',
    role: 'tank',
    items: ['doran_shield', 'boots_steel', 'sunfire', 'thornmail', 'warmog', 'kaenic', 'jaksho'],
  },
  {
    title: 'BỘ HỖ TRỢ (LÁ CHẮN, HỒI MÁU & CƠ ĐỘNG)',
    role: 'support',
    items: ['doran_ring', 'boots_lucidity', 'redemption', 'locket', 'ardent', 'shurelya', 'mikael'],
  },
];

const STAT_FILTERS = {
  ad: (s) => (s.ad || 0) > 0,
  crit: (s) => (s.critChance || 0) > 0 || (s.critDmg || 0) > 0,
  as: (s) => (s.attackSpeed || 0) > 0,
  pen: (s) => (s.lethality || 0) > 0 || (s.armorPenPct || 0) > 0,
  ap: (s) => (s.ap || 0) > 0,
  mana: (s) => (s.mp || 0) > 0 || (s.mpRegen || 0) > 0,
  mpen: (s) => (s.magicPenFlat || 0) > 0 || (s.magicPenPct || 0) > 0,
  hp: (s) => (s.hp || 0) > 0 || (s.hpRegen || 0) > 0,
  armor: (s) => (s.armor || 0) > 0,
  mr: (s) => (s.mr || 0) > 0,
  ah: (s) => (s.abilityHaste || 0) > 0,
  ms: (s) => (s.moveSpeed || 0) > 0,
};

const STAT_META = [
  { key: 'hp', label: 'Máu', icon: '♥', color: '#4ade80' },
  { key: 'mp', label: 'Năng Lượng', icon: '💧', color: '#38bdf8' },
  { key: 'ad', label: 'Sức Mạnh Công Kích', icon: '⚔', color: '#fb923c' },
  { key: 'ap', label: 'Sức Mạnh Phép Thuật', icon: '✦', color: '#a78bfa' },
  { key: 'attackSpeed', label: 'Tốc Độ Đánh', icon: '➶', color: '#facc15', pct: true },
  { key: 'critChance', label: 'Tỉ Lệ Chí Mạng', icon: '💥', color: '#f87171', pct: true },
  { key: 'critDmg', label: 'Sát Thương Chí Mạng', icon: '⚡', color: '#fb7185', pct: true },
  { key: 'lethality', label: 'Sát Lực', icon: '⌖', color: '#f43f5e' },
  { key: 'armorPenPct', label: 'Xuyên Giáp', icon: '⌖', color: '#f97316', pct: true },
  { key: 'magicPenFlat', label: 'Xuyên Kháng Phép', icon: '✧', color: '#c084fc' },
  { key: 'magicPenPct', label: 'Xuyên Kháng Phép', icon: '✧', color: '#c084fc', pct: true },
  { key: 'armor', label: 'Giáp', icon: '⛨', color: '#eab308' },
  { key: 'mr', label: 'Kháng Phép', icon: '◈', color: '#38bdf8' },
  { key: 'abilityHaste', label: 'Điểm Hồi Kỹ Năng', icon: '⏳', color: '#2dd4bf' },
  { key: 'lifeSteal', label: 'Hút Máu', icon: '🩸', color: '#ef4444', pct: true },
  { key: 'omnivamp', label: 'Hút Máu Toàn Phần', icon: '🩸', color: '#e11d48', pct: true },
  { key: 'hpRegen', label: 'Hồi Máu / giây', icon: '✚', color: '#22c55e' },
  { key: 'mpRegen', label: 'Hồi Năng Lượng / giây', icon: '💧', color: '#60a5fa' },
  { key: 'moveSpeed', label: 'Tốc Độ Di Chuyển', icon: '🪽', color: '#7dd3fc' },
];

const GUN_SVGS = {
  spectre: `<svg viewBox="0 0 96 36" class="lol-gun-svg"><rect x="12" y="13" width="38" height="10" rx="2" fill="#334155"/><rect x="50" y="15" width="32" height="5" rx="2" fill="#0f172a"/><rect x="50" y="14.5" width="6" height="6" fill="#0ac8b9"/><rect x="28" y="22" width="7" height="12" rx="1" transform="rotate(8 28 22)" fill="#1e293b"/><rect x="24" y="9" width="12" height="4" rx="1" fill="#0ac8b9"/><rect x="4" y="14" width="10" height="7" rx="1" fill="#475569"/></svg>`,
  bucky: `<svg viewBox="0 0 96 36" class="lol-gun-svg"><rect x="18" y="14" width="34" height="9" rx="2" fill="#475569"/><rect x="52" y="13" width="38" height="4.5" rx="1" fill="#1e293b"/><rect x="52" y="19" width="30" height="3.5" rx="1" fill="#64748b"/><rect x="58" y="18" width="16" height="6" rx="1.5" fill="#f59e0b"/><polygon points="6,19 20,14 20,23 8,27" fill="#334155"/></svg>`,
  judge: `<svg viewBox="0 0 96 36" class="lol-gun-svg"><rect x="20" y="12" width="38" height="11" rx="2" fill="#1e293b"/><rect x="58" y="13" width="30" height="6" rx="1" fill="#0f172a"/><circle cx="38" cy="26" r="8" fill="#ef4444" stroke="#0f172a" stroke-width="2"/><rect x="8" y="14" width="14" height="8" rx="1" fill="#334155"/></svg>`,
  phantom: `<svg viewBox="0 0 96 36" class="lol-gun-svg"><rect x="20" y="13" width="42" height="9" rx="2" fill="#0f172a"/><rect x="62" y="14.5" width="28" height="5" rx="2" fill="#1e293b"/><rect x="58" y="14" width="6" height="6" fill="#38bdf8"/><rect x="42" y="21" width="8" height="12" rx="1" transform="rotate(14 42 21)" fill="#334155"/><rect x="30" y="9" width="14" height="4" rx="1" fill="#38bdf8"/><rect x="6" y="13.5" width="15" height="7" rx="1" fill="#1e293b"/></svg>`,
  ares: `<svg viewBox="0 0 96 36" class="lol-gun-svg"><rect x="18" y="11" width="46" height="12" rx="2" fill="#3f3f46"/><rect x="64" y="13" width="26" height="5" rx="1" fill="#18181b"/><rect x="34" y="22" width="18" height="11" rx="2" fill="#facc15"/><rect x="6" y="13" width="13" height="9" rx="1" fill="#27272a"/></svg>`,
  odin: `<svg viewBox="0 0 96 36" class="lol-gun-svg"><rect x="14" y="10" width="48" height="14" rx="2" fill="#18181b"/><rect x="62" y="12" width="28" height="3.5" fill="#f97316"/><rect x="62" y="17" width="28" height="3.5" fill="#71717a"/><rect x="28" y="23" width="24" height="11" rx="2" fill="#f97316"/><rect x="4" y="12" width="11" height="10" rx="1" fill="#27272a"/></svg>`,
};

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

const _preloadedShopImgs = new Map();
let _shopImagesPreloaded = false;

export function preloadShopImages() {
  if (_shopImagesPreloaded) return _preloadedShopImgs;
  _shopImagesPreloaded = true;
  const urls = new Set();
  for (const it of ITEMS) {
    if (it?.img) urls.add(it.img);
  }
  for (const gun of WEAPON_LIST) {
    if (gun?.img) urls.add(gun.img);
  }
  for (const url of urls) {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    img.decode?.().catch(() => {});
    _preloadedShopImgs.set(url, img);
  }
  return _preloadedShopImgs;
}

export class ShopUI {
  constructor() {
    this.game = null;
    this.activeTab = 'all';
    this.roleFilter = 'all';
    this.statFilters = new Set();
    this.searchQuery = '';
    this.sortAsc = true;
    this.selectedOwnedSlot = null;
    this.selectedEntry = { kind: 'item', data: ITEM_MAP.trinity_force || ITEM_MAP.infinity_edge || ITEMS[0] };
    this._undoTimerId = null;
    this._railBuilt = false;
    this._railTileMap = new Map();
    this._allTileCache = new Map();
    this._setsTileCache = new Map();
    this._recCardCache = new Map();
    this._gunCardCache = new Map();
    this._prewarmed = false;
    preloadShopImages();
    this._bindEvents();
  }

  prewarm() {
    preloadShopImages();
    if (this._prewarmed) return;
    this._prewarmed = true;
    const recSet = new Set();
    this._renderLeftRail();
    for (const it of ITEMS) {
      if (!it.trinket && !it.elixir) {
        this._getCachedItemTile(this._allTileCache, it.id, it, recSet, it.tier === 'legendary');
      }
      this._getCachedRecCard(it, []);
    }
    for (const s of CLASS_SETS) {
      for (const id of s.items) {
        const it = ITEM_MAP[id];
        if (it) this._getCachedItemTile(this._setsTileCache, `${s.role}:${id}`, it, recSet, true);
      }
    }
    for (const gun of WEAPON_LIST) {
      this._getCachedGunCard(gun);
    }
    // Pre-populate #shop-grid with the default 'all' catalog so images are already attached in DOM
    const grid = document.getElementById('shop-grid');
    if (grid && grid.childElementCount === 0) {
      const cmpCost = (a, b) => a.cost - b.cost || a.name.localeCompare(b.name);
      const legendaries = ITEMS.filter((it) => !it.trinket && !it.elixir && it.tier === 'legendary').sort(cmpCost);
      const others = ITEMS.filter((it) => !it.trinket && !it.elixir && it.tier !== 'legendary').sort(cmpCost);
      if (legendaries.length) {
        const secL = document.createElement('div');
        secL.className = 'lol-item-grid';
        for (const it of legendaries) secL.appendChild(this._getCachedItemTile(this._allTileCache, it.id, it, recSet, true));
        grid.appendChild(secL);
      }
      if (others.length) {
        const hdr = document.createElement('div');
        hdr.className = 'lol-section-title divider';
        hdr.textContent = 'TRANG BỊ SỬ THI · THÀNH PHẦN · KHỞI ĐẦU';
        grid.appendChild(hdr);
        const secO = document.createElement('div');
        secO.className = 'lol-item-grid';
        for (const it of others) secO.appendChild(this._getCachedItemTile(this._allTileCache, it.id, it, recSet, false));
        grid.appendChild(secO);
      }
    }
  }

  _bindEvents() {
    const modal = document.getElementById('modal-shop');
    modal?.addEventListener('contextmenu', (e) => e.preventDefault());

    document.querySelectorAll('#shop-tabs .shop-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#shop-tabs .shop-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeTab = btn.dataset.tab;
        this.selectedOwnedSlot = null;
        this.render();
      });
    });

    const searchInput = document.getElementById('shop-search');
    searchInput?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value || '';
      if (this.activeTab === 'guns') {
        this.activeTab = 'all';
        this._syncTabHighlight();
      }
      this.render();
    });

    document.querySelectorAll('#shop-class-bar .lol-class-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#shop-class-bar .lol-class-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.roleFilter = btn.dataset.role;
        if (this.activeTab === 'guns') {
          this.activeTab = 'all';
          this._syncTabHighlight();
        }
        this.render();
      });
    });

    document.getElementById('btn-shop-sort')?.addEventListener('click', () => {
      this.sortAsc = !this.sortAsc;
      this.render();
    });

    document.querySelectorAll('#shop-stat-filters .lol-stat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.stat;
        if (st === 'clear') {
          this.statFilters.clear();
        } else if (this.statFilters.has(st)) {
          this.statFilters.delete(st);
        } else {
          this.statFilters.add(st);
        }
        document.querySelectorAll('#shop-stat-filters .lol-stat-btn').forEach((b) => {
          b.classList.toggle('active', this.statFilters.has(b.dataset.stat));
        });
        if (this.activeTab === 'guns') {
          this.activeTab = 'all';
          this._syncTabHighlight();
        }
        this.render();
      });
    });

    document.getElementById('btn-shop-undo')?.addEventListener('click', () => {
      const p = this.game?.localPlayer;
      if (p && this.game.undoLastPurchase(p)) {
        this.selectedOwnedSlot = null;
        this.render();
      }
    });

    document.getElementById('btn-shop-sell')?.addEventListener('click', () => {
      const p = this.game?.localPlayer;
      if (p && this.selectedOwnedSlot !== null && p.items[this.selectedOwnedSlot]) {
        if (this.game.sellItem(p, this.selectedOwnedSlot)) {
          this.selectedOwnedSlot = null;
          this.render();
        }
      }
    });

    document.getElementById('btn-shop-buy')?.addEventListener('click', () => {
      this._executeBuySelected();
    });
  }

  _syncTabHighlight() {
    document.querySelectorAll('#shop-tabs .shop-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === this.activeTab);
    });
  }

  init(game) {
    this.game = game;
    this.activeTab = 'all';
    this.roleFilter = 'all';
    this.statFilters.clear();
    this.searchQuery = '';
    this.selectedOwnedSlot = null;
    this.selectedEntry = { kind: 'item', data: ITEM_MAP.trinity_force || ITEM_MAP.infinity_edge || ITEMS[0] };
    this._syncTabHighlight();
    document.querySelectorAll('#shop-class-bar .lol-class-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.role === 'all');
    });
    document.querySelectorAll('#shop-stat-filters .lol-stat-btn').forEach((b) => {
      b.classList.remove('active');
    });
    if (this._undoTimerId) {
      clearInterval(this._undoTimerId);
      this._undoTimerId = null;
    }
    const sEl = document.getElementById('shop-search');
    if (sEl) sEl.value = '';
  }

  isOpen() {
    return !document.getElementById('modal-shop')?.classList.contains('hidden');
  }

  toggle() {
    if (this.isOpen()) this.close();
    else this.open();
  }

  open() {
    if (!this.game) return;
    this.prewarm();
    this.game.hud?.closeExpandedMap?.();
    if (document.pointerLockElement === this.game.canvas) document.exitPointerLock();
    document.getElementById('modal-shop')?.classList.remove('hidden');
    soundEngine.playShopOpen();
    if (!this._undoTimerId) {
      this._undoTimerId = setInterval(() => {
        if (!this.isOpen()) return;
        this._updateUndoButton();
      }, 100);
    }
    this.render();
  }

  close() {
    document.getElementById('modal-shop')?.classList.add('hidden');
    if (this._undoTimerId) {
      clearInterval(this._undoTimerId);
      this._undoTimerId = null;
    }
  }

  _tryPurchase(fn) {
    const g = this.game;
    const p = g?.localPlayer;
    if (!g || !p) return false;
    if (fn()) {
      this.render();
      return true;
    }
    if (!g.canShop(p)) {
      soundEngine.playShopError('out_of_fountain');
    } else {
      soundEngine.playShopError('no_gold');
    }
    return false;
  }

  _executeBuySelected() {
    const g = this.game;
    const p = g?.localPlayer;
    if (!p || !this.selectedEntry) return;
    if (this.selectedEntry.kind === 'gun') {
      this._tryPurchase(() => g.buyWeapon(p, this.selectedEntry.data.id));
    } else if (this.selectedEntry.kind === 'item') {
      this._tryPurchase(() => g.buyItem(p, this.selectedEntry.data.id));
    }
  }

  _selectItem(it) {
    this.selectedOwnedSlot = null;
    this.selectedEntry = { kind: 'item', data: it };
    this._renderRightPanel();
    this._renderOwnedSlots();
    this._highlightSelectedTiles();
  }

  _highlightSelectedTiles() {
    const selId = this.selectedEntry?.data?.id;
    document.querySelectorAll('#modal-shop [data-item-id]').forEach((el) => {
      el.classList.toggle('selected', el.dataset.itemId === selId);
    });
    document.querySelectorAll('#modal-shop [data-gun-id]').forEach((el) => {
      el.classList.toggle('selected', this.selectedEntry?.kind === 'gun' && el.dataset.gunId === selId);
    });
  }

  _makeItemTile(it, recSet, showStar = true) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'lol-item-tile';
    tile.dataset.itemId = it.id;
    tile.innerHTML = `
      <div class="lol-tile-frame">
        <img src="${it.img}" alt="${it.name}" decoding="async" />
        <span class="lol-rec-star hidden">★</span>
        <span class="lol-owned-dot hidden">✓</span>
      </div>
      <span class="lol-tile-price">${it.cost}</span>
    `;
    tile.addEventListener('click', () => this._selectItem(it));
    tile.addEventListener('dblclick', () => {
      const p = this.game?.localPlayer;
      if (p) this._tryPurchase(() => this.game?.buyItem(p, it.id));
    });
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const p = this.game?.localPlayer;
      if (p) this._tryPurchase(() => this.game?.buyItem(p, it.id));
    });
    this._syncItemTile(tile, it, recSet, showStar);
    return tile;
  }

  _syncItemTile(tile, it, recSet, showStar = true) {
    const p = this.game?.localPlayer;
    const { effectiveCost } = getEffectiveItemPurchase(it.id, p?.items || []);
    const isSelected = this.selectedEntry?.kind === 'item' && this.selectedEntry.data.id === it.id;
    const isRec = !!(showStar && recSet?.has(it.id));
    const isOwnedTrinket = !!(it.trinket && p?.trinket === it.id);
    tile.classList.toggle('selected', isSelected);
    tile.classList.toggle('has-discount', effectiveCost < it.cost && !it.trinket);
    tile.title = `${it.name} (${effectiveCost}g)\nChuột trái: Xem · Nhấp đúp / Chuột phải: Mua`;
    const starEl = tile.querySelector('.lol-rec-star');
    if (starEl) starEl.classList.toggle('hidden', !isRec);
    const dotEl = tile.querySelector('.lol-owned-dot');
    if (dotEl) dotEl.classList.toggle('hidden', !isOwnedTrinket);
    const priceEl = tile.querySelector('.lol-tile-price');
    if (priceEl && priceEl.textContent !== String(effectiveCost)) {
      priceEl.textContent = String(effectiveCost);
    }
    return tile;
  }

  _getCachedItemTile(cacheMap, cacheKey, it, recSet, showStar = true) {
    let tile = cacheMap.get(cacheKey);
    if (!tile) {
      tile = this._makeItemTile(it, recSet, showStar);
      cacheMap.set(cacheKey, tile);
    } else {
      this._syncItemTile(tile, it, recSet, showStar);
    }
    return tile;
  }

  _getCachedGunCard(gun) {
    let card = this._gunCardCache.get(gun.id);
    if (!card) {
      card = document.createElement('button');
      card.type = 'button';
      card.className = 'lol-gun-card';
      card.dataset.gunId = gun.id;
      card.innerHTML = `
        <div class="lol-gun-head">
          <span class="lol-gun-name">${gun.name}</span>
          <span class="lol-gun-badge"></span>
        </div>
        <div class="lol-gun-art"><img class="lol-gun-png" src="${gun.img}" alt="${gun.name}" decoding="async"/></div>
        <div class="lol-gun-meta"><b>${gun.type}</b> · Đạn ${gun.mag} · ${gun.fireRate}/s</div>
        <div class="lol-gun-desc">${gun.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.selectedOwnedSlot = null;
        this.selectedEntry = { kind: 'gun', data: gun };
        this._renderRightPanel();
        this._highlightSelectedTiles();
      });
      card.addEventListener('dblclick', () => {
        const p = this.game?.localPlayer;
        if (p) this._tryPurchase(() => this.game?.buyWeapon(p, gun.id));
      });
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const p = this.game?.localPlayer;
        if (p) this._tryPurchase(() => this.game?.buyWeapon(p, gun.id));
      });
      this._gunCardCache.set(gun.id, card);
    }
    const p = this.game?.localPlayer;
    const owned = !!p?.ownedGuns?.has(gun.id);
    const equipped = p?.gunId === gun.id;
    card.classList.toggle('equipped', equipped);
    const badge = card.querySelector('.lol-gun-badge');
    if (badge) {
      badge.className = `lol-gun-badge ${equipped ? 'active' : owned ? 'owned' : ''}`;
      badge.textContent = equipped ? 'ĐANG DÙNG' : owned ? 'ĐÃ SỞ HỮU' : `${gun.cost} 🪙`;
    }
    return card;
  }

  _getCachedRecCard(it, ownedItems = []) {
    let card = this._recCardCache.get(it.id);
    if (!card) {
      card = document.createElement('button');
      card.type = 'button';
      card.className = 'lol-rec-card';
      card.dataset.itemId = it.id;
      card.innerHTML = `
        <img src="${it.img}" alt="${it.name}" decoding="async"/>
        <div class="lol-rec-info">
          <div class="lol-rec-name">${it.name}</div>
          <div class="lol-rec-desc">${it.desc}</div>
        </div>
        <div class="lol-rec-cost">🪙 ${it.cost}</div>
      `;
      card.addEventListener('click', () => this._selectItem(it));
      card.addEventListener('dblclick', () => {
        const p = this.game?.localPlayer;
        if (p) this._tryPurchase(() => this.game?.buyItem(p, it.id));
      });
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const p = this.game?.localPlayer;
        if (p) this._tryPurchase(() => this.game?.buyItem(p, it.id));
      });
      this._recCardCache.set(it.id, card);
    }
    const { effectiveCost } = getEffectiveItemPurchase(it.id, ownedItems);
    const costEl = card.querySelector('.lol-rec-cost');
    if (costEl) costEl.textContent = `🪙 ${effectiveCost}`;
    return card;
  }

  _renderLeftRail() {
    const p = this.game?.localPlayer;
    const recSet = ROLE_RECOMMENDED[p?.agent?.role] || new Set();
    const cWrap = document.getElementById('shop-rail-consumables');
    const bWrap = document.getElementById('shop-rail-boots');

    if (!this._railBuilt) {
      this._railBuilt = true;
      if (cWrap) {
        cWrap.innerHTML = '';
        for (const id of LEFT_RAIL_CONSUMABLES) {
          if (!id || !ITEM_MAP[id]) {
            const sp = document.createElement('div');
            sp.className = 'lol-rail-spacer';
            cWrap.appendChild(sp);
          } else {
            const tile = this._getCachedItemTile(this._railTileMap, `c:${id}`, ITEM_MAP[id], recSet, false);
            cWrap.appendChild(tile);
          }
        }
      }
      if (bWrap) {
        bWrap.innerHTML = '';
        for (const id of LEFT_RAIL_BOOTS) {
          if (!id || !ITEM_MAP[id]) {
            const sp = document.createElement('div');
            sp.className = 'lol-rail-spacer';
            bWrap.appendChild(sp);
          } else {
            const tile = this._getCachedItemTile(this._railTileMap, `b:${id}`, ITEM_MAP[id], recSet, true);
            bWrap.appendChild(tile);
          }
        }
      }
      return;
    }

    for (const id of LEFT_RAIL_CONSUMABLES) {
      if (!id || !ITEM_MAP[id]) continue;
      const tile = this._railTileMap.get(`c:${id}`);
      if (tile) this._syncItemTile(tile, ITEM_MAP[id], recSet, false);
    }
    for (const id of LEFT_RAIL_BOOTS) {
      if (!id || !ITEM_MAP[id]) continue;
      const tile = this._railTileMap.get(`b:${id}`);
      if (tile) this._syncItemTile(tile, ITEM_MAP[id], recSet, true);
    }
  }

  _renderOwnedSlots() {
    const g = this.game;
    const p = g?.localPlayer;
    const wrap = document.getElementById('shop-owned-slots');
    if (!p || !wrap) return;
    const canShopNow = g.canShop(p);

    wrap.innerHTML = Array.from({ length: 6 }, (_, i) => {
      const it = ITEM_MAP[p.items[i]];
      const sel = this.selectedOwnedSlot === i;
      return `<button type="button" class="lol-inv-slot ${sel ? 'selected' : ''} ${it ? 'filled' : ''}" data-slot="${i}" ${it ? 'draggable="true"' : ''} title="${it ? `${it.name} · Kéo thả để đổi ô · Nhấp để chọn bán (+${Math.round(it.cost * 0.7)}g) · Chuột phải bán ngay` : 'Ô trang bị trống (thả trang bị vào đây)'}">${it ? `<img src="${it.img}" alt="${it.name}"/>` : ''}</button>`;
    }).join('');

    wrap.querySelectorAll('.lol-inv-slot').forEach((btn) => {
      const idx = Number(btn.dataset.slot);
      btn.addEventListener('click', () => {
        const it = ITEM_MAP[p.items[idx]];
        if (!it) return;
        this.selectedOwnedSlot = idx;
        this.selectedEntry = { kind: 'item', data: it };
        this._renderRightPanel();
        this._renderOwnedSlots();
        this._highlightSelectedTiles();
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (p.items[idx]) {
          this._tryPurchase(() => {
            if (!g.sellItem(p, idx)) return false;
            this.selectedOwnedSlot = null;
            return true;
          });
        }
      });
      btn.addEventListener('dragstart', (e) => {
        if (!p.items[idx]) { e.preventDefault(); return; }
        e.dataTransfer?.setData('text/plain', String(idx));
      });
      btn.addEventListener('dragover', (e) => {
        e.preventDefault();
        btn.classList.add('drag-over');
      });
      btn.addEventListener('dragleave', () => btn.classList.remove('drag-over'));
      btn.addEventListener('drop', (e) => {
        e.preventDefault();
        btn.classList.remove('drag-over');
        const fromIdx = Number(e.dataTransfer?.getData('text/plain'));
        if (!Number.isNaN(fromIdx) && fromIdx !== idx && g.swapItemSlots?.(p, fromIdx, idx)) {
          this.selectedOwnedSlot = idx;
          this.render();
        }
      });
    });

    const trinketBox = document.getElementById('shop-trinket-slot');
    if (trinketBox) {
      const tr = ITEM_MAP[p.trinket || 'stealth_ward'];
      trinketBox.innerHTML = tr ? `<img src="${tr.img}" alt="${tr.name}" title="${tr.name}"/>` : '';
    }

    const sellBtn = document.getElementById('btn-shop-sell');
    if (sellBtn) {
      const hasSel = this.selectedOwnedSlot !== null && !!p.items[this.selectedOwnedSlot];
      sellBtn.disabled = !canShopNow || !hasSel;
      const sellGold = hasSel ? Math.round((ITEM_MAP[p.items[this.selectedOwnedSlot]]?.cost || 0) * 0.7) : 0;
      sellBtn.textContent = hasSel ? `BÁN (+${sellGold})` : 'BÁN';
    }
  }

  render() {
    const g = this.game;
    const p = g?.localPlayer;
    if (!p) return;

    const canBuyHere = g.canShop(p);
    const statusEl = document.getElementById('shop-status-banner');
    if (statusEl) {
      statusEl.textContent = canBuyHere
        ? '✓ Đang ở Bệ Đá Cổ (hoặc chờ hồi sinh) — Chuột phải / Nhấp đúp để mua nhanh'
        : '⚠ Ngoài chiến trường — Biến về [B] để mua súng & trang bị!';
      statusEl.style.color = canBuyHere ? '#4ade80' : '#f87171';
    }

    this._updateUndoButton();

    const goldEl = document.getElementById('shop-gold-val');
    if (goldEl) goldEl.textContent = Math.floor(p.gold);

    this._renderLeftRail();
    this._renderCenterCatalog();
    this._renderOwnedSlots();
    this._renderRightPanel();
    this._highlightSelectedTiles();
  }

  _updateUndoButton() {
    const undoBtn = document.getElementById('btn-shop-undo');
    if (!undoBtn) return;
    const g = this.game;
    const p = g?.localPlayer;
    const canBuyHere = !!(g && p && g.canShop(p));
    const remMs = g && p ? g.getShopUndoRemainingMs(p) : 0;
    const active = canBuyHere && remMs > 0;
    undoBtn.disabled = !active;
    undoBtn.textContent = active ? `HOÀN TÁC (${(remMs / 1000).toFixed(1)}s)` : 'HOÀN TÁC';
  }

  _filterCatalogItems() {
    const p = this.game?.localPlayer;
    const recSet = ROLE_RECOMMENDED[p?.agent?.role] || new Set();
    const q = normText(this.searchQuery.trim());

    return ITEMS.filter((it) => {
      if (it.trinket || it.elixir) return false;
      if (q && !normText(it.name).includes(q) && !normText(it.desc).includes(q)) return false;
      if (this.roleFilter === 'recommended') {
        if (!recSet.has(it.id)) return false;
      } else if (this.roleFilter !== 'all') {
        if (!it.roles?.includes(this.roleFilter)) return false;
      }
      for (const sk of this.statFilters) {
        const fn = STAT_FILTERS[sk];
        if (fn && !fn(it.stats || {})) return false;
      }
      return true;
    });
  }

  _renderCenterCatalog() {
    const p = this.game?.localPlayer;
    const recSet = ROLE_RECOMMENDED[p?.agent?.role] || new Set();
    const grid = document.getElementById('shop-grid');
    if (!grid || !p) return;
    grid.innerHTML = '';

    if (this.activeTab === 'guns') {
      if (p.agent?.noGun) {
        const msg = document.createElement('div');
        msg.style.cssText = 'padding:28px 20px;text-align:center;color:#f87171;font-weight:700;font-size:15px;background:rgba(15,23,42,0.75);border:1px solid rgba(248,113,113,0.45);border-radius:10px;margin:16px;';
        msg.innerHTML = `🚫 <b>${p.agent.name}</b> sử dụng vũ khí cận chiến / độc quyền nên không mua súng.<br><span style="color:#cbd5e1;font-weight:400;font-size:13px">Hãy chọn các tab Trang bị Liên Minh Huyền Thoại để nâng cấp sức mạnh!</span>`;
        grid.appendChild(msg);
        return;
      }
      const gunGrid = document.createElement('div');
      gunGrid.className = 'lol-gun-grid';
      for (const gun of WEAPON_LIST) {
        gunGrid.appendChild(this._getCachedGunCard(gun));
      }
      grid.appendChild(gunGrid);
      if (!this.selectedEntry || this.selectedEntry.kind !== 'gun') {
        this.selectedEntry = { kind: 'gun', data: WEAPONS[p.gunId] || WEAPONS.spectre };
      }
      return;
    }

    if (this.activeTab === 'recommended') {
      const wrap = document.createElement('div');
      wrap.className = 'lol-rec-wrap';
      const groups = [
        { label: 'KHỞI ĐẦU & ĐI ĐƯỜNG', list: ITEMS.filter((it) => (it.tier === 'starter' || it.id === 'health_pot' || it.id === 'refillable_pot') && (!it.roles || it.roles.includes(p.agent.role))) },
        { label: 'GIÀY ĐỀ XUẤT', list: ITEMS.filter((it) => it.cat === 'boots' && it.tier === 'boots' && recSet.has(it.id)) },
        { label: `TRANG BỊ TRẤN PHÁI (${p.agent.role.toUpperCase()})`, list: ITEMS.filter((it) => it.tier === 'legendary' && recSet.has(it.id)) },
      ];
      for (const grp of groups) {
        if (!grp.list.length) continue;
        const sec = document.createElement('div');
        sec.className = 'lol-section';
        sec.innerHTML = `<div class="lol-section-title">${grp.label}</div>`;
        const row = document.createElement('div');
        row.className = 'lol-rec-cards';
        for (const it of grp.list) {
          row.appendChild(this._getCachedRecCard(it, p.items));
        }
        sec.appendChild(row);
        wrap.appendChild(sec);
      }
      grid.appendChild(wrap);
      return;
    }

    if (this.activeTab === 'sets') {
      const wrap = document.createElement('div');
      wrap.className = 'lol-sets-wrap';
      for (const s of CLASS_SETS) {
        const block = document.createElement('div');
        block.className = `lol-set-block ${s.role === p.agent.role ? 'mine' : ''}`;
        block.innerHTML = `<div class="lol-section-title">${s.title} ${s.role === p.agent.role ? '★' : ''}</div>`;
        const row = document.createElement('div');
        row.className = 'lol-item-grid';
        for (const id of s.items) {
          const it = ITEM_MAP[id];
          if (it) row.appendChild(this._getCachedItemTile(this._setsTileCache, `${s.role}:${id}`, it, recSet, true));
        }
        block.appendChild(row);
        wrap.appendChild(block);
      }
      grid.appendChild(wrap);
      return;
    }

    // Default tab: 'all' — exact dense LoL Shop grid!
    const filtered = this._filterCatalogItems();
    const cmpCost = (a, b) => (this.sortAsc ? a.cost - b.cost : b.cost - a.cost) || a.name.localeCompare(b.name);

    const legendaries = filtered.filter((it) => it.tier === 'legendary').sort(cmpCost);
    const others = filtered.filter((it) => it.tier !== 'legendary').sort(cmpCost);

    if (legendaries.length) {
      const secL = document.createElement('div');
      secL.className = 'lol-item-grid';
      for (const it of legendaries) secL.appendChild(this._getCachedItemTile(this._allTileCache, it.id, it, recSet, true));
      grid.appendChild(secL);
    }

    if (others.length) {
      const hdr = document.createElement('div');
      hdr.className = 'lol-section-title divider';
      hdr.textContent = 'TRANG BỊ SỬ THI · THÀNH PHẦN · KHỞI ĐẦU';
      grid.appendChild(hdr);
      const secO = document.createElement('div');
      secO.className = 'lol-item-grid';
      for (const it of others) secO.appendChild(this._getCachedItemTile(this._allTileCache, it.id, it, recSet, false));
      grid.appendChild(secO);
    }

    if (!legendaries.length && !others.length) {
      grid.innerHTML = '<div class="lol-empty-msg">Không tìm thấy trang bị phù hợp bộ lọc.</div>';
    }
  }

  _buildTreeNodeHtml(itemId, availableCounts, isRoot = false) {
    const it = ITEM_MAP[itemId];
    if (!it) return '';
    let ownedHere = false;
    if (!isRoot && (availableCounts.get(itemId) || 0) > 0) {
      availableCounts.set(itemId, availableCounts.get(itemId) - 1);
      ownedHere = true;
    }
    const children = isRoot || !ownedHere ? (it.from || []) : [];
    const displayCost = isRoot
      ? getEffectiveItemPurchase(itemId, this.game?.localPlayer?.items || []).effectiveCost
      : it.cost;

    let childrenHtml = '';
    if (children.length > 0) {
      const branches = children.map((cid) => `<li>${this._buildTreeNodeHtml(cid, new Map(availableCounts), false)}</li>`).join('');
      childrenHtml = `<ul class="${children.length === 1 ? 'single-child' : ''}">${branches}</ul>`;
    }

    return `
      <div class="tree-node-wrap">
        <button type="button" class="tree-node-btn ${isRoot ? 'root' : ''} ${ownedHere ? 'owned' : ''}" data-tree-id="${it.id}" title="${it.name} (${it.cost}g) · Nhấp để xem · Nhấp đúp/Chuột phải để mua">
          <img src="${it.img}" alt="${it.name}"/>
          ${ownedHere ? '<span class="tree-check">✓</span>' : ''}
          <span class="tree-cost">${ownedHere ? 'Đã có' : displayCost}</span>
        </button>
        ${childrenHtml}
      </div>
    `;
  }

  _renderRightPanel() {
    const g = this.game;
    const p = g?.localPlayer;
    if (!p || !this.selectedEntry) return;
    const canShopNow = g.canShop(p);

    const buildsIntoEl = document.getElementById('shop-builds-into');
    const treeEl = document.getElementById('shop-recipe-tree');
    const buyBtn = document.getElementById('btn-shop-buy');
    const inspectEl = document.getElementById('shop-inspect-content');

    if (this.selectedEntry.kind === 'gun') {
      const gun = this.selectedEntry.data;
      const owned = p.ownedGuns.has(gun.id);
      const equipped = p.gunId === gun.id;
      const canBuy = canShopNow && (owned || p.gold >= gun.cost);

      if (buildsIntoEl) {
        buildsIntoEl.innerHTML = Array.from({ length: 6 }, () => '<div class="lol-bi-slot empty"></div>').join('');
      }
      if (treeEl) {
        treeEl.innerHTML = `
          <div class="lol-gun-showcase">
            <img class="lol-gun-showcase-png" src="${gun.img}" alt="${gun.name}"/>
            <div class="lol-gun-showcase-cost">${equipped ? 'ĐANG TRANG BỊ' : owned ? 'MIỄN PHÍ' : `${gun.cost} VÀNG`}</div>
          </div>
        `;
      }
      if (buyBtn) {
        buyBtn.disabled = equipped || !canBuy;
        buyBtn.textContent = !canShopNow
          ? 'CHỈ MUA ĐƯỢC Ở BỆ ĐÁ CỔ'
          : equipped
            ? 'ĐANG TRANG BỊ'
            : owned
              ? 'TRANG BỊ SÚNG NÀY'
              : `MUA VẬT PHẨM (${gun.cost})`;
      }
      if (inspectEl) {
        inspectEl.innerHTML = `
          <div class="lol-inspect-head">
            <div class="lol-inspect-gun-thumb"><img class="lol-gun-thumb-png" src="${gun.img}" alt="${gun.name}"/></div>
            <div>
              <div class="lol-inspect-name">${gun.name}</div>
              <div class="lol-inspect-gold">🪙 ${gun.cost} · ${gun.type}</div>
            </div>
          </div>
          <div class="lol-inspect-stats">
            <div style="color:#fb923c">⚔ Sát thương gốc: <b>${gun.baseDmg} + ${Math.round(gun.adRatio * 100)}% AD</b> ${gun.pellets > 1 ? `× ${gun.pellets} viên` : ''}</div>
            <div style="color:#facc15">➶ Băng đạn: <b>${gun.mag}</b> · Tốc bắn: <b>${gun.fireRate}/s</b></div>
            <div style="color:#38bdf8">⌖ Tầm bắn: <b>${gun.range}m</b> · Nạp đạn: <b>${gun.reload}s</b></div>
          </div>
          <div class="lol-inspect-desc"><b style="color:#f0e6d2">Chi tiết:</b> ${gun.desc}</div>
        `;
      }
      return;
    }

    // Selected Item
    const it = this.selectedEntry.data;
    const { effectiveCost, consumedIndices } = getEffectiveItemPurchase(it.id, p.items);
    const canBuy = canShopNow && (it.trinket ? p.trinket !== it.id : (p.gold >= effectiveCost && (it.elixir || p.items.filter(Boolean).length - consumedIndices.length < 6)));

    if (buildsIntoEl) {
      const targets = getBuildsInto(it.id).slice(0, 6);
      buildsIntoEl.innerHTML = Array.from({ length: 6 }, (_, i) => {
        const up = targets[i];
        return up
          ? `<button type="button" class="lol-bi-slot filled" data-jump-id="${up.id}" title="${up.name} (${up.cost}g)"><img src="${up.img}" alt="${up.name}"/></button>`
          : '<div class="lol-bi-slot empty"></div>';
      }).join('');
      buildsIntoEl.querySelectorAll('[data-jump-id]').forEach((b) => {
        b.addEventListener('click', () => {
          const nextIt = ITEM_MAP[b.dataset.jumpId];
          if (nextIt) this._selectItem(nextIt);
        });
      });
    }

    if (treeEl) {
      const availCounts = new Map();
      for (const id of p.items) availCounts.set(id, (availCounts.get(id) || 0) + 1);
      treeEl.innerHTML = `<div class="lol-tree-canvas">${this._buildTreeNodeHtml(it.id, availCounts, true)}</div>`;
      treeEl.querySelectorAll('[data-tree-id]').forEach((btn) => {
        const tid = btn.dataset.treeId;
        btn.addEventListener('click', () => {
          if (tid !== it.id && ITEM_MAP[tid]) this._selectItem(ITEM_MAP[tid]);
        });
        btn.addEventListener('dblclick', () => {
          this._tryPurchase(() => g.buyItem(p, tid));
        });
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this._tryPurchase(() => g.buyItem(p, tid));
        });
      });
    }

    if (buyBtn) {
      buyBtn.disabled = !canBuy;
      if (!canShopNow) buyBtn.textContent = 'CHỈ MUA ĐƯỢC Ở BỆ ĐÁ CỔ';
      else if (it.trinket) buyBtn.textContent = p.trinket === it.id ? 'ĐANG TRANG BỊ PHỤ KIỆN' : 'TRANG BỊ MIỄN PHÍ';
      else if (effectiveCost < it.cost) buyBtn.textContent = `GHÉP VẬT PHẨM (${effectiveCost})`;
      else buyBtn.textContent = `MUA VẬT PHẨM (${effectiveCost})`;
    }

    if (inspectEl) {
      const statLines = [];
      const s = it.stats || {};
      for (const meta of STAT_META) {
        const v = s[meta.key];
        if (!v) continue;
        const valStr = meta.pct ? `${Math.round(v * 100)}%` : v;
        statLines.push(`<div class="lol-stat-line" style="color:${meta.color}"><span>${meta.icon}</span> <b>+${valStr}</b> ${meta.label}</div>`);
      }
      inspectEl.innerHTML = `
        <div class="lol-inspect-head">
          <img class="lol-inspect-icon" src="${it.img}" alt="${it.name}"/>
          <div>
            <div class="lol-inspect-name">${it.name}</div>
            <div class="lol-inspect-gold">🪙 ${effectiveCost}${effectiveCost < it.cost ? ` <s style="color:#64748b">${it.cost}</s>` : ''}</div>
          </div>
        </div>
        ${statLines.length ? `<div class="lol-inspect-stats">${statLines.join('')}</div>` : ''}
        <div class="lol-inspect-desc">${it.passiveName ? `<b style="color:#f0e6d2">${it.passiveName}:</b> ` : ''}${it.desc || ''}</div>
      `;
    }
  }
}
