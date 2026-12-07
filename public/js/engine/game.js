import * as THREE from 'three';
import { AGENT_MAP } from '../config/agents.js';
import { WEAPONS } from '../config/weapons.js';
import { ITEM_MAP, getEffectiveItemPurchase } from '../config/items.js';
import {
  FOUNTAIN_POS,
  ISO_ARENA_Y,
  getGroundHeight,
  raycastMapWalls,
  raycastSolidStructures,
  buildSummonersRiftScene,
  createRiftEnvironmentMap,
  updateMapVisuals,
  isPointInRiver,
  getBrushIdAt,
  resolveCircleCollisions,
  resolveSweptWallCollisions,
  worldToWallLocal,
  setSolidStructures,
} from './map.js';
import {
  createChampionMesh,
  animateChampionMesh,
  createFirstPersonWeapon,
  createTourDeForceViewmodel,
  createChamberHeadhunterViewmodel,
  createRazeShowstopperViewmodel,
  createJettKnivesViewmodel,
  createKilljoyTurretMesh,
  createSteveFishingRodViewmodel,
  createSteveShieldMesh,
  createSteveGoldenAppleViewmodel,
  createNeonUltHandsViewmodel,
  createFirstPersonAbilityProp,
  setSovaBowDraw,
} from './models.js';
import { recalcStats, applyDamage, xpNeededForLevel, calcCooldown } from './stats.js';
import { AbilitySystem } from './abilities.js';
import { EntityManager, isInTurretRange } from './entities.js';
import { updateBotAI } from './bot_ai.js';
import { soundEngine } from './audio.js';

const ULT_BORDER_CLASSES = [
  'ult-phoenix', 'ult-neon', 'ult-reyna', 'ult-yoru',
  'ult-chamber', 'ult-jett', 'ult-raze', 'ult-veto',
  'ult-kayo', 'ult-clove', 'ult-sova', 'ult-iso',
  'ult-viper', 'ult-steve', 'ult-mario', 'ult-freddy',
  'ult-expire-red',
];

