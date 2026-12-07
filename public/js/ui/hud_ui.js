import * as THREE from 'three';
import { AGENTS, getAgentPortraitDataURL, renderAbilityIconHTML, preloadAbilityIcons } from '../config/agents.js';
import { WEAPONS } from '../config/weapons.js';
import { ITEM_MAP, SUMMONER_SPELLS } from '../config/items.js';
import { formatKeyCode } from '../config/keybinds.js';
import { MAP_HALF, BRUSH_ZONES } from '../engine/map.js';
import { xpNeededForLevel } from '../engine/stats.js';

const NON_VALORANT_AGENTS = new Set(['kirby', 'steve', 'mario', 'freddy']);
const isValorantAgent = (agent) => !!agent && !agent.isCrossover && !NON_VALORANT_AGENTS.has(agent.id);

export class HudUI {
  constructor(settings) {
    this.settings = settings;
    this.game = null;
    this.chatIsAll = false;
    this.annTimeout = null;
    this._killSkullTimer = null;
    this.worldBars = new Map();
    this._projVec = new THREE.Vector3();
    this._lastItemsSig = null;
    this._lastTrinket = '';
    this._lastTeamSig = '';
    this._lastAllySig = null;
    this._lastEnemySig = null;
    this._lastBuffSig = '';
    this._lastObjSig = '';
    this._hitTarget = null;
    this._hitTargetUntil = 0;
    document.getElementById('hit-target-hp')?.classList.add('hidden');
    this._lastMinimapDraw = 0;
    this._miniAvatarImgs = new Map();
    this._expandedMapPingType = 'default';
    this._mapTargeting = null;
    preloadAbilityIcons();
    this._bindDomEvents();
  }

  _bindDomEvents() {
    document.getElementById('btn-hud-shop')?.addEventListener('click', () => this.game?.shop.toggle());
    document.getElementById('hud-ward-slot')?.addEventListener('click', () => {
      if (this.game?.localPlayer) this.game.tryPlaceWard(this.game.localPlayer);
    });
    document.getElementById('hud-recall-slot')?.addEventListener('click', () => {
      if (this.game?.localPlayer) this.game.startRecall(this.game.localPlayer);
    });

    const chatInput = document.getElementById('chat-input');
    chatInput?.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        const text = chatInput.value.trim();
        if (text && this.game?.localPlayer) {
          if (text.startsWith('/') && this.game.handleChatCommand(text)) {
            chatInput.value = '';
            this.closeChat();
            return;
          }
          const p = this.game.localPlayer;
          const ch = this.chatIsAll ? 'All' : 'Team';
          this.addChatMessage(p.agent.name, text, ch, p.team);
          if (this.game.network?.roomId) {
            this.game.network.send({
              type: 'chat_msg',
              senderName: `${p.name} (${p.agent.name})`,
              text,
              channel: ch,
              team: p.team,
            });
          }
        }
        chatInput.value = '';
        this.closeChat();
      }
    });

    document.querySelectorAll('#practice-toolbar button').forEach((btn) => {
      btn.addEventListener('click', () => this.game?.practiceAction(btn.dataset.pt));
    });

    document.getElementById('pt-agent-select')?.addEventListener('change', (e) => {
      if (this.game && e.target.value) {
        this.game.switchLocalChampion(e.target.value);
      }
    });

    // Click on minimap or expanded center map to ping location directly (True North-up: -Z=Top, +Z=Bottom!)
    const bindMapCanvasPing = (canvasEl, useSelectedMode = false) => {
      const canvasToWorld = (ev, el) => {
        const rect = el.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
        return {
          wx: nx * (MAP_HALF * 2) - MAP_HALF,
          wz: ny * (MAP_HALF * 2) - MAP_HALF,
        };
      };

      canvasEl?.addEventListener('click', (e) => {
        const g = this.game;
        const p = g?.localPlayer;
        if (!p) return;
        const { wx, wz } = canvasToWorld(e, e.currentTarget);
        if (useSelectedMode && this._mapTargeting) {
          const mt = this._mapTargeting;
          const dist = Math.hypot(wx - p.pos.x, wz - p.pos.z);
          if (dist > mt.radius) {
            mt.outOfRangeWarnUntil = performance.now() + 900;
            this._syncExpandedMapHeader();
            this._drawMapToCanvas(e.currentTarget);
            return;
          }
          const slotKey = mt.slotKey;
          this.closeExpandedMap();
          g.abilities.castAbility(p, slotKey, false, {
            fromMapTarget: true,
            targetPos: { x: wx, z: wz },
          });
          if (g.running && !g.shop?.isOpen?.() && !this.isChatOpen()) {
            try {
              Promise.resolve(g.canvas.requestPointerLock?.()).catch(() => {});
            } catch (_) {}
          }
          return;
        }
        const fallbackType = useSelectedMode ? (this._expandedMapPingType || 'default') : 'default';
        const pingType = e.altKey ? 'missing' : e.ctrlKey ? 'omw' : e.shiftKey ? 'assist' : fallbackType;
        g.triggerPingAt(p, wx, wz, pingType);
        if (useSelectedMode) this._renderMinimap();
      });
      canvasEl?.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const g = this.game;
        if (!g?.localPlayer) return;
        if (useSelectedMode && this._mapTargeting) {
          this.closeExpandedMap();
          return;
        }
        const { wx, wz } = canvasToWorld(e, e.currentTarget);
        g.triggerPingAt(g.localPlayer, wx, wz, 'danger');
        if (useSelectedMode) this._renderMinimap();
      });
      if (useSelectedMode) {
        canvasEl?.addEventListener('mousemove', (e) => {
          if (!this._mapTargeting) return;
          const { wx, wz } = canvasToWorld(e, e.currentTarget);
          this._mapTargeting.hoverWorld = { x: wx, z: wz };
          this._drawMapToCanvas(e.currentTarget);
        });
        canvasEl?.addEventListener('mouseleave', () => {
          if (!this._mapTargeting) return;
          this._mapTargeting.hoverWorld = null;
          this._drawMapToCanvas(canvasEl);
        });
      }
    };
    bindMapCanvasPing(document.getElementById('minimap-canvas'), false);
    bindMapCanvasPing(document.getElementById('expanded-minimap-canvas'), true);

    document.getElementById('btn-close-expanded-map')?.addEventListener('click', () => this.closeExpandedMap());
    document.getElementById('expanded-map-overlay')?.addEventListener('click', (e) => {
      if (e.target?.id === 'expanded-map-overlay') this.closeExpandedMap();
    });
    document.getElementById('expanded-map-overlay')?.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this._mapTargeting) this.closeExpandedMap();
    });
    document.querySelectorAll('#expanded-map-ping-bar .expanded-ping-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._expandedMapPingType = btn.dataset.ping || 'default';
        document.querySelectorAll('#expanded-map-ping-bar .expanded-ping-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });
  }

  isExpandedMapOpen() {
    const ov = document.getElementById('expanded-map-overlay');
    return !!ov && !ov.classList.contains('hidden');
  }

  isMapTargeting(slotKey = null) {
    return !!this._mapTargeting && (!slotKey || this._mapTargeting.slotKey === slotKey);
  }

  _syncExpandedMapHeader() {
    const titleEl = document.querySelector('#expanded-map-overlay .expanded-map-title');
    const pingBar = document.getElementById('expanded-map-ping-bar');
    const hintEl = document.querySelector('#expanded-map-overlay .expanded-map-hint');
    const mt = this._mapTargeting;
    if (mt) {
      if (pingBar) pingBar.classList.add('hidden');
      if (titleEl) {
        const abName = mt.ab?.name || (mt.kind === 'teleport' ? 'Từ Cõi Bóng Tối' : 'Smoke');
        titleEl.textContent = mt.kind === 'teleport'
          ? `💀 ${abName.toUpperCase()} · CHỌN VỊ TRÍ DỊCH CHUYỂN (BÁN KÍNH ${mt.radius}M)`
          : `☁️ ${abName.toUpperCase()} · CHỌN VỊ TRÍ THẢ SMOKE (BÁN KÍNH ${mt.radius}M)`;
      }
      if (hintEl) {
        const warn = mt.outOfRangeWarnUntil && performance.now() < mt.outOfRangeWarnUntil;
        hintEl.textContent = warn
          ? `⚠ Ngoài phạm vi ${mt.radius}m! Hãy nhấp bên trong vòng trắng (hoặc Chuột phải / [ESC] để hủy)`
          : `Chuột trái trong vòng trắng: Xác nhận (${mt.radius}m) · Chuột phải / [ESC]: Hủy không mất tích trữ`;
        hintEl.style.color = warn ? '#f87171' : '';
      }
    } else {
      if (pingBar) pingBar.classList.remove('hidden');
      if (titleEl) titleEl.textContent = '🗺️ BẢN ĐỒ CHIẾN THUẬT · NHẤP CHUỘT ĐỂ PING';
      if (hintEl) {
        hintEl.textContent = 'Chuột trái: Ping loại đang chọn · Chuột phải: Nguy hiểm · [M] / [ESC]: Đóng bản đồ';
        hintEl.style.color = '';
      }
    }
  }

  openMapTargeting({ slotKey, ab, kind, radius = 60, color = 0x38bdf8 }) {
    const g = this.game;
    if (g?.shop?.isOpen?.()) g.shop.close();
    if (this.isChatOpen()) this.closeChat();
    g?._cancelPingWheel?.();
    if (g && document.pointerLockElement === g.canvas) {
      try { document.exitPointerLock(); } catch (_) {}
    }
    this._mapTargeting = {
      slotKey,
      ab,
      kind,
      radius,
      color,
      hoverWorld: null,
      outOfRangeWarnUntil: 0,
    };
    this.openExpandedMap();
  }

  openExpandedMap() {
    const ov = document.getElementById('expanded-map-overlay');
    if (!ov) return;
    ov.classList.remove('hidden');
    document.getElementById('pointer-lock-banner')?.classList.add('hidden');
    const g = this.game;
    if (g) {
      g.keysDown?.clear?.();
      g.mouseDownLeft = false;
      g.mouseDownRight = false;
      g.fireHoldTime = 0;
    }
    this._syncExpandedMapHeader();
    const expCanvas = document.getElementById('expanded-minimap-canvas');
    if (expCanvas) this._drawMapToCanvas(expCanvas);
  }

  closeExpandedMap() {
    this._mapTargeting = null;
    this._syncExpandedMapHeader();
    const ov = document.getElementById('expanded-map-overlay');
    if (!ov) return;
    ov.classList.add('hidden');
    const g = this.game;
    if (g?.running && document.pointerLockElement !== g.canvas && !g.shop?.isOpen?.() && !this.isChatOpen()) {
      document.getElementById('pointer-lock-banner')?.classList.remove('hidden');
    }
  }

  init(game) {
    this.game = game;
    this.closeExpandedMap();
    this.hideKillSkullBanner();
    this.worldBars.clear();
    this._lastItemsSig = null;
    this._lastTrinket = '';
    this._lastTeamSig = '';
    this._lastAllySig = null;
    this._lastEnemySig = null;
    const allyPortraits = document.getElementById('hud-ally-portraits');
    if (allyPortraits) allyPortraits.innerHTML = '';
    const enemyPortraits = document.getElementById('hud-enemy-portraits');
    if (enemyPortraits) enemyPortraits.innerHTML = '';
    this._lastBuffSig = '';
    this._lastObjSig = '';
    this._hitTarget = null;
    this._hitTargetUntil = 0;
    document.getElementById('hit-target-hp')?.classList.add('hidden');
    const sovaBarInit = document.getElementById('sova-bow-bar');
    if (sovaBarInit) sovaBarInit.style.display = 'none';
    const worldLayer = document.getElementById('world-ui-layer');
    if (worldLayer) worldLayer.innerHTML = '';

    const p = game.localPlayer;
    if (!p) return;

    document.getElementById('practice-toolbar')?.classList.toggle('hidden', game.mode !== 'practice');
    const ptSelect = document.getElementById('pt-agent-select');
    if (ptSelect && ptSelect.options.length === 0) {
      ptSelect.innerHTML = AGENTS.map((a) => `<option value="${a.id}">${a.name} (${a.origin})</option>`).join('');
    }
    if (ptSelect) ptSelect.value = p.agent.id;
    const chInit = document.getElementById('crosshair-wrap');
    if (chInit) chInit.style.display = '';

    document.getElementById('hud-portrait').src = getAgentPortraitDataURL(p.agent);
    document.getElementById('hud-champ-name').textContent = p.agent.name;
    document.getElementById('hud-passive-icon').innerHTML = renderAbilityIconHTML(p.agent.passive.icon, p.agent.passive.name);
    const hudPassiveEl = document.getElementById('hud-passive');
    if (hudPassiveEl) {
      hudPassiveEl.title = `${p.agent.passive.name}: ${p.agent.passive.desc}`;
      hudPassiveEl.onmouseenter = () => this._showTooltip(p.agent.passive.name, p.agent.passive.desc, p.agent.passive.icon);
      hudPassiveEl.onmouseleave = () => this._hideTooltip();
    }

    const mapTag = (game.mapId || 'summoners_rift').replace(/_/g, ' ').toUpperCase();
    const modeLbl = game.mode === 'online'
      ? `TRẬN TÙY CHỌN TRỰC TUYẾN · ${mapTag}`
      : game.mode === 'practice'
        ? `PHÒNG TẬP · ${mapTag}`
        : `5V5 ĐẤU VỚI MÁY · ${mapTag}`;
    document.getElementById('hud-mode-tag').textContent = modeLbl;

    const abWrap = document.getElementById('hud-abilities-container');
    abWrap.innerHTML = '';
    const kb = this.settings.keybinds;
    const keyLabels = { C: formatKeyCode(kb.abilityC), Q: formatKeyCode(kb.abilityQ), E: formatKeyCode(kb.abilityE), X: formatKeyCode(kb.abilityX) };

    for (const key of ['C', 'Q', 'E', 'X']) {
      const ab = p.agent.abilities[key];
      const slot = document.createElement('div');
      slot.className = 'ability-slot';
      slot.id = `hud-ab-${key}`;
      slot.innerHTML = `
        <button class="ab-lvl-btn hidden" data-lvl="${key}">+</button>
        <div class="ab-duration-ring" id="ab-dur-${key}"></div>
        <span class="ab-icon">${renderAbilityIconHTML(ab.icon, ab.name)}</span>
        <span class="ab-mana" id="ab-mana-${key}"></span>
        <span class="ab-charges-badge hidden" id="ab-charges-${key}"></span>
        <span class="ab-key">${keyLabels[key]}</span>
        <div class="ab-pips" id="ab-pips-${key}"></div>
        <div class="cd-mask" id="ab-cd-${key}"></div>
      `;
      slot.addEventListener('mouseenter', () => this._showTooltip(ab.name, ab.desc, ab.icon));
      slot.addEventListener('mouseleave', () => this._hideTooltip());
      slot.querySelector('.ab-lvl-btn').addEventListener('click', (ev) => {
        ev.stopPropagation();
        game.levelUpSkill(p, key);
      });
      abWrap.appendChild(slot);
    }

    const sf = SUMMONER_SPELLS[p.spellF] || SUMMONER_SPELLS.flash;
    const sg = SUMMONER_SPELLS[p.spellG] || SUMMONER_SPELLS.ignite;
    document.querySelector('#hud-spell-f .sp-icon').textContent = sf.icon;
    document.querySelector('#hud-spell-g .sp-icon').textContent = sg.icon;
    document.getElementById('key-spell-f').textContent = formatKeyCode(kb.spellF);
    document.getElementById('key-spell-g').textContent = formatKeyCode(kb.spellG);
    document.getElementById('key-ward').textContent = formatKeyCode(kb.ward);
    document.getElementById('key-recall').textContent = formatKeyCode(kb.recall);
    document.getElementById('key-shop').textContent = formatKeyCode(kb.shop);

    const chatBox = document.getElementById('chat-messages');
    if (chatBox) chatBox.innerHTML = '';
  }

  _showTooltip(title, desc, icon = null) {
    const tt = document.getElementById('hud-tooltip');
    if (!tt) return;
    const iconHtml = icon
      ? `<span class="hud-tooltip-icon-wrap">${renderAbilityIconHTML(icon, title, 'hud-tooltip-icon')}</span>`
      : '';
    tt.innerHTML = `<div class="hud-tooltip-head">${iconHtml}<b style="color:#f0e6d2">${title}</b></div><div style="margin-top:4px;color:#cbd5e1">${desc}</div>`;
    tt.classList.remove('hidden');
  }

  _hideTooltip() {
    document.getElementById('hud-tooltip')?.classList.add('hidden');
  }

  isChatOpen() {
    return !document.getElementById('chat-input-row')?.classList.contains('hidden');
  }

  openChat(isAll = false) {
    this.chatIsAll = isAll;
    document.getElementById('chat-channel-badge').textContent = isAll ? '[All]' : '[Team]';
    document.getElementById('chat-input-row')?.classList.remove('hidden');
    document.getElementById('chat-input')?.focus();
  }

  closeChat() {
    document.getElementById('chat-input-row')?.classList.add('hidden');
  }

  addChatMessage(sender, text, channel = 'Team', team = 'blue') {
    const box = document.getElementById('chat-messages');
    if (!box) return;
    const row = document.createElement('div');
    row.className = 'chat-line';
    const col = channel === 'Info' ? '#facc15' : team === 'blue' ? '#38bdf8' : '#fb7185';
    row.innerHTML = `<span style="color:${col};font-weight:700">[${channel}] ${sender}:</span> ${this._escapeHtml(text)}`;
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  _escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  showAnnouncement(title, sub = '', killerAgent = null, victimAgent = null) {
    const box = document.getElementById('hud-announcement');
    if (!box) return;
    document.getElementById('ann-title').textContent = title;
    document.getElementById('ann-sub').textContent = sub;
    const kImg = document.getElementById('ann-killer-img');
    const vImg = document.getElementById('ann-victim-img');
    if (kImg) {
      if (killerAgent) { kImg.src = getAgentPortraitDataURL(killerAgent); kImg.classList.remove('hidden'); }
      else kImg.classList.add('hidden');
    }
    if (vImg) {
      if (victimAgent) { vImg.src = getAgentPortraitDataURL(victimAgent); vImg.classList.remove('hidden'); }
      else vImg.classList.add('hidden');
    }
    box.classList.remove('hidden');
    clearTimeout(this.annTimeout);
    this.annTimeout = setTimeout(() => box.classList.add('hidden'), 4200);
  }

  showKillSkullBanner(agent, multiKillCount = 1) {
    if (!isValorantAgent(agent)) return;
    const el = document.getElementById('hud-kill-skull');
    if (!el) return;
    clearTimeout(this._killSkullTimer);
    el.dataset.multiKill = String(multiKillCount || 1);
    el.classList.remove('hidden', 'show');
    void el.offsetWidth;
    el.classList.add('show');
    this._killSkullTimer = setTimeout(() => {
      this.hideKillSkullBanner();
    }, 2400);
  }

  hideKillSkullBanner() {
    clearTimeout(this._killSkullTimer);
    this._killSkullTimer = null;
    const el = document.getElementById('hud-kill-skull');
    if (!el) return;
    el.classList.remove('show');
    el.classList.add('hidden');
  }

  addKillFeed(killer, victim, team) {
    const feed = document.getElementById('hud-kill-feed');
    if (!feed) return;
    const row = document.createElement('div');
    row.className = 'kf-row';
    row.style.borderRightColor = team === 'blue' ? '#0ac8b9' : '#e84057';
    row.innerHTML = `<b>${killer}</b> 🔫 <span style="color:#cbd5e1">${victim}</span>`;
    feed.prepend(row);
    while (feed.children.length > 5) feed.lastChild.remove();
    setTimeout(() => row.remove(), 8000);
  }

  triggerHitmarker(crit) {
    const hm = document.getElementById('hitmarker');
    if (!hm) return;
    hm.classList.toggle('crit', !!crit);
    hm.classList.add('show');
    clearTimeout(this._hmTimer);
    this._hmTimer = setTimeout(() => hm.classList.remove('show'), 110);
  }

  spawnDamagePopup(worldPos, textOrOpts, color = '#fff') {
    if (worldPos && this.game?.isPositionVisibleToLocalViewer && !this.game.isPositionVisibleToLocalViewer(worldPos.x, worldPos.z, worldPos.y ?? 0)) {
      return;
    }
    const layer = document.getElementById('world-ui-layer');
    if (!layer || !this.game) return;
    const v = new THREE.Vector3(worldPos.x, worldPos.y + 2.2, worldPos.z).project(this.game.camera);
    if (v.z > 1) return;
    const x = (v.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    const typeCol = (t) => (t === 'magic' ? '#a855f7' : t === 'true' ? '#ffffff' : '#ef4444');

    if (typeof textOrOpts === 'object' && textOrOpts !== null) {
      const { amount, dmgType = 'physical', crit = false, adaptiveColor = null, label = '', onHits = [] } = textOrOpts;
      const row = document.createElement('div');
      row.className = 'dmg-popup-row';
      row.style.left = `${x}px`;
      row.style.top = `${y}px`;
      for (const oh of onHits) {
        if (!oh || !(oh.amount > 0)) continue;
        const s = document.createElement('span');
        s.className = 'dmg-popup-onhit';
        s.style.color = typeCol(oh.dmgType);
        s.textContent = `+${Math.round(oh.amount)}`;
        row.appendChild(s);
      }
      const main = document.createElement('span');
      main.className = `dmg-popup-main ${crit ? 'crit-big' : ''}`;
      main.style.color = crit ? (adaptiveColor || typeCol(dmgType)) : typeCol(dmgType);
      if (label) {
        main.textContent = label;
      } else if (crit) {
        main.innerHTML = `<svg class="crit-burst-icon" viewBox="0 0 28 28" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#dc2626"/><stop offset="55%" stop-color="#f97316"/><stop offset="100%" stop-color="#fde047"/></linearGradient></defs><path d="M5 24 L2 14 L10 17 L6 5 L15 13 L18 2 L20 13 L27 8 L22 18 L27 24 Z" fill="url(#cg)" stroke="#450a0a" stroke-width="1.6" stroke-linejoin="round"/></svg>${amount}`;
      } else {
        main.textContent = `${amount}`;
      }
      row.appendChild(main);
      layer.appendChild(row);
      setTimeout(() => row.remove(), 820);
      return;
    }

    const el = document.createElement('div');
    el.className = 'dmg-popup';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color;
    el.textContent = textOrOpts;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 820);
  }

  update() {
    const g = this.game;
    const p = g?.localPlayer;
    if (!p) return;
    const now = g.time;

    if (this._mapTargeting && (!p.alive || p.knockup || (p.stunUntil || 0) > now || (p.suppressUntil || 0) > now)) {
      this.closeExpandedMap();
    }

    const mins = String(Math.floor(now / 60)).padStart(2, '0');
    const secs = String(Math.floor(now % 60)).padStart(2, '0');
    document.getElementById('hud-match-time').textContent = `${mins}:${secs}`;
    document.getElementById('hud-blue-kills').textContent = g.blueKills;
    document.getElementById('hud-red-kills').textContent = g.redKills;
    const scoreFrame = document.getElementById('val-score-frame');
    if (scoreFrame) scoreFrame.classList.toggle('is-red-team', p.team === 'red');
    document.getElementById('hud-fps').textContent = `${g.fpsCounter.fps} FPS`;
    const ping = g.network?.pingMs || 0;
    const humanCount = g.champions.filter((c) => !c.isBot).length;
    const mapTag = (g.mapId || 'summoners_rift').replace(/_/g, ' ').toUpperCase();
    document.getElementById('hud-room-tag').textContent = g.roomId
      ? `PHÒNG ${g.roomId} · ${mapTag} / ${humanCount} NGƯỜI CHƠI / ${ping} ms`
      : `OFFLINE 5V5 · ${mapTag} / ${g.champions.length} TƯỚNG`;

    // Damage Direction Arc
    const arc = document.getElementById('dmg-dir-arc');
    if (arc) {
      if (now - g.lastDamageTime < 1.1) {
        arc.classList.remove('hidden');
        const deg = (g.lastDamageAngle * 180) / Math.PI;
        arc.style.transform = `rotate(${deg}deg)`;
        arc.style.opacity = String(Math.max(0, 1 - (now - g.lastDamageTime) / 1.1));
      } else {
        arc.classList.add('hidden');
      }
    }

    // Iso Duel banner
    const isoBox = document.getElementById('hud-iso-duel');
    if (g.abilities.isoDuel) {
      const d = g.abilities.isoDuel;
      const cName = d.caster?.agent?.name || d.caster?.name || 'Iso';
      const tName = d.target?.agent?.name || d.target?.name || 'Hình nhân';
      isoBox.textContent = `KILL CONTRACT / ${cName} vs ${tName} / ${Math.max(0, d.until - now).toFixed(1)}s / KHÓA TOÀN BỘ CHIÊU`;
      isoBox.classList.remove('hidden');
    } else {
      isoBox.classList.add('hidden');
    }

    // Turret aggro warning + Active Buffs + Objective timers
    const turWarn = document.getElementById('turret-aggro-warn');
    if (turWarn) {
      turWarn.classList.toggle('hidden', !g.entities?.localTargetedByTurret);
    }

    const buffsBar = document.getElementById('hud-buffs-bar');
    if (buffsBar) {
      const tags = [];
      if ((p.blueBuffUntil || 0) > now) tags.push(`<span class="buff-badge">🔵 Bùa Xanh ${Math.ceil(p.blueBuffUntil - now)}s</span>`);
      if ((p.redBuffUntil || 0) > now) tags.push(`<span class="buff-badge red">🔴 Bùa Đỏ ${Math.ceil(p.redBuffUntil - now)}s</span>`);
      if ((p.baronUntil || 0) > now) tags.push(`<span class="buff-badge baron">🟣 Baron ${Math.ceil(p.baronUntil - now)}s</span>`);
      if ((p.drakeStacks || 0) > 0) tags.push(`<span class="buff-badge drake">🐉 Rồng ×${p.drakeStacks}</span>`);
      for (const b of p.buffs || []) {
        if (b.elixirId && b.until > now) {
          tags.push(`<span class="buff-badge elixir">🧪 ${b.name} ${Math.ceil(b.until - now)}s</span>`);
        }
      }
      const sig = tags.join('');
      if (sig !== this._lastBuffSig) {
        this._lastBuffSig = sig;
        buffsBar.innerHTML = sig;
      }
    }

    const objTimers = document.getElementById('hud-obj-timers');
    if (objTimers && g.entities?.camps) {
      const drake = g.entities.camps.find((c) => c.type === 'drake');
      const baron = g.entities.camps.find((c) => c.type === 'baron');
      const fmtClock = (sec) => {
        const m = Math.floor(sec / 60);
        const s = String(sec % 60).padStart(2, '0');
        return m > 0 ? `${m}:${s}` : `${sec}s`;
      };
      const fmtObj = (camp, icon, lbl, cls) => {
        if (!camp) return '';
        if (camp.type === 'drake' && g.drakeRetired) return `<span class="obj-timer-pill ${cls} dead">${icon} ${lbl}: Hết</span>`;
        if (camp.alive) return `<span class="obj-timer-pill ${cls}">${icon} ${lbl}: Sẵn sàng</span>`;
        const rem = Math.max(0, Math.ceil((camp.respawnAt || 0) - now));
        return `<span class="obj-timer-pill ${cls} dead">${icon} ${lbl}: ${fmtClock(rem)}</span>`;
      };
      const oSig = fmtObj(drake, '🐉', 'Rồng', '') + fmtObj(baron, '👾', 'Baron', 'baron');
      if (oSig !== this._lastObjSig) {
        this._lastObjSig = oSig;
        objTimers.innerHTML = oSig;
      }
    }

    // Brush Stealth / 3s Attack Reveal badge
    const brushPill = document.getElementById('brush-status-pill');
    const brushText = document.getElementById('brush-status-text');
    const revLeft = Math.max(p.revealedUntil || 0, p.brushRevealedUntil || 0) - now;
    if (revLeft > 0 && (p.brushId || p.skillStealthUntil > now)) {
      brushPill.classList.remove('hidden');
      brushPill.classList.add('revealed');
      brushText.textContent = `BỊ LỘ VỊ TRÍ (${revLeft.toFixed(1)}s)`;
    } else if (p.brushId || p.skillStealthUntil > now) {
      brushPill.classList.remove('hidden', 'revealed');
      brushText.textContent = p.skillStealthUntil > now ? 'TÀNG HÌNH KỸ NĂNG' : 'TÀNG HÌNH TRONG BỤI CỎ';
    } else {
      brushPill.classList.add('hidden');
    }

    const recWrap = document.getElementById('recall-bar-wrap');
    if (p.recallTimer > 0) {
      recWrap.classList.remove('hidden');
      document.getElementById('recall-secs').textContent = p.recallTimer.toFixed(1);
      document.getElementById('recall-fill').style.width = `${((6 - p.recallTimer) / 6) * 100}%`;
    } else {
      recWrap.classList.add('hidden');
    }

    const skyeWrap = document.getElementById('skye-channel-bar-wrap');
    if (skyeWrap) {
      if (p.alive && p.skyeHealChannel?.active) {
        const sc = p.skyeHealChannel;
        skyeWrap.classList.remove('hidden');
        document.getElementById('skye-channel-secs').textContent = sc.remaining.toFixed(1);
        document.getElementById('skye-channel-pool').textContent = `${Math.round(sc.poolRemaining)}`;
        document.getElementById('skye-channel-fill').style.width = `${Math.max(0, Math.min(100, (sc.remaining / Math.max(0.1, sc.maxDur)) * 100))}%`;
      } else {
        skyeWrap.classList.add('hidden');
      }
    }

    const deathOv = document.getElementById('death-overlay');
    if (!p.alive) {
      deathOv.classList.remove('hidden');
      document.getElementById('death-secs').textContent = Math.max(0, Math.ceil((p.respawnAt || now) - now));
    } else {
      deathOv.classList.add('hidden');
    }

    const st = p.stats;
    document.getElementById('st-ad').textContent = st.ad;
    document.getElementById('st-ap').textContent = st.ap;
    document.getElementById('st-as').textContent = st.attackSpeed.toFixed(2);
    document.getElementById('st-crit').textContent = `${Math.round(st.critChance * 100)}%`;
    document.getElementById('st-arm').textContent = st.armor;
    document.getElementById('st-mr').textContent = st.mr;
    document.getElementById('st-ms').textContent = st.moveSpeed;
    document.getElementById('st-ah').textContent = st.abilityHaste;

    document.getElementById('hud-level').textContent = p.level;
    const sh = Math.max(0, p.shield || 0);
    const denom = Math.max(1, p.maxHp, p.hp + sh);
    const hpPct = (p.hp / denom) * 100;
    const shPct = (sh / denom) * 100;
    document.getElementById('hud-hp-fill').style.width = `${hpPct}%`;
    document.getElementById('hud-shield-fill').style.left = `${hpPct}%`;
    document.getElementById('hud-shield-fill').style.width = `${shPct}%`;
    document.getElementById('hud-hp-text').textContent = `${Math.round(p.hp)} / ${p.maxHp}` + (p.shield > 0 ? ` (+${Math.round(p.shield)})` : '');
    const hpRegenEl = document.getElementById('hud-hp-regen');
    if (hpRegenEl) hpRegenEl.textContent = `+${(st.hpRegen || 0).toFixed(1)}`;
    const mpFill = document.getElementById('hud-mp-fill');
    if (mpFill) {
      mpFill.style.width = `${(p.mp / p.maxMp) * 100}%`;
      mpFill.classList.toggle('energy-bar', !!p.agent?.usesEnergy);
    }
    document.getElementById('hud-mp-text').textContent = p.agent?.usesEnergy
      ? `NỘI NĂNG ${Math.round(p.mp)} / ${p.maxMp}`
      : `${Math.round(p.mp)} / ${p.maxMp}`;
    const mpRegenEl = document.getElementById('hud-mp-regen');
    if (mpRegenEl) mpRegenEl.textContent = p.maxMp > 0 ? `+${(st.mpRegen || 0).toFixed(1)}` : '';
    const needXp = xpNeededForLevel(p.level);
    const xpRatio = needXp === Infinity ? 1 : Math.max(0, Math.min(1, p.xp / needXp));
    document.getElementById('hud-xp-fill').style.width = `${xpRatio * 100}%`;
    const xpArc = document.getElementById('hud-xp-arc');
    if (xpArc) {
      xpArc.style.strokeDashoffset = (188.5 * (1 - xpRatio)).toFixed(2);
    }

    const spBanner = document.getElementById('skill-points-banner');
    spBanner.classList.toggle('hidden', p.skillPoints <= 0);
    document.getElementById('sp-count').textContent = p.skillPoints;

    for (const key of ['C', 'Q', 'E', 'X']) {
      const ab = p.agent.abilities[key];
      const rank = p.skillRanks[key] || 0;
      const slot = document.getElementById(`hud-ab-${key}`);
      const lvlBtn = slot.querySelector('.ab-lvl-btn');
      lvlBtn.classList.toggle('hidden', !g.canLevelSkill(p, key));
      slot.classList.toggle('unlearned', rank <= 0);
      const isChamberUltSlot = key === 'X' && !!p.chamberUlt?.active;
      const isJettUltSlot = key === 'X' && !!p.jettUlt?.active;
      const isChamberQSlot = key === 'Q' && !!p.chamberQActive;
      const isSovaUltSlot = key === 'X' && !!p.sovaUlt?.active;
      const isNeonSprint = p.agent?.id === 'neon' && ((key === 'E' && !!p.neonSprintActive) || (key === 'X' && (p.neonUltUntil || 0) > now));
      const isFreddyQ = p.agent?.id === 'freddy' && key === 'Q' && (p.freddyQUntil || 0) > now;
      const isFreddyX = p.agent?.id === 'freddy' && key === 'X' && (p.freddyXUntil || 0) > now;
      const isDuelLocked = !!g.abilities?.isUnitInIsoDuel?.(p);
      const isLockedActive = !isDuelLocked && (isFreddyQ || isFreddyX);
      slot.classList.toggle('skill-locked', isDuelLocked);
      const isYoruDormantC = p.agent?.id === 'yoru' && key === 'C' && !!g.abilities.hasDormantYoruClone?.(p.id, key);
      const isSkyeChannelC = p.agent?.id === 'skye' && key === 'C' && !!p.skyeHealChannel?.active;
      const isEquipped = p.equippedAbility?.slotKey === key && !isSovaUltSlot && !isSkyeChannelC;
      const isRecast = isChamberUltSlot || isJettUltSlot || isChamberQSlot || isSovaUltSlot || isNeonSprint || isLockedActive || isYoruDormantC || isSkyeChannelC || g.abilities.hasActiveAnchor(p.id, key);
      slot.classList.toggle('recast-active', isRecast);
      slot.classList.toggle('locked-active', isLockedActive);
      slot.classList.toggle('equipped', isEquipped);
      const manaCost = rank > 0 ? ab.mana[rank - 1] : ab.mana[0];
      slot.classList.toggle('no-mana', rank > 0 && p.mp < manaCost && !isRecast);
      document.getElementById(`ab-mana-${key}`).textContent = isChamberUltSlot
        ? `${p.chamberUlt.ammo}v`
        : isJettUltSlot
          ? `${p.jettUlt.knives}d`
          : isChamberQSlot
            ? `${p.abilityCharges?.Q?.cur ?? 0}/8`
            : isSovaUltSlot
              ? `${p.sovaUlt.shots}v`
              : (isLockedActive || isDuelLocked)
                ? 'KHÓA'
                : isSkyeChannelC
                  ? `${p.skyeHealChannel.remaining.toFixed(1)}s`
                  : isYoruDormantC
                    ? 'THẢ'
                    : isEquipped
                      ? 'CHUỘT'
                      : isRecast
                        ? 'ĐANG'
                        : (manaCost > 0 ? manaCost : '');

      const durRing = document.getElementById(`ab-dur-${key}`);
      if (durRing) {
        const eff = p.activeAbilityEffects?.[key];
        const hasFiniteDur = eff && eff.dur > 0 && eff.until > now;
        const hasIndefiniteActive =
          (key === 'Q' && isChamberQSlot) ||
          (key === 'X' && (isChamberUltSlot || isJettUltSlot || (p.agent?.id === 'raze' && !!p.razeUlt?.active))) ||
          (key === 'E' && isNeonSprint) ||
          (p.agent?.id === 'steve' && ((key === 'C' && !!p.steveRodActive) || (key === 'E' && !!p.steveAppleActive)));
        if (hasFiniteDur) {
          const elapsed01 = Math.max(0, Math.min(1, (now - eff.start) / eff.dur));
          const elapsedDeg = Math.round(elapsed01 * 360);
          durRing.classList.add('active');
          durRing.style.setProperty('--dur-elapsed-deg', `${elapsedDeg}deg`);
        } else if (hasIndefiniteActive) {
          durRing.classList.add('active');
          durRing.style.setProperty('--dur-elapsed-deg', '0deg');
        } else {
          durRing.classList.remove('active');
        }
      }

      const pips = document.getElementById(`ab-pips-${key}`);
      if (pips.childElementCount !== ab.maxRank) {
        pips.innerHTML = Array.from({ length: ab.maxRank }, (_, i) => `<span class="ab-pip ${i < rank ? 'on' : ''}"></span>`).join('');
      } else {
        Array.from(pips.children).forEach((el, i) => el.classList.toggle('on', i < rank));
      }

      const ch = p.abilityCharges?.[key];
      const chBadge = document.getElementById(`ab-charges-${key}`);
      const mask = document.getElementById(`ab-cd-${key}`);
      if (ch && ch.max > 1 && rank > 0) {
        slot.classList.toggle('no-charges', ch.cur <= 0);
        if (chBadge) {
          chBadge.classList.remove('hidden');
          chBadge.textContent = String(ch.cur);
        }
        if (ch.cur < ch.max && ch.rechargeDur > 0 && (!isRecast || isChamberQSlot)) {
          const cdRem = Math.max(0, (ch.rechargeStart + ch.rechargeDur) - now);
          const fracRem = Math.max(0, Math.min(1, cdRem / ch.rechargeDur));
          const deg = Math.round(fracRem * 360);
          mask.classList.add('active', 'radial');
          mask.style.setProperty('--cd-deg', `${deg}deg`);
          mask.textContent = ch.cur <= 0 ? (cdRem >= 10 ? Math.ceil(cdRem) : cdRem.toFixed(1)) : '';
        } else {
          mask.classList.remove('active', 'radial');
        }
      } else {
        slot.classList.remove('no-charges');
        if (chBadge) chBadge.classList.add('hidden');
        mask.classList.remove('radial');
        const cdRem = (p.cooldowns[key] || 0) - now;
        if (cdRem > 0 && !isRecast) {
          mask.classList.add('active');
          mask.textContent = cdRem >= 10 ? Math.ceil(cdRem) : cdRem.toFixed(1);
        } else {
          mask.classList.remove('active');
        }
      }
    }

    const spellsDuelLocked = !!g.abilities?.isUnitInIsoDuel?.(p);
    for (const [k, id] of [['spell_F', 'hud-spell-f'], ['spell_G', 'hud-spell-g'], ['ward', 'hud-ward-slot']]) {
      if (k !== 'ward') document.getElementById(id)?.classList.toggle('skill-locked', spellsDuelLocked);
      const rem = (p.cooldowns[k] || 0) - now;
      const mask = document.querySelector(`#${id} .cd-mask`);
      if (mask) {
        mask.classList.toggle('active', rem > 0);
        mask.textContent = rem > 0 ? Math.ceil(rem) : '';
      }
    }

    // Items & Trinket diffed (prevents 60fps DOM flicker)
    this._updateHitTargetHp();
    document.getElementById('hud-gold').textContent = Math.floor(p.gold);
    const trinketId = p.trinket || 'stealth_ward';
    if (trinketId !== this._lastTrinket) {
      this._lastTrinket = trinketId;
      const tImg = document.getElementById('hud-trinket-img');
      const tItem = ITEM_MAP[trinketId];
      if (tImg && tItem) {
        tImg.src = tItem.img;
        tImg.alt = tItem.name;
      }
      const wardSlot = document.getElementById('hud-ward-slot');
      if (wardSlot && tItem) {
        wardSlot.title = `${tItem.name} [${formatKeyCode(this.settings.keybinds.ward)}]`;
      }
    }
    const itemsSig = p.items.map((x) => x || '').join(',');
    if (itemsSig !== this._lastItemsSig) {
      this._lastItemsSig = itemsSig;
      const itemsGrid = document.getElementById('hud-items-grid');
      itemsGrid.innerHTML = Array.from({ length: 6 }, (_, i) => {
        const it = ITEM_MAP[p.items[i]];
        return `<div class="hud-item-slot ${it ? 'has-item' : ''}" data-slot="${i}" ${it ? 'draggable="true"' : ''}>${it ? `<img class="item-icon-img hud" src="${it.img}" alt="${it.name}"/>` : ''}<div class="item-cd-ring"></div><span class="item-cd-txt"></span><span class="item-charges"></span><small>${i + 1}</small></div>`;
      }).join('');
      itemsGrid.querySelectorAll('.hud-item-slot').forEach((slotEl) => {
        const idx = Number(slotEl.dataset.slot);
        const it = ITEM_MAP[p.items[idx]];
        slotEl.addEventListener('dragstart', (e) => {
          if (!p.items[idx]) { e.preventDefault(); return; }
          e.dataTransfer?.setData('text/plain', String(idx));
        });
        slotEl.addEventListener('dragover', (e) => {
          e.preventDefault();
          slotEl.classList.add('drag-over');
        });
        slotEl.addEventListener('dragleave', () => slotEl.classList.remove('drag-over'));
        slotEl.addEventListener('drop', (e) => {
          e.preventDefault();
          slotEl.classList.remove('drag-over');
          const fromIdx = Number(e.dataTransfer?.getData('text/plain'));
          if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
            g.swapItemSlots?.(p, fromIdx, idx);
          }
        });
        if (!it) return;
        slotEl.addEventListener('click', () => g.useActiveItem(p, idx));
        slotEl.addEventListener('mouseenter', () => {
          const statSummary = Object.entries(it.stats || {})
            .map(([k, v]) => `+${v <= 1 && (k.includes('Pct') || k === 'attackSpeed' || k === 'critChance' || k === 'lifeSteal' || k === 'omnivamp' || k === 'critDmg') ? `${Math.round(v * 100)}%` : v} ${k}`)
            .join(' · ');
          this._showTooltip(`${it.name} (${it.cost}🪙)`, `${statSummary ? `<div style="color:#facc15;font-size:11px;margin-bottom:3px">${statSummary}</div>` : ''}${it.desc || ''} <div style="color:#94a3b8;font-size:10px;margin-top:4px">(Kéo thả để đổi vị trí ô)</div>`);
        });
        slotEl.addEventListener('mouseleave', () => this._hideTooltip());
      });
    }
    const itemsGridSlots = document.querySelectorAll('#hud-items-grid .hud-item-slot');
    itemsGridSlots.forEach((slotEl) => {
      const idx = Number(slotEl.dataset.slot);
      const itemId = p.items[idx];
      const it = ITEM_MAP[itemId];
      const cdRing = slotEl.querySelector('.item-cd-ring');
      const cdTxt = slotEl.querySelector('.item-cd-txt');
      const chBadge = slotEl.querySelector('.item-charges');
      if (!it) {
        slotEl.classList.remove('item-on-cd', 'item-depleted');
        if (cdTxt) cdTxt.textContent = '';
        if (chBadge) chBadge.textContent = '';
        return;
      }
      if (itemId === 'refillable_pot') {
        const ch = typeof p.refillableCharges === 'number' ? p.refillableCharges : 2;
        slotEl.classList.remove('item-on-cd');
        slotEl.classList.toggle('item-depleted', ch <= 0);
        if (cdTxt) cdTxt.textContent = '';
        if (chBadge) chBadge.textContent = String(ch);
        return;
      }
      slotEl.classList.remove('item-depleted');
      if (chBadge) chBadge.textContent = '';
      const cdKey = `item_${itemId}`;
      const cdUntil = itemId === 'sterak' ? Math.max(p.cooldowns[cdKey] || 0, p.sterakCdUntil || 0) : (p.cooldowns[cdKey] || 0);
      const rem = cdUntil - now;
      if (rem > 0) {
        const dur = p.cooldowns[`${cdKey}_dur`] || it.cd || 60;
        const deg = Math.max(0, Math.min(360, Math.round((rem / Math.max(1, dur)) * 360)));
        slotEl.classList.add('item-on-cd');
        if (cdRing) cdRing.style.setProperty('--cd-deg', `${deg}deg`);
        if (cdTxt) cdTxt.textContent = `${Math.ceil(rem)}`;
      } else {
        slotEl.classList.remove('item-on-cd');
        if (cdTxt) cdTxt.textContent = '';
      }
    });

    const isChamberUlt = !!p.chamberUlt?.active;
    const isJettUlt = !!p.jettUlt?.active;
    const isChamberQ = !!p.chamberQActive && !isChamberUlt;
    const isNeonUlt = (p.neonUltUntil || 0) > now;
    const isNeonSprint = !!p.neonSprintActive && !isNeonUlt;
    const isEquippedAb = !!p.equippedAbility;
    const isNoGun = !!p.agent?.noGun && !isChamberUlt && !isChamberQ && !isJettUlt;
    const gun = WEAPONS[p.gunId || 'spectre'];
    const chWrap = document.getElementById('crosshair-wrap');
    const isChamberScoped = isChamberUlt && g.mouseDownRight && !g.shop.isOpen() && !this.isChatOpen();
    if (chWrap) chWrap.style.display = isChamberScoped ? 'none' : '';
    const gunImg = document.getElementById('hud-gun-img');
    const sovaUltActive = !!(p.alive && p.sovaUlt?.active);
    let sovaBowBar = document.getElementById('sova-bow-bar');
    if (sovaUltActive && !sovaBowBar) {
      const card = document.getElementById('hud-weapon-card') || document.querySelector('.hud-weapon-panel') || document.getElementById('hud-reload-hint')?.parentElement;
      if (card) {
        sovaBowBar = document.createElement('div');
        sovaBowBar.id = 'sova-bow-bar';
        sovaBowBar.style.cssText = 'width:100%;height:5px;background:rgba(15,23,42,0.85);border:1px solid rgba(56,189,248,0.45);border-radius:3px;overflow:hidden;margin:2px 0;display:none;';
        sovaBowBar.innerHTML = '<div id="sova-bow-fill" style="height:100%;width:0%;background:linear-gradient(90deg,#38bdf8,#facc15);transition:none;"></div>';
        const hintEl = document.getElementById('hud-reload-hint');
        if (hintEl && hintEl.parentElement === card) card.insertBefore(sovaBowBar, hintEl);
        else card.appendChild(sovaBowBar);
      }
    }
    if (sovaBowBar) {
      if (sovaUltActive) {
        sovaBowBar.style.display = 'block';
        const drawDur = p.sovaUlt.drawDuration || 1.0;
        const drawFrac = p.sovaUlt.drawing ? Math.min(1, Math.max(0, (now - p.sovaUlt.drawStart) / drawDur)) : 0;
        const fillEl = document.getElementById('sova-bow-fill');
        if (fillEl) fillEl.style.width = `${Math.round(drawFrac * 100)}%`;
      } else {
        sovaBowBar.style.display = 'none';
      }
    }
    if (isEquippedAb) {
      if (gunImg) gunImg.style.display = 'none';
      const isSkyeChanneling = !!p.equippedAbility.isSkyeHeal && !!p.skyeHealChannel?.active;
      document.getElementById('hud-gun-type').textContent = isSkyeChanneling ? 'ĐANG VẬN SỨC HỒI MÁU' : 'ĐANG TRANG BỊ KỸ NĂNG';
      document.getElementById('hud-gun-name').textContent = p.equippedAbility.ab?.name?.split('(')[0]?.trim() || 'KỸ NĂNG';
      if (isSkyeChanneling) {
        document.getElementById('hud-ammo-cur').textContent = `${p.skyeHealChannel.remaining.toFixed(1)}s`;
        document.getElementById('hud-ammo-max').textContent = `${p.skyeHealChannel.maxDur.toFixed(1)}s`;
      } else {
        document.getElementById('hud-ammo-cur').textContent = p.sovaUlt?.active ? p.sovaUlt.shots : '1';
        document.getElementById('hud-ammo-max').textContent = p.sovaUlt?.active ? p.sovaUlt.maxShots : '1';
      }
      let sovaHint = 'Giữ/Nhấn Chuột trái để bắn cung · Phím chiêu để cất';
      if (p.sovaUlt?.active) {
        const drawDur = p.sovaUlt.drawDuration || 1.0;
        const drawElap = p.sovaUlt.drawing ? Math.min(drawDur, Math.max(0, now - p.sovaUlt.drawStart)) : 0;
        sovaHint = p.sovaUlt.drawing
          ? `ĐANG GIƯƠNG CUNG... ${drawElap.toFixed(1)}s/${drawDur.toFixed(1)}s (${p.sovaUlt.shots}/${p.sovaUlt.maxShots})`
          : `Chuột trái: Giương cung 1.0s (${p.sovaUlt.shots}/${p.sovaUlt.maxShots} phát)`;
      }
      document.getElementById('hud-reload-hint').textContent = p.equippedAbility.isSovaBow
        ? sovaHint
        : isSkyeChanneling
          ? 'Đang hồi máu đồng minh... Thả Chuột trái để dừng'
          : p.equippedAbility.isSkyeHeal
            ? 'Giữ Chuột trái để hồi máu · Nhấn [C] hoặc Đổi súng để cất'
            : p.equippedAbility.isYoruClone
              ? 'Chuột trái: Thả chạy ngay · Chuột phải: Đặt tại chỗ ([C] thả)'
              : (p.agent?.id === 'yoru' && p.equippedAbility.slotKey === 'E')
                ? 'Chuột trái: Phóng cầu · Chuột phải: Đặt cầu tại chỗ'
                : 'Nhấn Chuột trái để thi triển · Nhấn lại phím chiêu để cất';
    } else if (isNeonUlt) {
      if (gunImg) gunImg.style.display = 'none';
      document.getElementById('hud-gun-type').textContent = 'CHIÊU CUỐI QUÁ TẢI';
      document.getElementById('hud-gun-name').textContent = 'TIA SÉT OVERDRIVE';
      document.getElementById('hud-ammo-cur').textContent = Math.round(p.mp);
      document.getElementById('hud-ammo-max').textContent = p.maxMp;
      document.getElementById('hud-reload-hint').textContent = 'Giữ Chuột trái bắn tia laze tay phải · Chuột phải Lướt';
    } else if (isNeonSprint) {
      if (gunImg) gunImg.style.display = 'none';
      document.getElementById('hud-gun-type').textContent = 'TĂNG TỐC (+40% MS)';
      document.getElementById('hud-gun-name').textContent = 'CHẠY NƯỚC RÚT';
      document.getElementById('hud-ammo-cur').textContent = Math.round(p.mp);
      document.getElementById('hud-ammo-max').textContent = p.maxMp;
      document.getElementById('hud-reload-hint').textContent = 'Chuột phải: Lướt 13m (-5 nội năng, hồi 3s)';
    } else if (isJettUlt) {
      if (gunImg) gunImg.style.display = 'none';
      document.getElementById('hud-gun-type').textContent = 'CHIÊU CUỐI · BÃO KIẾM';
      document.getElementById('hud-gun-name').textContent = 'PHI TIÊU JETT';
      document.getElementById('hud-ammo-cur').textContent = p.jettUlt.knives;
      document.getElementById('hud-ammo-max').textContent = p.jettUlt.maxKnives;
      document.getElementById('hud-reload-hint').textContent = 'Trái: Phóng 1 dao · Phải: Phóng toàn bộ dao';
    } else if (isChamberUlt) {
      if (gunImg) gunImg.style.display = 'none';
      document.getElementById('hud-gun-type').textContent = 'SÚNG BẮN TỈA CHIÊU CUỐI';
      document.getElementById('hud-gun-name').textContent = 'TOUR DE FORCE';
      document.getElementById('hud-ammo-cur').textContent = p.chamberUlt.ammo;
      document.getElementById('hud-ammo-max').textContent = p.chamberUlt.maxAmmo;
      document.getElementById('hud-reload-hint').textContent = 'Trái: Bắn · Chuột phải: Ống ngắm Zoom x3';
    } else if (isChamberQ) {
      if (gunImg) gunImg.style.display = 'none';
      document.getElementById('hud-gun-type').textContent = 'VŨ KHÍ ĐỘC QUYỀN · TAY PHẢI';
      document.getElementById('hud-gun-name').textContent = 'HEADHUNTER';
      document.getElementById('hud-ammo-cur').textContent = p.abilityCharges?.Q?.cur ?? 0;
      document.getElementById('hud-ammo-max').textContent = p.abilityCharges?.Q?.max ?? 8;
      document.getElementById('hud-reload-hint').textContent = 'Trái: Bắn chuẩn · Phải: Ngắm ADS · [Q] Cất súng';
    } else if (isNoGun) {
      if (p.agent.id === 'freddy') {
        if (gunImg) {
          gunImg.style.display = '';
          if (gunImg.dataset.gunId !== 'freddy_claw') {
            gunImg.dataset.gunId = 'freddy_claw';
            gunImg.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 44'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%23d97706'/%3E%3Cstop offset='1' stop-color='%2378350f'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='2' y='2' width='92' height='40' rx='8' fill='%231c1917' stroke='%23f59e0b' stroke-width='2'/%3E%3Cpath d='M16 32 Q34 10 58 8 Q44 17 24 34 Z' fill='%23ffffff' opacity='0.95'/%3E%3Cpath d='M28 35 Q48 13 72 11 Q56 21 36 37 Z' fill='%23fef3c7'/%3E%3Cpath d='M42 36 Q62 17 82 15 Q68 24 50 38 Z' fill='%23ffffff' opacity='0.92'/%3E%3Ccircle cx='17' cy='15' r='5' fill='url(%23g)'/%3E%3C/svg%3E";
            gunImg.alt = 'Freddy Animatronic Claws';
          }
        }
        document.getElementById('hud-gun-type').textContent = 'ANIMATRONIC · CẬN CHIẾN';
        document.getElementById('hud-gun-name').textContent = 'MÓNG VUỐT FREDDY';
        document.getElementById('hud-ammo-cur').textContent = '∞';
        document.getElementById('hud-ammo-max').textContent = '∞';
        document.getElementById('hud-reload-hint').textContent = 'Trái: Cào cận chiến · [Q] Vết Cào 3 Nhát Trắng';
      } else {
        if (gunImg) gunImg.style.display = 'none';
        document.getElementById('hud-gun-type').textContent = p.agent.weaponMode === 'kirby_orb' ? 'Bắn đạn hồng' : 'Cận chiến (Không súng)';
        document.getElementById('hud-gun-name').textContent = p.agent.weaponLabel || p.agent.name;
        document.getElementById('hud-ammo-cur').textContent = '∞';
        document.getElementById('hud-ammo-max').textContent = '∞';
        document.getElementById('hud-reload-hint').textContent = p.agent.weaponMode === 'kirby_orb' ? 'Trái: Bắn' : 'Trái: Cận chiến';
      }
    } else {
      if (gunImg) {
        gunImg.style.display = '';
        if (gun.img && gunImg.dataset.gunId !== gun.id) {
          gunImg.dataset.gunId = gun.id;
          gunImg.src = gun.img;
          gunImg.alt = gun.name;
        }
      }
      document.getElementById('hud-gun-type').textContent = gun.type;
      document.getElementById('hud-gun-name').textContent = gun.name;
      document.getElementById('hud-ammo-cur').textContent = p.ammo;
      document.getElementById('hud-ammo-max').textContent = p.maxAmmo;
      document.getElementById('hud-reload-hint').textContent = p.reloadingUntil > now
        ? `ĐANG NẠP ĐẠN... ${(p.reloadingUntil - now).toFixed(1)}s`
        : gun.noAds
          ? `[${formatKeyCode(this.settings.keybinds.reload)}] Nạp · Trái Bắn`
          : `[${formatKeyCode(this.settings.keybinds.reload)}] Nạp · Trái Bắn · Phải ADS`;
    }

    // R1: Valorant Top Bar Ally (left teal) & Enemy (right red) portraits diffed + in-place HP updates
    const allies = g.champions.filter((c) => c.team === p.team);
    const enemies = g.champions.filter((c) => c.team !== p.team);
    const renderWingPortraits = (containerId, list, sigKey) => {
      const wrap = document.getElementById(containerId);
      if (!wrap) return;
      const sig = list.map((c) => `${c.id}:${c.agent.id}:${c.isLocalPlayer ? 1 : 0}`).join('|');
      if (sig !== this[sigKey]) {
        this[sigKey] = sig;
        wrap.innerHTML = list.map((c) => `<div class="val-champ-tile ${c.isLocalPlayer ? 'is-local' : ''}" data-cid="${c.id}" title="${c.agent.name} (${c.name})">
          <div class="val-champ-avatar-wrap">
            <img src="${getAgentPortraitDataURL(c.agent)}" alt="${c.agent.name}"/>
            <div class="val-dead hidden"></div>
          </div>
          <div class="val-hp-capsule"><div class="val-hp-fill" style="width:100%"></div></div>
        </div>`).join('');
      }
      for (const c of list) {
        const tile = wrap.querySelector(`[data-cid="${c.id}"]`);
        if (!tile) continue;
        tile.classList.toggle('is-dead', !c.alive);
        const bar = tile.querySelector('.val-hp-fill');
        if (bar) bar.style.width = `${Math.max(0, Math.min(100, (c.hp / Math.max(1, c.maxHp)) * 100))}%`;
        const dead = tile.querySelector('.val-dead');
        if (dead) {
          if (!c.alive) {
            dead.classList.remove('hidden');
            dead.textContent = Math.max(1, Math.ceil((c.respawnAt || now) - now));
          } else {
            dead.classList.add('hidden');
          }
        }
      }
    };
    renderWingPortraits('hud-ally-portraits', allies, '_lastAllySig');
    renderWingPortraits('hud-enemy-portraits', enemies, '_lastEnemySig');
    const teamBars = document.getElementById('hud-team-bars');
    if (teamBars && teamBars.childElementCount > 0) teamBars.innerHTML = '';

    const nowMs = performance.now();
    if (nowMs - this._lastMinimapDraw >= 50) {
      this._lastMinimapDraw = nowMs;
      this._renderMinimap();
    }
    this._updateWorldHealthBars();
  }

  _getMiniAvatarImg(agent) {
    if (!agent) return null;
    let img = this._miniAvatarImgs.get(agent.id);
    if (!img) {
      img = new Image();
      img.src = getAgentPortraitDataURL(agent);
      this._miniAvatarImgs.set(agent.id, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  _renderMinimap() {
    const miniCanvas = document.getElementById('minimap-canvas');
    if (miniCanvas) this._drawMapToCanvas(miniCanvas);
    if (this.isExpandedMapOpen()) {
      const expCanvas = document.getElementById('expanded-minimap-canvas');
      if (expCanvas) this._drawMapToCanvas(expCanvas);
    }
  }

  _getTeleportDotColor(agent, abColor = null) {
    const byAgent = {
      omen: '#818cf8',
      yoru: '#3b82f6',
      chamber: '#f59e0b',
      phoenix: '#f97316',
      tejo: '#f59e0b',
      veto: '#a855f7',
      waylay: '#fde047',
    };
    if (agent?.id && byAgent[agent.id]) return byAgent[agent.id];
    const num = abColor ?? agent?.colors?.accent ?? agent?.colors?.primary ?? 0x38bdf8;
    return '#' + (num & 0xffffff).toString(16).padStart(6, '0');
  }

  _collectLocalTeleportDots(g, p) {
    const dots = [];
    const abSys = g?.abilities;
    if (!abSys || !p) return dots;
    const now = g.time;

    for (const anc of abSys.anchors?.values?.() || []) {
      if (anc && anc.owner === p && anc.until > now) {
        dots.push({ x: anc.x, z: anc.z, color: this._getTeleportDotColor(p.agent, anc.color) });
      }
    }
    for (const tp of abSys.pendingTeleports || []) {
      if (tp && tp.unit === p) {
        dots.push({ x: tp.tx, z: tp.tz, color: this._getTeleportDotColor(p.agent, tp.color) });
      }
    }
    if (p.alive && p.equippedAbility) {
      const eqKind = p.equippedAbility.ab?.kind;
      if (eqKind === 'anchor_tp') {
        let ax, az;
        if (p.agent?.id === 'waylay') {
          ax = p.pos.x;
          az = p.pos.z;
        } else if (p.agent?.id === 'tejo' || p.equippedAbility.p?.aimGroundPlace) {
          const gp = abSys._aimGroundPoint(p, p.equippedAbility.p?.range || 24);
          ax = gp.x;
          az = gp.z;
        } else {
          const dir = abSys._forwardDir(p);
          ax = Math.max(-115, Math.min(115, p.pos.x + dir.x * 2.0));
          az = Math.max(-115, Math.min(115, p.pos.z + dir.z * 2.0));
        }
        dots.push({ x: ax, z: az, color: this._getTeleportDotColor(p.agent, p.equippedAbility.color) });
      } else if (eqKind === 'blink') {
        const dir = abSys._forwardDir(p);
        const dest = abSys._computeSafeBlinkPos(p, dir.x, dir.z, p.equippedAbility.p?.range || 18);
        dots.push({ x: dest.x, z: dest.z, color: this._getTeleportDotColor(p.agent, p.equippedAbility.color) });
      }
    }
    if (this._mapTargeting?.kind === 'teleport' && this._mapTargeting.hoverWorld) {
      const hw = this._mapTargeting.hoverWorld;
      if (Math.hypot(hw.x - p.pos.x, hw.z - p.pos.z) <= this._mapTargeting.radius) {
        dots.push({ x: hw.x, z: hw.z, color: this._getTeleportDotColor(p.agent, this._mapTargeting.color) });
      }
    }
    return dots;
  }

  _drawMapToCanvas(canvas) {
    const g = this.game;
    const p = g.localPlayer;
    if (!canvas || !g?.minimapBase || !p) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const sc = W / 210;
    ctx.clearRect(0, 0, W, W);
    ctx.drawImage(g.minimapBase, 0, 0, W, W);

    // True North-up mapping matching Summoner's Rift 3D (-Z=Top/Baron, +Z=Bot/Dragon, Blue=Bot-Left, Red=Top-Right!)
    const toMini = (wx, wz) => ({
      x: ((wx + MAP_HALF) / (MAP_HALF * 2)) * W,
      y: ((wz + MAP_HALF) / (MAP_HALF * 2)) * W,
    });

    ctx.fillStyle = 'rgba(34,197,94,0.35)';
    for (const b of BRUSH_ZONES) {
      const pt = toMini(b.x, b.z);
      ctx.fillRect(pt.x - 2 * sc, pt.y - 2 * sc, 4 * sc, 4 * sc);
    }

    for (const c of g.entities.camps) {
      if (!c.alive) continue;
      if (g.isPositionVisibleToLocalViewer && !g.isPositionVisibleToLocalViewer(c.pos.x, c.pos.z, c.pos.y ?? 0)) continue;
      const pt = toMini(c.pos.x, c.pos.z);
      ctx.fillStyle = c.type === 'baron' ? '#a855f7' : c.type === 'drake' ? '#f59e0b' : '#eab308';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (c.type === 'drake' || c.type === 'baron' ? 4 : 2.3) * sc, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const t of g.entities.turrets) {
      if (!t.alive) continue;
      const pt = toMini(t.pos.x, t.pos.z);
      ctx.fillStyle = t.team === 'blue' ? '#38bdf8' : '#f43f5e';
      ctx.fillRect(pt.x - 2.5 * sc, pt.y - 2.5 * sc, 5 * sc, 5 * sc);
    }
    for (const n of g.entities.nexuses) {
      if (!n.alive) continue;
      const pt = toMini(n.pos.x, n.pos.z);
      ctx.fillStyle = n.team === 'blue' ? '#0ac8b9' : '#e84057';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5 * sc, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const m of g.entities.minions) {
      if (!m.alive) continue;
      if (g.isPositionVisibleToLocalViewer && !g.isPositionVisibleToLocalViewer(m.pos.x, m.pos.z, m.pos.y ?? 0)) continue;
      const pt = toMini(m.pos.x, m.pos.z);
      ctx.fillStyle = m.team === 'blue' ? '#7dd3fc' : '#fda4af';
      ctx.fillRect(pt.x - 1 * sc, pt.y - 1 * sc, 2 * sc, 2 * sc);
    }

    // Player Camera Vision Cone (true North-up: turning mouse RIGHT rotates cone CLOCKWISE!)
    if (p.alive) {
      const ppt = toMini(p.pos.x, p.pos.z);
      const lookX = -Math.sin(p.yaw);
      const lookZ = -Math.cos(p.yaw);
      const ang = Math.atan2(lookZ, lookX);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
      ctx.beginPath();
      ctx.moveTo(ppt.x, ppt.y);
      ctx.arc(ppt.x, ppt.y, 18 * sc, ang - 0.55, ang + 0.55);
      ctx.closePath();
      ctx.fill();
    }

    // Active Ping Ripples (color-coded by LoL pingType)
    const pingColors = { danger: '#ef4444', missing: '#facc15', omw: '#22c55e', assist: '#38bdf8', default: '#0ac8b9' };
    for (const pg of g.activePings || []) {
      const pt = toMini(pg.x, pg.z);
      const r = (4 + ((g.time * 18) % 10)) * sc;
      ctx.strokeStyle = pingColors[pg.pingType] || '#0ac8b9';
      ctx.lineWidth = Math.max(1.8, 1.8 * sc);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Allied Stealth Wards
    for (const w of g.entities.wards || []) {
      if (w.team !== p.team || (w.until || 0) <= g.time) continue;
      if (g.isPositionVisibleToLocalViewer && !g.isPositionVisibleToLocalViewer(w.x, w.z, w.mesh?.position?.y ?? 0)) continue;
      const pt = toMini(w.x, w.z);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.8 * Math.min(1.8, sc), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    for (const c of g.champions) {
      if (!c.alive || !g.isUnitVisibleToTeam(c, p.team)) continue;
      if (!c.isLocalPlayer && g.isPositionVisibleToLocalViewer && !g.isPositionVisibleToLocalViewer(c.pos.x, c.pos.z, c.pos.y ?? 0)) continue;
      const pt = toMini(c.pos.x, c.pos.z);
      const rad = (c.isLocalPlayer ? 8.5 : 6.8) * Math.min(1.85, sc);
      const ringCol = c.isLocalPlayer ? '#facc15' : c.team === 'blue' ? '#0ac8b9' : '#e84057';
      const avtImg = this._getMiniAvatarImg(c.agent);
      if (avtImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(avtImg, pt.x - rad, pt.y - rad, rad * 2, rad * 2);
        ctx.restore();
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = (c.isLocalPlayer ? 2.0 : 1.5) * Math.min(1.6, sc);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = ringCol;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (c.isLocalPlayer ? 5 : 4) * Math.min(1.8, sc), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Skye X Seekers (3 creatures shown as green dots for Skye & allies while alive)
    for (const pr of g.abilities?.projectiles || []) {
      if (pr.petType !== 'skye_seeker' || pr.team !== p.team) continue;
      if (g.isPositionVisibleToLocalViewer && !g.isPositionVisibleToLocalViewer(pr.x, pr.z, pr.y ?? 0)) continue;
      const pt = toMini(pr.x, pr.z);
      const r = 4.2 * Math.min(1.85, sc);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.34)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r * 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Local player's own teleport destination dots (champion color)
    const tpDots = this._collectLocalTeleportDots(g, p);
    for (const d of tpDots) {
      const dpt = toMini(d.x, d.z);
      const dotR = 3.2 * Math.min(1.6, sc);
      ctx.save();
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(dpt.x, dpt.y, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#050c17';
      ctx.lineWidth = Math.max(1.2, 1.1 * sc);
      ctx.stroke();
      ctx.restore();
    }

    // Minimap targeting overlay (grey out outside radius + white border + hover preview)
    if (canvas.id === 'expanded-minimap-canvas' && this._mapTargeting) {
      const mt = this._mapTargeting;
      const cpt = toMini(p.pos.x, p.pos.z);
      const radPx = (mt.radius / (MAP_HALF * 2)) * W;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, W);
      ctx.arc(cpt.x, cpt.y, radPx, 0, Math.PI * 2, true);
      ctx.clip('evenodd');
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, W, W);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(100, 116, 139, 0.56)';
      ctx.fillRect(0, 0, W, W);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2.5, 2.5 * sc);
      ctx.beginPath();
      ctx.arc(cpt.x, cpt.y, radPx, 0, Math.PI * 2);
      ctx.stroke();

      if (mt.hoverWorld) {
        const hw = mt.hoverWorld;
        const hDist = Math.hypot(hw.x - p.pos.x, hw.z - p.pos.z);
        const hpt = toMini(hw.x, hw.z);
        if (hDist <= mt.radius) {
          const previewWorldR = mt.ab?.params?.radius || 6.5;
          const previewPx = Math.max(4, (previewWorldR / (MAP_HALF * 2)) * W);
          const hexCol = '#' + ((mt.color || 0x38bdf8) & 0xffffff).toString(16).padStart(6, '0');
          ctx.fillStyle = mt.kind === 'teleport' ? 'rgba(129, 140, 248, 0.25)' : 'rgba(255, 255, 255, 0.22)';
          ctx.strokeStyle = hexCol;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(hpt.x, hpt.y, previewPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (mt.kind === 'teleport') {
            ctx.fillStyle = this._getTeleportDotColor(p.agent, mt.color);
            ctx.beginPath();
            ctx.arc(hpt.x, hpt.y, 3.2 * Math.min(1.6, sc), 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = '#f87171';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(hpt.x - 5, hpt.y - 5);
          ctx.lineTo(hpt.x + 5, hpt.y + 5);
          ctx.moveTo(hpt.x + 5, hpt.y - 5);
          ctx.lineTo(hpt.x - 5, hpt.y + 5);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  showHitTargetHp(target) {
    if (!target || (!target.isChampion && !target.isDummy)) return;
    this._hitTarget = target;
    this._hitTargetUntil = performance.now() + 1800;
    this._updateHitTargetHp();
  }

  _updateHitTargetHp() {
    const wrap = document.getElementById('hit-target-hp');
    if (!wrap) return;
    const t = this._hitTarget;
    const p = this.game?.localPlayer;
    const hiddenByFog = t && t.isChampion && p && !this.game.isUnitVisibleToTeam(t, p.team);
    const occluded = t && this.game?.isPositionVisibleToLocalViewer && !this.game.isPositionVisibleToLocalViewer(t.pos.x, t.pos.z, t.pos.y ?? 0);
    if (!t || !t.alive || hiddenByFog || occluded || performance.now() > this._hitTargetUntil) {
      wrap.classList.add('hidden');
      if (!t?.alive || performance.now() > this._hitTargetUntil) this._hitTarget = null;
      return;
    }
    const curHp = Math.max(0, Math.round(t.hp));
    const maxHp = Math.max(1, Math.round(t.maxHp || 1));
    const pct = Math.max(0, Math.min(100, (curHp / maxHp) * 100));
    const nm = document.getElementById('hit-target-hp-name');
    const fill = document.getElementById('hit-target-hp-fill');
    const txt = document.getElementById('hit-target-hp-text');
    if (nm) nm.textContent = t.agent?.name || t.name || 'Tướng địch';
    if (fill) fill.style.width = `${pct}%`;
    if (txt) txt.textContent = `${curHp} / ${maxHp}`;
    wrap.classList.remove('hidden');
  }

  _updateWorldHealthBars() {
    const g = this.game;
    const p = g.localPlayer;
    const layer = document.getElementById('world-ui-layer');
    if (!layer || !p) return;

    const activeIds = new Set();
    const candidates = [
      ...g.entities.turrets.filter((t) => t.alive),
      ...g.entities.camps.filter((c) => c.alive),
      ...g.entities.dummies.filter((d) => d.alive),
    ];

    for (const u of candidates) {
      if (!u.isTurret && g.isPositionVisibleToLocalViewer && !g.isPositionVisibleToLocalViewer(u.pos.x, u.pos.z, u.pos.y ?? 0)) continue;
      const dist = Math.hypot(u.pos.x - p.pos.x, u.pos.z - p.pos.z);
      if (dist > 45) continue;
      const yOff = u.isTurret ? 11.2 : u.type === 'baron' ? 17.8 : u.type === 'drake' ? 5.2 : u.isMonster ? 4.0 : 2.55;
      this._projVec.set(u.pos.x, u.pos.y + yOff, u.pos.z).project(g.camera);
      if (this._projVec.z > 1) continue;

      const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight;
      if (sx < -40 || sx > window.innerWidth + 40 || sy < -40 || sy > window.innerHeight + 40) continue;

      // Clean HUD: remove unnecessary jungle monster names & turret names (keep clean health bar only!)
      const labelText = u.isChampion ? `${u.agent.name} (${u.level})` : '';

      activeIds.add(u.id);
      let el = this.worldBars.get(u.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'world-bar';
        const cls = u.team === p.team ? 'ally' : u.team === 'neutral' ? 'neutral' : 'enemy';
        el.innerHTML = `${labelText ? `<div class="world-name">${labelText}</div>` : ''}<div class="world-hp-bg"><div class="world-hp-fill ${cls}"></div></div>`;
        layer.appendChild(el);
        this.worldBars.set(u.id, el);
      } else if (u.isChampion) {
        const nm = el.querySelector('.world-name');
        if (nm) nm.textContent = labelText;
      }
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.querySelector('.world-hp-fill').style.width = `${(u.hp / u.maxHp) * 100}%`;
    }

    for (const [id, el] of this.worldBars.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        this.worldBars.delete(id);
      }
    }
  }

  renderScoreboard() {
    const g = this.game;
    if (!g) return;
    const mins = String(Math.floor(g.time / 60)).padStart(2, '0');
    const secs = String(Math.floor(g.time % 60)).padStart(2, '0');
    document.getElementById('sb-timer').textContent = `${mins}:${secs}`;

    const renderTeam = (team, label, color) => {
      const list = g.champions.filter((c) => c.team === team);
      return `<h4 style="color:${color};margin-bottom:4px">${label}</h4>
        <table class="sb-table"><thead><tr><th>Đặc vụ</th><th>Vũ khí</th><th>K/D/A</th><th>CS</th><th>Sát thương</th><th>Trang bị</th></tr></thead>
        <tbody>${list.map((c) => {
          const weap = c.agent?.noGun ? (c.agent.weaponLabel || 'Cận chiến') : (WEAPONS[c.gunId]?.name || 'SPECTRE');
          return `<tr>
          <td><div class="sb-agent-cell"><img class="sb-avatar" src="${getAgentPortraitDataURL(c.agent)}" alt="${c.agent.name}"/><div><b>${c.agent.name}</b> (Lv.${c.level}) · <small>${c.name}</small></div></div></td>
          <td>${weap}</td>
          <td>${c.kills}/${c.deaths}/${c.assists}</td>
          <td>${c.cs}</td>
          <td style="color:#facc15;font-weight:700">${(c.dmgDealt || 0).toLocaleString('vi-VN')}</td>
          <td class="sb-items-cell">${Array.from({ length: 6 }, (_, idx) => { const it = ITEM_MAP[c.items[idx]]; return it ? `<img class="item-icon-img xs sb-slot" src="${it.img}" alt="${it.name}" title="${it.name}"/>` : '<span class="sb-slot-empty"></span>'; }).join('')}</td>
        </tr>`;
        }).join('')}</tbody></table>`;
    };

    document.getElementById('scoreboard-content').innerHTML =
      renderTeam('blue', 'ĐỘI XANH', '#0ac8b9') + renderTeam('red', 'ĐỘI ĐỎ', '#e84057');
  }
}