export class GameEngine {
  constructor({ canvas, settings, network, hud, shop, onEndMatch, onOpenSettings }) {
    this.canvas = canvas;
    this.settings = settings;
    this.network = network;
    this.hud = hud;
    this.shop = shop;
    this.onEndMatch = onEndMatch;
    this.onOpenSettings = onOpenSettings;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.fov || 85, window.innerWidth / window.innerHeight, 0.1, 115);
    this.scene.add(this.camera);
    this._lastRenderTs = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.graphics !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.graphics === 'high' ? 1.5 : 1.15));
    this.audio = soundEngine;
    window.__lovGame = this;
    this.renderer.shadowMap.enabled = settings.graphics !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.90;
    this._enemyTargetCache = {};
    this._enemyTargetCacheFrame = -1;
    this._frameCounter = 0;
    this._needsShaderCompile = false;
    this._muzzleFlashTimer = 0;
    this._crosshairSpreadTimer = 0;
    this._crosshairEl = document.getElementById('crosshair-wrap');
    this._lastUltBorderSig = '';

    // Permanent FP muzzle PointLight on camera (intensity modulated instead of toggling .visible -> zero shader recompile on shot 1!)
    this.fpMuzzleLight = new THREE.PointLight(0xffd28a, 0, 3.2);
    this.fpMuzzleLight.position.set(0.08, -0.10, -0.75);
    this.camera.add(this.fpMuzzleLight);

    this._onAssetAttached = () => { this._needsShaderCompile = true; };
    window.addEventListener('lov-asset-attached', this._onAssetAttached);

    // Generate sunlit UE5-style PMREM IBL Environment Map for metallic PBR reflections
    const envTex = createRiftEnvironmentMap(this.renderer);
    if (envTex) this.scene.environment = envTex;

    this.time = 0;
    this.running = false;
    this.ended = false;
    this.mode = 'bot';
    this.roomId = null;
    this.mapId = 'summoners_rift';
    this.matchId = null;
    this.matchSeed = 0;
    this.isOnlineHost = false;
    this.firstBloodDone = false;
    this.blueKills = 0;
    this.redKills = 0;
    this.teamDrakeKills = { blue: 0, red: 0 };
    this.drakeRetired = false;
    this.teamBaronUntil = { blue: 0, red: 0 };
    this._netUnsubscribers = [];

    this.champions = [];
    this.kirbyOrbs = [];
    this.localPlayer = null;
    this.fpWeapon = null;
    this.keysDown = new Set();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.fireHoldTime = 0;
    this.lastNetSync = 0;
    this.lastWorldSync = 0;
    this.lastProgressSync = 0;
    this._champById = null;
    this._champByIdLen = -1;
    this._lastNetStateSig = '';
    this._lastNetStateSentAt = -99;
    this._lastNetItemsSig = null;
    this._lastNetFullSync = -99;
    this._lastShaderCompileAt = -99;
    this.lastDamageAngle = 0;
    this.lastDamageTime = -99;
    this.activePings = [];
    this.fpsCounter = { frames: 0, last: performance.now(), fps: 60 };

    this.mapRefs = buildSummonersRiftScene(this.scene, settings.graphics || 'medium');
    this.minimapBase = this.mapRefs.minimapBase;
    this._baseFogDensity = this.scene.fog ? this.scene.fog.density : 0.0024;
    this._baseFogColor = this.scene.fog ? this.scene.fog.color.clone() : new THREE.Color(0x8ea6b2);
    this._fogColBlind = new THREE.Color(0xcbd5e1);
    this._fogColNear = new THREE.Color(0x1e1b4b);
    this._fogColSmoke = new THREE.Color(0x0f172a);
    this.fpAbilityRig = null;
    this.fpAbilityAnim = null;
    this.fpEquippedAbilityRig = null;
    this.fpEquippedAbilityKey = null;

    this.abilities = new AbilitySystem(this);
    this.entities = new EntityManager(this);

    this._bindEvents();
    this._bindNetworkEvents();
  }

  startMatch({
    mode,
    roster,
    localPlayerId,
    isOnlineHost,
    roomId,
    mapId = 'summoners_rift',
    matchId = null,
    seed = 0,
    resumeState = null,
  }) {
    this.mode = mode;
    this.isOnlineHost = isOnlineHost;
    this.roomId = roomId;
    this.mapId = mapId || 'summoners_rift';
    this.matchId = matchId || null;
    this.matchSeed = seed || 0;
    this.lastProgressSync = 0;
    this.practiceZeroCd = false;

    if (this.entities?.dummies?.length) {
      for (const dm of this.entities.dummies) {
        if (dm.mesh) this.scene.remove(dm.mesh);
      }
      this.entities.dummies = [];
    }

    const mp = resumeState?.matchProgress || null;
    const pp = resumeState?.playerProgress || null;

    // 1. Restore matchProgress globals and entities/dummies BEFORE recalcStats(champ)
    if (mp) {
      if (typeof mp.time === 'number') this.time = Math.max(0, mp.time);
      if (typeof mp.blueKills === 'number') this.blueKills = mp.blueKills;
      if (typeof mp.redKills === 'number') this.redKills = mp.redKills;
      if (typeof mp.firstBloodDone === 'boolean') this.firstBloodDone = mp.firstBloodDone;
      if (mp.teamDrakeKills && typeof mp.teamDrakeKills === 'object') {
        this.teamDrakeKills = {
          blue: mp.teamDrakeKills.blue || 0,
          red: mp.teamDrakeKills.red || 0,
        };
      }
      if (typeof mp.drakeRetired === 'boolean') this.drakeRetired = mp.drakeRetired;
      if (mp.teamBaronUntil && typeof mp.teamBaronUntil === 'object') {
        this.teamBaronUntil = {
          blue: mp.teamBaronUntil.blue || 0,
          red: mp.teamBaronUntil.red || 0,
        };
      }
      if (mp.entities && this.entities?.applyEntitiesSync) {
        this.entities.applyEntitiesSync(mp.entities);
      }
      if (Array.isArray(mp.dummies) && this.entities?.spawnPracticeDummy) {
        for (const dm of mp.dummies) {
          if (typeof dm?.x === 'number' && typeof dm?.z === 'number') {
            this.entities.spawnPracticeDummy(dm.x, dm.z);
          }
        }
      }
    }
    this._matchStartAnnDone = this.time >= 1.2;

    const blueOffsets = [
      { x: -116.2, z: 116.2 }, { x: -117.4, z: 115.2 }, { x: -115.2, z: 117.4 }, { x: -117.3, z: 117.3 }, { x: -114.9, z: 114.9 },
    ];
    const redOffsets = [
      { x: 116.2, z: -116.2 }, { x: 117.4, z: -115.2 }, { x: 115.2, z: -117.4 }, { x: 117.3, z: -117.3 }, { x: 114.9, z: -114.9 },
    ];

    for (const r of roster) {
      const isLocal = r.id === localPlayerId;
      const effectiveAgentId = (isLocal && mode === 'practice' && pp?.agentId && AGENT_MAP[pp.agentId])
        ? pp.agentId
        : r.agentId;
      const agent = AGENT_MAP[effectiveAgentId] || AGENT_MAP.jett;
      const spawn = (r.team === 'blue' ? blueOffsets : redOffsets)[r.slot % 5];
      const mesh = createChampionMesh(agent, r.team);
      mesh.position.set(spawn.x, getGroundHeight(spawn.x, spawn.z), spawn.z);
      if (isLocal) mesh.visible = false;
      const glowOutline = this.abilities?.vfx?.createTargetGlowOutline?.(2.05, 0.65, 0xff4655);
      if (glowOutline) mesh.add(glowOutline);
      this.scene.add(mesh);

      const champ = {
        id: r.id,
        name: r.name,
        isBot: !!r.isBot,
        isLocalPlayer: isLocal,
        isChampion: true,
        team: r.team,
        slot: r.slot,
        agent,
        spellF: r.spellF || 'flash',
        spellG: r.spellG || 'ignite',
        level: 1,
        xp: 0,
        skillPoints: 1,
        skillRanks: { C: 0, Q: 0, E: 0, X: 0 },
        cooldowns: {},
        abilityCharges: {},
        activeAbilityEffects: {},
        equippedAbility: null,
        neonSprintActive: false,
        neonUltUntil: 0,
        energy: agent.usesEnergy ? (agent.maxEnergy || 100) : 0,
        maxEnergy: agent.usesEnergy ? (agent.maxEnergy || 100) : 0,
        gold: mode === 'practice' ? 10000 : 500,
        items: [],
        trinket: 'stealth_ward',
        lastShopUndo: null,
        gunId: 'spectre',
        ownedGuns: new Set(['spectre']),
        ammo: WEAPONS.spectre.mag,
        maxAmmo: WEAPONS.spectre.mag,
        reloadingUntil: 0,
        nextShotAt: 0,
        shotCount: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        cs: 0,
        dmgDealt: 0,
        killStreak: 0,
        multiKillCount: 0,
        lastKillAt: -99,
        alive: true,
        respawnAt: 0,
        shield: 0,
        shieldUntil: 0,
        buffs: [],
        pos: mesh.position,
        velY: 0,
        yaw: r.team === 'blue' ? -Math.PI * 0.25 : Math.PI * 0.75,
        pitch: 0,
        radius: 0.75,
        mesh,
        glowOutline: glowOutline || null,
        brushId: null,
        revealedUntil: 0,
        brushRevealedUntil: 0,
        recallTimer: 0,
        damageLog: new Map(),
        _matchTime: this.time,
        drakeStacks: this.teamDrakeKills?.[r.team] || 0,
        baronUntil: this.teamBaronUntil?.[r.team] || 0,
      };

      const bSnap = champ.isBot && Array.isArray(mp?.bots) ? mp.bots.find((x) => x.id === champ.id) : null;
      if (bSnap) {
        if (typeof bSnap.level === 'number') champ.level = Math.max(1, Math.min(18, bSnap.level));
        if (typeof bSnap.xp === 'number') champ.xp = Math.max(0, bSnap.xp);
        if (typeof bSnap.gold === 'number') champ.gold = Math.max(0, bSnap.gold);
        if (Array.isArray(bSnap.items)) champ.items = [...bSnap.items];
        if (bSnap.gunId && WEAPONS[bSnap.gunId]) {
          champ.gunId = bSnap.gunId;
          champ.maxAmmo = WEAPONS[bSnap.gunId].mag;
        }
        if (typeof bSnap.kills === 'number') champ.kills = bSnap.kills;
        if (typeof bSnap.deaths === 'number') champ.deaths = bSnap.deaths;
        if (typeof bSnap.assists === 'number') champ.assists = bSnap.assists;
        if (typeof bSnap.cs === 'number') champ.cs = bSnap.cs;
        if (typeof bSnap.dmgDealt === 'number') champ.dmgDealt = bSnap.dmgDealt;
        if (typeof bSnap.alive === 'boolean') champ.alive = bSnap.alive;
        if (typeof bSnap.respawnAt === 'number') champ.respawnAt = bSnap.respawnAt;
        if (typeof bSnap.x === 'number' && typeof bSnap.z === 'number') {
          champ.pos.set(bSnap.x, typeof bSnap.y === 'number' ? bSnap.y : getGroundHeight(bSnap.x, bSnap.z), bSnap.z);
        }
        if (typeof bSnap.yaw === 'number') champ.yaw = bSnap.yaw;
      }

      // 2. Restore localPlayer fields BEFORE recalcStats(champ)
      if (isLocal && pp) {
        if (typeof pp.level === 'number') champ.level = Math.max(1, Math.min(18, pp.level));
        if (typeof pp.xp === 'number') champ.xp = Math.max(0, pp.xp);
        if (typeof pp.skillPoints === 'number') champ.skillPoints = Math.max(0, pp.skillPoints);
        if (pp.skillRanks && typeof pp.skillRanks === 'object') {
          champ.skillRanks = {
            C: pp.skillRanks.C || 0,
            Q: pp.skillRanks.Q || 0,
            E: pp.skillRanks.E || 0,
            X: pp.skillRanks.X || 0,
          };
        }
        if (typeof pp.gold === 'number') champ.gold = Math.max(0, pp.gold);
        if (Array.isArray(pp.items)) champ.items = [...pp.items];
        if (pp.trinket) champ.trinket = pp.trinket;
        if (pp.gunId && WEAPONS[pp.gunId]) {
          champ.gunId = pp.gunId;
          champ.maxAmmo = WEAPONS[pp.gunId].mag;
        }
        champ.ownedGuns = new Set(Array.isArray(pp.ownedGuns) && pp.ownedGuns.length ? pp.ownedGuns : ['spectre']);
        if (typeof pp.ammo === 'number') champ.ammo = Math.max(0, Math.min(champ.maxAmmo, pp.ammo));
        if (typeof pp.kills === 'number') champ.kills = pp.kills;
        if (typeof pp.deaths === 'number') champ.deaths = pp.deaths;
        if (typeof pp.assists === 'number') champ.assists = pp.assists;
        if (typeof pp.cs === 'number') champ.cs = pp.cs;
        if (typeof pp.dmgDealt === 'number') champ.dmgDealt = pp.dmgDealt;
        if (typeof pp.alive === 'boolean') champ.alive = pp.alive;
        if (typeof pp.respawnAt === 'number') champ.respawnAt = pp.respawnAt;
        if (pp.pos && typeof pp.pos.x === 'number' && typeof pp.pos.z === 'number') {
          const py = typeof pp.pos.y === 'number' ? pp.pos.y : getGroundHeight(pp.pos.x, pp.pos.z);
          champ.pos.set(pp.pos.x, py, pp.pos.z);
        }
        if (typeof pp.yaw === 'number') champ.yaw = pp.yaw;
        if (typeof pp.pitch === 'number') champ.pitch = pp.pitch;
        if (pp.cooldowns && typeof pp.cooldowns === 'object') champ.cooldowns = { ...pp.cooldowns };
        if (typeof pp.blueBuffUntil === 'number') champ.blueBuffUntil = pp.blueBuffUntil;
        if (typeof pp.redBuffUntil === 'number') champ.redBuffUntil = pp.redBuffUntil;
        if (typeof pp.practiceZeroCd === 'boolean') this.practiceZeroCd = pp.practiceZeroCd;
      }

      // 3. Call recalcStats(champ) and abilities.ensureCharges(champ)
      recalcStats(champ);
      this.abilities.ensureCharges(champ);

      // 4. Clamp & restore hp, mp, shield, energy AFTER recalcStats(champ)
      if (isLocal && pp) {
        champ.hp = typeof pp.hp === 'number' ? Math.max(0, Math.min(champ.maxHp, pp.hp)) : champ.maxHp;
        champ.mp = typeof pp.mp === 'number' ? Math.max(0, Math.min(champ.maxMp, pp.mp)) : champ.maxMp;
        champ.shield = typeof pp.shield === 'number' ? Math.max(0, pp.shield) : 0;
        if (champ.agent?.usesEnergy) {
          champ.energy = typeof pp.energy === 'number'
            ? Math.max(0, Math.min(champ.maxEnergy || champ.maxMp || 100, pp.energy))
            : champ.mp;
          champ.mp = champ.energy;
        }
      } else if (bSnap) {
        champ.hp = typeof bSnap.hp === 'number' ? Math.max(0, Math.min(champ.maxHp, bSnap.hp)) : champ.maxHp;
        champ.mp = typeof bSnap.mp === 'number' ? Math.max(0, Math.min(champ.maxMp, bSnap.mp)) : champ.maxMp;
      } else {
        champ.hp = champ.maxHp;
        champ.mp = champ.maxMp;
      }

      this.champions.push(champ);
      if (isLocal) this.localPlayer = champ;
    }

    // 5. Equip viewmodel, init HUD & Shop, refresh practice toolbar
    if (this.localPlayer) {
      this._equipFirstPersonGun(this.localPlayer.gunId);
    }

    this.hud.init(this);
    this.shop.init(this);
    const cdBtn = document.querySelector('#practice-toolbar button[data-pt="cd"]');
    if (cdBtn) {
      cdBtn.classList.toggle('active', !!this.practiceZeroCd);
      cdBtn.textContent = this.practiceZeroCd ? 'Hồi chiêu 0s: BẬT' : 'Hồi chiêu 0s: TẮT';
    }
    const ptSelect = document.getElementById('pt-agent-select');
    if (ptSelect && this.localPlayer?.agent?.id) {
      ptSelect.value = this.localPlayer.agent.id;
    }

    soundEngine.unlock();
    if (this.localPlayer?.agent?.id) soundEngine.preloadChampion(this.localPlayer.agent.id);
    this._warmupMatchShaders();
    this.running = true;
    this._lastFrame = performance.now();
    if (!resumeState) {
      this.emitMatchProgress(true);
    }
    this._loop(this._lastFrame);
  }

  _warmupMatchShaders() {
    if (!this.renderer || !this.scene || !this.camera) return;
    try {
      const p = this.localPlayer;
      if (p) {
        const eyeH = (p.agent?.id === 'steve' && (p.steveUltUntil || 0) > this.time) ? 1.62 * 1.2 : 1.62;
      this.camera.position.set(p.pos.x, p.pos.y + eyeH, p.pos.z);
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = p.yaw;
        this.camera.rotation.x = 0;
        this.camera.updateMatrixWorld(true);
      }
      const u = this.fpWeapon?.userData;
      const prevFlashVis = u?.flash?.visible;
      const prevOp = u?.flashSprite?.material?.opacity;
      if (u?.flash && u.flashSprite?.material) {
        u.flash.visible = true;
        u.flashSprite.material.opacity = 0.001;
      }
      if (this.abilities?.vfx?.warmup) {
        this.abilities.vfx.warmup(this.renderer, this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
        const isVisibleFn = (x, z, y = 0) => this.isPositionVisibleToLocalViewer(x, z, y);
    const clipFracFn = (sx, sz, ex, ez, sy = 0) => this._clipSegmentFractionToLocalVision(sx, sz, ex, ez, sy);
    this.abilities?.applyLocalOcclusion?.(isVisibleFn);
    this.abilities?.vfx?.applyLocalVisibility?.(isVisibleFn, clipFracFn);

    this.renderer.render(this.scene, this.camera);
      }
      if (u?.flash && u.flashSprite?.material) {
        u.flash.visible = !!prevFlashVis;
        u.flashSprite.material.opacity = prevOp ?? 0.36;
      }
    } catch (_) {}
  }

  _equipFirstPersonGun(gunId) {
    if (this.fpWeapon) this.camera.remove(this.fpWeapon);
    if (this.localPlayer?.neonUltUntil > this.time) {
      this.fpWeapon = createNeonUltHandsViewmodel(this.localPlayer?.agent);
    } else if (this.localPlayer?.chamberUlt?.active) {
      this.fpWeapon = createTourDeForceViewmodel(this.localPlayer?.agent);
    } else if (this.localPlayer?.chamberQActive) {
      this.fpWeapon = createChamberHeadhunterViewmodel(this.localPlayer?.agent);
    } else if (this.localPlayer?.razeUlt?.active) {
      this.fpWeapon = createRazeShowstopperViewmodel(this.localPlayer?.agent);
    } else if (this.localPlayer?.jettUlt?.active) {
      this.fpWeapon = createJettKnivesViewmodel(this.localPlayer.jettUlt.knives, this.localPlayer?.agent);
    } else if (this.localPlayer?.steveRodActive) {
      this.fpWeapon = createSteveFishingRodViewmodel(this.localPlayer?.agent);
    } else if (this.localPlayer?.steveAppleActive) {
      this.fpWeapon = createSteveGoldenAppleViewmodel(this.localPlayer?.agent);
    } else {
      this.fpWeapon = createFirstPersonWeapon(gunId, this.localPlayer?.agent);
    }
    this.camera.add(this.fpWeapon);
  }

  equipRazeShowstopper(unit) {
    if (!unit?.isLocalPlayer) return;
    this._equipFirstPersonGun(unit.gunId || 'spectre');
    this._needsShaderCompile = true;
  }

  equipJettKnives(unit) {
    if (!unit?.isLocalPlayer) return;
    this._equipFirstPersonGun(unit.gunId || 'spectre');
    this._needsShaderCompile = true;
  }

  unequipJettKnives(unit, startCooldown = true) {
    if (!unit?.jettUlt) return;
    const ju = unit.jettUlt;
    const wasActive = !!ju.active;
    ju.active = false;
    ju.knives = 0;
    if (startCooldown && wasActive && ju.slotKey) {
      unit.cooldowns[ju.slotKey] = this.time + (ju.cdDur || 75);
    }
    if (unit.isLocalPlayer) {
      this._equipFirstPersonGun(unit.gunId || 'spectre');
    }
  }

  equipSteveRod(unit) {
    if (!unit) return;
    unit.steveAppleActive = false;
    unit.steveRodActive = true;
    unit.steveHookedTarget = null;
    if (unit.isLocalPlayer) this._equipFirstPersonGun(unit.gunId || 'spectre');
  }

  equipSteveApple(unit, params = {}) {
    if (!unit) return;
    unit.steveRodActive = false;
    unit.steveAppleActive = true;
    unit.steveAppleParams = params;
    unit.steveAppleHoldTime = 0;
    if (unit.isLocalPlayer) this._equipFirstPersonGun(unit.gunId || 'spectre');
  }

  unequipSteveSpecial(unit) {
    if (!unit) return;
    unit.steveRodActive = false;
    unit.steveAppleActive = false;
    unit.steveHookedTarget = null;
    unit.steveAppleHoldTime = 0;
    if (unit.isLocalPlayer) this._equipFirstPersonGun(unit.gunId || 'spectre');
  }

  attachSteveShield(unit, show) {
    if (!unit?.isLocalPlayer) return;
    if (show && !this.fpSteveShield) {
      this.fpSteveShield = createSteveShieldMesh(unit.agent);
      this.camera.add(this.fpSteveShield);
    }
    if (this.fpSteveShield) this.fpSteveShield.visible = !!show;
  }

  equipChamberHeadhunter(unit) {
    if (!unit) return;
    unit.chamberQActive = true;
    if (unit.isLocalPlayer) {
      if (this.fpWeapon) this.camera.remove(this.fpWeapon);
      this.fpWeapon = createChamberHeadhunterViewmodel(unit.agent);
      this.camera.add(this.fpWeapon);
      this._needsShaderCompile = true;
    }
  }

  unequipChamberHeadhunter(unit) {
    if (!unit) return;
    unit.chamberQActive = false;
    if (unit.isLocalPlayer) {
      this._equipFirstPersonGun(unit.gunId || 'spectre');
    }
  }

  equipNeonUltHands(unit) {
    if (!unit?.isLocalPlayer) return;
    if (this.fpWeapon) this.camera.remove(this.fpWeapon);
    this.fpWeapon = createNeonUltHandsViewmodel(unit.agent);
    this.camera.add(this.fpWeapon);
    this._needsShaderCompile = true;
  }

  _triggerNeonSprintDash(unit) {
    if (!unit?.alive || unit.stasis || unit.knockup || unit.stunUntil > this.time) return;
    const now = this.time;
    if ((unit.neonDashCdUntil || 0) > now) return;
    const dashCost = unit.agent?.abilities?.E?.params?.dashEnergyCost ?? 5;
    if ((unit.mp ?? 0) < dashCost) return;
    unit.mp = Math.max(0, (unit.mp ?? 0) - dashCost);
    unit.energy = unit.mp;
    const dashCd = unit.agent?.abilities?.E?.params?.dashCooldown ?? 15.0;
    unit.neonDashCdUntil = now + dashCd;
    const kb = this.settings?.keybinds || {};
    let moveF = 0;
    let moveR = 0;
    if (this.keysDown.has(kb.moveForward)) moveF += 1;
    if (this.keysDown.has(kb.moveBackward)) moveF -= 1;
    if (this.keysDown.has(kb.moveRight)) moveR += 1;
    if (this.keysDown.has(kb.moveLeft)) moveR -= 1;
    let ux, uz;
    if (moveF !== 0 || moveR !== 0) {
      const len = Math.hypot(moveF, moveR);
      moveF /= len;
      moveR /= len;
      const sinY = Math.sin(unit.yaw);
      const cosY = Math.cos(unit.yaw);
      ux = -sinY * moveF + cosY * moveR;
      uz = -cosY * moveF - sinY * moveR;
    } else {
      ux = -Math.sin(unit.yaw);
      uz = -Math.cos(unit.yaw);
    }
    const dist = 13;
    const dur = 0.28;
    unit.neonSprintActive = false;
    unit.dashingUntil = now + dur;
    unit.dashWindFxUntil = now + 0.55;
    recalcStats(unit);
    soundEngine.playAbility('dash', {
      agentId: 'neon',
      slotKey: 'E',
      isLocal: !!unit.isLocalPlayer,
      dist: (!unit.isLocalPlayer && this.localPlayer) ? Math.hypot(unit.pos.x - this.localPlayer.pos.x, unit.pos.z - this.localPlayer.pos.z) : 0,
      skipVoice: true,
    });
    this.abilities.activeDashes.push({
      unit,
      dirX: ux,
      dirZ: uz,
      speed: dist / dur,
      duration: dur,
      elapsed: 0,
      windTrail: true,
      dmg: 0,
      dmgType: 'magic',
      color: 0x38bdf8,
      elem: 'electric',
      hitSet: new Set(),
      nextTrailAt: 0,
    });
  }

  equipChamberTourDeForce(unit) {
    if (!unit) return;
    unit.reloadingUntil = 0;
    if (!unit.isLocalPlayer) return;
    if (this.fpWeapon) this.camera.remove(this.fpWeapon);
    this.fpWeapon = createTourDeForceViewmodel(unit.agent);
    this.camera.add(this.fpWeapon);
    this._needsShaderCompile = true;
  }

  unequipChamberTourDeForce(unit, startCooldown = true) {
    if (!unit?.chamberUlt) return;
    const cu = unit.chamberUlt;
    const wasActive = !!cu.active;
    cu.active = false;
    cu.ammo = 0;
    if (startCooldown && wasActive && cu.slotKey) {
      unit.cooldowns[cu.slotKey] = this.time + (cu.cdDur || 65);
    }
    if (unit.isLocalPlayer) {
      document.getElementById('fx-chamber-scope')?.classList.add('hidden');
      this._crosshairEl && (this._crosshairEl.style.display = '');
      this._equipFirstPersonGun(unit.gunId || 'spectre');
    }
  }

  triggerFirstPersonAbilityAnim(propType, color = 0x38bdf8, params = {}) {
    if (!this.localPlayer?.alive || !this.camera) return;
    if (this.fpAbilityRig) {
      this.camera.remove(this.fpAbilityRig);
      this.fpAbilityRig = null;
    }
    const rig = createFirstPersonAbilityProp(propType, this.localPlayer?.agent, color, params);
    this.fpAbilityRig = rig;
    this.camera.add(rig);
    const isBow = propType === 'sova_bow';
    const dur = isBow ? (params?.sovaBow === 'fury' ? 1.35 : 1.15) : 0.68;
    this.fpAbilityAnim = { propType, elapsed: 0, duration: dur, isBow, params };
    this._needsShaderCompile = true;
  }

  _clearUnitUltStates(c, removeWorldDeployables = false) {
    if (!c) return;
    const startCd = !removeWorldDeployables;
    if (c.chamberUlt?.active) this.unequipChamberTourDeForce(c, startCd);
    if (c.chamberQActive) this.unequipChamberHeadhunter(c);
    if (c.jettUlt?.active) this.unequipJettKnives(c, startCd);
    if (c.sovaUlt?.active && this.abilities?.endSovaUlt) {
      this.abilities.endSovaUlt(c, startCd);
    }

    if ((c.freddyQUntil || 0) > 0 && this.abilities?.consumeFreddyQ) {
      if (startCd) this.abilities.consumeFreddyQ(c, null);
      else c.freddyQUntil = 0;
    }
    if ((c.freddyXUntil || 0) > 0 && this.abilities?.consumeFreddyX) {
      if (startCd) this.abilities.consumeFreddyX(c, null);
      else c.freddyXUntil = 0;
    }
    c.activeAbilityEffects = {};

    c.razeUlt = null;
    c.sovaUlt = null;
    c.chamberUlt = null;
    c.chamberQActive = false;
    c.chamberTpUntil = 0;
    c.jettUlt = null;
    c.neonSprintActive = false;
    c.neonUltUntil = 0;
    c.neonUltReloadUntil = 0;
    if (c.isLocalPlayer && this._neonLaserGroup) {
      this._neonLaserGroup.visible = false;
    }
    c.reynaUltUntil = 0;
    c.reynaDismissUntil = 0;
    c.yoruUltUntil = 0;
    c.yoruExiting = false;
    c.ultFormUntil = 0;
    c.kayoUltUntil = 0;
    c.reviveGraceUntil = 0;
    c.steveUltUntil = 0;
    c.steveRodActive = false;
    c.steveAppleActive = false;
    c.steveShieldUntil = 0;
    c.steveShieldBlocking = false;
    c.marioUltUntil = 0;
    c.freddyXUntil = 0;
    c.freddyQUntil = 0;
    c.skillStealthUntil = 0;
    c.invulnUntil = 0;
    c.immuneCCUntil = 0;
    c.equippedAbility = null;
    c.dashingUntil = 0;
    c.dashing3D = false;
    c.hoverUntil = 0;
    c.yoruTpFlashUntil = 0;
    c.phoenixTpFlashUntil = 0;
    c.knockup = null;
    c.sovaGlowUntil = 0;
    c.glowingUntil = 0;
    c.revealedUntil = 0;
    c.brushRevealedUntil = 0;
    if (c.skyeHealChannel?.active && !removeWorldDeployables) {
      this.abilities?.stopSkyeHealChannel?.(c);
    } else {
      c.skyeHealChannel = null;
      if (c._skyeChannelAura) {
        this.abilities?._disposeObject?.(c._skyeChannelAura);
        c._skyeChannelAura = null;
      }
    }

    if (c.isLocalPlayer) {
      this.attachSteveShield(c, false);
      if (this.fpEquippedAbilityRig) {
        this.camera.remove(this.fpEquippedAbilityRig);
        this.fpEquippedAbilityRig = null;
        this.fpEquippedAbilityKey = null;
      }
      if (this.fpAbilityRig) {
        this.camera.remove(this.fpAbilityRig);
        this.fpAbilityRig = null;
        this.fpAbilityAnim = null;
      }
      const ultBorderEl = document.getElementById('fx-ult-border');
      if (ultBorderEl) {
        ultBorderEl.classList.remove(...ULT_BORDER_CLASSES);
        ultBorderEl.style.opacity = '0';
      }
      this._lastUltBorderSig = '';
      this._equipFirstPersonGun(c.gunId || 'spectre');
    }

    if (removeWorldDeployables && this.abilities) {
      const prefix = `${c.id}_`;
      for (const [key, anc] of Array.from(this.abilities.anchors.entries())) {
        if (key.startsWith(prefix)) {
          this.abilities._disposeObject?.(anc.mesh);
          this.abilities.anchors.delete(key);
        }
      }
      const strike = this.abilities.tejoStrikes?.get(c.id);
      if (strike) {
        this.abilities._disposeObject?.(strike.beaconMesh);
        this.abilities.tejoStrikes.delete(c.id);
      }
      const duel = this.abilities.isoDuel;
      if (duel && !duel._timeoutEnding && (duel.caster === c || duel.target === c)) {
        this.abilities.endIsoDuel?.('kill');
      }
      for (const list of [
        this.abilities.zones,
        this.abilities.smokes,
        this.abilities.walls,
        this.abilities.traps,
        this.abilities.deployables,
        this.abilities.yoruClones,
        this.abilities.thrownProjectiles,
      ]) {
        if (!Array.isArray(list)) continue;
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i]?.owner === c) {
            if (list[i].mesh) this.abilities._disposeObject?.(list[i].mesh);
            if (list[i].reticleMesh) this.abilities._disposeObject?.(list[i].reticleMesh);
            list.splice(i, 1);
          }
        }
      }
      if (Array.isArray(this.abilities.pendingTeleports)) {
        for (let i = this.abilities.pendingTeleports.length - 1; i >= 0; i--) {
          const tp = this.abilities.pendingTeleports[i];
          if (tp?.unit === c) {
            if (tp.startRing) this.abilities._disposeObject?.(tp.startRing);
            if (tp.destRing) this.abilities._disposeObject?.(tp.destRing);
            this.abilities.pendingTeleports.splice(i, 1);
          }
        }
      }
      if (Array.isArray(this.abilities.activeDashes)) {
        for (let i = this.abilities.activeDashes.length - 1; i >= 0; i--) {
          if (this.abilities.activeDashes[i]?.unit === c) {
            this.abilities.activeDashes.splice(i, 1);
          }
        }
      }
      this.abilities.cancelDelayedCastsForUnit?.(c);
      c.tpChannelUntil = 0;
      c.tpDarknessActive = false;
      c.activeAbilityEffects = {};
    }
  }

  switchLocalChampion(agentId) {
    const p = this.localPlayer;
    const newAgent = AGENT_MAP[agentId];
    if (!p || !newAgent || this.mode !== 'practice') return;
    if (this._neonLaserGroup) this._neonLaserGroup.visible = false;
    this._clearUnitUltStates(p, true);
    p.agent = newAgent;
    p.skillRanks = { C: 1, Q: 1, E: 1, X: 1 };
    p.cooldowns = {};
    p.abilityCharges = {};
    this.scene.remove(p.mesh);
    p.mesh = createChampionMesh(newAgent, p.team);
    const glowOutline = this.abilities?.vfx?.createTargetGlowOutline?.(2.05, 0.65, 0xff4655);
    if (glowOutline) p.mesh.add(glowOutline);
    p.glowOutline = glowOutline || null;
    p.mesh.position.copy(p.pos);
    p.mesh.visible = false;
    this.scene.add(p.mesh);
    recalcStats(p);
    this.abilities.ensureCharges(p);
    p.hp = p.maxHp;
    p.mp = p.maxMp;
    p.energy = newAgent.usesEnergy ? p.maxMp : 0;
    p.maxEnergy = newAgent.usesEnergy ? p.maxMp : 0;
    soundEngine.preloadChampion(newAgent.id);
    soundEngine.playChampionVoice(newAgent.id, 'select');
    this._equipFirstPersonGun(p.gunId);
    this.hud.init(this);
    this.hud.showAnnouncement('ĐỔI TƯỚNG PHÒNG TẬP', `Đang điều khiển ${newAgent.name}`, newAgent, null);
    this.emitMatchProgress(true);
  }

  _bindEvents() {
    this._onResize = () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', this._onResize);

    this._onKeyDown = (e) => {
      if (!this.running || this.ended) return;
      const kb = this.settings.keybinds;

      if (this.hud.isChatOpen()) {
        if (e.code === 'Escape') { this.hud.closeChat(); e.preventDefault(); }
        return;
      }
      const settingsOpen = !document.getElementById('modal-settings')?.classList.contains('hidden');
      if (settingsOpen) return;

      if (e.code === kb.chat) {
        e.preventDefault();
        this._cancelPingWheel();
        this.hud?.closeExpandedMap?.();
        if (document.pointerLockElement === this.canvas) document.exitPointerLock();
        this.hud.openChat(e.shiftKey);
        return;
      }
      if (e.code === kb.scoreboard) {
        e.preventDefault();
        this.hud?.closeExpandedMap?.();
        document.getElementById('modal-scoreboard')?.classList.remove('hidden');
        this.hud.renderScoreboard();
        return;
      }
      if (e.code === kb.shop) {
        e.preventDefault();
        this._cancelPingWheel();
        this.hud?.closeExpandedMap?.();
        this.shop.toggle();
        return;
      }
      if (e.code === (kb.expandMap || 'KeyM')) {
        if (e.repeat) return;
        e.preventDefault();
        this._cancelPingWheel();
        if (this.hud?.isExpandedMapOpen?.()) {
          this.hud.closeExpandedMap();
          if (!this.shop.isOpen() && !this.hud.isChatOpen()) {
            try {
              Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {});
            } catch (_) {}
          }
        } else {
          if (this.shop.isOpen()) this.shop.close();
          if (document.pointerLockElement === this.canvas) document.exitPointerLock();
          this.hud?.openExpandedMap?.();
        }
        return;
      }
      if (e.code === 'Escape') {
        if (this._pingWheelOpen || this._pingHolding) { this._cancelPingWheel(); return; }
        if (this.hud?.isExpandedMapOpen?.()) { this.hud.closeExpandedMap(); return; }
        if (this.shop.isOpen()) { this.shop.close(); return; }
        if (document.pointerLockElement !== this.canvas) this.onOpenSettings();
        return;
      }
      if (this.hud?.isExpandedMapOpen?.()) {
        if (this.hud?.isMapTargeting?.() && this.localPlayer) {
          const skillMap = { [kb.abilityC]: 'C', [kb.abilityQ]: 'Q', [kb.abilityE]: 'E', [kb.abilityX]: 'X' };
          const sKey = skillMap[e.code];
          if (sKey && this.abilities._isMinimapTargetedAbility(this.localPlayer, sKey, this.localPlayer.agent?.abilities?.[sKey])) {
            this.abilities.castAbility(this.localPlayer, sKey);
          }
        }
        return;
      }

      this.keysDown.add(e.code);
      if (!this.localPlayer) return;

      const skillMap = { [kb.abilityC]: 'C', [kb.abilityQ]: 'Q', [kb.abilityE]: 'E', [kb.abilityX]: 'X' };
      const sKey = skillMap[e.code];
      if (sKey) {
        if (e.ctrlKey || (this.localPlayer.skillPoints > 0 && this.localPlayer.skillRanks[sKey] === 0)) {
          if (this.levelUpSkill(this.localPlayer, sKey) && e.ctrlKey) return;
        }
        this.abilities.castAbility(this.localPlayer, sKey);
        return;
      }

      if (e.code === kb.spellF) this.abilities.castSummonerSpell(this.localPlayer, 'F');
      else if (e.code === kb.spellG) this.abilities.castSummonerSpell(this.localPlayer, 'G');
      else if (e.code === kb.reload) this.reloadWeapon(this.localPlayer);
      else if (e.code === kb.recall) this.startRecall(this.localPlayer);
      else if (e.code === kb.ward) this.tryPlaceWard(this.localPlayer);
      else if (e.code === (kb.ping || 'KeyZ')) {
        if (!e.repeat && !this._pingHolding) {
          this._pingHolding = true;
          this._pingWheelOpen = false;
          this._pingWheelDx = 0;
          this._pingWheelDy = 0;
          this._pingLastCX = null;
          this._pingLastCY = null;
          this._pingWheelChoice = 'default';
          clearTimeout(this._pingHoldTimer);
          this._pingHoldTimer = setTimeout(() => {
            if (!this._pingHolding || !this.running) return;
            this._pingWheelOpen = true;
            this._updatePingWheelUI();
            document.getElementById('ping-wheel')?.classList.remove('hidden');
          }, 180);
        }
      }
      else if (e.code === kb.jump && !this.localPlayer.knockup && this.localPlayer.pos.y <= this._getUnitFloorY(this.localPlayer) + 0.12 && this.localPlayer.alive) {
        this.localPlayer.velY = 8.1;
      } else {
        for (let i = 1; i <= 6; i++) {
          if (e.code === kb[`item${i}`]) this.useActiveItem(this.localPlayer, i - 1);
        }
      }
    };

    this._onKeyUp = (e) => {
      this.keysDown.delete(e.code);
      const pingCode = this.settings.keybinds.ping || 'KeyZ';
      if (e.code === pingCode && this._pingHolding) {
        this._pingHolding = false;
        clearTimeout(this._pingHoldTimer);
        const choice = this._pingWheelOpen ? (this._pingWheelChoice || 'default') : 'default';
        this._pingWheelOpen = false;
        document.getElementById('ping-wheel')?.classList.add('hidden');
        if (this.localPlayer) this.triggerPing(this.localPlayer, choice);
      }
      if (e.code === this.settings.keybinds.scoreboard) {
        document.getElementById('modal-scoreboard')?.classList.add('hidden');
      }
    };

    this._onMouseMove = (e) => {
      if (this._pingWheelOpen && this.running) {
        let mx = e.movementX || 0;
        let my = e.movementY || 0;
        if (mx === 0 && my === 0 && typeof e.clientX === 'number') {
          if (typeof this._pingLastCX === 'number') {
            mx = e.clientX - this._pingLastCX;
            my = e.clientY - this._pingLastCY;
          }
          this._pingLastCX = e.clientX;
          this._pingLastCY = e.clientY;
        }
        this._pingWheelDx = Math.max(-90, Math.min(90, (this._pingWheelDx || 0) + mx));
        this._pingWheelDy = Math.max(-90, Math.min(90, (this._pingWheelDy || 0) + my));
        const dx = this._pingWheelDx;
        const dy = this._pingWheelDy;
        if (Math.hypot(dx, dy) < 20) this._pingWheelChoice = 'default';
        else if (Math.abs(dy) >= Math.abs(dx)) this._pingWheelChoice = dy < 0 ? 'danger' : 'assist';
        else this._pingWheelChoice = dx < 0 ? 'missing' : 'omw';
        this._updatePingWheelUI();
        return;
      }
      if (!this.running || document.pointerLockElement !== this.canvas || !this.localPlayer) return;
      const gCfg = WEAPONS[this.localPlayer.gunId || 'spectre'];
      const isChamberScoped = !!this.localPlayer.chamberUlt?.active && this.mouseDownRight;
      const isAds = this.mouseDownRight && !gCfg?.noAds;
      const adsMult = isChamberScoped ? 0.42 : isAds ? 0.72 : 1.0;
      const sens = 0.0022 * (this.settings.sensitivity || 1.0) * adsMult;
      this.localPlayer.yaw -= e.movementX * sens;
      this.localPlayer.pitch = Math.max(-1.42, Math.min(1.42, this.localPlayer.pitch - e.movementY * sens));
    };

    this._onMouseDown = (e) => {
      if (!this.running || this.shop.isOpen() || this.hud.isChatOpen() || this.hud?.isExpandedMapOpen?.()) return;
      if (e.button === 2 && this.localPlayer?.chamberUlt?.active) {
        this.mouseDownRight = true;
      }
      if (document.pointerLockElement !== this.canvas) {
        this._canvasActive = true;
        document.getElementById('pointer-lock-banner')?.classList.add('hidden');
        try {
          Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {});
        } catch (_) {}
        soundEngine.unlock();
      }
      if (e.button === 0) {
        this.mouseDownLeft = true;
        const p = this.localPlayer;
        if (p?.sovaUlt?.active) {
          this.abilities.fireSovaUltShot(p);
          return;
        }
        if (p?.equippedAbility) {
          if (p.equippedAbility.isSovaBow) {
            p.equippedAbility.charging = true;
            p.equippedAbility.charge01 = 0;
          } else if (p.equippedAbility.isSkyeHeal) {
            this.abilities.startSkyeHealChannel(p);
          } else {
            this.abilities.castAbility(p, p.equippedAbility.slotKey, false, { executeEquipped: true });
          }
          return;
        }
        if (p) this.tryFireWeapon(p, false);
      } else if (e.button === 2) {
        this.mouseDownRight = true;
        const p = this.localPlayer;
        if (p?.equippedAbility) {
          const kind = p.equippedAbility.ab?.kind;
          if (p.agent?.id === 'yoru' && p.equippedAbility.slotKey === 'C') {
            this.abilities.castAbility(p, p.equippedAbility.slotKey, false, { executeEquipped: true, rightClick: true, placeDormant: true });
            return;
          }
          if (kind === 'waylay_q' || kind === 'sage_heal' || (p.agent?.id === 'yoru' && kind === 'anchor_tp')) {
            this.abilities.castAbility(p, p.equippedAbility.slotKey, false, { executeEquipped: true, rightClick: true, placeStatic: true });
            return;
          }
          if (kind === 'kj_turret') {
            p.equippedAbility.turretFlip = !p.equippedAbility.turretFlip;
            soundEngine.playAbility('generic', { agentId: 'killjoy', slotKey: 'E', isLocal: true, skipVoice: true });
            return;
          }
        }
        if (p?.steveRodActive && !p.knockup && !p.stasis && !((p.stunUntil || 0) > this.time) && !((p.suppressUntil || 0) > this.time)) {
          if (p.steveHookedTarget && p.steveHookedTarget.alive) {
            const tgt = p.steveHookedTarget;
            const dx = p.pos.x - tgt.pos.x;
            const dz = p.pos.z - tgt.pos.z;
            const d = Math.hypot(dx, dz) || 1;
            const prevX = tgt.pos.x;
            const prevZ = tgt.pos.z;
            tgt.pos.x = p.pos.x - (dx / d) * 2.2;
            tgt.pos.z = p.pos.z - (dz / d) * 2.2;
            resolveSweptWallCollisions(prevX, prevZ, tgt.pos, 0.75, this.abilities.walls);
            soundEngine.playAbility('dash', { agentId: 'steve', slotKey: 'C', isLocal: true, skipVoice: true });
            p.steveHookedTarget = null;
          } else {
            const eyePos = new THREE.Vector3(p.pos.x, p.pos.y + this._getEyeHeight(p, 1.5), p.pos.z);
            const cosP = Math.cos(p.pitch || 0);
            const dir = new THREE.Vector3(-Math.sin(p.yaw) * cosP, Math.sin(p.pitch || 0), -Math.cos(p.yaw) * cosP).normalize();
            const hit = this.raycastTargets(p.team, eyePos, dir, 26, false);
            if (hit?.target && hit.target.isChampion) {
              p.steveHookedTarget = hit.target;
              this.abilities.vfx.spawnSteveFishingLine(eyePos, hit.point, true, 0.35);
              soundEngine.playHit(false, false);
            } else {
              const endPt = hit ? hit.point : eyePos.clone().addScaledVector(dir, 22);
              this.abilities.vfx.spawnSteveFishingLine(eyePos, endPt, false, 0.25);
              soundEngine.playAbility('generic', { agentId: 'steve', slotKey: 'C', isLocal: true, skipVoice: true });
            }
          }
          return;
        }
        if (p?.jettUlt?.active && p.jettUlt.knives > 0) {
          this.fireJettKnives(p, true);
          return;
        }
        if (p?.agent?.id === 'neon' && p.neonSprintActive && !(p.neonUltUntil > this.time)) {
          this._triggerNeonSprintDash(p);
          return;
        }
        if (p && !p.agent?.noGun && p.gunId === 'bucky') {
          this.tryFireWeapon(p, false, true);
        }
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) {
        this.mouseDownLeft = false;
        this.fireHoldTime = 0;
        const p = this.localPlayer;
        if (p?.equippedAbility?.isSovaBow && p.equippedAbility.charging && !p.sovaUlt?.active) {
          const ch = Math.max(0.35, p.equippedAbility.charge01 || 0.35);
          p.equippedAbility.charging = false;
          this.abilities.castAbility(p, p.equippedAbility.slotKey, false, { executeEquipped: true, charge01: ch });
        }
        if (p?.skyeHealChannel?.active) {
          this.abilities.stopSkyeHealChannel(p);
        }
      }
      if (e.button === 2) {
        this.mouseDownRight = false;
      }
    };

    this._onBlur = () => {
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.fireHoldTime = 0;
      this._pingHolding = false;
      this._pingWheelOpen = false;
      clearTimeout(this._pingHoldTimer);
      document.getElementById('ping-wheel')?.classList.add('hidden');
    };

    this._onContextMenu = (e) => e.preventDefault();
    this._onPointerLockChange = () => {
      const locked = document.pointerLockElement === this.canvas;
      document.getElementById('pointer-lock-banner')?.classList.toggle('hidden', locked || !!this.hud?.isExpandedMapOpen?.() || this.shop?.isOpen?.());
    };

    window.addEventListener('blur', this._onBlur);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    this.canvas.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
  }

  _bindNetworkEvents() {
    if (!this.network) return;
    if (Array.isArray(this._netUnsubscribers) && this._netUnsubscribers.length) {
      for (const unsub of this._netUnsubscribers) {
        try { unsub(); } catch (_) {}
      }
      this._netUnsubscribers = [];
    }
    const sub = (type, fn) => {
      const wrapped = (msg) => {
        if (msg && msg.roomId && msg.roomId !== this.roomId) return;
        fn(msg);
      };
      const unsub = this.network.on(type, wrapped);
      if (typeof unsub === 'function') {
        this._netUnsubscribers.push(unsub);
      } else {
        this._netUnsubscribers.push(() => this.network.off?.(type, wrapped));
      }
    };

    sub('room_state', (msg) => {
      const room = msg?.room;
      if (!room || !this.roomId || room.roomId !== this.roomId) return;
      this.isOnlineHost = room.hostId === this.network.clientId;
    });

    sub('player_state', (msg) => {
      const u = this._getChampById(msg.senderId);
      if (!u || u.isLocalPlayer) return;
      const distSq = (msg.x - u.pos.x) ** 2 + (msg.z - u.pos.z) ** 2 + ((msg.y || 0) - u.pos.y) ** 2;
      if (!u._hasNetPos || !msg.alive || distSq > 100) {
        u.pos.set(msg.x, msg.y, msg.z);
        u.yaw = msg.yaw; u.pitch = msg.pitch;
        u._hasNetPos = true;
      }
      u._netTarget = { x: msg.x, y: msg.y, z: msg.z, yaw: msg.yaw, pitch: msg.pitch };
      u.hp = msg.hp; u.maxHp = msg.maxHp; u.shield = msg.shield || 0; u.mp = msg.mp;
      u.level = msg.level;
      u.alive = !!msg.alive;
      if (!u.alive) {
        if (typeof msg.respawnRem === 'number') {
          u.respawnAt = this.time + Math.max(0, msg.respawnRem);
        } else if (!u.respawnAt || u.respawnAt <= this.time) {
          u.respawnAt = this.time + 8 + (u.level || 1) * 1.6;
        }
      } else {
        u.respawnAt = 0;
      }
      u.isMoving = msg.moving;
      u.isCrouching = !!msg.crouching;
      u.gunId = msg.gunId || 'spectre';
      if (typeof msg.chamberUltActive === 'boolean') {
        if (msg.chamberUltActive && u.alive) {
          if (!u.chamberUlt) u.chamberUlt = { active: true, ammo: 5, maxAmmo: 5 };
          else u.chamberUlt.active = true;
        } else if (u.chamberUlt?.active) {
          u.chamberUlt.active = false;
        }
      } else if (!u.alive && u.chamberUlt?.active) {
        u.chamberUlt.active = false;
      }
      if (typeof msg.reynaUltActive === 'boolean') {
        u.reynaUltUntil = msg.reynaUltActive && u.alive ? this.time + 0.5 : 0;
      } else if (!u.alive) {
        u.reynaUltUntil = 0;
      }
      if (typeof msg.reynaDismissActive === 'boolean') {
        u.reynaDismissUntil = msg.reynaDismissActive && u.alive ? this.time + 0.5 : 0;
      } else if (!u.alive) {
        u.reynaDismissUntil = 0;
      }
      if (msg.revealed) u.revealedUntil = Math.max(u.revealedUntil || 0, this.time + 0.5);
      u.kills = msg.kills; u.deaths = msg.deaths; u.assists = msg.assists; u.cs = msg.cs;
      if (Array.isArray(msg.items)) u.items = msg.items;
    });

    sub('ability_event', (msg) => {
      const u = this._getChampById(msg.senderId);
      if (!u || u.isLocalPlayer) return;
      if (msg.pos) {
        u.pos.set(msg.pos.x, msg.pos.y, msg.pos.z);
        u._hasNetPos = true;
        if (u._netTarget) {
          u._netTarget.x = msg.pos.x;
          u._netTarget.y = msg.pos.y;
          u._netTarget.z = msg.pos.z;
        }
      }
      u.yaw = msg.yaw; u.pitch = msg.pitch;
      if (msg.sovaDraw) {
        this.abilities.fireSovaUltShot(u, { isRemote: true });
        return;
      }
      if (msg.sovaFire) {
        this.abilities._executeSovaUltShot(u, { skipRemoteSend: true });
        return;
      }
      if (msg.skyeHealStop) {
        if (u.skyeHealChannel) u.skyeHealChannel.isRemoteStop = true;
        this.abilities.stopSkyeHealChannel(u, true);
        return;
      }
      this.abilities.castAbility(u, msg.slot, true, {
        placeDormant: !!msg.placeDormant,
        releaseDormant: !!msg.releaseDormant,
        rightClick: !!msg.rightClick,
        targetPos: msg.targetPos || null,
        fromMapTarget: !!msg.targetPos,
      });
    });

    sub('shoot_event', (msg) => {
      const u = this._getChampById(msg.senderId);
      if (!u || u.isLocalPlayer) return;
      this.abilities.vfx.spawnBulletTracer(
        new THREE.Vector3(msg.sx, msg.sy, msg.sz),
        new THREE.Vector3(msg.ex, msg.ey, msg.ez),
        false
      );
      if (this.localPlayer) {
        const dShot = Math.hypot(u.pos.x - this.localPlayer.pos.x, u.pos.z - this.localPlayer.pos.z);
        if (dShot <= 22) {
          soundEngine.playShot(msg.gunId || u.gunId || 'spectre', { volumeMult: Math.max(0.08, (1 - dShot / 22) * 0.30) });
        }
      }
    });

    sub('damage_event', (msg) => {
      if (this.localPlayer && this.localPlayer.alive && msg.targetId === this.localPlayer.id) {
        const atk = this._getChampById(msg.senderId);
        if (atk) {
          this.lastDamageAngle = Math.atan2(atk.pos.x - this.localPlayer.pos.x, atk.pos.z - this.localPlayer.pos.z) + this.localPlayer.yaw;
          this.lastDamageTime = this.time;
        }
        const res = applyDamage(atk, this.localPlayer, msg.rawDmg, msg.dmgType || 'physical', { isBasicAttack: msg.isBasic });
        if (res.killed) this.handleChampionDeath(this.localPlayer, atk);
      }
    });

    sub('ping_event', (msg) => {
      if (this.localPlayer && msg.team === this.localPlayer.team) {
        const pt = msg.pingType || 'default';
        const pCols = { danger: 0xef4444, missing: 0xfacc15, omw: 0x22c55e, assist: 0x38bdf8, default: 0x0ac8b9 };
        this.abilities.spawnPingVfx(msg.x, msg.z, pCols[pt] || 0x0ac8b9);
        this.activePings.push({ x: msg.x, z: msg.z, pingType: pt, until: this.time + 3.0 });
        soundEngine.playPing(pt);
        this.hud.addChatMessage('Ping', `${msg.senderName} đã ping [${pt.toUpperCase()}] (${Math.round(msg.x)}, ${Math.round(msg.z)})`, 'Team', msg.team);
      }
    });

    sub('chat_msg', (msg) => {
      this.hud.addChatMessage(msg.senderName, msg.text, msg.channel, msg.team);
    });

    sub('turret_fireball', (msg) => {
      const tur = this.entities.turrets.find((t) => t.id === msg.turretId);
      const tgt = this.champions.find((c) => c.id === msg.targetId) || this.entities.minions.find((m) => m.id === msg.targetId);
      if (tur && tgt) this.entities.launchTurretFireball(tur, tgt, 0, 'physical', true);
    });

    sub('kill_event', (msg) => {
      if (msg.kind === 'turret') {
        const tur = this.entities.turrets.find((t) => t.id === msg.turretId);
        if (tur?._destroyedAnnounced) return;
        if (tur) tur._destroyedAnnounced = true;
        const atk = msg.attackerId ? this._getChampById(msg.attackerId) : null;
        this._announceTurretDestroyed(msg.turretTeam, msg.lane, atk?.agent || null, msg.attackerName || atk?.agent?.name || null);
      } else if (msg.kind === 'champion') {
        const victim = this._getChampById(msg.victimId);
        if (victim && this.time - (victim._lastKillAnnouncedAt || -99) < 1.0) return;
        if (victim) victim._lastKillAnnouncedAt = this.time;
        const killer = msg.killerId ? this._getChampById(msg.killerId) : null;
        this.hud.showAnnouncement(msg.title || 'TƯỚNG ĐÃ BỊ HẠ GỤC', msg.sub || '', killer?.agent || null, victim?.agent || null);
        this.hud.addKillFeed(msg.killerLabel || 'Trụ / Lính', msg.victimName || victim?.agent?.name || '', msg.feedTeam || 'red');
      }
    });

    sub('world_sync', (msg) => {
      if (this.isOnlineHost) return;
      if (typeof msg.blueKills === 'number') this.blueKills = msg.blueKills;
      if (typeof msg.redKills === 'number') this.redKills = msg.redKills;
      for (const bSnap of msg.bots || []) {
        const b = this._getChampById(bSnap.id);
        if (b && b.isBot) {
          const distSq = (bSnap.x - b.pos.x) ** 2 + (bSnap.z - b.pos.z) ** 2 + ((bSnap.y || 0) - b.pos.y) ** 2;
          if (!b._hasNetPos || !bSnap.alive || distSq > 100) {
            b.pos.set(bSnap.x, bSnap.y || 0, bSnap.z);
            b.yaw = bSnap.yaw;
            b._hasNetPos = true;
          }
          b._netTarget = { x: bSnap.x, y: bSnap.y || 0, z: bSnap.z, yaw: bSnap.yaw };
          b.hp = bSnap.hp; b.maxHp = bSnap.maxHp;
          b.alive = bSnap.alive; b.level = bSnap.level; b.gunId = bSnap.gunId;
          b.kills = bSnap.kills; b.deaths = bSnap.deaths; b.assists = bSnap.assists; b.cs = bSnap.cs;
          if (typeof bSnap.reynaUltActive === 'boolean') {
            b.reynaUltUntil = bSnap.reynaUltActive && b.alive ? this.time + 0.5 : 0;
          } else if (!b.alive) {
            b.reynaUltUntil = 0;
          }
          if (typeof bSnap.reynaDismissActive === 'boolean') {
            b.reynaDismissUntil = bSnap.reynaDismissActive && b.alive ? this.time + 0.5 : 0;
          } else if (!b.alive) {
            b.reynaDismissUntil = 0;
          }
        }
      }
      if (msg.entities) this.entities.applyEntitiesSync(msg.entities);
      for (const n of this.entities.nexuses) {
        if (!n.alive && !this.ended) this._finishMatch(n.team === 'red' ? 'blue' : 'red');
      }
    });
  }

  emitMatchProgress() {
    if (!this.network || !this.localPlayer || this.ended) return;
    if (!this.matchId && !this.roomId) return;
    this.lastProgressSync = this.time;
    const p = this.localPlayer;
    const playerProgress = {
      agentId: p.agent?.id || 'jett',
      level: p.level,
      xp: Math.round(p.xp || 0),
      skillPoints: p.skillPoints || 0,
      skillRanks: { ...(p.skillRanks || { C: 0, Q: 0, E: 0, X: 0 }) },
      gold: Math.floor(p.gold || 0),
      items: Array.isArray(p.items) ? [...p.items] : [],
      trinket: p.trinket || 'stealth_ward',
      gunId: p.gunId || 'spectre',
      ownedGuns: Array.from(p.ownedGuns || ['spectre']),
      ammo: p.ammo ?? 30,
      kills: p.kills || 0,
      deaths: p.deaths || 0,
      assists: p.assists || 0,
      cs: p.cs || 0,
      dmgDealt: Math.round(p.dmgDealt || 0),
      alive: !!p.alive,
      respawnAt: p.respawnAt || 0,
      hp: Math.round(p.hp || 0),
      mp: Math.round(p.mp || 0),
      shield: Math.round(p.shield || 0),
      energy: Math.round(p.energy || 0),
      pos: { x: Number(p.pos.x.toFixed(2)), y: Number(p.pos.y.toFixed(2)), z: Number(p.pos.z.toFixed(2)) },
      yaw: Number((p.yaw || 0).toFixed(4)),
      pitch: Number((p.pitch || 0).toFixed(4)),
      cooldowns: { ...(p.cooldowns || {}) },
      blueBuffUntil: p.blueBuffUntil || 0,
      redBuffUntil: p.redBuffUntil || 0,
      practiceZeroCd: !!this.practiceZeroCd,
    };

    const includeMatchProgress = this.mode !== 'online' || this.isOnlineHost;
    const payload = {
      type: 'match_progress',
      matchId: this.matchId,
      roomId: this.roomId || null,
      playerProgress,
    };
    if (includeMatchProgress) {
      payload.matchProgress = {
        time: Number((this.time || 0).toFixed(2)),
        blueKills: this.blueKills || 0,
        redKills: this.redKills || 0,
        firstBloodDone: !!this.firstBloodDone,
        teamDrakeKills: { ...(this.teamDrakeKills || { blue: 0, red: 0 }) },
        drakeRetired: !!this.drakeRetired,
        teamBaronUntil: { ...(this.teamBaronUntil || { blue: 0, red: 0 }) },
        entities: this.entities?.serializeEntitiesForSync?.() || null,
        bots: this.champions.filter((c) => c.isBot).map((b) => ({
          id: b.id,
          x: Number(b.pos.x.toFixed(1)),
          y: Number(b.pos.y.toFixed(1)),
          z: Number(b.pos.z.toFixed(1)),
          yaw: Number((b.yaw || 0).toFixed(2)),
          hp: Math.round(b.hp || 0),
          maxHp: Math.round(b.maxHp || 1),
          mp: Math.round(b.mp || 0),
          level: b.level || 1,
          xp: Math.round(b.xp || 0),
          gold: Math.floor(b.gold || 0),
          items: Array.isArray(b.items) ? [...b.items] : [],
          alive: !!b.alive,
          respawnAt: b.respawnAt || 0,
          gunId: b.gunId || 'spectre',
          kills: b.kills || 0,
          deaths: b.deaths || 0,
          assists: b.assists || 0,
          cs: b.cs || 0,
          dmgDealt: Math.round(b.dmgDealt || 0),
        })),
        dummies: (this.entities?.dummies || []).map((d) => ({
          x: Number(d.pos.x.toFixed(2)),
          z: Number(d.pos.z.toFixed(2)),
          hp: Math.round(d.hp || 10000),
        })),
      };
    }
    this.network.send(payload);
  }

  applySettings(settings) {
    this.settings = settings;
    this.camera.fov = settings.fov || 85;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.graphics === 'high' ? 1.5 : 1.15));
    window.__lovGame = this;
    this.renderer.shadowMap.enabled = settings.graphics !== 'low';
    soundEngine.setVolume(settings.masterVolume ?? 0.7);
    document.documentElement.style.setProperty('--ch-color', settings.crosshairColor || '#00ffcc');
  }

  _getEyeHeight(unit, baseEye = 1.55) {
    const cb = unit ? (unit.crouchBlend ?? (unit.isCrouching ? 1 : 0)) : 0;
    return baseEye - cb * 0.48;
  }

  getEnemyTargets(team) {
    if (this._enemyTargetCacheFrame !== this._frameCounter) {
      this._enemyTargetCache = {};
      this._enemyTargetCacheFrame = this._frameCounter;
    }
    if (this._enemyTargetCache[team]) return this._enemyTargetCache[team];
    const res = [];
    for (const c of this.champions) if (c.team !== team && c.alive && !((c.yoruUltUntil || 0) > this.time) && !((c.reynaDismissUntil || 0) > this.time)) res.push(c);
    for (const m of this.entities.minions) if (m.team !== team && m.alive) res.push(m);
    for (const t of this.entities.turrets) if (t.team !== team && t.alive) res.push(t);
    for (const inh of this.entities.inhibs) if (inh.team !== team && inh.alive) res.push(inh);
    for (const n of this.entities.nexuses) if (n.team !== team && n.alive) res.push(n);
    if (this.abilities?.boomBots) {
      for (const bot of this.abilities.boomBots) if (bot.team !== team && bot.alive) res.push(bot);
    }
    if (this.abilities?.yoruClones) {
      for (const cl of this.abilities.yoruClones) if (cl.team !== team && cl.alive) res.push(cl);
    }
    if (this.abilities?.reynaEyes) {
      for (const eye of this.abilities.reynaEyes) if (eye.team !== team && eye.alive) res.push(eye);
    }
    if (this.abilities?.deployables) {
      for (const dep of this.abilities.deployables) {
        if (dep.kind === 'kj_turret' && dep.team !== team && dep.alive) res.push(dep);
      }
    }
    if (team !== 'neutral') {
      for (const camp of this.entities.camps) if (camp.alive) res.push(camp);
      for (const dm of this.entities.dummies) if (dm.alive && team === 'blue') res.push(dm);
    }
    this._enemyTargetCache[team] = res;
    return res;
  }

  _getUnitFloorY(c) {
    if (this.abilities?.isUnitInIsoDuel?.(c)) return ISO_ARENA_Y;
    return this._getSurfaceHeight(c.pos.x, c.pos.z, c.pos.y);
  }

  _getSurfaceHeight(x, z) {
    return getGroundHeight(x, z);
  }

  getAllies(team) {
    return this.champions.filter((c) => c.team === team && c.alive);
  }

  _getChampById(id) {
    if (!id) return null;
    if (!this._champById || this._champByIdLen !== this.champions.length) {
      this._champById = new Map();
      for (const ch of this.champions) this._champById.set(ch.id, ch);
      this._champByIdLen = this.champions.length;
    }
    let found = this._champById.get(id);
    if (!found && this.champions.length > 0) {
      this._champById.clear();
      for (const ch of this.champions) this._champById.set(ch.id, ch);
      found = this._champById.get(id) || null;
    }
    return found || null;
  }

  _segIntersectsCircleXZ(ax, az, bx, bz, cx, cz, r) {
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return Math.hypot(ax - cx, az - cz) <= r;
    let t = ((cx - ax) * dx + (cz - az) * dz) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx;
    const pz = az + t * dz;
    return (px - cx) * (px - cx) + (pz - cz) * (pz - cz) <= r * r;
  }

  _segIntersectsWallXZ(ax, az, bx, bz, wall) {
    if (!wall) return false;
    const yaw = wall.yaw || 0;
    const p1 = worldToWallLocal(ax - wall.x, az - wall.z, yaw);
    const p2 = worldToWallLocal(bx - wall.x, bz - wall.z, yaw);
    const hw = (wall.width || 0) * 0.5;
    const hd = wall.halfDepth ?? (wall.solid ? 0.95 : 0.65);

    const dx = p2.lx - p1.lx;
    const dz = p2.lz - p1.lz;
    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-8) {
      if (p1.lx < -hw || p1.lx > hw) return false;
    } else {
      const invDx = 1 / dx;
      let tx0 = (-hw - p1.lx) * invDx;
      let tx1 = (hw - p1.lx) * invDx;
      if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
      tMin = Math.max(tMin, tx0);
      tMax = Math.min(tMax, tx1);
      if (tMin > tMax) return false;
    }

    if (Math.abs(dz) < 1e-8) {
      if (p1.lz < -hd || p1.lz > hd) return false;
    } else {
      const invDz = 1 / dz;
      let tz0 = (-hd - p1.lz) * invDz;
      let tz1 = (hd - p1.lz) * invDz;
      if (tz0 > tz1) { const tmp = tz0; tz0 = tz1; tz1 = tmp; }
      tMin = Math.max(tMin, tz0);
      tMax = Math.min(tMax, tz1);
      if (tMin > tMax) return false;
    }

    return tMin <= tMax && tMax >= 0 && tMin <= 1;
  }

  _isSegmentOccludedByWallOrSmoke(ox, oz, ux, uz, isUnderground = false) {
    const dx = ux - ox;
    const dz = uz - oz;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.05) return false;
    if (!isUnderground) {
      if (dist > 1.8) {
        const nx = dx / dist;
        const nz = dz / dist;
        const hitWall = raycastMapWalls({ x: ox, y: 1.2, z: oz }, { x: nx, y: 0, z: nz }, dist - 0.5);
        if (hitWall !== null) return true;
      }
      for (const sm of this.abilities?.smokes || []) {
        const uIn = Math.hypot(ux - sm.x, uz - sm.z) <= sm.radius;
        const oIn = Math.hypot(ox - sm.x, oz - sm.z) <= sm.radius;
        if (uIn !== oIn) return true;
        if (!uIn && !oIn && dist > 1e-4 && this._segIntersectsCircleXZ(ox, oz, ux, uz, sm.x, sm.z, sm.radius * 0.96)) {
          return true;
        }
      }
      for (const dw of this.abilities?.walls || []) {
        if (!dw || dw.isIsoArenaWall || (dw.baseY ?? 0) < -5.0 || dw.occludesVision === false) continue;
        if (this._segIntersectsWallXZ(ox, oz, ux, uz, dw)) return true;
      }
    } else {
      for (const dw of this.abilities?.walls || []) {
        if (!dw?.isIsoArenaWall) continue;
        if (this._segIntersectsWallXZ(ox, oz, ux, uz, dw)) return true;
      }
    }
    return false;
  }

  isPositionVisibleToLocalViewer(ux, uz, uy = 0) {
    const lp = this.localPlayer;
    if (!lp || !lp.pos) return true;
    const viewerUnder = (lp.pos.y ?? 0) < -5.0;
    const targetUnder = (uy ?? 0) < -5.0;
    if (viewerUnder !== targetUnder) return false;
    return !this._isSegmentOccludedByWallOrSmoke(lp.pos.x, lp.pos.z, ux, uz, viewerUnder);
  }

  _clipSegmentFractionToLocalVision(sx, sz, ex, ez, sy = 0) {
    if (!this.localPlayer) return 1;
    if (!this.isPositionVisibleToLocalViewer(sx, sz, sy)) return 0;
    if ((sy ?? 0) < -5.0) return 1;
    if (!this._isSegmentOccludedByWallOrSmoke(sx, sz, ex, ez, false)) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const mx = sx + (ex - sx) * mid;
      const mz = sz + (ez - sz) * mid;
      if (this._isSegmentOccludedByWallOrSmoke(sx, sz, mx, mz, false)) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return Math.max(0, lo);
  }

  _isVisionLineBlocked(ox, oz, ux, uz, isUnderground = false) {
    return this._isSegmentOccludedByWallOrSmoke(ox, oz, ux, uz, isUnderground);
  }

  isUnitVisibleToTeam(unit, observerTeam) {
    if (!unit.alive) return false;
    if (unit.team === observerTeam) return true;

    const duel = this.abilities?.isoDuel;
    if (duel) {
      const unitInDuel = duel.caster === unit || duel.target === unit;
      if (unitInDuel) {
        const opp = duel.caster === unit ? duel.target : duel.caster;
        if (!(opp && opp.alive && opp.team === observerTeam)) return false;
        // Kill Contract walls fully block sight until they drop
        for (const w of this.abilities.walls) {
          if (w?.isIsoArenaWall && this._segIntersectsWallXZ(opp.pos.x, opp.pos.z, unit.pos.x, unit.pos.z, w)) return false;
        }
        return true;
      }
    }

    const now = this.time;
    const isRevealed =
      (unit.glowingUntil || 0) > now ||
      (unit.revealedUntil || 0) > now ||
      (unit.sovaGlowUntil || 0) > now;
    if (isRevealed) return true;

    if ((unit.skillStealthUntil || 0) > now) return false;

    const ux = unit.pos.x;
    const uz = unit.pos.z;
    const targetUnder = (unit.pos.y ?? 0) < -5.0;

    if (unit.brushId && (unit.brushRevealedUntil || 0) <= now) {
      for (const ally of this.champions) {
        if (!ally.alive || ally.team !== observerTeam) continue;
        if (((ally.pos.y ?? 0) < -5.0) !== targetUnder) continue;
        if ((ally.brushId === unit.brushId || Math.hypot(ally.pos.x - ux, ally.pos.z - uz) <= 3.5) &&
            !this._isVisionLineBlocked(ally.pos.x, ally.pos.z, ux, uz, targetUnder)) {
          return true;
        }
      }
      if (!targetUnder) {
        for (const w of this.entities.wards) {
          if (w.team === observerTeam && (w.until || 0) > now &&
              Math.hypot(w.x - ux, w.z - uz) <= (w.radius || 14) &&
              !this._isVisionLineBlocked(w.x, w.z, ux, uz, false)) {
            return true;
          }
        }
      }
      return false;
    }

    if (!targetUnder) {
      for (const w of this.entities.wards) {
        if (w.team === observerTeam && (w.until || 0) > now &&
            Math.hypot(w.x - ux, w.z - uz) <= (w.radius || 14) &&
            !this._isVisionLineBlocked(w.x, w.z, ux, uz, false)) {
          return true;
        }
      }

      for (const t of this.entities.turrets) {
        if (t.alive && t.team === observerTeam && isInTurretRange(t, ux, uz) &&
            !this._isVisionLineBlocked(t.pos.x, t.pos.z, ux, uz, false)) {
          return true;
        }
      }
    }

    const CHAMP_VISION_RANGE = 38;
    for (const obs of this.champions) {
      if (!obs.alive || obs.team !== observerTeam) continue;
      if (((obs.pos.y ?? 0) < -5.0) !== targetUnder) continue;
      if (Math.hypot(obs.pos.x - ux, obs.pos.z - uz) <= CHAMP_VISION_RANGE &&
          !this._isVisionLineBlocked(obs.pos.x, obs.pos.z, ux, uz, targetUnder)) {
        return true;
      }
    }
    return false;
  }

  _cancelPingWheel() {
    this._pingHolding = false;
    this._pingWheelOpen = false;
    clearTimeout(this._pingHoldTimer);
    document.getElementById('ping-wheel')?.classList.add('hidden');
  }

  _updatePingWheelUI() {
    const wheel = document.getElementById('ping-wheel');
    if (!wheel) return;
    const choice = this._pingWheelChoice || 'default';
    wheel.querySelectorAll('[data-ping]').forEach((el) => {
      el.classList.toggle('active', el.dataset.ping === choice);
    });
  }

  triggerPing(unit, pingType = 'default') {
    if (!unit) return;
    const dir = new THREE.Vector3(
      -Math.sin(unit.yaw) * Math.cos(unit.pitch),
      Math.sin(unit.pitch),
      -Math.cos(unit.yaw) * Math.cos(unit.pitch)
    ).normalize();
    let px = unit.pos.x + dir.x * 18;
    let pz = unit.pos.z + dir.z * 18;
    if (dir.y < -0.05) {
      const t = Math.min(45, (unit.pos.y + 1.55) / -dir.y);
      px = unit.pos.x + dir.x * t;
      pz = unit.pos.z + dir.z * t;
    }
    this.triggerPingAt(unit, px, pz, pingType);
  }

  triggerPingAt(unit, px, pz, pingType = 'default') {
    if (!unit) return;
    const pingCols = { danger: 0xef4444, missing: 0xfacc15, omw: 0x22c55e, assist: 0x38bdf8, default: 0x0ac8b9 };
    const pingLabels = {
      danger: '⚠️ Nguy hiểm',
      missing: '❓ Kẻ địch mất tích',
      omw: '🏃 Đang tới',
      assist: '🛡️ Cần hỗ trợ',
      default: '📍 Chú ý',
    };
    this.abilities.spawnPingVfx(px, pz, pingCols[pingType] || 0x0ac8b9);
    this.activePings.push({ x: px, z: pz, pingType, until: this.time + 3.0 });
    soundEngine.playPing(pingType);
    this.hud.addChatMessage('Ping', `${unit.agent.name}: ${pingLabels[pingType] || '📍 Chú ý'} (${Math.round(px)}, ${Math.round(pz)})`, 'Team', unit.team);
    if (this.network?.roomId) {
      this.network.send({ type: 'ping_event', x: px, z: pz, team: unit.team, senderName: unit.agent.name, pingType });
    }
  }

  handleChatCommand(raw) {
    const cmd = raw.trim().toLowerCase();
    if (cmd === '/help') {
      this.hud.addChatMessage('Lệnh', '/ff (Đầu hàng sớm) · [Z] Ping bản đồ · [M] Bản đồ lớn · [P] Cửa hàng · [B] Biến về', 'Info', 'blue');
      return true;
    }
    if (cmd === '/ff') {
      if (this.time < 30) {
        this.hud.addChatMessage('Hệ thống', 'Chưa thể đầu hàng trước 00:30.', 'Info', 'blue');
      } else {
        const pTeam = this.localPlayer?.team || 'blue';
        this._finishMatch(pTeam === 'blue' ? 'red' : 'blue');
      }
      return true;
    }
    return false;
  }

  reloadWeapon(unit) {
    if (!unit.alive || unit.knockup || (unit.detainUntil || 0) > this.time || unit.agent?.noGun || unit.chamberUlt?.active || unit.chamberQActive || unit.razeUlt?.active || unit.jettUlt?.active || unit.reloadingUntil > this.time || unit.ammo >= unit.maxAmmo) return;
    const gun = WEAPONS[unit.gunId || 'spectre'];
    const reloadMult = unit.agent.id === 'waylay' ? 0.8 : 1.0;
    const reloadDur = gun.reload * reloadMult;
    unit.reloadingUntil = this.time + reloadDur;
    if (unit.isLocalPlayer) soundEngine.playReload(unit.gunId || 'spectre', { reloadDur });
  }

  _damageBulletBlocker(blocker, dmg = 30) {
    if (!blocker || typeof blocker.hp !== 'number') return;
    blocker.hp -= dmg;
    if (blocker.hp <= 0) {
      if (this.abilities?.walls) {
        const wIdx = this.abilities.walls.indexOf(blocker);
        if (wIdx >= 0) {
          if (blocker.mesh) this.abilities._disposeObject?.(blocker.mesh);
          this.abilities.walls.splice(wIdx, 1);
        }
      }
      if (this.abilities?.smokes) {
        const sIdx = this.abilities.smokes.indexOf(blocker);
        if (sIdx >= 0) {
          if (blocker.mesh) this.abilities._disposeObject?.(blocker.mesh);
          this.abilities.smokes.splice(sIdx, 1);
        }
      }
    }
  }

  _applyAttackOnHits(unit, tgt, isLaser = false) {
    const onHits = [];
    if (!tgt || tgt.isStructure) return onHits;
    const now = this.time;
    const ad = unit.stats?.ad || 60;
    const ap = unit.stats?.ap || 0;
    const baseAd = unit.agent?.baseStats?.ad || 58;

    if (unit.shotCount % 3 === 0 && unit.items.includes('kraken')) {
      const kRes = applyDamage(unit, tgt, 60 + unit.level * 5 + ad * 0.35, 'true', {});
      if (kRes.dealt > 0) onHits.push({ amount: kRes.dealt, dmgType: 'true' });
    }
    if (unit.items.includes('botrk')) {
      const bRes = applyDamage(unit, tgt, Math.max(15, tgt.hp * 0.07), 'physical', {});
      if (bRes.dealt > 0) onHits.push({ amount: bRes.dealt, dmgType: 'physical' });
    }
    if (unit.items.includes('nashor')) {
      const nRes = applyDamage(unit, tgt, 15 + ap * 0.20, 'magic', {});
      if (nRes.dealt > 0) onHits.push({ amount: nRes.dealt, dmgType: 'magic' });
    }
    if (unit.lichBaneUntil > now && unit.items.includes('lich_bane')) {
      unit.lichBaneUntil = 0;
      unit.lichBaneCdUntil = now + 1.5;
      const lbDmg = 0.75 * baseAd + 0.50 * ap;
      const lRes = applyDamage(unit, tgt, lbDmg, 'magic', {});
      if (lRes.dealt > 0) onHits.push({ amount: lRes.dealt, dmgType: 'magic' });
    }
    if ((unit.deadmansStacks || 0) >= 25 && unit.items.includes('deadmans')) {
      const ratio = (unit.deadmansStacks || 0) / 100;
      const dmDmg = (40 + ad * 0.4) * ratio;
      unit.deadmansStacks = 0;
      const dRes = applyDamage(unit, tgt, dmDmg, 'physical', {});
      if (dRes.dealt > 0) onHits.push({ amount: dRes.dealt, dmgType: 'physical' });
      if (ratio >= 0.9 && tgt.buffs) {
        tgt.buffs.push({ slow: 0.40, until: now + 1.0 });
        if (tgt.isChampion) recalcStats(tgt);
      }
    }
    // Red Buff: single-instance 3s 1% MaxHP/s True Damage + 15% Slow (cannot stack)
    if (unit.redBuffUntil > now && !tgt.isStructure) {
      tgt.redBurnUntil = now + 3.0;
      tgt.redBurnOwner = unit;
      if (tgt.buffs) {
        const ex = tgt.buffs.find((b) => b.redBuffSlow);
        if (ex) ex.until = now + 3.0;
        else tgt.buffs.push({ redBuffSlow: true, slow: 0.15, until: now + 3.0 });
        if (tgt.isChampion) recalcStats(tgt);
      }
    }
    return onHits;
  }

  tryFireWeapon(unit, isBot = false, isAirburst = false) {
    if (!unit.alive || unit.stasis || unit.knockup || unit.stunUntil > this.time || unit.suppressUntil > this.time || (unit.detainUntil || 0) > this.time) return;
    if (unit.sovaUlt?.active) return;
    if (unit.equippedAbility) return;
    if ((unit.yoruUltUntil || 0) > this.time) return;
    if (unit.steveShieldBlocking) return;
    if (unit.steveRodActive || unit.steveAppleActive) {
      if (unit.isLocalPlayer) this.unequipSteveSpecial(unit);
      return;
    }
    if (unit.razeUlt?.active) {
      const ru = unit.razeUlt;
      ru.active = false;
      ru.ammo = 0;
      unit._razeRocketUntil = this.time + 3.0;
      const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.45), unit.pos.z);
      const cosP = Math.cos(unit.pitch || 0);
      const dir = new THREE.Vector3(-Math.sin(unit.yaw) * cosP, Math.sin(unit.pitch || 0), -Math.cos(unit.yaw) * cosP).normalize();
      const spd = 42;
      const rocketMesh = this.abilities.vfx.createThrownOrb('fire', 0xf97316, { style: 'raze_rocket' });
      rocketMesh.scale.setScalar(1.35);
      rocketMesh.position.copy(eyePos).addScaledVector(dir, 0.9);
      rocketMesh.lookAt(rocketMesh.position.x + dir.x, rocketMesh.position.y + dir.y, rocketMesh.position.z + dir.z);
      this.scene.add(rocketMesh);
      this.abilities.projectiles.push({
        owner: unit,
        team: unit.team,
        isRazeRocket: true,
        orientToVelocity: true,
        x: rocketMesh.position.x,
        y: rocketMesh.position.y,
        z: rocketMesh.position.z,
        vx: dir.x * spd,
        vy: dir.y * spd,
        vz: dir.z * spd,
        dist: 0,
        maxRange: ru.range || 50,
        radius: ru.radius || 8.5,
        dmg: ru.dmg || 260,
        dmgType: 'physical',
        element: 'fire',
        color: 0xf97316,
        mesh: rocketMesh,
      });
      soundEngine.playAbility('explosion', {
        agentId: 'raze',
        slotKey: 'X',
        isLocal: !!unit.isLocalPlayer,
        dist: (!unit.isLocalPlayer && this.localPlayer) ? Math.hypot(unit.pos.x - this.localPlayer.pos.x, unit.pos.z - this.localPlayer.pos.z) : 0,
        skipVoice: true,
      });
      if (unit.isLocalPlayer) this._equipFirstPersonGun(unit.gunId || 'spectre');
      return;
    }
    if (unit.jettUlt?.active) {
      this.fireJettKnives(unit, false);
      return;
    }
    if (unit.agent?.id === 'neon' && unit.neonSprintActive && !(unit.neonUltUntil > this.time)) return;

    // Neon Overdrive (X): 40-ammo continuous right-hand laser (4 ammo / 0.6s, 1.2s reload, 0.5x dmg, 70% on-hit)
    if (unit.agent?.id === 'neon' && unit.neonUltUntil > this.time) {
      if ((unit.neonUltReloadUntil || 0) > this.time) return;
      if ((unit.neonUltAmmo ?? 40) <= 0) {
        unit.neonUltReloadUntil = this.time + 1.2;
        unit.neonUltAmmo = unit.neonUltMaxAmmo || 40;
        if (unit.isLocalPlayer) soundEngine.playReload('spectre', { reloadDur: 1.2 });
        return;
      }
      const rate = 4 / 0.6;
      if (this.time < unit.nextShotAt) return;
      unit.nextShotAt = this.time + 1 / rate;
      unit.neonUltAmmo = Math.max(0, (unit.neonUltAmmo ?? 40) - 1);
      if (unit.neonUltAmmo <= 0) {
        unit.neonUltReloadUntil = this.time + 1.2;
        unit.neonUltAmmo = unit.neonUltMaxAmmo || 40;
        if (unit.isLocalPlayer) soundEngine.playReload('spectre', { reloadDur: 1.2 });
      }
      unit.shotCount = (unit.shotCount || 0) + 1;
      unit.recallTimer = 0;

      const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.55), unit.pos.z);
      const cosP = Math.cos(unit.pitch || 0);
      const dir = new THREE.Vector3(-Math.sin(unit.yaw) * cosP, Math.sin(unit.pitch || 0), -Math.cos(unit.yaw) * cosP).normalize();
      const hit = this.raycastTargets(unit.team, eyePos, dir, 34, false);
      if (unit.isLocalPlayer) {
        soundEngine.playShot('neon_ult');
        if (this.fpWeapon?.userData) {
          this.fpWeapon.userData.recoilKick = 0.22 * (unit.isCrouching ? 0.60 : 1.0);
        }
      } else if (this.localPlayer) {
        const dShot = Math.hypot(unit.pos.x - this.localPlayer.pos.x, unit.pos.z - this.localPlayer.pos.z);
        if (dShot <= 22) soundEngine.playShot('neon_ult', { volumeMult: Math.max(0.08, (1 - dShot / 22) * 0.28) });
      }
      if (hit && hit.target) {
        const tgt = hit.target;
        const ad = unit.stats?.ad || 60;
        const ap = unit.stats?.ap || 0;
        const rawDmg = (18 + unit.level * 2 + ad * 0.28 + ap * 0.24) * 0.5;
        const res = applyDamage(unit, tgt, rawDmg, 'magic', { canCrit: true, isBasicAttack: true, headshotMult: 1.35, isHeadshot: hit.isHeadshot });
        const onHits = this._applyAttackOnHits(unit, tgt, true).map((oh) => ({ ...oh, dmg: Math.round((oh.dmg || 0) * 0.7) }));
        if (res.dealt > 0 || onHits.length) {
          this.onUnitDamaged(unit, tgt, res.dealt, res.crit, res.killed, hit.isHeadshot, { dmgType: 'magic', onHits });
        }
      } else if (hit) {
        if (hit.wallHit) this._damageBulletBlocker(hit.wallHit, 22);
        this.abilities.spawnImpactSpark(hit.point, 'world', false);
      }
      return;
    }

    // Chamber Q: Headhunter Exclusive Right-Hand Revolver (8 charges)
    if (unit.chamberQActive && !unit.chamberUlt?.active) {
      const chObj = unit.abilityCharges?.Q;
      if (!chObj || chObj.cur <= 0) {
        this.unequipChamberHeadhunter(unit);
        return;
      }
      const rate = 2.4;
      if (this.time < unit.nextShotAt) return;
      unit.nextShotAt = this.time + 1 / rate;
      unit.recallTimer = 0;

      chObj.cur = Math.max(0, chObj.cur - 1);
      const qAb = unit.agent?.abilities?.Q;
      const effRank = Math.max(1, unit.skillRanks?.Q || 1);
      const baseCd = qAb?.cd?.[Math.min((qAb.cd?.length || 1) - 1, effRank - 1)] || 12;
      if (chObj.rechargeDur <= 0) {
        const dur = calcCooldown(baseCd, unit);
        chObj.rechargeStart = this.time;
        chObj.rechargeDur = dur;
        unit.cooldowns.Q = this.time + dur;
      }

      const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.55), unit.pos.z);
      const cosP = Math.cos(unit.pitch || 0);
      const baseDir = new THREE.Vector3(
        -Math.sin(unit.yaw) * cosP,
        Math.sin(unit.pitch || 0),
        -Math.cos(unit.yaw) * cosP
      ).normalize();
      const isAds = unit.isLocalPlayer && this.mouseDownRight;
      const spread = isAds ? 0.0 : 0.006;
      const dir = baseDir.clone();
      dir.x += (Math.random() - 0.5) * spread;
      dir.y += (Math.random() - 0.5) * spread;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();

      const upAxis = Math.abs(baseDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const rightVec = new THREE.Vector3().crossVectors(baseDir, upAxis).normalize();
      const upVec = new THREE.Vector3().crossVectors(rightVec, baseDir).normalize();
      const muzzleOrigin = eyePos
        .clone()
        .addScaledVector(rightVec, isAds ? 0.01 : 0.22)
        .addScaledVector(upVec, isAds ? -0.05 : -0.14)
        .addScaledVector(baseDir, 0.58);

      const range = qAb?.params?.range || 65;
      const hit = this.raycastTargets(unit.team, eyePos, dir, range, false);
      const endPt = hit ? hit.point : eyePos.clone().addScaledVector(dir, range);

      this.abilities.vfx.spawnChamberShotBeam(muzzleOrigin, endPt, false, 0.22);
      if (unit.isLocalPlayer) {
        soundEngine.playShot('chamber_q');
        if (this.fpWeapon?.userData) {
          const u = this.fpWeapon.userData;
          const recMultQ = unit.isCrouching ? 0.60 : 1.0;
          u.recoilKick = 0.78 * recMultQ;
          u.recoilYaw = (Math.random() - 0.5) * 0.012 * recMultQ;
          if (u.flash) u.flash.visible = true;
          if (this.fpMuzzleLight) this.fpMuzzleLight.intensity = 1.5;
          this._muzzleFlashTimer = 0.045;
        }
        this._crosshairEl?.style.setProperty('--spread', '5px');
        this._crosshairSpreadTimer = 0.11;
      } else if (this.localPlayer) {
        const dShot = Math.hypot(unit.pos.x - this.localPlayer.pos.x, unit.pos.z - this.localPlayer.pos.z);
        if (dShot <= 22) soundEngine.playShot('chamber_q', { volumeMult: Math.max(0.08, (1 - dShot / 22) * 0.28) });
      }

      if (hit && hit.target) {
        const tgt = hit.target;
        const pQ = qAb?.params || {};
        const rawDmg = (pQ.dmg || 85) + (pQ.dmgPerRank || 25) * (effRank - 1) + (pQ.adRatio || 0.95) * (unit.stats?.ad || 65);
        const res = applyDamage(unit, tgt, rawDmg, 'physical', {
          canCrit: true,
          isBasicAttack: true,
          headshotMult: pQ.headshotMult || 1.65,
          isHeadshot: hit.isHeadshot,
        });
        const onHits = this._applyAttackOnHits(unit, tgt, true);
        if (res.dealt > 0 || onHits.length) {
          this.onUnitDamaged(unit, tgt, res.dealt, res.crit, res.killed, hit.isHeadshot, { dmgType: 'physical', onHits });
        }
      } else if (hit) {
        if (hit.wallHit) this._damageBulletBlocker(hit.wallHit, 55);
        this.abilities.spawnImpactSpark(hit.point, 'world', false);
      }

      if (chObj.cur <= 0) {
        setTimeout(() => {
          if (unit.chamberQActive) this.unequipChamberHeadhunter(unit);
        }, 180);
      }
      return;
    }

    // Chamber Ultimate: Tour De Force 5-Shot Scoped Heavy Sniper
    if (unit.chamberUlt?.active) {
      const cu = unit.chamberUlt;
      if (this.time < cu.nextShotAt || cu.ammo <= 0) return;
      cu.nextShotAt = this.time + 1.05;
      cu.ammo--;
      unit.recallTimer = 0;

      const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.55), unit.pos.z);
      const cosP = Math.cos(unit.pitch || 0);
      const baseDir = new THREE.Vector3(
        -Math.sin(unit.yaw) * cosP,
        Math.sin(unit.pitch || 0),
        -Math.cos(unit.yaw) * cosP
      ).normalize();
      const isScoped = unit.isLocalPlayer && this.mouseDownRight;
      const spread = isScoped ? 0.0 : 0.016;
      const dir = baseDir.clone();
      dir.x += (Math.random() - 0.5) * spread;
      dir.y += (Math.random() - 0.5) * spread;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();

      const upAxis = Math.abs(baseDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const rightVec = new THREE.Vector3().crossVectors(baseDir, upAxis).normalize();
      const upVec = new THREE.Vector3().crossVectors(rightVec, baseDir).normalize();

      const range = 110;
      const hit = this.raycastTargets(unit.team, eyePos, dir, range, false);
      const endPt = hit ? hit.point : eyePos.clone().addScaledVector(dir, range);
      const hitDist = hit ? hit.point.distanceTo(eyePos) : range;
      let muzzleOrigin;
      if (unit.isLocalPlayer && !isScoped && this.fpWeapon?.userData?.flash) {
        this.fpWeapon.updateMatrix();
        const flashLocal = this.fpWeapon.userData.flash.position.clone().applyMatrix4(this.fpWeapon.matrix);
        const fwdDist = Math.max(0.25, Math.min(-flashLocal.z, hitDist - 0.15));
        muzzleOrigin = eyePos
          .clone()
          .addScaledVector(rightVec, flashLocal.x)
          .addScaledVector(upVec, flashLocal.y)
          .addScaledVector(baseDir, fwdDist);
      } else {
        const maxFwd = Math.max(0.25, Math.min(1.38, hitDist - 0.15));
        muzzleOrigin = eyePos
          .clone()
          .addScaledVector(rightVec, isScoped ? 0.02 : 0.20)
          .addScaledVector(upVec, isScoped ? -0.05 : -0.10)
          .addScaledVector(baseDir, isScoped ? Math.min(0.85, maxFwd) : maxFwd);
      }

      this.abilities.vfx.spawnChamberShotBeam(muzzleOrigin, endPt, true, 0.30);
      if (unit.isLocalPlayer) {
        soundEngine.playShot('chamber_ult');
        if (this.fpWeapon?.userData) {
          const u = this.fpWeapon.userData;
          const recMultX = unit.isCrouching ? 0.60 : 1.0;
          u.recoilKick = 1.0 * recMultX;
          u.recoilYaw = (Math.random() - 0.5) * 0.02 * recMultX;
          if (u.flashSprite?.material) u.flashSprite.material.rotation = Math.random() * Math.PI * 2;
          if (u.flash) u.flash.visible = true;
          if (this.fpMuzzleLight) this.fpMuzzleLight.intensity = 1.8;
          this._muzzleFlashTimer = 0.05;
        }
        this._crosshairEl?.style.setProperty('--spread', '8px');
        this._crosshairSpreadTimer = 0.14;
      } else if (this.localPlayer) {
        const dShot = Math.hypot(unit.pos.x - this.localPlayer.pos.x, unit.pos.z - this.localPlayer.pos.z);
        if (dShot <= 28) soundEngine.playShot('chamber_ult', { volumeMult: Math.max(0.10, (1 - dShot / 28) * 0.35) });
      }

      if (hit && hit.target) {
        const tgt = hit.target;
        const rawDmg = cu.dmg;
        const res = applyDamage(unit, tgt, rawDmg, 'physical', {
          canCrit: true,
          isBasicAttack: false,
          headshotMult: cu.headshotMult || 1.65,
          isHeadshot: hit.isHeadshot,
        });
        if (res.dealt > 0) {
          this.onUnitDamaged(unit, tgt, res.dealt, res.crit, res.killed, hit.isHeadshot);
          if (unit.isLocalPlayer && tgt.isChampion && !tgt.isBot && this.network?.roomId) {
            this.network.send({ type: 'damage_event', targetId: tgt.id, rawDmg, dmgType: 'physical', isBasic: false });
          }
        }
        if (tgt.isChampion) {
          this.abilities.spawnChamberSlowField(unit, hit.point.x, hit.point.z, cu.slowRadius || 5.5, cu.slowDuration || 4.0);
        }
      } else if (hit) {
        if (hit.wallHit) this._damageBulletBlocker(hit.wallHit, 120);
        this.abilities.spawnImpactSpark(hit.point, 'world', false);
      }

      if (cu.ammo <= 0) {
        setTimeout(() => {
          if (unit.chamberUlt?.active) this.unequipChamberTourDeForce(unit, true);
        }, 260);
      }
      return;
    }

    // Non-gun crossover champions: Steve (Diamond Sword), Freddy (Claw), Mario (Bare Fist), Kirby (Flying Pink Orbs)
    if (unit.agent?.noGun) {
      const mode = unit.agent.weaponMode || 'fist';
      const baseRate = mode === 'kirby_orb' ? 2.08 : mode === 'claw' ? 1.85 : 1.55;
      const rate = baseRate * (1 + (unit.stats?.bonusAs || 0) * 0.65);
      if (this.time < unit.nextShotAt) return;
      unit.nextShotAt = this.time + 1 / Math.max(0.5, rate);
      unit.shotCount = (unit.shotCount || 0) + 1;
      unit.lastMeleeAt = this.time;
      unit.recallTimer = 0;

      if (unit.isLocalPlayer && this.fpWeapon) {
        this.fpWeapon.userData.swingTimer = mode === 'kirby_orb' ? 0.20 : 0.28;
        if (this.fpWeapon.userData.flash) {
          this.fpWeapon.userData.flash.visible = true;
          setTimeout(() => { if (this.fpWeapon?.userData?.flash) this.fpWeapon.userData.flash.visible = false; }, 55);
        }
        soundEngine.playMelee(mode);
      }

      const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.48), unit.pos.z);
      const cosP = Math.cos(unit.pitch || 0);
      const baseDir = new THREE.Vector3(-Math.sin(unit.yaw) * cosP, Math.sin(unit.pitch || 0), -Math.cos(unit.yaw) * cosP).normalize();

      if (mode === 'kirby_orb') {
        // Kirby nerfed basic attack: 15 + 2/lvl, -20% speed & AS
        const orbMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 12, 10),
          new THREE.MeshStandardMaterial({ color: 0xffb3c8, emissive: 0xf472b6, emissiveIntensity: 0.9, roughness: 0.15 })
        );
        const startPos = eyePos.clone().addScaledVector(baseDir, 0.9);
        orbMesh.position.copy(startPos);
        this.scene.add(orbMesh);
        this.kirbyOrbs.push({
          owner: unit,
          team: unit.team,
          mesh: orbMesh,
          pos: startPos,
          dir: baseDir.clone(),
          speed: 35.2,
          traveled: 0,
          maxRange: 34,
          dmg: 15 + 2 * (unit.level || 1),
        });
        return;
      }

      // Close-range melee strike (Steve Diamond Sword, Freddy Claw, Mario Bare Fist)
      const isFreddyQ = mode === 'claw' && (unit.freddyQUntil || 0) > this.time;
      const meleeRange = mode === 'sword' ? 5.6 : isFreddyQ ? (unit.freddyQRange || 6.2) : 4.8;
      const meleeCol = mode === 'sword' ? 0x22d3ee : isFreddyQ ? 0xdc2626 : mode === 'claw' ? 0xf59e0b : 0xef4444;
      const meleeElem = mode === 'sword' ? 'ice' : mode === 'claw' ? 'shadow' : 'fire';
      if (this.abilities?.vfx) {
        if (isFreddyQ) {
          this.abilities.vfx.spawnRedTripleClawSlash(unit.pos, unit.yaw, meleeRange);
        } else {
          this.abilities.vfx.spawnMeleeSlash(unit.pos, unit.yaw + Math.PI, meleeElem, meleeCol, meleeRange * 0.65);
        }
      }

      // Boosted melee strike so Steve, Freddy & Mario hit hard once they close in!
      const rawDmg = 56 + (unit.stats?.ad || 65) * 1.15 + (unit.stats?.ap || 0) * 0.45 + (isFreddyQ ? (unit.freddyQBonusDmg || 55) : 0);
      const hits = [];
      let bestHit = null;
      let bestDist = meleeRange;
      for (const tgt of this.getEnemyTargets(unit.team)) {
        if (!tgt.alive) continue;
        if (tgt.isStructure && !this.entities.isStructureVulnerable(tgt)) continue;
        const dx = tgt.pos.x - unit.pos.x;
        const dz = tgt.pos.z - unit.pos.z;
        const dist = Math.hypot(dx, dz) - (tgt.hitRadius || tgt.radius || 0.75);
        if (dist > meleeRange) continue;
        const dot = (dx * baseDir.x + dz * baseDir.z) / (Math.hypot(dx, dz) || 1);
        if (dot > (isFreddyQ ? 0.1 : 0.25) || dist < (isFreddyQ ? 2.2 : 1.8)) {
          if (isFreddyQ) hits.push(tgt);
          if (dist < bestDist) {
            bestDist = dist;
            bestHit = tgt;
          }
        }
      }
      const targetsToHit = isFreddyQ ? hits : (bestHit ? [bestHit] : []);
      for (const tgt of targetsToHit) {
        const res = applyDamage(unit, tgt, rawDmg, 'physical', { canCrit: true, isBasicAttack: true });
        this.onUnitDamaged(unit, tgt, res.dealt, res.crit, res.killed);
        if (isFreddyQ) {
          this.abilities._applyCC(unit, tgt, 'slow', unit.freddyQSlowDur || 2.0);
          tgt.freddyScratchUntil = this.time + 1.1;
        }
        if (unit.isLocalPlayer && tgt.isChampion && !tgt.isBot && this.network?.roomId) {
          this.network.send({ type: 'damage_event', targetId: tgt.id, rawDmg, dmgType: 'physical', isBasic: true });
        }
      }
      if (isFreddyQ && targetsToHit.length > 0) {
        this.abilities.consumeFreddyQ(unit, targetsToHit[0]);
      }
      if (mode === 'claw' && (unit.freddyXUntil || 0) > this.time && (targetsToHit.length > 0)) {
        this.abilities.consumeFreddyX(unit, targetsToHit[0]);
      }
      return;
    }

    if (unit.reloadingUntil > this.time) return;
    if (unit.ammo <= 0) { this.reloadWeapon(unit); return; }

    const gun = WEAPONS[unit.gunId || 'spectre'];
    let rate = gun.fireRate * (1 + (unit.stats?.bonusAs || 0) * 0.55);
    if (gun.rampRate && unit.isLocalPlayer) {
      const ramp = Math.min(1, this.fireHoldTime / 1.4);
      rate = (gun.fireRate + (gun.maxFireRate - gun.fireRate) * ramp) * (1 + (unit.stats?.bonusAs || 0) * 0.55);
    }
    if (isBot) rate = Math.min(rate, 6.5);
    if (this.time < unit.nextShotAt) return;

    unit.nextShotAt = this.time + 1 / Math.max(0.5, rate);
    unit.ammo--;
    unit.shotCount = (unit.shotCount || 0) + 1;
    unit.recallTimer = 0;

    // 3-second reveal after attacking inside brush!

    const recoilMult = unit.isCrouching ? 0.60 : 1.0;
    if (unit.isLocalPlayer) {
      soundEngine.playShot(gun.id, { ammoRemaining: unit.ammo });
      if (this.fpWeapon) {
        const u = this.fpWeapon.userData;
        u.recoilKick = Math.min(1.0, (u.recoilKick || 0) + (gun.pellets > 1 ? 0.95 : 0.48) * recoilMult);
        u.recoilYaw = (Math.random() - 0.5) * (gun.pellets > 1 ? 0.05 : 0.025) * recoilMult;
        if (u.flashSprite?.material) u.flashSprite.material.rotation = Math.random() * Math.PI * 2;
        if (u.flash) u.flash.visible = true;
        if (this.fpMuzzleLight) this.fpMuzzleLight.intensity = u.flashLightIntensity || 1.25;
        this._muzzleFlashTimer = 0.032;
        if (gun.id === 'bucky') u.pumpTimer = 0.34;
      }
      this._crosshairEl?.style.setProperty('--spread', '5px');
      this._crosshairSpreadTimer = 0.085;
    } else if (this.localPlayer) {
      const dShot = Math.hypot(unit.pos.x - this.localPlayer.pos.x, unit.pos.z - this.localPlayer.pos.z);
      if (dShot <= 22) {
        soundEngine.playShot(gun.id, { volumeMult: Math.max(0.08, (1 - dShot / 22) * 0.28) });
      }
    }

    const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.55), unit.pos.z);
    const cosP = Math.cos(unit.pitch || 0);
    const baseDir = new THREE.Vector3(
      -Math.sin(unit.yaw) * cosP,
      Math.sin(unit.pitch || 0),
      -Math.cos(unit.yaw) * cosP
    ).normalize();

    const isAds = unit.isLocalPlayer && this.mouseDownRight && !gun.noAds;
    const pellets = isAirburst ? 12 : (gun.pellets || 1);
    const spread = (gun.spread || 0.02) * recoilMult * (isAds ? 0.55 : 1.0) * (isBot ? 2.2 : 1.0) * (unit.blindUntil > this.time ? 4.5 : 1.0);
    const statAd = unit.stats?.ad || 60;
    const statAp = unit.stats?.ap || 0;
    // Adaptive + dual AD/AP gun scaling
    const adaptiveDmgType = statAp > statAd * 1.15 ? 'magic' : 'physical';
    const adaptiveColor = adaptiveDmgType === 'magic' ? '#a855f7' : '#ef4444';
    const totalRawAdaptive = gun.baseDmg + statAd * gun.adRatio + statAp * (gun.adRatio * 0.38);
    const perPelletAdaptive = gun.splitPelletDamage ? totalRawAdaptive / pellets : totalRawAdaptive;
    const upAxis = Math.abs(baseDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const rightVec = new THREE.Vector3().crossVectors(baseDir, upAxis).normalize();
    const upVec = new THREE.Vector3().crossVectors(rightVec, baseDir).normalize();
    const muzzleOrigin = eyePos
      .clone()
      .addScaledVector(rightVec, isAds ? 0.04 : 0.20)
      .addScaledVector(upVec, isAds ? -0.07 : -0.14)
      .addScaledVector(baseDir, 0.58);

    let hitBackdoorTurretThisShot = false;
    const pelletHitsByTarget = new Map();

    for (let i = 0; i < pellets; i++) {
      const dir = baseDir.clone();
      if (pellets > 1) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.sqrt(Math.random()) * spread;
        dir.addScaledVector(rightVec, Math.cos(ang) * rad);
        dir.addScaledVector(upVec, Math.sin(ang) * rad);
      } else {
        dir.x += (Math.random() - 0.5) * spread;
        dir.y += (Math.random() - 0.5) * spread;
        dir.z += (Math.random() - 0.5) * spread;
      }
      dir.normalize();

      const hit = this.raycastTargets(unit.team, eyePos, dir, gun.range, false);
      const endPt = hit ? hit.point : eyePos.clone().addScaledVector(dir, gun.range);

      if (i === 0 || (pellets > 1 && i < 6)) {
        // Fast-moving ballistic bullet tracer (NO glowing neon laser beam!)
        this.abilities.vfx.spawnBulletTracer(muzzleOrigin, endPt, pellets > 1);
        if (hit && unit.isLocalPlayer && (i < 3 || pellets === 1)) {
          this.abilities.spawnImpactSpark(endPt, hit.target ? 'unit' : 'world', !!hit.isHeadshot);
        }
        if (i === 0 && unit.isLocalPlayer && this.network?.roomId) {
          this.network.send({
            type: 'shoot_event',
            gunId: unit.gunId,
            sx: muzzleOrigin.x, sy: muzzleOrigin.y, sz: muzzleOrigin.z,
            ex: endPt.x, ey: endPt.y, ez: endPt.z,
          });
        }
      }

      if (hit && hit.wallHit) {
        this._damageBulletBlocker(hit.wallHit, 30 / pellets);
      } else if (hit && hit.target) {
        const tgt = hit.target;
        if (tgt.isTurret && !tgt.hasEnemyMinionsInRange) {
          if (hitBackdoorTurretThisShot) continue;
          hitBackdoorTurretThisShot = true;
        }
        const res = applyDamage(unit, tgt, perPelletAdaptive, adaptiveDmgType, {
          canCrit: true,
          isBasicAttack: true,
          headshotMult: gun.headshotMult || 1.35,
          isHeadshot: hit.isHeadshot,
        });
        if (res.outOfTurretRange && unit.isLocalPlayer && this.time - (unit._lastTurretRangeHint || 0) > 1.0) {
          unit._lastTurretRangeHint = this.time;
          this.hud.spawnDamagePopup(tgt.pos, 'Ngoài tầm trụ', '#94a3b8');
          continue;
        }
        if (res.dealt <= 0) continue;

        const prev = pelletHitsByTarget.get(tgt) || { tgt, dealt: 0, raw: 0, crit: false, headshot: false, killed: false };
        prev.dealt += res.dealt;
        prev.raw += perPelletAdaptive;
        prev.crit = prev.crit || res.crit;
        prev.headshot = prev.headshot || !!hit.isHeadshot;
        prev.killed = prev.killed || res.killed;
        pelletHitsByTarget.set(tgt, prev);
      }
    }

    for (const rec of pelletHitsByTarget.values()) {
      const { tgt, dealt, raw, crit, headshot, killed } = rec;
      const onHits = this._applyAttackOnHits(unit, tgt, false);
      this.onUnitDamaged(unit, tgt, dealt, crit, killed, headshot, { dmgType: adaptiveDmgType, adaptiveColor, onHits });
      if (unit.isLocalPlayer && tgt.isChampion && !tgt.isBot && this.network?.roomId) {
        this.network.send({ type: 'damage_event', targetId: tgt.id, rawDmg: raw, dmgType: adaptiveDmgType, isBasic: true });
      }
    }

    if (unit.ammo <= 0) this.reloadWeapon(unit);
  }

  raycastTargets(team, origin, dir, maxRange, pierceWalls = false) {
    let bestT = maxRange;
    let bestTarget = null;
    let isHeadshot = false;
    let wallHit = null;
    let blockHit = null;

    if (!pierceWalls) {
      const mapWallT = raycastMapWalls(origin, dir, bestT);
      if (mapWallT !== null && mapWallT < bestT) bestT = mapWallT;

      // Allied turrets/structures act as solid bullet-blocking walls too!
      const alliedStructT = raycastSolidStructures(origin, dir, bestT, team);
      if (alliedStructT !== null && alliedStructT < bestT) bestT = alliedStructT;

      for (const dw of this.abilities.walls) {
        if (!dw || !dw.blockBullets) continue;
        const yaw = dw.yaw || 0;
        const oL = worldToWallLocal(origin.x - dw.x, origin.z - dw.z, yaw);
        const dL = worldToWallLocal(dir.x, dir.z, yaw);
        const hw = (dw.width || 0) * 0.5;
        const hd = dw.halfDepth ?? (dw.solid ? 0.95 : 0.65);
        const minY = dw.baseY ?? 0;
        const wallH = dw.height ?? 5.0;

        let tEnter = 0.05;
        let tExit = bestT;

        if (Math.abs(dL.lx) < 1e-8) {
          if (oL.lx < -hw || oL.lx > hw) continue;
        } else {
          const invX = 1 / dL.lx;
          let tx0 = (-hw - oL.lx) * invX;
          let tx1 = (hw - oL.lx) * invX;
          if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
          tEnter = Math.max(tEnter, tx0);
          tExit = Math.min(tExit, tx1);
          if (tEnter > tExit) continue;
        }

        if (Math.abs(dL.lz) < 1e-8) {
          if (oL.lz < -hd || oL.lz > hd) continue;
        } else {
          const invZ = 1 / dL.lz;
          let tz0 = (-hd - oL.lz) * invZ;
          let tz1 = (hd - oL.lz) * invZ;
          if (tz0 > tz1) { const tmp = tz0; tz0 = tz1; tz1 = tmp; }
          tEnter = Math.max(tEnter, tz0);
          tExit = Math.min(tExit, tz1);
          if (tEnter > tExit) continue;
        }

        if (Math.abs(dir.y) < 1e-8) {
          if (origin.y < minY || origin.y > minY + wallH) continue;
        } else {
          const invY = 1 / dir.y;
          let ty0 = (minY - origin.y) * invY;
          let ty1 = (minY + wallH - origin.y) * invY;
          if (ty0 > ty1) { const tmp = ty0; ty0 = ty1; ty1 = tmp; }
          tEnter = Math.max(tEnter, ty0);
          tExit = Math.min(tExit, ty1);
          if (tEnter > tExit) continue;
        }

        const hy = origin.y + dir.y * tEnter;
        if (tEnter >= 0.05 && tEnter < bestT && hy >= minY && hy <= minY + wallH) {
          bestT = tEnter;
          wallHit = dw;
          blockHit = null;
        }
      }

      for (const sm of this.abilities.smokes) {
        if (!sm || !sm.blockBullets) continue;
        if (typeof sm.hp === 'number' && sm.hp <= 0) continue;
        const r = sm.radius || 5.8;
        const cy = sm.y ?? 0.5;
        const ox = origin.x - sm.x;
        const oy = origin.y - cy;
        const oz = origin.z - sm.z;
        const a = dir.x * dir.x + dir.y * dir.y + dir.z * dir.z;
        if (a < 1e-6) continue;
        const b = 2 * (ox * dir.x + oy * dir.y + oz * dir.z);
        const c = ox * ox + oy * oy + oz * oz - r * r;
        const disc = b * b - 4 * a * c;
        if (disc < 0) continue;
        const sd = Math.sqrt(disc);
        const t0 = (-b - sd) / (2 * a);
        const t1 = (-b + sd) / (2 * a);
        const tHit = t0 > 0.05 ? t0 : (t1 > 0.05 ? t1 : -1);
        if (tHit > 0.05 && tHit < bestT) {
          const hy = origin.y + dir.y * tHit;
          if (hy >= -0.2 && hy <= cy + r + 0.2) {
            bestT = tHit;
            wallHit = sm;
            blockHit = null;
          }
        }
      }
    }

    const targets = this.getEnemyTargets(team);
    const originUnder = origin.y < -5.0;
    for (const tgt of targets) {
      if (!tgt.alive) continue;
      if (originUnder !== ((tgt.pos?.y ?? 0) < -5.0)) continue;
      if (tgt.isStructure && !this.entities.isStructureVulnerable(tgt)) continue;
      const rad = tgt.hitRadius || (tgt.isStructure ? tgt.radius : (tgt.radius || 0.75) * 1.15);
      const crouchDrop = tgt.isChampion ? (tgt.crouchBlend ?? (tgt.isCrouching ? 1 : 0)) * 0.60 : 0;
      const baseHeight = tgt.hitHeight || (tgt.isTurret ? 9.5 : tgt.isNexus ? 6.5 : tgt.isInhib ? 4.0 : tgt.isChampion ? 2.25 : 2.0);
      const height = tgt.isChampion ? baseHeight - crouchDrop : baseHeight;
      const yMin = tgt.pos.y - 0.15;
      const yMax = tgt.pos.y + height + 0.2;

      const ox = origin.x - tgt.pos.x;
      const oz = origin.z - tgt.pos.z;
      const a = dir.x * dir.x + dir.z * dir.z;
      let tEnter = 0;
      let tExit = bestT;

      if (a < 1e-6) {
        if (ox * ox + oz * oz > rad * rad) continue;
      } else {
        const b = 2 * (ox * dir.x + oz * dir.z);
        const c = ox * ox + oz * oz - rad * rad;
        const disc = b * b - 4 * a * c;
        if (disc < 0) continue;
        const sd = Math.sqrt(disc);
        const t0 = (-b - sd) / (2 * a);
        const t1 = (-b + sd) / (2 * a);
        tEnter = Math.max(0.05, t0);
        tExit = Math.min(bestT, t1);
        if (tEnter > tExit) continue;
      }

      if (Math.abs(dir.y) > 1e-6) {
        const ty0 = (yMin - origin.y) / dir.y;
        const ty1 = (yMax - origin.y) / dir.y;
        tEnter = Math.max(tEnter, Math.min(ty0, ty1));
        tExit = Math.min(tExit, Math.max(ty0, ty1));
        if (tEnter > tExit) continue;
      } else if (origin.y < yMin || origin.y > yMax) {
        continue;
      }

      if (tEnter > 0.05 && tEnter < bestT) {
        const hy = origin.y + dir.y * tEnter;
        bestT = tEnter;
        bestTarget = tgt;
        wallHit = null;
        blockHit = null;
        isHeadshot =
          (tgt.isChampion && hy >= tgt.pos.y + (1.55 - crouchDrop * 0.833)) ||
          (tgt.isMonster && tgt.headshotY && hy >= tgt.pos.y + tgt.headshotY);
      }
    }

    if (bestTarget || wallHit || blockHit || bestT < maxRange) {
      return { target: bestTarget, wallHit, blockHit, isHeadshot, point: origin.clone().addScaledVector(dir, bestT) };
    }
    return null;
  }

  onUnitDamaged(attacker, target, dealt, crit, killed, headshot = false, meta = {}) {
    if (attacker?.isChampion && target?.isChampion && attacker.team !== target.team && dealt > 0) {
      if (attacker.brushId || (attacker.skillStealthUntil || 0) > this.time) {
        attacker.brushRevealedUntil = Math.max(attacker.brushRevealedUntil || 0, this.time + 3.0);
      }
    }
    if (!target || dealt <= 0) return;
    if (attacker?.isChampion) {
      attacker.dmgDealt = (attacker.dmgDealt || 0) + Math.round(dealt);
    }

    if (target.isChampion) {
      target.lastHitStamp = this.time;
    } else if (target.isMinion) {
      target.hitFlashTimer = 0.14;
    }

    if (target.isMonster && attacker?.isChampion && target.alive) {
      const dHome = Math.hypot(attacker.pos.x - target.homeX, attacker.pos.z - target.homeZ);
      if (!target.resetting || dHome <= (target.leashRadius || 16) * 0.9) {
        target.aggroTarget = attacker;
        target.lastAttacker = attacker;
        target.lastDamagedAt = this.time;
        target.resetting = false;
      }
    }

    if (target.isLocalPlayer && attacker?.pos) {
      this.lastDamageAngle = Math.atan2(attacker.pos.x - target.pos.x, attacker.pos.z - target.pos.z) + target.yaw;
      this.lastDamageTime = this.time;
      soundEngine.playDamageTaken();
    }

    if (attacker?.isChampion && target.isChampion && !this.abilities?.isUnitInIsoDuel?.(attacker) && (attacker.pos.y ?? 0) >= -5.0) {
      for (const tur of this.entities.turrets) {
        if (tur.alive && tur.team === target.team && isInTurretRange(tur, attacker.pos.x, attacker.pos.z)) {
          attacker.lastAttackedAllyTurretRangeUntil = this.time + 3.0;
        }
      }
      if (attacker.team !== target.team && dealt > 0) {
        for (const mn of this.entities.minions) {
          if (mn.alive && mn.team === target.team && Math.hypot(attacker.pos.x - mn.pos.x, attacker.pos.z - mn.pos.z) <= 11.5) {
            mn.aggroChamp = attacker;
            mn.aggroChampUntil = this.time + 3.0;
          }
        }
      }
    }

    if (attacker?.isLocalPlayer) {
      this.hud.triggerHitmarker(crit || headshot);
      soundEngine.playHit(crit, headshot);
      if ((target.isChampion || target.isDummy) && target.team !== attacker.team) {
        this.hud.showHitTargetHp?.(target);
      }
      const isBackdoor = target.isTurret && !target.hasEnemyMinionsInRange;
      if (isBackdoor) {
        this.hud.spawnDamagePopup(target.pos, `${dealt} (Giáp Trụ)`, '#94a3b8');
      } else {
        this.hud.spawnDamagePopup(target.pos, {
          amount: dealt,
          dmgType: meta.dmgType || 'physical',
          crit: !!crit,
          headshot: !!headshot,
          adaptiveColor: meta.adaptiveColor,
          onHits: meta.onHits || [],
        });
      }
    }

    if (target.isTurret && target.tier === 1 && target.alive) {
      const plates = Math.min(4, Math.floor((1 - target.hp / target.maxHp) * 5));
      if (plates > target.platesTaken) {
        target.platesTaken = plates;
        if (attacker?.isChampion) {
          attacker.gold += 125;
          if (attacker.isLocalPlayer) soundEngine.playGold();
        }
      }
    }

    if (!killed) return;

    if (target.isChampion) {
      this.handleChampionDeath(target, attacker);
    } else if (target.isMinion) {
      if (attacker?.isChampion) {
        const marioBonus = attacker.agent.id === 'mario' ? 5 : 0;
        attacker.gold += (target.gold || 20) + marioBonus;
        attacker.cs++;
        this.grantXP(attacker, target.xp || 58);
        if (attacker.agent.id === 'iso') attacker.shield = (attacker.shield || 0) + 45;
        if (attacker.isLocalPlayer) {
          soundEngine.playGold();
          this.hud.spawnDamagePopup(target.pos, `+${target.gold + marioBonus}g`, '#facc15');
        }
      }
    } else if (target.isMonster) {
      if (target.buff === 'drake') {
        if (attacker?.isChampion) {
          const team = attacker.team;
          const nextCnt = Math.min(3, (this.teamDrakeKills[team] || 0) + 1);
          this.teamDrakeKills[team] = nextCnt;
          for (const ally of this.champions) {
            if (ally.team === team) {
              ally.drakeStacks = nextCnt;
              recalcStats(ally);
            }
          }
          if (nextCnt >= 3) {
            this.drakeRetired = true;
            target.respawnAt = 0;
            soundEngine.playAnnouncer('drake_soul', { priority: 2 });
            this.hud.showAnnouncement('ĐỦ 3 RỒNG NGUYÊN TỐ (+6% MỌI CHỈ SỐ)!', `${attacker.agent.name} hoàn tất Linh Hồn Rồng — Rồng sẽ không xuất hiện nữa!`, attacker.agent, null);
          } else {
            target.respawnAt = this.time + 180;
            soundEngine.playAnnouncer('drake_slain', { priority: 1 });
            this.hud.showAnnouncement(`RỒNG NGUYÊN TỐ (${nextCnt}/3)`, `${attacker.agent.name} mang +${nextCnt * 2}% mọi chỉ số cho cả đội!`, attacker.agent, null);
          }
        } else {
          target.respawnAt = this.drakeRetired ? 0 : this.time + 180;
        }
      } else if (target.buff === 'baron') {
        target.respawnAt = this.time + target.respawn;
        if (attacker?.isChampion) {
          const team = attacker.team;
          this.teamBaronUntil[team] = this.time + 120; // 2 minutes!
          for (const ally of this.champions) {
            if (ally.team === team) {
              ally.baronUntil = this.time + 120;
              recalcStats(ally);
            }
          }
          soundEngine.playAnnouncer('baron_slain', { priority: 2 });
          this.hud.showAnnouncement('BARON NASHOR ĐÃ BỊ TIÊU DIỆT!', `${attacker.agent.name} cường hóa toàn bộ Lính (+20% chỉ số, to & nhanh hơn) trong 2 phút!`, attacker.agent, null);
        }
      } else {
        target.respawnAt = this.time + target.respawn;
      }
      if (attacker?.isChampion) {
        attacker.gold += target.gold || 90;
        attacker.cs += 4;
        this.grantXP(attacker, target.xp || 150);
        if (target.buff === 'blue') attacker.blueBuffUntil = this.time + 90;
        if (target.buff === 'red') attacker.redBuffUntil = this.time + 90;
        recalcStats(attacker);
      }
    } else if (target.isTurret) {
      if (attacker?.isChampion) {
        attacker.gold += 250;
        for (const ally of this.champions) if (ally.team === attacker.team && ally !== attacker) ally.gold += 100;
      }
      if (!target._destroyedAnnounced) {
        target._destroyedAnnounced = true;
        this._announceTurretDestroyed(target.team, target.lane, attacker?.agent || null, attacker?.agent?.name || null);
        if (this.network?.roomId) {
          this.network.send({
            type: 'kill_event',
            kind: 'turret',
            turretId: target.id,
            turretTeam: target.team,
            lane: target.lane,
            attackerId: attacker?.id || null,
            attackerName: attacker?.agent?.name || null,
          });
        }
      }
    } else if (target.isInhib) {
      target.respawnAt = this.time + 300;
      target.mesh.visible = false;
      soundEngine.playAnnouncer('inhib_destroyed', { priority: 1 });
      this.hud.showAnnouncement('NHÀ LÍNH ĐÃ SỤP ĐỔ!', `Lính Siêu Cấp sẽ xuất hiện ở đường ${target.lane.toUpperCase()}`, attacker?.agent, null);
    } else if (target.isNexus) {
      this._finishMatch(target.team === 'red' ? 'blue' : 'red');
    }
  }

  _announceTurretDestroyed(turretTeam, lane, attackerAgent = null, attackerName = null) {
    const localTeam = this.localPlayer?.team || 'blue';
    const isEnemyTurret = turretTeam !== localTeam;
    const laneTxt = (lane || '').toUpperCase();
    const title = isEnemyTurret ? 'Trụ địch bị đồng minh phá huỷ' : 'Trụ đồng minh đã bị phá huỷ';
    const sub = attackerName
      ? `${attackerName} đã phá hủy trụ ${laneTxt} ${isEnemyTurret ? 'địch' : 'đồng minh'}`
      : `Trụ ${laneTxt} ${isEnemyTurret ? 'địch' : 'đồng minh'} đã sụp đổ`;
    soundEngine.playAnnouncer('turret_destroyed', { priority: 1 });
    this.hud.showAnnouncement(title, sub, attackerAgent, null);
    this.hud.addKillFeed(attackerName || 'Lính / Công trình', `Trụ ${laneTxt}`, turretTeam === 'blue' ? 'red' : 'blue');
  }

  _resolveRecentChampionKiller(victim) {
    let bestChamp = null;
    let bestStamp = -Infinity;
    if (victim?.damageLog) {
      for (const [aid, tStamp] of victim.damageLog.entries()) {
        if (this.time - tStamp <= 10.0 && tStamp > bestStamp) {
          const cand = this.champions.find((c) => c.id === aid);
          if (cand && cand.isChampion && cand.team !== victim.team) {
            bestStamp = tStamp;
            bestChamp = cand;
          }
        }
      }
    }
    if (!bestChamp && victim?.lastAttacker?.isChampion && victim.lastAttacker.team !== victim.team && this.time - (victim.lastAttackerAt ?? -99) <= 10.0) {
      bestChamp = victim.lastAttacker;
    }
    return bestChamp;
  }

  handleChampionDeath(victim, killer) {
    if (this.abilities.tryInterceptDeath(victim)) return;

    this._clearUnitUltStates(victim, false);

    const hadBounty = (victim.killStreak || 0) >= 3;
    victim.deaths++;
    victim.killStreak = 0;
    victim.respawnAt = this.time + 8 + victim.level * 1.6;
    victim.recallTimer = 0;

    if (victim.team === 'blue') this.redKills++;
    else this.blueKills++;

    let killerUnit = killer && killer.isChampion && killer.team !== victim.team ? killer : this._resolveRecentChampionKiller(victim);
    if (killerUnit && killerUnit.isChampion && killerUnit.team !== victim.team) {
      killerUnit.kills++;
      killerUnit.killStreak = (killerUnit.killStreak || 0) + 1;
      killerUnit.multiKillCount = this.time - (killerUnit.lastKillAt || -99) <= 10.0 ? (killerUnit.multiKillCount || 0) + 1 : 1;
      killerUnit.lastKillAt = this.time;

      const bounty = 300 + (hadBounty ? 150 : 0) + (killerUnit.agent.id === 'chamber' ? 45 : 0);
      killerUnit.gold += bounty;
      this.grantXP(killerUnit, 180 + victim.level * 30);

      if (killerUnit.agent.id === 'jett') killerUnit.cooldowns.E = 0;
      if (killerUnit.agent.id === 'doomslayer') {
        killerUnit.hp = Math.min(killerUnit.maxHp, killerUnit.hp + Math.round(killerUnit.maxHp * 0.18));
        killerUnit.ammo = killerUnit.maxAmmo;
      }
      if (killerUnit.agent.id === 'clove' || killerUnit.agent.id === 'reyna') {
        killerUnit.hp = Math.min(killerUnit.maxHp, killerUnit.hp + Math.round(killerUnit.maxHp * 0.15));
      }

      let localAssisted = false;
      for (const [aid, tStamp] of victim.damageLog.entries()) {
        if (aid !== killerUnit.id && this.time - tStamp <= 10) {
          const assister = this.champions.find((c) => c.id === aid);
          if (assister && assister.team !== victim.team) {
            assister.assists++;
            assister.gold += 150;
            this.grantXP(assister, 80);
            if (assister.isLocalPlayer) localAssisted = true;
          }
        }
      }

      let title = 'KẺ ĐỊCH ĐÃ BỊ HẠ GỤC';
      let isFirstBlood = false;
      if (!this.firstBloodDone) {
        this.firstBloodDone = true;
        isFirstBlood = true;
        killerUnit.gold += 100;
        title = 'CHIẾN CÔNG ĐẦU!';
      } else if (killerUnit.multiKillCount >= 5) title = 'PENTAKILL!!!';
      else if (killerUnit.multiKillCount === 4) title = 'QUÉT TỨ (QUADRA KILL)!';
      else if (killerUnit.multiKillCount === 3) title = 'HẠ GỤC BA (TRIPLE KILL)!';
      else if (killerUnit.multiKillCount === 2) title = 'HẠ GỤC ĐÔI!';
      else if (hadBounty) title = 'CHẤM DỨT!';

      victim._lastKillAnnouncedAt = this.time;
      this.hud.showAnnouncement(title, `${killerUnit.agent.name} đã hạ gục ${victim.agent.name}`, killerUnit.agent, victim.agent);
      this.hud.addKillFeed(killerUnit.agent.name, victim.agent.name, killerUnit.team);
      if (this.network?.roomId && (this.isOnlineHost || killerUnit.isLocalPlayer || victim.isLocalPlayer)) {
        this.network.send({
          type: 'kill_event',
          kind: 'champion',
          title,
          sub: `${killerUnit.agent.name} đã hạ gục ${victim.agent.name}`,
          killerId: killerUnit.id,
          victimId: victim.id,
          killerLabel: killerUnit.agent.name,
          victimName: victim.agent.name,
          feedTeam: killerUnit.team,
        });
      }
      if (killerUnit.isLocalPlayer) {
        this.hud.showKillSkullBanner?.(killerUnit.agent, killerUnit.multiKillCount || 1);
      }
      soundEngine.playTakedown({
        isLocalKiller: !!killerUnit.isLocalPlayer,
        isLocalAssister: localAssisted,
        isLocalVictim: !!victim.isLocalPlayer,
        isAllyVictim: victim.team === this.localPlayer?.team,
        multiKill: killerUnit.multiKillCount || 1,
        firstBlood: isFirstBlood,
        shutdown: hadBounty,
      });
      if (killerUnit.isLocalPlayer) {
        const kid = killerUnit.agent?.id;
        const ultKillActive =
          (kid === 'jett' && killerUnit.jettUlt?.active) ||
          (kid === 'chamber' && killerUnit.chamberUlt?.active) ||
          (kid === 'neon' && (killerUnit.neonUltUntil || 0) > this.time) ||
          (kid === 'reyna' && (killerUnit.reynaUltUntil || 0) > this.time) ||
          (kid === 'raze' && ((killerUnit._razeRocketUntil || 0) > this.time || killerUnit.razeUlt?.active)) ||
          (kid === 'brimstone' && (killerUnit._brimUltUntil || 0) > this.time) ||
          (kid === 'omen' && (killerUnit._omenUltKillUntil || 0) > this.time) ||
          (kid === 'yoru' && (killerUnit._yoruPostUltKillUntil || 0) > this.time) ||
          (kid === 'iso' && this.abilities?.isoDuel?.caster === killerUnit);
        if (ultKillActive) {
          setTimeout(() => {
            soundEngine.playChampionVoice(kid, 'X', { isLocal: true, variantKey: 'X_kill', force: true });
          }, 650);
        }
      }
    } else {
      const killerLabel = killer?.isMonster ? killer.name : 'Trụ / Lính';
      const feedTeam = victim.team === 'blue' ? 'red' : 'blue';
      victim._lastKillAnnouncedAt = this.time;
      this.hud.showAnnouncement('TƯỚNG ĐÃ BỊ HẠ GỤC', `${killerLabel} đã hạ gục ${victim.agent.name}`, null, victim.agent);
      this.hud.addKillFeed(killerLabel, victim.agent.name, feedTeam);
      if (this.network?.roomId && (this.isOnlineHost || victim.isLocalPlayer)) {
        this.network.send({
          type: 'kill_event',
          kind: 'champion',
          title: 'TƯỚNG ĐÃ BỊ HẠ GỤC',
          sub: `${killerLabel} đã hạ gục ${victim.agent.name}`,
          killerId: null,
          victimId: victim.id,
          killerLabel,
          victimName: victim.agent.name,
          feedTeam,
        });
      }
      if (victim.isLocalPlayer) {
        soundEngine.playTakedown({ isLocalVictim: true });
      }
    }
    victim.damageLog.clear();
    victim.lastAttacker = null;
    victim.lastAttackerAt = -99;
    if (victim.isLocalPlayer || killerUnit?.isLocalPlayer) {
      this.emitMatchProgress();
    }
  }

  respawnChampion(champ, x, z) {
    const fountain = FOUNTAIN_POS[champ.team];
    const rx = x ?? fountain.x;
    const rz = z ?? fountain.z;
    champ.alive = true;
    champ.pos.set(rx, getGroundHeight(rx, rz), rz);
    champ.velY = 0;
    champ.knockup = null;
    champ.rootUntil = 0;
    champ.detainUntil = 0;
    champ.isCrouching = false;
    champ.crouchBlend = 0;
    champ.hp = champ.maxHp;
    champ.mp = champ.maxMp;
    champ.ammo = champ.maxAmmo;
    champ.shield = 0;
    champ.sterakShield = 0;
    if (champ.items?.includes('refillable_pot')) champ.refillableCharges = 2;
    champ.respawnAt = 0;
    champ.aiWp = 1;
    champ.aiRetreating = false;
    if (champ.isLocalPlayer) {
      this._equipFirstPersonGun(champ.gunId || 'spectre');
    }
    // Immediately flush alive state to all remote players in PvP multiplayer!
    if (champ.isLocalPlayer && this.network?.roomId) {
      this.lastNetSync = -99;
    }
  }

  grantXP(champ, amount) {
    if (champ.level >= 18) return;
    champ.xp += amount;
    let leveledUp = false;
    while (champ.level < 18) {
      const need = xpNeededForLevel(champ.level);
      if (champ.xp >= need) {
        champ.xp -= need;
        champ.level++;
        champ.skillPoints++;
        leveledUp = true;
        recalcStats(champ);
        champ.hp = Math.min(champ.maxHp, champ.hp + 85);
        champ.mp = Math.min(champ.maxMp, champ.mp + 45);
        if (champ.isLocalPlayer) {
          soundEngine.playLevelUp();
          this.abilities.spawnLevelUpVfx(champ.pos.x, champ.pos.z);
        }
      } else {
        break;
      }
    }
    if (leveledUp && champ.isLocalPlayer) {
      this.emitMatchProgress();
    }
  }

  canLevelSkill(champ, key) {
    if (champ.skillPoints <= 0) return false;
    const ab = champ.agent.abilities[key];
    const cur = champ.skillRanks[key] || 0;
    if (cur >= ab.maxRank) return false;
    if (key === 'X') {
      const reqLvl = cur === 0 ? 6 : cur === 1 ? 11 : 16;
      return champ.level >= reqLvl;
    }
    return true;
  }

  levelUpSkill(champ, key) {
    if (!this.canLevelSkill(champ, key)) return false;
    champ.skillRanks[key]++;
    champ.skillPoints--;
    if (champ.isLocalPlayer) this.emitMatchProgress();
    return true;
  }

  canShop(champ) {
    if (!champ) return false;
    if (this.mode === 'practice' || !champ.alive) return true;
    const f = FOUNTAIN_POS[champ.team];
    return Math.hypot(champ.pos.x - f.x, champ.pos.z - f.z) <= 14.5;
  }

  buyWeapon(champ, gunId) {
    if (champ?.agent?.noGun) return false;
    const gun = WEAPONS[gunId];
    if (!gun) return false;
    if (champ.isLocalPlayer && !this.canShop(champ)) return false;
    if (champ.ownedGuns.has(gunId)) {
      if (champ.skyeHealChannel?.active) this.abilities?.stopSkyeHealChannel?.(champ);
      else if (champ.equippedAbility) champ.equippedAbility = null;
      champ.gunId = gunId;
      champ.maxAmmo = gun.mag;
      champ.ammo = gun.mag;
      recalcStats(champ);
      if (champ.isLocalPlayer) {
        this._equipFirstPersonGun(gunId);
        soundEngine.playWeaponEquip(gunId);
        this.emitMatchProgress();
      }
      return true;
    }
    if (champ.gold < gun.cost) return false;
    if (champ.skyeHealChannel?.active) this.abilities?.stopSkyeHealChannel?.(champ);
    else if (champ.equippedAbility) champ.equippedAbility = null;
    const prevGun = champ.gunId;
    champ.gold -= gun.cost;
    champ.ownedGuns.add(gunId);
    champ.gunId = gunId;
    champ.maxAmmo = gun.mag;
    champ.ammo = gun.mag;
    champ.lastShopUndo = {
      kind: 'gun',
      gunId,
      prevGun,
      cost: gun.cost,
      expiresAt: performance.now() + 5000,
    };
    recalcStats(champ);
    if (champ.isLocalPlayer) {
      this._equipFirstPersonGun(gunId);
      soundEngine.playShopBuy('gun', false);
      this.hud?.update?.();
      this.emitMatchProgress();
    }
    return true;
  }

  buyItem(champ, itemId) {
    const it = ITEM_MAP[itemId];
    if (!it) return false;
    if (champ.isLocalPlayer && !this.canShop(champ)) return false;

    if (it.trinket) {
      const prevTrinket = champ.trinket || 'stealth_ward';
      if (prevTrinket === itemId) return false;
      champ.trinket = itemId;
      champ.lastShopUndo = {
        kind: 'trinket',
        itemId,
        prevTrinket,
        expiresAt: performance.now() + 5000,
      };
      if (champ.isLocalPlayer) {
        soundEngine.playShopBuy('item', false);
        this.hud?.update?.();
        this.emitMatchProgress();
      }
      return true;
    }

    if (it.elixir) {
      if (champ.gold < it.cost) return false;
      champ.gold -= it.cost;
      const prevBuff = (champ.buffs || []).find((b) => b.elixirId === itemId) || null;
      champ.buffs = (champ.buffs || []).filter((b) => b.elixirId !== itemId);
      const buff = { elixirId: itemId, name: it.name, until: this.time + 180 };
      if (itemId === 'elixir_iron') {
        buff.hpFlat = 300;
        buff.armorBonus = 15;
      } else if (itemId === 'elixir_sorcery') {
        buff.apFlat = 50;
        buff.mpRegenFlat = 10;
      } else if (itemId === 'elixir_wrath') {
        buff.adFlat = 30;
        buff.lifeStealBoost = 0.12;
      }
      champ.buffs.push(buff);
      champ.lastShopUndo = {
        kind: 'elixir',
        itemId,
        cost: it.cost,
        prevBuff,
        expiresAt: performance.now() + 5000,
      };
      champ._matchTime = this.time;
      recalcStats(champ);
      if (champ.isLocalPlayer) {
        soundEngine.playShopBuy('item', false);
        this.emitMatchProgress();
      }
      return true;
    }

    const { effectiveCost, consumedIndices } = getEffectiveItemPurchase(itemId, champ.items);
    const activeCount = champ.items.filter(Boolean).length;
    if (champ.gold < effectiveCost || activeCount - consumedIndices.length >= 6) return false;
    const restoredEntries = [];
    for (const idx of consumedIndices) {
      restoredEntries.push({ idx, itemId: champ.items[idx] });
      champ.items[idx] = null;
    }
    champ.gold -= effectiveCost;
    const emptyIdx = champ.items.findIndex((x) => !x);
    let placedIdx;
    if (emptyIdx >= 0 && emptyIdx < 6) {
      champ.items[emptyIdx] = itemId;
      placedIdx = emptyIdx;
    } else {
      placedIdx = champ.items.length;
      champ.items.push(itemId);
    }
    if (itemId === 'refillable_pot') champ.refillableCharges = 2;
    champ.lastShopUndo = {
      kind: 'item',
      itemId,
      cost: effectiveCost,
      placedIdx,
      restoredEntries,
      expiresAt: performance.now() + 5000,
    };
    champ._matchTime = this.time;
    recalcStats(champ);
    if (champ.isLocalPlayer) {
      soundEngine.playShopBuy('item', it.tier === 'legendary');
      this.hud?.update?.();
      this.emitMatchProgress();
    }
    return true;
  }

  swapItemSlots(champ, fromIdx, toIdx) {
    if (!champ || fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= 6 || toIdx >= 6) return false;
    while (champ.items.length < 6) champ.items.push(null);
    const tmp = champ.items[fromIdx] || null;
    champ.items[fromIdx] = champ.items[toIdx] || null;
    champ.items[toIdx] = tmp;
    const undo = champ.lastShopUndo;
    if (undo) {
      const remap = (idx) => (idx === fromIdx ? toIdx : idx === toIdx ? fromIdx : idx);
      if (undo.kind === 'item') {
        undo.placedIdx = remap(undo.placedIdx);
        for (const e of undo.restoredEntries || []) e.idx = remap(e.idx);
      } else if (undo.kind === 'sell') {
        undo.slotIdx = remap(undo.slotIdx);
      }
    }
    this.hud?.update?.();
    if (champ.isLocalPlayer) this.emitMatchProgress();
    return true;
  }

  getShopUndoRemainingMs(champ) {
    if (!champ?.lastShopUndo) return 0;
    const rem = champ.lastShopUndo.expiresAt - performance.now();
    if (rem <= 0) {
      champ.lastShopUndo = null;
      return 0;
    }
    return rem;
  }

  undoLastPurchase(champ) {
    if (!champ || !this.canShop(champ)) return false;
    if (this.getShopUndoRemainingMs(champ) <= 0) return false;
    const last = champ.lastShopUndo;
    champ.lastShopUndo = null;
    if (last.kind === 'item') {
      if (last.placedIdx >= 0 && champ.items[last.placedIdx] === last.itemId) {
        champ.items[last.placedIdx] = null;
      } else {
        const idx = champ.items.lastIndexOf(last.itemId);
        if (idx >= 0) champ.items[idx] = null;
      }
      for (const entry of last.restoredEntries || []) {
        if (entry.idx >= 0 && entry.idx < 6 && !champ.items[entry.idx]) {
          champ.items[entry.idx] = entry.itemId;
        } else {
          const emp = champ.items.findIndex((x) => !x);
          if (emp >= 0 && emp < 6) champ.items[emp] = entry.itemId;
          else if (champ.items.length < 6) champ.items.push(entry.itemId);
        }
      }
      champ.gold += last.cost;
    } else if (last.kind === 'sell') {
      if (last.slotIdx >= 0 && last.slotIdx < 6 && !champ.items[last.slotIdx]) {
        champ.items[last.slotIdx] = last.itemId;
      } else {
        const emp = champ.items.findIndex((x) => !x);
        if (emp >= 0 && emp < 6) champ.items[emp] = last.itemId;
        else if (champ.items.length < 6) champ.items.push(last.itemId);
      }
      champ.gold = Math.max(0, champ.gold - last.refund);
    } else if (last.kind === 'elixir') {
      champ.buffs = (champ.buffs || []).filter((b) => b.elixirId !== last.itemId);
      if (last.prevBuff && last.prevBuff.until > this.time) {
        champ.buffs.push(last.prevBuff);
      }
      champ.gold += last.cost;
    } else if (last.kind === 'trinket') {
      champ.trinket = last.prevTrinket || 'stealth_ward';
    } else if (last.kind === 'gun') {
      champ.ownedGuns.delete(last.gunId);
      champ.gunId = last.prevGun || 'spectre';
      const g = WEAPONS[champ.gunId];
      champ.maxAmmo = g.mag;
      champ.ammo = g.mag;
      champ.gold += last.cost;
      if (champ.isLocalPlayer) this._equipFirstPersonGun(champ.gunId);
    }
    champ._matchTime = this.time;
    recalcStats(champ);
    if (champ.isLocalPlayer) {
      soundEngine.playShopUndo();
      this.hud?.update?.();
      this.emitMatchProgress();
    }
    return true;
  }

  sellItem(champ, slotIdx) {
    const itemId = champ.items[slotIdx];
    if (!itemId) return false;
    if (champ.isLocalPlayer && !this.canShop(champ)) return false;
    const it = ITEM_MAP[itemId];
    const refund = Math.round((it?.cost || 100) * 0.7);
    champ.items[slotIdx] = null;
    champ.gold += refund;
    champ.lastShopUndo = {
      kind: 'sell',
      itemId,
      slotIdx,
      refund,
      expiresAt: performance.now() + 5000,
    };
    recalcStats(champ);
    if (champ.isLocalPlayer) {
      soundEngine.playShopSell();
      this.hud?.update?.();
      this.emitMatchProgress();
    }
    return true;
  }

  useActiveItem(champ, slotIdx) {
    const itemId = champ.items[slotIdx];
    if (!itemId || !champ.alive || champ.knockup) return;
    const it = ITEM_MAP[itemId];
    if (!it) return;
    const now = this.time;
    const cdKey = `item_${itemId}`;
    if ((champ.cooldowns[cdKey] || 0) > now) return;

    const itCtx = {
      isLocal: !!champ.isLocalPlayer,
      dist: (!champ.isLocalPlayer && this.localPlayer) ? Math.hypot(champ.pos.x - this.localPlayer.pos.x, champ.pos.z - this.localPlayer.pos.z) : 0,
    };
    if (it.active === 'heal_pot') {
      champ.items.splice(slotIdx, 1);
      champ.hp = Math.min(champ.maxHp, champ.hp + 150);
      soundEngine.playAbility('heal', itCtx);
    } else if (it.active === 'refillable_pot') {
      if (typeof champ.refillableCharges !== 'number') champ.refillableCharges = 2;
      if (champ.refillableCharges <= 0) return;
      champ.refillableCharges -= 1;
      champ.hp = Math.min(champ.maxHp, champ.hp + 125);
      soundEngine.playAbility('heal', itCtx);
    } else if (it.active === 'control_ward') {
      champ.items.splice(slotIdx, 1);
      const dirX = -Math.sin(champ.yaw);
      const dirZ = -Math.cos(champ.yaw);
      this.entities.placeWard(champ, champ.pos.x + dirX * 4, champ.pos.z + dirZ * 4);
      soundEngine.playAbility('generic', itCtx);
    } else if (it.active === 'zhonya') {
      const dur = it.cd || 150;
      champ.cooldowns[cdKey] = now + dur;
      champ.cooldowns[`${cdKey}_dur`] = dur;
      champ.stasisUntil = now + 2.5;
      soundEngine.playAbility('flash', itCtx);
    } else if (it.active === 'redemption') {
      const dur = it.cd || 75;
      champ.cooldowns[cdKey] = now + dur;
      champ.cooldowns[`${cdKey}_dur`] = dur;
      for (const a of this.getAllies(champ.team)) {
        if (Math.hypot(a.pos.x - champ.pos.x, a.pos.z - champ.pos.z) <= 14) a.hp = Math.min(a.maxHp, a.hp + 320);
      }
      soundEngine.playAbility('heal', itCtx);
    } else if (it.active === 'locket') {
      const dur = it.cd || 60;
      champ.cooldowns[cdKey] = now + dur;
      champ.cooldowns[`${cdKey}_dur`] = dur;
      for (const a of this.getAllies(champ.team)) {
        if (Math.hypot(a.pos.x - champ.pos.x, a.pos.z - champ.pos.z) <= 12) {
          a.shield = (a.shield || 0) + 280;
          a.shieldUntil = now + 3.0;
        }
      }
      soundEngine.playAbility('heal', itCtx);
    }
  }

  startRecall(champ) {
    if (!champ.alive || champ.knockup || champ.recallTimer > 0) return;
    if (champ.skyeHealChannel?.active) this.abilities?.stopSkyeHealChannel?.(champ);
    else if (champ.equippedAbility) champ.equippedAbility = null;
    champ.recallTimer = 6.0;
    if (champ.isLocalPlayer) soundEngine.playAbility('recall');
  }

  tryPlaceWard(champ) {
    if (!champ.alive) return;
    if ((champ.cooldowns.ward || 0) > this.time) return;
    champ.cooldowns.ward = this.time + 45;
    const dirX = -Math.sin(champ.yaw);
    const dirZ = -Math.cos(champ.yaw);
    this.entities.placeWard(champ, champ.pos.x + dirX * 4, champ.pos.z + dirZ * 4);
    soundEngine.playAbility('generic', {
      isLocal: !!champ.isLocalPlayer,
      dist: (!champ.isLocalPlayer && this.localPlayer) ? Math.hypot(champ.pos.x - this.localPlayer.pos.x, champ.pos.z - this.localPlayer.pos.z) : 0,
    });
  }

  practiceAction(action) {
    const p = this.localPlayer;
    if (!p) return;
    if (action === 'gold') p.gold += 10000;
    else if (action === 'level') this.grantXP(p, xpNeededForLevel(p.level));
    else if (action === 'cd') {
      this.practiceZeroCd = !this.practiceZeroCd;
      if (this.practiceZeroCd) this._resetUnitCooldowns(p);
      const btn = document.querySelector('#practice-toolbar button[data-pt="cd"]');
      if (btn) {
        btn.classList.toggle('active', this.practiceZeroCd);
        btn.textContent = this.practiceZeroCd ? 'Hồi chiêu 0s: BẬT' : 'Hồi chiêu 0s: TẮT';
      }
    }
    else if (action === 'heal') { p.hp = p.maxHp; p.mp = p.maxMp; }
    else if (action === 'dummy') {
      this.entities.spawnPracticeDummy(p.pos.x - Math.sin(p.yaw) * 6, p.pos.z - Math.cos(p.yaw) * 6);
    } else if (action === 'wave') this.entities.spawnWave();
    this.emitMatchProgress();
  }

  _resetUnitCooldowns(p) {
    if (!p) return;
    p.cooldowns = {};
    p.neonDashCdUntil = 0;
    p.mp = p.maxMp;
    p.energy = p.maxMp;
    if (p.abilityCharges) {
      for (const ch of Object.values(p.abilityCharges)) {
        if (ch && typeof ch === 'object') {
          ch.cur = ch.max;
          ch.rechargeDur = 0;
          ch.rechargeStart = 0;
        }
      }
    }
  }

  _finishMatch(winnerTeam) {
    if (this.ended) return;
    this.ended = true;
    this.running = false;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    const localTeam = this.localPlayer?.team || 'blue';
    soundEngine.playMatchEnd(winnerTeam === localTeam);
    this.onEndMatch({ winnerTeam, localTeam, champions: this.champions, time: this.time });
  }

  _loop(ts) {
    if (!this.running) return;
    requestAnimationFrame((t) => this._loop(t));

    const maxFps = this.settings?.maxFps ?? 240;
    if (maxFps > 0 && this._lastRenderTs && ts - this._lastRenderTs < 1000 / maxFps - 0.8) {
      return;
    }
    this._lastRenderTs = ts;

    const dt = Math.min(0.05, (ts - this._lastFrame) / 1000);
    this._lastFrame = ts;
    this.time += dt;
    this._frameCounter++;
    if (!this._matchStartAnnDone && this.time >= 1.2) {
      this._matchStartAnnDone = true;
      soundEngine.playAnnouncer('match_start');
    }

    this.fpsCounter.frames++;
    if (ts - this.fpsCounter.last >= 500) {
      this.fpsCounter.fps = Math.round((this.fpsCounter.frames * 1000) / (ts - this.fpsCounter.last));
      this.fpsCounter.frames = 0;
      this.fpsCounter.last = ts;
    }

    for (let i = this.activePings.length - 1; i >= 0; i--) {
      if (this.activePings[i].until <= this.time) this.activePings.splice(i, 1);
    }

    this._updateChampions(dt);
    this.abilities.update(dt);
    this.entities.update(dt);
    updateMapVisuals(this.mapRefs, this.time, this.localPlayer, this.champions);
    this._updateCameraAndWeapon(dt);
    this.hud.update(dt);

    if (this.network?.roomId && this.localPlayer) {
      if (this.time - this.lastNetSync >= 0.05) {
        this.lastNetSync = this.time;
        const p = this.localPlayer;
        const px = Math.round(p.pos.x * 100) / 100;
        const py = Math.round(p.pos.y * 100) / 100;
        const pz = Math.round(p.pos.z * 100) / 100;
        const pyaw = Math.round((p.yaw || 0) * 1000) / 1000;
        const ppitch = Math.round((p.pitch || 0) * 1000) / 1000;
        const php = Math.round(p.hp);
        const pmaxHp = Math.round(p.maxHp);
        const psh = Math.round(p.shield || 0);
        const pmp = Math.round(p.mp || 0);
        const itemsSig = Array.isArray(p.items) ? p.items.join(',') : '';
        const coreSig = `${px}|${py}|${pz}|${pyaw}|${ppitch}|${php}|${pmaxHp}|${psh}|${pmp}|${p.level}|${p.alive ? 1 : 0}|${p.isMoving ? 1 : 0}|${p.isCrouching ? 1 : 0}|${p.gunId}|${p.chamberUlt?.active ? 1 : 0}|${(p.reynaUltUntil || 0) > this.time ? 1 : 0}|${(p.reynaDismissUntil || 0) > this.time ? 1 : 0}|${(p.revealedUntil || 0) > this.time ? 1 : 0}|${p.kills}|${p.deaths}|${p.assists}|${p.cs}|${itemsSig}`;
        const sendItems = itemsSig !== this._lastNetItemsSig || (this.time - (this._lastNetFullSync || 0)) >= 1.0;
        if (coreSig !== this._lastNetStateSig || (this.time - (this._lastNetStateSentAt || 0)) >= 0.25) {
          this._lastNetStateSig = coreSig;
          this._lastNetStateSentAt = this.time;
          if (sendItems) {
            this._lastNetItemsSig = itemsSig;
            this._lastNetFullSync = this.time;
          }
          const psPayload = {
            type: 'player_state',
            x: px, y: py, z: pz,
            yaw: pyaw, pitch: ppitch,
            hp: php, maxHp: pmaxHp, shield: psh, mp: pmp,
            level: p.level, alive: !!p.alive,
            respawnRem: !p.alive ? Math.max(0, Math.round(((p.respawnAt || 0) - this.time) * 10) / 10) : 0,
            moving: !!p.isMoving,
            crouching: !!p.isCrouching,
            gunId: p.gunId, chamberUltActive: !!p.chamberUlt?.active,
            reynaUltActive: (p.reynaUltUntil || 0) > this.time,
            reynaDismissActive: (p.reynaDismissUntil || 0) > this.time,
            revealed: (p.revealedUntil || 0) > this.time,
            kills: p.kills, deaths: p.deaths, assists: p.assists, cs: p.cs,
          };
          if (sendItems) psPayload.items = p.items;
          this.network.send(psPayload, { droppable: true });
        }
      }
      if (this.isOnlineHost && this.time - this.lastWorldSync >= 0.12) {
        this.lastWorldSync = this.time;
        this.network.send({
          type: 'world_sync',
          blueKills: this.blueKills,
          redKills: this.redKills,
          bots: this.champions.filter((c) => c.isBot).map((b) => ({
            id: b.id, x: Number(b.pos.x.toFixed(1)), y: Number(b.pos.y.toFixed(1)), z: Number(b.pos.z.toFixed(1)),
            yaw: Number(b.yaw.toFixed(2)), hp: Math.round(b.hp), maxHp: b.maxHp,
            alive: b.alive, level: b.level, gunId: b.gunId,
            reynaUltActive: (b.reynaUltUntil || 0) > this.time,
            reynaDismissActive: (b.reynaDismissUntil || 0) > this.time,
            kills: b.kills, deaths: b.deaths, assists: b.assists, cs: b.cs,
          })),
          entities: this.entities.serializeEntitiesForSync(),
        }, { droppable: true });
      }
    }

    if (this.localPlayer && this.time - this.lastProgressSync >= 1.0) {
      this.emitMatchProgress();
    }

    if (this._needsShaderCompile) {
      this._needsShaderCompile = false;
      if (typeof this.renderer.compile === 'function' && (this.time - (this._lastShaderCompileAt || -99)) >= 2.0) {
        this._lastShaderCompileAt = this.time;
        this.renderer.compile(this.scene, this.camera);
      }
    }

    const isVisibleFn = (x, z, y = 0) => this.isPositionVisibleToLocalViewer(x, z, y);
    const clipFracFn = (sx, sz, ex, ez, sy = 0) => this._clipSegmentFractionToLocalVision(sx, sz, ex, ez, sy);
    this.abilities?.applyLocalOcclusion?.(isVisibleFn);
    this.abilities?.vfx?.applyLocalVisibility?.(isVisibleFn, clipFracFn);

    this.renderer.render(this.scene, this.camera);
  }

  _updateChampions(dt) {
    const now = this.time;
    const kb = this.settings.keybinds;
    const isClientFollower = this.network?.roomId && !this.isOnlineHost;

    for (const c of this.champions) {
      c._matchTime = now;
      if (!c.alive) {
        const deadVis = c.isLocalPlayer || !this.localPlayer || this.isPositionVisibleToLocalViewer(c.pos.x, c.pos.z, c.pos.y ?? 0);
        if (c.glowOutline) c.glowOutline.visible = false;
        animateChampionMesh(c.mesh, dt, { alive: false, visible: deadVis });
        // PvP Fix: Every human client ALWAYS respawns its own localPlayer when timer hits 0!
        if (c.isLocalPlayer && (!c.respawnAt || c.respawnAt <= 0)) {
          c.respawnAt = now + 8 + c.level * 1.6;
        }
        if ((c.isLocalPlayer || !isClientFollower) && c.respawnAt > 0 && now >= c.respawnAt) {
          this.respawnChampion(c);
        }
        continue;
      }

      const prevRiverX = c.pos.x;
      const prevRiverZ = c.pos.z;
      const wasAirborneRiver = !!c._wasAirborneForRiver;

      if (now > 15) c.gold += 2.2 * dt;
      c.hp = Math.min(c.maxHp, c.hp + (c.stats?.hpRegen || 2) * dt);
      if (!c.agent?.usesEnergy) {
        c.mp = Math.min(c.maxMp, c.mp + (c.stats?.mpRegen || 2) * dt);
      }

      const fountain = FOUNTAIN_POS[c.team];
      const inFountain = Math.hypot(c.pos.x - fountain.x, c.pos.z - fountain.z) <= 14.5;
      if (inFountain) {
        if (c.items?.includes('refillable_pot')) c.refillableCharges = 2;
        if (Math.hypot(c.pos.x - fountain.x, c.pos.z - fountain.z) <= 9.5) {
          c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.14 * dt);
          if (!c.neonSprintActive) {
            c.mp = Math.min(c.maxMp, c.mp + c.maxMp * 0.16 * dt);
          }
        }
      } else if (!this.canShop(c) && c.lastShopUndo) {
        c.lastShopUndo = null;
      }

      if (c.items.includes('warmog') && now - (c.lastCombatTime || 0) >= 6) {
        c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.05 * dt);
      }

      if (c.items.includes('sunfire')) {
        for (const e of this.getEnemyTargets(c.team)) {
          if (e.alive && Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) <= 5.5) {
            applyDamage(c, e, (22 + c.maxHp * 0.015) * dt, 'magic', {});
          }
        }
      }
      for (let bi = c.buffs.length - 1; bi >= 0; bi--) {
        const b = c.buffs[bi];
        if (b.until <= now) { c.buffs.splice(bi, 1); recalcStats(c); continue; }
        if (b.healPerSec) c.hp = Math.min(c.maxHp, c.hp + b.healPerSec * dt);
        if (b.auraDmg && now >= (b.nextTick || 0)) {
          b.nextTick = now + 0.5;
          this.abilities._hitEnemyUnitsInRadius(c, c.pos.x, c.pos.z, b.auraRadius || 6, b.auraDmg * 0.5, 'magic', {
            cc: b.auraSuppress ? 'suppress' : null, ccDur: 1.0,
          });
        }
      }

      if (c.burnUntil > now) {
        const res = applyDamage(c.burnOwner, c, (c.burnDmg || 15) * dt, 'true', {});
        if (res.killed) this.handleChampionDeath(c, c.burnOwner);
      }
      if (c.redBurnUntil > now) {
        const res = applyDamage(c.redBurnOwner, c, c.maxHp * 0.01 * dt, 'true', {});
        if (res.killed) this.handleChampionDeath(c, c.redBurnOwner);
      }
      if (c.liandryUntil > now) {
        const res = applyDamage(c.liandryOwner, c, c.maxHp * 0.015 * dt, 'magic', {});
        if (res.killed) this.handleChampionDeath(c, c.liandryOwner);
      }

      // Frozen Heart 10m Attack Speed slow aura
      if (this._frameCounter % 6 === 0) {
        for (const e of this.champions) {
          if (e.alive && e.team !== c.team && e.items?.includes('frozen_heart') && Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) <= 10) {
            c.frozenHeartDebuffUntil = now + 0.5;
            recalcStats(c);
            break;
          }
        }
      }

      // Neon Energy drain (5/s on E) / regen (+2 every 3s) + Overdrive ult expiry
      if (c.agent?.usesEnergy) {
        if (c.neonUltUntil > 0 && now >= c.neonUltUntil) {
          c.neonUltUntil = 0;
          c.neonSprintActive = false;
          recalcStats(c);
          if (c.isLocalPlayer) this._equipFirstPersonGun(c.gunId || 'spectre');
        }
        if (c.neonSprintActive && !(c.neonUltUntil > now)) {
          c._neonRegenAcc = 0;
          c.mp = Math.max(0, (c.mp ?? 100) - 5 * dt);
          if (c.mp <= 0) {
            c.neonSprintActive = false;
            recalcStats(c);
          }
        } else if (!c.neonSprintActive) {
          if ((c.mp ?? 100) < (c.maxMp || 100)) {
            c._neonRegenAcc = (c._neonRegenAcc || 0) + dt;
            if (c._neonRegenAcc >= 3.0) {
              c._neonRegenAcc -= 3.0;
              c.mp = Math.min(c.maxMp || 100, (c.mp ?? 100) + 2);
            }
          } else {
            c._neonRegenAcc = 0;
          }
        }
        c.energy = c.mp;
      }

      if (c.sterakShield > 0 && now >= (c.sterakShieldDecayStart || 0)) {
        const dec = Math.min(c.sterakShield, (c.sterakShieldDecayRate || 100) * dt);
        c.sterakShield -= dec;
        c.shield = Math.max(0, (c.shield || 0) - dec);
      }
      if (c.shield > 0 && c.shieldUntil > 0 && now >= c.shieldUntil) {
        c.shield = 0;
        c.sterakShield = 0;
      }
      c.stasis = (c.stasisUntil || 0) > now;
      c.invuln = (c.invulnUntil || 0) > now;

      if (c.reloadingUntil > 0 && now >= c.reloadingUntil) {
        c.reloadingUntil = 0;
        c.ammo = c.maxAmmo;
      }

      if (c.recallTimer > 0) {
        c.recallTimer -= dt;
        if (c.recallTimer <= 0) {
          c.recallTimer = 0;
          c.pos.set(fountain.x, getGroundHeight(fountain.x, fountain.z), fountain.z);
          c.hp = c.maxHp;
          c.mp = c.maxMp;
          c.burnUntil = 0;
          c.redBurnUntil = 0;
          if (c.isLocalPlayer) soundEngine.playAbility('blink');
        }
      }

      if (c.isLocalPlayer) {
        c.isMoving = false;
        const isDashing = (c.dashingUntil || 0) > now;
        const wantsCrouch = (this.keysDown.has('ControlLeft') || this.keysDown.has('ControlRight')) && !this.shop.isOpen() && !this.hud.isChatOpen();
        c.isCrouching = Boolean(wantsCrouch && c.alive && !c.stasis && !c.knockup && !isDashing);
        if (!c.stasis && !c.knockup && !(c.stunUntil > now) && !(c.rootUntil > now) && !(c.pullLockUntil > now) && !isDashing) {
          let moveF = 0, moveR = 0;
          if (this.keysDown.has(kb.moveForward)) moveF += 1;
          if (this.keysDown.has(kb.moveBackward)) moveF -= 1;
          if (this.keysDown.has(kb.moveRight)) moveR += 1;
          if (this.keysDown.has(kb.moveLeft)) moveR -= 1;

          if (moveF !== 0 || moveR !== 0) {
            c.recallTimer = 0;
            const len = Math.hypot(moveF, moveR);
            moveF /= len; moveR /= len;
            const sinY = Math.sin(c.yaw), cosY = Math.cos(c.yaw);
            const wx = -sinY * moveF + cosY * moveR;
            const wz = -cosY * moveF - sinY * moveR;
            const speedUnits = ((c.stats?.moveSpeed || 340) / 36) * (c.isCrouching ? 0.70 : 1.0);
            const prevX = c.pos.x;
            const prevZ = c.pos.z;
            c.pos.x += wx * speedUnits * dt;
            c.pos.z += wz * speedUnits * dt;
            if (c.pos.y < 10.5) {
              resolveSweptWallCollisions(prevX, prevZ, c.pos, 0.75, this.abilities.walls);
            } else {
              c.pos.x = Math.max(-116.8, Math.min(116.8, c.pos.x));
              c.pos.z = Math.max(-116.8, Math.min(116.8, c.pos.z));
            }
            c.isMoving = true;
          }
        }

        if (c.items?.includes('deadmans') && c.isMoving) {
          c.deadmansStacks = Math.min(100, (c.deadmansStacks || 0) + 45 * dt);
        }

        if (c.equippedAbility?.isSovaBow && !c.sovaUlt?.active && c.equippedAbility.charging) {
          if (c.knockup || c.stasis || (c.stunUntil || 0) > now) {
            c.equippedAbility.charging = false;
          } else {
            c.equippedAbility.charge01 = Math.min(1, (c.equippedAbility.charge01 || 0) + dt * 1.15);
          }
        }

        const gun = WEAPONS[c.gunId || 'spectre'];
        const isNeonUltHold = c.agent?.id === 'neon' && c.neonUltUntil > now;
        if (this.mouseDownLeft && (gun.auto || c.agent?.noGun || isNeonUltHold) && (document.pointerLockElement === this.canvas || this._canvasActive)) {
          this.fireHoldTime += dt;
          this.tryFireWeapon(c, false);
        }
      } else if (c.isBot && !isClientFollower) {
        updateBotAI(c, this, dt);
      } else if (c._netTarget && !c.isLocalPlayer && (!c.isBot || isClientFollower)) {
        const t = c._netTarget;
        const a = 1 - Math.exp(-18 * dt);
        c.pos.x += (t.x - c.pos.x) * a;
        c.pos.y += (t.y - c.pos.y) * a;
        c.pos.z += (t.z - c.pos.z) * a;
        const dYaw = Math.atan2(Math.sin(t.yaw - (c.yaw || 0)), Math.cos(t.yaw - (c.yaw || 0)));
        c.yaw = (c.yaw || 0) + dYaw * a;
        if (typeof t.pitch === 'number') {
          c.pitch = (c.pitch || 0) + (t.pitch - (c.pitch || 0)) * a;
        }
      }

      if (c.knockup) {
        const ku = c.knockup;
        const isAuthoritativeKu = c.isLocalPlayer || (c.isBot && !isClientFollower);
        if (isAuthoritativeKu && ku.remainingDist > 0) {
          const step = Math.min(ku.remainingDist, ku.speed * dt);
          const prevX = c.pos.x;
          const prevZ = c.pos.z;
          const probe = { x: prevX + ku.dirX * step, y: 0, z: prevZ + ku.dirZ * step };
          resolveSweptWallCollisions(prevX, prevZ, probe, c.radius || 0.75, this.abilities.walls);
          c.pos.x = probe.x;
          c.pos.z = probe.z;
          ku.remainingDist -= step;
        }
        if (ku.maxUntil && now >= ku.maxUntil) {
          c.knockup = null;
          this.abilities?._onKnockupLanded?.(c, ku);
        }
      }

      const floorY = this.abilities.isoDuel && (c === this.abilities.isoDuel.caster || c === this.abilities.isoDuel.target)
        ? ISO_ARENA_Y
        : this._getSurfaceHeight(c.pos.x, c.pos.z, c.pos.y);
      const isRemoteInterpolated = !c.isLocalPlayer && (!c.isBot || isClientFollower) && !!c._netTarget;
      if (isRemoteInterpolated) {
        c.velY = 0;
      } else if (((c.dashingUntil || 0) > now && c.dashing3D) || (c.hoverUntil || 0) > now) {
        c.velY = 0;
      } else if (c.pos.y > floorY + 0.02 || c.velY > 0) {
        c.velY -= 21 * dt;
        // Jett Passive (Drift): hold Jump while airborne to slow-fall glide
        if (c.agent?.id === 'jett' && c.isLocalPlayer && !c.knockup && c.pos.y > floorY + 0.15 && c.velY < 0 && this.keysDown.has(kb.jump)) {
          c.velY = Math.max(c.velY, -2.2);
        }
        c.pos.y += c.velY * dt;
        if (c.pos.y <= floorY) {
          c.pos.y = floorY;
          c.velY = 0;
          resolveCircleCollisions(c.pos, 0.75, this.abilities.walls);
          if (c.knockup) {
            const ku = c.knockup;
            c.knockup = null;
            this.abilities?._onKnockupLanded?.(c, ku);
          }
        }
      } else {
        c.pos.y = floorY;
        c.velY = 0;
        if (c.knockup && now >= (c.knockup.startedAt || 0) + 0.08) {
          const ku = c.knockup;
          c.knockup = null;
          this.abilities?._onKnockupLanded?.(c, ku);
        }
      }

      const inIsoDuel = !!this.abilities?.isUnitInIsoDuel?.(c);
      const isAirNowRiver = c.pos.y > floorY + 0.35;
      const inRiverNow = !inIsoDuel && c.pos.y > -2.0 && c.pos.y <= floorY + 0.35 && isPointInRiver(c.pos.x, c.pos.z);
      if (wasAirborneRiver && !isAirNowRiver && inRiverNow) {
        const camD = this.localPlayer ? Math.hypot(c.pos.x - this.localPlayer.pos.x, c.pos.z - this.localPlayer.pos.z) : 0;
        if (camD <= 55) this.abilities?.vfx?.spawnRiverStep?.(c.pos.x, c.pos.z, 0, 0, 0.85);
        c._riverStepDist = 0;
      }
      c._wasAirborneForRiver = isAirNowRiver;
      if (c.isMoving && inRiverNow) {
        const rDx = c.pos.x - prevRiverX;
        const rDz = c.pos.z - prevRiverZ;
        const rStep = Math.hypot(rDx, rDz);
        if (rStep > 0.001 && rStep < 4.0) {
          c._riverStepDist = (c._riverStepDist || 0) + rStep;
          if (c._riverStepDist >= 0.95) {
            c._riverStepDist = 0;
            const camD = this.localPlayer ? Math.hypot(c.pos.x - this.localPlayer.pos.x, c.pos.z - this.localPlayer.pos.z) : 0;
            if (camD <= 55) {
              this.abilities?.vfx?.spawnRiverStep?.(c.pos.x, c.pos.z, rDx / rStep, rDz / rStep, 0.6);
            }
          }
        }
      } else if (!inRiverNow) {
        c._riverStepDist = 0;
      }

      c.brushId = getBrushIdAt(c.pos.x, c.pos.z);

      c.mesh.rotation.y = c.yaw + Math.PI;
      c.mesh.scale.setScalar((c.agent?.id === 'steve' && (c.steveUltUntil || 0) > now) ? 1.2 : 1.0);
      const occludedFromLocal = !c.isLocalPlayer && this.localPlayer
        ? !this.isPositionVisibleToLocalViewer(c.pos.x, c.pos.z, c.pos.y ?? 0)
        : false;
      const visibleToLocal = !occludedFromLocal && (this.localPlayer ? this.isUnitVisibleToTeam(c, this.localPlayer.team) : true);
      const distToCam = this.localPlayer ? Math.hypot(c.pos.x - this.localPlayer.pos.x, c.pos.z - this.localPlayer.pos.z) : 0;
      const inRange80 = distToCam <= 80 || (!!this.abilities?.isUnitInIsoDuel?.(c) && !!this.abilities?.isUnitInIsoDuel?.(this.localPlayer));
      if (c.glowOutline) {
        const isEnemyToLocal = !this.localPlayer || c.team !== this.localPlayer.team;
        const isGlowing = !occludedFromLocal && !c.isLocalPlayer && isEnemyToLocal && c.alive && ((c.glowingUntil || 0) > now || (c.revealedUntil || 0) > now || (c.sovaGlowUntil || 0) > now);
        c.glowOutline.visible = isGlowing;
        if (isGlowing) this.abilities?.vfx?.updateTargetGlowOutline?.(c.glowOutline, now);
      }
      const targetCrouch = c.alive && c.isCrouching ? 1 : 0;
      c.crouchBlend = (c.crouchBlend || 0) + (targetCrouch - (c.crouchBlend || 0)) * Math.min(1, dt * 14);
      if (c.crouchBlend < 0.002 && !targetCrouch) c.crouchBlend = 0;

      const champVisible = !c.isLocalPlayer && !occludedFromLocal && visibleToLocal && (inRange80 || !!c.glowOutline?.visible);
      const reynaStream = !c.isLocalPlayer && c.alive && (c.reynaDismissUntil || 0) > now && !((c.reynaUltUntil || 0) > now) && !((c.skillStealthUntil || 0) > now);
      const shouldAnim = c.isLocalPlayer || ((inRange80 || c.glowOutline?.visible) && (distToCam < 52 || ((this._frameCounter + (c.slot || 0)) % 3 === 0)));
      if (shouldAnim) {
        animateChampionMesh(c.mesh, distToCam >= 52 ? dt * 3 : dt, {
          alive: c.alive,
          moving: c.isMoving,
          crouching: !!c.isCrouching,
          crouchBlend: c.crouchBlend || 0,
          agentId: c.agent?.id,
          inAir: c.pos.y > floorY + 0.08,
          velY: c.velY,
          shooting: now - (c.nextShotAt - 0.1) < 0.14,
          reloading: (c.reloadingUntil || 0) > now,
          meleeSwing: now - (c.lastMeleeAt || -99) < 0.28,
          recalling: (c.recallTimer || 0) > 0,
          hitStamp: c.lastHitStamp || 0,
          throwing: (c.throwAnimUntil || 0) > now,
          castAnim: c.castAnim,
          ultFormActive: (c.ultFormUntil || 0) > now,
          reynaStream,
          gunId: c.chamberUlt?.active ? 'tour_de_force' : c.gunId,
          hasShield: c.shield > 0,
          stasis: c.stasis,
          visible: champVisible,
          ccFlags: {
            blind: (c.blindUntil || 0) > now,
            nearsight: (c.nearsightUntil || 0) > now,
            fragile: (c.fragileUntil || 0) > now,
            stun: (c.stunUntil || 0) > now,
            root: (c.rootUntil || 0) > now,
            slow: Array.isArray(c.buffs) && c.buffs.some((b) => (b.slow || 0) > 0 && b.until > now),
            hinder: Array.isArray(c.buffs) && c.buffs.some((b) => b.hinder && b.until > now),
          },
        });
      } else {
        c.mesh.visible = champVisible;
      }
    }

    // Tick Kirby flying pink energy pellets
    for (let i = this.kirbyOrbs.length - 1; i >= 0; i--) {
      const orb = this.kirbyOrbs[i];
      const step = orb.speed * dt;
      // Gentle homing toward nearest enemy champion within narrow forward cone
      let homeTgt = null;
      let homeBest = 12;
      for (const e of this.getEnemyTargets(orb.team)) {
        if (!e.alive || !e.isChampion) continue;
        const dx = e.pos.x - orb.pos.x, dz = e.pos.z - orb.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < homeBest && d > 0.2) {
          const dot = (dx * orb.dir.x + dz * orb.dir.z) / d;
          if (dot > 0.72) { homeBest = d; homeTgt = e; }
        }
      }
      if (homeTgt) {
        const desired = new THREE.Vector3(homeTgt.pos.x - orb.pos.x, (homeTgt.pos.y + 1.2) - orb.pos.y, homeTgt.pos.z - orb.pos.z).normalize();
        orb.dir.lerp(desired, Math.min(1, dt * 6.5)).normalize();
      }

      const wallT = raycastMapWalls(orb.pos, orb.dir, step);
      let blockedPt = wallT !== null ? orb.pos.clone().addScaledVector(orb.dir, wallT) : null;
      let hitBlocker = null;

      if (!blockedPt && this.abilities) {
        const nextPos = orb.pos.clone().addScaledVector(orb.dir, step);
        for (const dw of this.abilities.walls || []) {
          if (!dw || !dw.blockBullets) continue;
          const wallH = dw.height ?? 5.0;
          const avgY = (orb.pos.y + nextPos.y) * 0.5;
          if ((orb.pos.y > wallH && nextPos.y > wallH) || avgY < -0.2) continue;
          if (this._segIntersectsWallXZ(orb.pos.x, orb.pos.z, nextPos.x, nextPos.z, dw)) {
            blockedPt = orb.pos.clone().addScaledVector(orb.dir, step * 0.5);
            hitBlocker = dw;
            break;
          }
        }
        if (!blockedPt) {
          for (const sm of this.abilities.smokes || []) {
            if (!sm || !sm.blockBullets) continue;
            if (typeof sm.hp === 'number' && sm.hp <= 0) continue;
            const r = sm.radius || 5.8;
            const cy = sm.y ?? 0.5;
            const ox = orb.pos.x - sm.x;
            const oy = orb.pos.y - cy;
            const oz = orb.pos.z - sm.z;
            const b = 2 * (ox * orb.dir.x + oy * orb.dir.y + oz * orb.dir.z);
            const cVal = ox * ox + oy * oy + oz * oz - r * r;
            const disc = b * b - 4 * cVal;
            if (disc >= 0) {
              const sd = Math.sqrt(disc);
              const t0 = (-b - sd) * 0.5;
              const t1 = (-b + sd) * 0.5;
              const tHit = t0 >= 0 ? t0 : (t1 >= 0 ? t1 : -1);
              if (tHit >= 0 && tHit <= step) {
                const pt = orb.pos.clone().addScaledVector(orb.dir, tHit);
                if (pt.y >= -0.2 && pt.y <= cy + r + 0.2) {
                  blockedPt = pt;
                  hitBlocker = sm;
                  break;
                }
              }
            }
          }
        }
      }

      if (blockedPt) {
        if (hitBlocker) this._damageBulletBlocker(hitBlocker, orb.dmg || 25);
        if (this.abilities?.vfx) {
          this.abilities.vfx.spawnImpactBurst(blockedPt.x, blockedPt.y, blockedPt.z, 1.1, 'cosmic', 0xf472b6, 0.22);
        }
        this.scene.remove(orb.mesh);
        this.kirbyOrbs.splice(i, 1);
        continue;
      }
      orb.pos.addScaledVector(orb.dir, step);
      orb.traveled += step;
      orb.mesh.position.copy(orb.pos);
      orb.mesh.visible = this.isPositionVisibleToLocalViewer(orb.pos.x, orb.pos.z, orb.pos.y ?? 0);
      if (Math.random() < 0.65 && this.abilities?.vfx) {
        this.abilities.vfx.emitThrowTrail(orb.pos, 'cosmic', 0xf472b6);
      }

      let hitTarget = null;
      for (const e of this.getEnemyTargets(orb.team)) {
        if (!e.alive) continue;
        if (e.isStructure && !this.entities.isStructureVulnerable(e)) continue;
        const r = (e.hitRadius || e.radius || 0.75) + 0.35;
        const h = e.hitHeight || (e.isTurret ? 9.5 : e.isNexus ? 6.5 : 2.3);
        if (Math.hypot(e.pos.x - orb.pos.x, e.pos.z - orb.pos.z) <= r && orb.pos.y >= e.pos.y - 0.3 && orb.pos.y <= e.pos.y + h + 0.4) {
          hitTarget = e;
          break;
        }
      }
      if (hitTarget) {
        const res = applyDamage(orb.owner, hitTarget, orb.dmg, 'magic', { canCrit: true, isBasicAttack: true });
        this.onUnitDamaged(orb.owner, hitTarget, res.dealt, res.crit, res.killed);
        if (orb.owner?.isLocalPlayer && hitTarget.isChampion && !hitTarget.isBot && this.network?.roomId) {
          this.network.send({ type: 'damage_event', targetId: hitTarget.id, rawDmg: orb.dmg, dmgType: 'magic', isBasic: true });
        }
        if (this.abilities?.vfx) {
          this.abilities.vfx.spawnImpactBurst(orb.pos.x, orb.pos.y, orb.pos.z, 1.35, 'cosmic', 0xf472b6, 0.25);
        }
        this.scene.remove(orb.mesh);
        this.kirbyOrbs.splice(i, 1);
      } else if (orb.traveled >= orb.maxRange) {
        this.scene.remove(orb.mesh);
        this.kirbyOrbs.splice(i, 1);
      }
    }
  }

  fireJettKnives(unit, throwAll = false) {
    const ju = unit?.jettUlt;
    if (!ju || !ju.active || !unit.alive || unit.stasis || unit.knockup || (unit.stunUntil || 0) > this.time || (unit.suppressUntil || 0) > this.time || ju.knives <= 0) return;
    if (!throwAll && this.time < (ju.nextFireAt || 0)) return;
    ju.nextFireAt = this.time + 0.18;

    const count = throwAll ? ju.knives : 1;
    ju.knives = Math.max(0, ju.knives - count);
    unit.recallTimer = 0;

    const eyePos = new THREE.Vector3(unit.pos.x, unit.pos.y + this._getEyeHeight(unit, 1.55), unit.pos.z);
    const cosP = Math.cos(unit.pitch || 0);
    const baseDir = new THREE.Vector3(-Math.sin(unit.yaw) * cosP, Math.sin(unit.pitch || 0), -Math.cos(unit.yaw) * cosP).normalize();

    for (let i = 0; i < count; i++) {
      const dir = baseDir.clone();
      if (throwAll && count > 1) {
        const sp = 0.035;
        dir.x += (Math.random() - 0.5) * sp;
        dir.y += (Math.random() - 0.5) * sp * 0.6;
        dir.z += (Math.random() - 0.5) * sp;
        dir.normalize();
      }
      const hit = this.raycastTargets(unit.team, eyePos, dir, ju.range || 45, false);
      const endPt = hit ? hit.point : eyePos.clone().addScaledVector(dir, ju.range || 45);
      this.abilities.vfx.spawnJettKnifeProj(eyePos.clone().addScaledVector(dir, 0.4), endPt, 0.16);
      if (hit && hit.target) {
        const tgt = hit.target;
        const res = applyDamage(unit, tgt, ju.dmg, 'physical', {
          canCrit: true,
          isBasicAttack: false,
          headshotMult: ju.headshotMult || 1.8,
          isHeadshot: hit.isHeadshot,
        });
        if (res.dealt > 0) this.onUnitDamaged(unit, tgt, res.dealt, res.crit, res.killed, hit.isHeadshot);
      } else if (hit) {
        if (hit.wallHit) this._damageBulletBlocker(hit.wallHit, 55);
        this.abilities.spawnImpactSpark(hit.point, 'world', false);
      }
    }

    if (unit.isLocalPlayer) {
      soundEngine.playAbility('slash', { agentId: 'jett', slotKey: 'X', isLocal: true, skipVoice: true });
      if (this.fpWeapon?.userData?.knifeSlots) {
        const slots = this.fpWeapon.userData.knifeSlots;
        for (let i = 0; i < slots.length; i++) {
          slots[i].visible = i < ju.knives;
        }
        this.fpWeapon.userData.recoilKick = (throwAll ? 0.85 : 0.35) * (unit.isCrouching ? 0.60 : 1.0);
      }
    }

    if (ju.knives <= 0) {
      setTimeout(() => {
        if (unit.jettUlt?.active) this.unequipJettKnives(unit, true);
      }, 150);
    }
  }

  _updateSteveAndPlacementPreviews(p, dt) {
    const now = this.time;
    // 1. Steve Shield (Q) left-hand raise & 10s end heal + Golden Apple (E) 1s hold eat + Ult regen
    if (p?.alive) {
      if ((p.steveShieldUntil || 0) > now) {
        p.steveShieldBlocking = !!this.mouseDownRight;
        if (this.fpSteveShield) {
          this.fpSteveShield.visible = true;
          const tx = p.steveShieldBlocking ? -0.16 : -0.32;
          const ty = p.steveShieldBlocking ? -0.06 : -0.18;
          const tz = p.steveShieldBlocking ? -0.34 : -0.44;
          this.fpSteveShield.position.x += (tx - this.fpSteveShield.position.x) * Math.min(1, dt * 16);
          this.fpSteveShield.position.y += (ty - this.fpSteveShield.position.y) * Math.min(1, dt * 16);
          this.fpSteveShield.position.z += (tz - this.fpSteveShield.position.z) * Math.min(1, dt * 16);
        }
      } else if (p.steveShieldUntil > 0) {
        p.steveShieldUntil = 0;
        p.steveShieldBlocking = false;
        this.abilities?.clearAbilityActiveDuration(p, 'Q');
        this.attachSteveShield(p, false);
        p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * (p.steveShieldEndHealPct || 0.10)));
        soundEngine.playAbility('heal', { agentId: 'steve', slotKey: 'Q', isLocal: true, skipVoice: true });
      }
      if (p.steveAppleActive) {
        if (this.mouseDownRight) {
          p.steveAppleHoldTime = (p.steveAppleHoldTime || 0) + dt;
          if (p.steveAppleHoldTime >= (p.steveAppleParams?.eatTime || 1.0)) {
            const sp = p.steveAppleParams || {};
            p.shield = (p.shield || 0) + Math.round(p.maxHp * (sp.shieldPct || 0.12));
            p.shieldUntil = now + 5.0;
            p.steveAppleRegenUntil = now + (sp.regenDur || 5.0);
            p.steveAppleRegenPct = sp.regenPctPerSec || 0.02;
            this.abilities?.setAbilityActiveDuration(p, 'E', sp.regenDur || 5.0, now);
            soundEngine.playAbility('heal', { agentId: 'steve', slotKey: 'E', isLocal: true, skipVoice: true });
            this.unequipSteveSpecial(p);
          }
        } else {
          p.steveAppleHoldTime = 0;
        }
      }
      if ((p.steveAppleRegenUntil || 0) > now) {
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * (p.steveAppleRegenPct || 0.02) * dt);
      }
      if ((p.steveUltUntil || 0) > now) {
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * (p.steveUltRegenPct || 0.015) * dt);
      }
    }

    // 2. Ground rectangular wall preview (or 2 parallel forward lines for Neon C) & Killjoy E 3D turret preview
    const eqKind = p?.equippedAbility?.ab?.kind;
    const isNeonWall = eqKind === 'wall' && p.agent?.id === 'neon';
    if (isNeonWall) {
      if (this._wallPreviewMesh) this._wallPreviewMesh.visible = false;
      const col = p.equippedAbility.color || 0x38bdf8;
      const len = p.equippedAbility.p?.width || 20;
      if (!this._neonWallPreviewGroup) {
        const grp = new THREE.Group();
        const mat = new THREE.LineBasicMaterial({ color: col });
        for (const side of [-1.6, 1.6]) {
          const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.18, 0.10, len));
          const ln = new THREE.LineSegments(geo, mat);
          ln.position.set(side, 0.15, -len * 0.5);
          grp.add(ln);
        }
        this.scene.add(grp);
        this._neonWallPreviewGroup = grp;
      }
      this._neonWallPreviewGroup.visible = true;
      this._neonWallPreviewGroup.position.set(p.pos.x, 0, p.pos.z);
      this._neonWallPreviewGroup.rotation.y = p.yaw || 0;
    } else {
      if (this._neonWallPreviewGroup) this._neonWallPreviewGroup.visible = false;
      if (eqKind === 'wall' || eqKind === 'deadlock_wall') {
        const col = p.equippedAbility.color || p.agent?.colors?.accent || 0x38bdf8;
        const w = p.equippedAbility.p?.width || 13;
        if (!this._wallPreviewMesh) {
          const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.12, 0.9));
          this._wallPreviewMesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: col }));
          this.scene.add(this._wallPreviewMesh);
        }
        const tgt = this.abilities._aimGroundPoint(p, p.equippedAbility.p?.range || 18);
        this._wallPreviewMesh.visible = true;
        this._wallPreviewMesh.material.color.setHex(col);
        this._wallPreviewMesh.scale.set(w, 1, 1);
        this._wallPreviewMesh.position.set(tgt.x, 0.15, tgt.z);
        this._wallPreviewMesh.rotation.y = p.yaw || 0;
      } else if (this._wallPreviewMesh) {
        this._wallPreviewMesh.visible = false;
      }
    }

    if (eqKind === 'kj_turret') {
      if (!this._kjPreviewMesh) {
        this._kjPreviewMesh = createKilljoyTurretMesh(true);
        this.scene.add(this._kjPreviewMesh);
      }
      const tgt = this.abilities._aimGroundPoint(p, 14);
      const flip = p.equippedAbility.turretFlip ? Math.PI : 0;
      this._kjPreviewMesh.visible = true;
      this._kjPreviewMesh.position.set(tgt.x, 0, tgt.z);
      this._kjPreviewMesh.rotation.y = Math.atan2(-Math.sin(p.yaw || 0), -Math.cos(p.yaw || 0)) + flip;
    } else if (this._kjPreviewMesh) {
      this._kjPreviewMesh.visible = false;
    }

    if (p?.equippedAbility?.isYoruClone) {
      if (!this._yoruClonePreviewMesh) {
        this._yoruClonePreviewMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.65, 0.92, 24),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
        );
        this._yoruClonePreviewMesh.rotation.x = -Math.PI / 2;
        this.scene.add(this._yoruClonePreviewMesh);
      }
      const tgt = this.abilities._aimGroundPoint(p, p.equippedAbility.p?.placeRange || 14);
      this._yoruClonePreviewMesh.visible = true;
      this._yoruClonePreviewMesh.position.set(tgt.x, 0.14, tgt.z);
    } else if (this._yoruClonePreviewMesh) {
      this._yoruClonePreviewMesh.visible = false;
    }

    if (eqKind === 'anchor_tp' && (p.agent?.id === 'tejo' || p.equippedAbility.p?.aimGroundPlace)) {
      const col = p.equippedAbility.color || 0xf59e0b;
      if (!this._tejoTpPreviewMesh) {
        this._tejoTpPreviewMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.65, 0.96, 28),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.80, side: THREE.DoubleSide, depthWrite: false })
        );
        this._tejoTpPreviewMesh.rotation.x = -Math.PI / 2;
        this.scene.add(this._tejoTpPreviewMesh);
      }
      const tgt = this.abilities._aimGroundPoint(p, p.equippedAbility.p?.range || 24);
      this._tejoTpPreviewMesh.material.color.setHex(col);
      this._tejoTpPreviewMesh.visible = true;
      this._tejoTpPreviewMesh.position.set(tgt.x, getGroundHeight(tgt.x, tgt.z) + 0.14, tgt.z);
    } else if (this._tejoTpPreviewMesh) {
      this._tejoTpPreviewMesh.visible = false;
    }

    if (eqKind === 'smoke' && (p.equippedAbility.p?.thrown || p.agent?.id === 'jett')) {
      const col = p.equippedAbility.color || p.agent?.colors?.accent || 0xe2e8f0;
      const rad = Math.min(2.2, (p.equippedAbility.p?.radius || 5) * 0.45);
      if (!this._smokeThrowPreviewMesh) {
        this._smokeThrowPreviewMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.78, 1.0, 32),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
        );
        this._smokeThrowPreviewMesh.rotation.x = -Math.PI / 2;
        this.scene.add(this._smokeThrowPreviewMesh);
      }
      const tgt = this.abilities._aimGroundPoint(p, p.equippedAbility.p?.range || 20);
      this._smokeThrowPreviewMesh.material.color.setHex(col);
      this._smokeThrowPreviewMesh.scale.set(rad, rad, 1);
      this._smokeThrowPreviewMesh.visible = true;
      this._smokeThrowPreviewMesh.position.set(tgt.x, getGroundHeight(tgt.x, tgt.z) + 0.14, tgt.z);
    } else if (this._smokeThrowPreviewMesh) {
      this._smokeThrowPreviewMesh.visible = false;
    }
  }

  _updateNeonContinuousLaser(p, dt = 0.016) {
    const active = Boolean(
      p?.alive &&
      p.agent?.id === 'neon' &&
      p.neonUltUntil > this.time &&
      this.mouseDownLeft &&
      !this.shop.isOpen() &&
      !this.hud.isChatOpen()
    );
    if (!active) {
      if (this._neonLaserGroup) this._neonLaserGroup.visible = false;
      return;
    }
    if (!this._neonLaserGroup) {
      this._neonLaserGroup = this.abilities.vfx.createNeonOverdriveLaserGroup();
      this.scene.add(this._neonLaserGroup);
    }

    const eyePos = new THREE.Vector3(p.pos.x, p.pos.y + this._getEyeHeight(p, 1.55), p.pos.z);
    const cosP = Math.cos(p.pitch || 0);
    const dir = new THREE.Vector3(-Math.sin(p.yaw) * cosP, Math.sin(p.pitch || 0), -Math.cos(p.yaw) * cosP).normalize();
    const hit = this.raycastTargets(p.team, eyePos, dir, 34, false);
    const endPt = hit ? hit.point : eyePos.clone().addScaledVector(dir, 34);

    const upAxis = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const rightVec = new THREE.Vector3().crossVectors(dir, upAxis).normalize();
    const upVec = new THREE.Vector3().crossVectors(rightVec, dir).normalize();
    const startPt = eyePos
      .clone()
      .addScaledVector(rightVec, 0.21)
      .addScaledVector(upVec, -0.10)
      .addScaledVector(dir, 0.48);

    const clipFrac = this._clipSegmentFractionToLocalVision(startPt.x, startPt.z, endPt.x, endPt.z, startPt.y ?? 0);
    if (clipFrac <= 0.01) {
      this._neonLaserGroup.visible = false;
      return;
    }
    const visEndPt = clipFrac < 0.999 ? startPt.clone().lerp(endPt, clipFrac) : endPt;
    this.abilities.vfx.updateNeonOverdriveLaserGroup(this._neonLaserGroup, startPt, visEndPt, dt, this.time);
    if (this._neonLaserGroup.visible) {
      this._neonLaserGroup.visible = this.isPositionVisibleToLocalViewer(startPt.x, startPt.z, startPt.y ?? 0);
    }
  }

  _updateCameraAndWeapon(dt) {
    const p = this.localPlayer;
    if (!p) return;
    if (p.alive) {
      this.camera.position.set(p.pos.x, p.pos.y + this._getEyeHeight(p, 1.62), p.pos.z);
    } else {
      this.camera.position.set(p.pos.x, 7.5, p.pos.z + 7.5);
    }
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = p.yaw;
    this.camera.rotation.x = p.alive ? p.pitch : -0.55;

    // ADS / Chamber Scope FOV Zoom + Yoru Teleport Arrival Distortion
    const isChamberScoped = p.alive && !!p.chamberUlt?.active && this.mouseDownRight && !this.shop.isOpen() && !this.hud.isChatOpen();
    const isAds = p.alive && this.mouseDownRight && !p.agent?.noGun && !WEAPONS[p.gunId || 'spectre']?.noAds && document.pointerLockElement === this.canvas;
    const yoruTpPulse = p.alive && (p.yoruTpFlashUntil || 0) > this.time
      ? Math.max(0, (p.yoruTpFlashUntil - this.time) / 0.36) * 7.5
      : 0;
    const targetFov = (isChamberScoped ? 30 : (this.settings.fov || 85) - (isAds ? 14 : 0)) + yoruTpPulse;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 15);
      this.camera.updateProjectionMatrix();
    }

    const scopeEl = document.getElementById('fx-chamber-scope');
    if (scopeEl) scopeEl.classList.toggle('hidden', !isChamberScoped);
    if (this._crosshairEl) {
      this._crosshairEl.style.display = isChamberScoped ? 'none' : '';
    }

    if (this._muzzleFlashTimer > 0) {
      this._muzzleFlashTimer -= dt;
      if (this._muzzleFlashTimer <= 0) {
        this._muzzleFlashTimer = 0;
        if (this.fpMuzzleLight) this.fpMuzzleLight.intensity = 0;
        if (this.fpWeapon?.userData?.flash) this.fpWeapon.userData.flash.visible = false;
      }
    }
    if (this._crosshairSpreadTimer > 0) {
      this._crosshairSpreadTimer -= dt;
      if (this._crosshairSpreadTimer <= 0) {
        this._crosshairSpreadTimer = 0;
        this._crosshairEl?.style.setProperty('--spread', '0px');
      }
    }

    // Persistent First-Person Held Equipped Ability Rig (or Sova Chargeable Bow)
    let abilityEquipped = false;
    if (p.alive && p.equippedAbility) {
      abilityEquipped = true;
      const eq = p.equippedAbility;
      const desiredKey = `${eq.slotKey}_${eq.p?.fpProp || 'orb'}`;
      if (this.fpEquippedAbilityKey !== desiredKey) {
        if (this.fpEquippedAbilityRig) this.camera.remove(this.fpEquippedAbilityRig);
        const rig = createFirstPersonAbilityProp(eq.p?.fpProp || 'orb', p.agent, eq.color, eq.p || {});
        this.fpEquippedAbilityRig = rig;
        this.fpEquippedAbilityKey = desiredKey;
        this.camera.add(rig);
        this._needsShaderCompile = true;
      }
      if (this.fpEquippedAbilityRig) {
        this.fpEquippedAbilityRig.visible = true;
        this.fpEquippedAbilityRig.userData?.mixer?.update(dt);
        if (eq.isSovaBow) {
          if (eq.isSovaUlt && p.sovaUlt?.active) {
            const draw01 = p.sovaUlt.drawing
              ? 0.15 + Math.min(1, Math.max(0, (this.time - p.sovaUlt.drawStart) / (p.sovaUlt.drawDuration || 1.0))) * 0.85
              : 0.15;
            setSovaBowDraw(this.fpEquippedAbilityRig, draw01);
          } else {
            setSovaBowDraw(this.fpEquippedAbilityRig, eq.charging ? (eq.charge01 || 0) : 0);
          }
          this.fpEquippedAbilityRig.position.y = Math.sin(this.time * 2.5) * 0.004;
        } else {
          const pv = this.fpEquippedAbilityRig.userData?.pivot;
          if (pv) {
            if (eq.isSkyeHeal && p.skyeHealChannel?.active) {
              pv.position.y = -0.15 + Math.sin(this.time * 9.0) * 0.018;
              pv.rotation.z = Math.sin(this.time * 6.5) * 0.08;
              pv.rotation.y = 0;
            } else {
              if (!this.fpEquippedAbilityRig.userData?.noBob) {
                pv.position.y = -0.22 + Math.sin(this.time * 3.0) * 0.008;
              }
              pv.rotation.z = 0;
              pv.rotation.y = 0;
            }
          }
        }
      }
    } else if (this.fpEquippedAbilityRig) {
      this.camera.remove(this.fpEquippedAbilityRig);
      this.fpEquippedAbilityRig = null;
      this.fpEquippedAbilityKey = null;
    }

    // Animate First-Person Held Ability Prop / Sova Compound Bow
    let abilityCasting = false;
    if (this.fpAbilityRig && this.fpAbilityAnim) {
      const a = this.fpAbilityAnim;
      a.elapsed += dt;
      const frac = Math.min(1, a.elapsed / a.duration);
      if (frac >= 1 || !p.alive) {
        this.camera.remove(this.fpAbilityRig);
        this.fpAbilityRig = null;
        this.fpAbilityAnim = null;
      } else {
        abilityCasting = true;
        this.fpAbilityRig.visible = true;
        this.fpAbilityRig.userData?.mixer?.update(dt);
        if (a.isBow) {
          const draw = frac < 0.52 ? (frac / 0.52) : frac < 0.68 ? 1.0 : Math.max(0, 1 - (frac - 0.68) / 0.14);
          setSovaBowDraw(this.fpEquippedAbilityRig || this.fpAbilityRig, draw);
          const raise = Math.sin(Math.min(1, frac * 1.15) * Math.PI);
          this.fpAbilityRig.position.y = (1 - Math.min(1, frac * 4)) * -0.18 + Math.sin(frac * 18) * 0.002;
          this.fpAbilityRig.position.z = frac > 0.68 ? -Math.sin(((frac - 0.68) / 0.32) * Math.PI) * 0.04 : 0;
          this.fpAbilityRig.rotation.z = raise * 0.04;
        } else {
          const arc = Math.sin(frac * Math.PI);
          const pivot = this.fpAbilityRig.userData?.pivot;
          if (pivot) {
            pivot.position.y = -0.24 + arc * 0.12;
            pivot.position.z = -0.44 - Math.sin(frac * Math.PI * 0.85) * 0.12;
            pivot.rotation.x = arc * 0.25;
            pivot.rotation.y = 0;
          }
        }
      }
    }

    const neonSprintHideGun = p.agent?.id === 'neon' && p.neonSprintActive && !(p.neonUltUntil > this.time);
    if (this.fpWeapon) {
      this.fpWeapon.visible = p.alive && !isChamberScoped && !abilityCasting && !abilityEquipped && !neonSprintHideGun;
      const u = this.fpWeapon.userData;
      const targetPos = isAds ? u.adsPos : u.basePos;
      const baseRot = u.baseRot || { x: 0, y: 0, z: 0 };
      const bobY = p.isMoving && !isAds ? Math.sin(this.time * 11) * 0.013 : Math.sin(this.time * 2.2) * 0.003;
      const bobX = p.isMoving && !isAds ? Math.cos(this.time * 5.5) * 0.010 : 0;
      const throwRem = Math.max(0, (p.throwAnimUntil || 0) - this.time);
      const throwDip = throwRem > 0 ? Math.sin((throwRem / 0.34) * Math.PI) : 0;

      if (u.equipTimer > 0) u.equipTimer = Math.max(0, u.equipTimer - dt);
      const equipDip = u.equipTimer > 0 ? Math.pow(u.equipTimer / 0.28, 1.5) * 0.24 : 0;
      u.recoilKick = Math.max(0, (u.recoilKick || 0) - dt * 9.2);
      u.recoilYaw = (u.recoilYaw || 0) * Math.max(0, 1 - dt * 14);
      const recZ = u.recoilKick * 0.048;
      const recPitch = u.recoilKick * 0.075;

      const reloadGun = WEAPONS[p.gunId || 'spectre'];
      const reloadDur = reloadGun?.reload || 1.6;
      const reloadRem = (p.chamberUlt?.active || p.chamberQActive || p.razeUlt?.active || p.jettUlt?.active)
        ? 0
        : Math.max(0, (p.reloadingUntil || 0) - this.time);
      const isReloading = reloadRem > 0;
      const rProg = isReloading ? Math.max(0, Math.min(1, 1 - reloadRem / reloadDur)) : 0;
      const reloadTilt = isReloading ? Math.sin(rProg * Math.PI) : 0;
      const magSlap = isReloading && rProg > 0.68 && rProg < 0.84 ? Math.sin(((rProg - 0.68) / 0.16) * Math.PI) * 0.032 : 0;

      let swingPush = 0;
      let swingPitch = 0;
      let swingYaw = 0;
      let swingRoll = 0;
      if (u.swingTimer > 0) {
        u.swingTimer = Math.max(0, u.swingTimer - dt);
        const sProg = Math.sin((u.swingTimer / (u.weaponMode === 'kirby_orb' ? 0.20 : 0.28)) * Math.PI);
        if (u.weaponMode === 'kirby_orb') {
          swingPush = -sProg * 0.09;
        } else if (u.weaponMode === 'sword') {
          // Steve Diamond Sword slices diagonally toward the center crosshair
          swingPush = -sProg * 0.14;
          swingPitch = -sProg * 0.85;
          swingYaw = sProg * 0.72;
          swingRoll = -sProg * 0.45;
        } else {
          swingPush = -sProg * 0.17;
          swingPitch = -sProg * 0.58;
          swingYaw = sProg * 0.48;
        }
      }

      const kb = this.settings.keybinds;
      const strafeTilt = (this.keysDown.has(kb.moveLeft) ? 0.028 : 0) - (this.keysDown.has(kb.moveRight) ? 0.028 : 0);

      this.fpWeapon.position.x += (targetPos.x + bobX - reloadTilt * 0.04 - this.fpWeapon.position.x) * Math.min(1, dt * 18);
      this.fpWeapon.position.y += (targetPos.y + bobY - equipDip - throwDip * 0.08 - reloadTilt * 0.075 + magSlap - this.fpWeapon.position.y) * Math.min(1, dt * 18);
      this.fpWeapon.position.z += (targetPos.z + recZ + swingPush + reloadTilt * 0.04 - this.fpWeapon.position.z) * Math.min(1, dt * 20);
      this.fpWeapon.rotation.x = (isAds ? 0 : baseRot.x) + recPitch - reloadTilt * 0.34 - throwDip * 0.32 + swingPitch - equipDip * 1.1;
      this.fpWeapon.rotation.y = (isAds ? 0 : baseRot.y) + (u.recoilYaw || 0) + swingYaw + reloadTilt * 0.28;
      this.fpWeapon.rotation.z = (isAds ? 0 : baseRot.z) + strafeTilt + reloadTilt * 0.58 + swingRoll;

      if (u.lHandGroup && u.lHandRestPos) {
        if (isReloading) {
          const drop = rProg < 0.72 ? Math.sin((rProg / 0.72) * Math.PI) : 0;
          u.lHandGroup.position.set(
            u.lHandRestPos.x + drop * 0.04,
            u.lHandRestPos.y - drop * 0.18,
            u.lHandRestPos.z + drop * 0.16
          );
        } else if (u.pumpTimer > 0) {
          u.pumpTimer = Math.max(0, u.pumpTimer - dt);
          const pumpSlide = Math.sin((u.pumpTimer / 0.34) * Math.PI) * 0.11;
          u.lHandGroup.position.set(u.lHandRestPos.x, u.lHandRestPos.y, u.lHandRestPos.z + pumpSlide);
        } else {
          u.lHandGroup.position.copy(u.lHandRestPos);
        }
      }
    }

    if (this.practiceZeroCd && this.localPlayer) {
      this._resetUnitCooldowns(this.localPlayer);
    }
    this._updateNeonContinuousLaser(p, dt);
    this._updateSteveAndPlacementPreviews(p, dt);

    const now = this.time;
    const isBlinded = p.alive && (p.blindUntil || 0) > now;
    const isNearsighted = p.alive && (p.nearsightUntil || 0) > now;
    const inViperPit = p.alive && (p.pos.y ?? 0) >= -5.0 && this.abilities.smokes.some(
      (sm) => sm.viperPit && (!sm.owner || sm.owner.team !== p.team) && Math.hypot(p.pos.x - sm.x, p.pos.z - sm.z) <= sm.radius
    );

    // Vision-reducing fog ONLY for Enemy Viper X (Viper's Pit) / Nearsight / Blind (no blanket smoke fog)
    if (this.scene.fog) {
      const targetDens = inViperPit ? 0.28 : isNearsighted ? 0.21 : isBlinded ? 0.17 : this._baseFogDensity;
      this.scene.fog.density += (targetDens - this.scene.fog.density) * Math.min(1, dt * 10);
      const targetCol = inViperPit ? this._fogColSmoke : isNearsighted ? this._fogColNear : isBlinded ? this._fogColBlind : this._baseFogColor;
      this.scene.fog.color.lerp(targetCol, Math.min(1, dt * 10));
    }

    const setFx = (id, cond) => {
      const el = document.getElementById(id);
      if (el) el.style.opacity = cond ? '1' : '0';
    };
    setFx('fx-blind', isBlinded);
    setFx('fx-nearsight', isNearsighted || inViperPit);
    setFx('fx-freddy-scratch', p.alive && (p.freddyScratchUntil || 0) > now);
    setFx('fx-concuss', (p.concussUntil || 0) > now);
    setFx('fx-stasis', p.stasis);
    setFx('fx-damage', p.alive && now - (p.lastCombatTime || -99) < 0.25 && p.hp < p.maxHp * 0.45);
    setFx('fx-dash-wind', p.alive && ((p.dashingUntil || 0) > now || (p.dashWindFxUntil || 0) > now));
    setFx('fx-chamber-tp', p.alive && (p.chamberTpUntil || 0) > now);
    const yoruTpEl = document.getElementById('fx-yoru-tp');
    if (yoruTpEl) {
      const yoruRem = p.alive ? Math.max(0, (p.yoruTpFlashUntil || 0) - now) : 0;
      yoruTpEl.style.opacity = yoruRem > 0 ? String(Math.min(1, yoruRem / 0.36).toFixed(2)) : '0';
    }
    const phoenixTpEl = document.getElementById('fx-phoenix-tp');
    if (phoenixTpEl) {
      const phRem = p.alive ? Math.max(0, (p.phoenixTpFlashUntil || 0) - now) : 0;
      phoenixTpEl.style.opacity = phRem > 0 ? String(Math.min(1, phRem / 0.45).toFixed(2)) : '0';
    }

    // Enemy Yoru Ultimate proximity warning within 3m (#fx-yoru-near)
    const yoruNear = p.alive && this.champions.some(
      (c) => c.alive && c.team !== p.team && c.agent.id === 'yoru' && (c.yoruUltUntil || 0) > now && Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) <= 3.0
    );
    const yoruFxEl = document.getElementById('fx-yoru-near');
    if (yoruFxEl) {
      yoruFxEl.classList.remove('yoru-ult-self', 'reyna-ult-self', 'ult-expire-red');
      yoruFxEl.classList.toggle('active', yoruNear);
      yoruFxEl.style.opacity = yoruNear ? '1' : '0';
    }

    // R4 Dedicated Self Ultimate Duration Screen Borders (#fx-ult-border, all 16 ultimates)
    const ultBorderEl = document.getElementById('fx-ult-border');
    if (ultBorderEl) {
      let activeUltClass = null;
      let isUltExpireRed = false;
      if (p.alive) {
        const aid = p.agent?.id;
        if (aid === 'phoenix' && (
          (this.abilities.anchors.get(`${p.id}_X`)?.until || 0) > now ||
          this.abilities.pendingTeleports.some((tp) => tp.unit === p && tp.isPhoenixReturn)
        )) {
          activeUltClass = 'ult-phoenix';
        } else if (aid === 'neon' && (p.neonUltUntil || 0) > now) {
          activeUltClass = 'ult-neon';
        } else if (aid === 'reyna' && (p.reynaUltUntil || 0) > now) {
          activeUltClass = 'ult-reyna';
          isUltExpireRed = (p.reynaUltUntil - now) <= 3.0;
        } else if (aid === 'yoru' && (p.yoruUltUntil || 0) > now) {
          activeUltClass = 'ult-yoru';
          isUltExpireRed = (p.yoruUltUntil - now) <= 3.0;
        } else if (aid === 'chamber' && !!p.chamberUlt?.active && !isChamberScoped) {
          activeUltClass = 'ult-chamber';
        } else if (aid === 'jett' && !!p.jettUlt?.active) {
          activeUltClass = 'ult-jett';
        } else if (aid === 'raze' && !!p.razeUlt?.active) {
          activeUltClass = 'ult-raze';
        } else if (aid === 'veto' && (p.ultFormUntil || 0) > now) {
          activeUltClass = 'ult-veto';
        } else if (aid === 'kayo' && (p.kayoUltUntil || 0) > now) {
          activeUltClass = 'ult-kayo';
        } else if (aid === 'clove' && (p.reviveGraceUntil || 0) > now) {
          activeUltClass = 'ult-clove';
        } else if (aid === 'sova' && !!p.sovaUlt?.active) {
          activeUltClass = 'ult-sova';
        } else if (this.abilities.isoDuel && (this.abilities.isoDuel.caster === p || this.abilities.isoDuel.target === p)) {
          activeUltClass = 'ult-iso';
        } else if (aid === 'viper' && this.abilities.zones.some(
          (z) => z.owner === p && (z.viperPit || z.smokeEffect) && z.until > now && Math.hypot(p.pos.x - z.x, p.pos.z - z.z) <= z.radius
        )) {
          activeUltClass = 'ult-viper';
        } else if (aid === 'steve' && (p.steveUltUntil || 0) > now) {
          activeUltClass = 'ult-steve';
        } else if (aid === 'mario' && (p.marioUltUntil || 0) > now) {
          activeUltClass = 'ult-mario';
        } else if (aid === 'freddy' && (p.freddyXUntil || 0) > now) {
          activeUltClass = 'ult-freddy';
        }
      }
      const isReynaDismissFx = !activeUltClass && p.alive && p.agent?.id === 'reyna' && (p.reynaDismissUntil || 0) > now;
      const targetOpacity = activeUltClass ? '1' : isReynaDismissFx ? '0.42' : '0';
      const nextSig = activeUltClass
        ? (isUltExpireRed ? `${activeUltClass}|exp` : activeUltClass)
        : (isReynaDismissFx ? 'reyna-dismiss' : '');
      if (nextSig !== this._lastUltBorderSig) {
        this._lastUltBorderSig = nextSig;
        ultBorderEl.classList.remove(...ULT_BORDER_CLASSES);
        if (activeUltClass) {
          ultBorderEl.classList.add(activeUltClass);
          if (isUltExpireRed) ultBorderEl.classList.add('ult-expire-red');
        } else if (isReynaDismissFx) {
          ultBorderEl.classList.add('ult-reyna');
        }
        ultBorderEl.style.opacity = targetOpacity;
      }
    }

    // Omen, Yoru (dark blue) & Waylay (yellow-lime) inward-closing TP vignette
    const tpEl = document.getElementById('fx-tp-darkness');
    if (tpEl) {
      tpEl.classList.toggle('tp-blue', p.tpDarknessTint === 'tp-blue');
      tpEl.classList.toggle('tp-lime', p.tpDarknessTint === 'tp-lime');
      tpEl.classList.toggle('tp-gold-silver', p.tpDarknessTint === 'tp-gold-silver');
      if (p.alive && p.tpDarknessActive && (p.tpChannelUntil || 0) > now && p.tpDarknessDur > 0) {
        const prog = Math.max(0, Math.min(1, (now - p.tpDarknessStart) / p.tpDarknessDur));
        tpEl.style.setProperty('--tp-open', `${((1 - prog) * 115).toFixed(1)}%`);
        tpEl.style.opacity = '1';
      } else if (p.alive && (p.tpDarknessOpenStart || 0) > 0 && now - p.tpDarknessOpenStart < (p.tpDarknessOpenDur || 0.48)) {
        const prog = Math.max(0, Math.min(1, (now - p.tpDarknessOpenStart) / (p.tpDarknessOpenDur || 0.48)));
        tpEl.style.setProperty('--tp-open', `${(prog * 128).toFixed(1)}%`);
        tpEl.style.opacity = String((1 - prog * 0.9).toFixed(2));
      } else {
        tpEl.style.opacity = '0';
      }
    }
  }

  resetPracticeMap() {
    this.time = 0;
    this._enemyTargetCache = {};
    this._enemyTargetCacheFrame = -1;
    this.blueKills = 0;
    this.redKills = 0;
    this.firstBloodDone = false;
    this.teamDrakeKills = { blue: 0, red: 0 };
    this.drakeRetired = false;
    this.teamBaronUntil = { blue: 0, red: 0 };
    this.practiceZeroCd = false;
    this.activePings = [];
    for (const orb of this.kirbyOrbs || []) {
      if (orb?.mesh) this.scene.remove(orb.mesh);
    }
    this.kirbyOrbs = [];

    const cdBtn = document.querySelector('#practice-toolbar button[data-pt="cd"]');
    if (cdBtn) {
      cdBtn.classList.remove('active');
      cdBtn.textContent = 'Hồi chiêu 0s: TẮT';
    }

    if (this._neonLaserGroup) this._neonLaserGroup.visible = false;
    this.abilities?.clearAll?.();
    this.entities?.resetToInitial?.();

    const worldLayer = document.getElementById('world-ui-layer');
    if (worldLayer) worldLayer.innerHTML = '';
    this.hud?.worldBars?.clear?.();
    this.hud?.hideKillSkullBanner?.();
    document.getElementById('hit-target-hp')?.classList.add('hidden');
    for (const hid of ['hud-announcement', 'death-overlay', 'recall-bar-wrap', 'skye-channel-bar-wrap', 'turret-aggro-warn', 'brush-status-pill', 'hud-tooltip', 'hud-iso-duel']) {
      document.getElementById(hid)?.classList.add('hidden');
    }
    const kf = document.getElementById('hud-kill-feed');
    if (kf) kf.innerHTML = '';
    for (const fxId of ['fx-blind', 'fx-nearsight', 'fx-freddy-scratch', 'fx-concuss', 'fx-damage', 'fx-stasis', 'fx-yoru-near', 'fx-tp-darkness', 'fx-chamber-tp', 'fx-yoru-tp', 'fx-phoenix-tp', 'fx-dash-wind']) {
      const el = document.getElementById(fxId);
      if (el) el.style.opacity = '0';
    }
    const ultBorderEl = document.getElementById('fx-ult-border');
    if (ultBorderEl) {
      ultBorderEl.classList.remove(...ULT_BORDER_CLASSES);
      ultBorderEl.style.opacity = '0';
    }
    this._lastUltBorderSig = '';
    if (this.scene?.fog && this._baseFogColor) {
      this.scene.fog.density = this._baseFogDensity ?? 0.0024;
      this.scene.fog.color.copy(this._baseFogColor);
    }
  }

  destroy() {
    this.running = false;
    clearTimeout(this._pingHoldTimer);
    document.getElementById('ping-wheel')?.classList.add('hidden');
    document.getElementById('modal-scoreboard')?.classList.add('hidden');
    this.shop?.close?.();
    this.hud?.closeExpandedMap?.();
    this.hud?.hideKillSkullBanner?.();
    if (document.pointerLockElement === this.canvas) {
      try { document.exitPointerLock(); } catch (_) {}
    }
    if (this.mode === 'practice') {
      this.resetPracticeMap();
    } else {
      this.entities?.clearDummies?.();
      if (this._neonLaserGroup) this._neonLaserGroup.visible = false;
    this.abilities?.clearAll?.();
      const worldLayer = document.getElementById('world-ui-layer');
      if (worldLayer) worldLayer.innerHTML = '';
      this.hud?.worldBars?.clear?.();
    }
    setSolidStructures([]);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.canvas.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('blur', this._onBlur);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    if (Array.isArray(this._netUnsubscribers)) {
      for (const unsub of this._netUnsubscribers) {
        try { unsub(); } catch (_) {}
      }
      this._netUnsubscribers = [];
    }
    if (this._onAssetAttached) window.removeEventListener('lov-asset-attached', this._onAssetAttached);
    if (window.__lovGame === this) window.__lovGame = null;
    this.renderer.dispose();
  }
}
