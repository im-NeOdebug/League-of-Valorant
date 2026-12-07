import * as THREE from 'three';
import { applyDamage, recalcStats, calcCooldown } from './stats.js';
import { FOUNTAIN_POS, ISO_ARENA_Y, ISO_ARENA_RADIUS, getGroundHeight, resolveCircleCollisions, resolveSweptWallCollisions, isPointInsideWall, raycastMapWalls, worldToWallLocal } from './map.js';
import { soundEngine } from './audio.js';
import { ElementalVFX, getAgentElement } from './vfx.js';
import { createChampionMesh, animateChampionMesh, createKilljoyTurretMesh, loadMiksGrenadeMesh, loadRazeBoombotMesh } from './models.js';
import { AGENT_MAP } from '../config/agents.js';

export const THROW_FLIGHT_TIME = 0.72;
const THROW_GRAVITY = 26.0;
const NON_VALORANT_AGENTS = new Set(['kirby', 'steve', 'mario', 'freddy']);

export class AbilitySystem {
  constructor(game) {
    this.game = game;
    this.vfx = new ElementalVFX(game.scene);
    this.projectiles = [];
    this.boomBots = [];
    this.yoruClones = [];
    this.reynaEyes = [];
    this.delayedCasts = [];
    this.movingWaves = [];
    this.thrownProjectiles = [];
    this.tejoStrikes = new Map();
    this.zones = [];
    this.smokes = [];
    this.walls = [];
    this.traps = [];
    this.deployables = [];
    this.anchors = new Map();
    this.pendingTeleports = [];
    this.activeDashes = [];
    this.isoDuel = null;
  }

  clearAll() {
    for (const list of [
      this.projectiles,
      this.boomBots,
      this.yoruClones,
      this.reynaEyes,
      this.movingWaves,
      this.thrownProjectiles,
      this.zones,
      this.smokes,
      this.walls,
      this.traps,
      this.deployables,
    ]) {
      for (const item of list) {
        if (item?.mesh) this._disposeObject(item.mesh);
        if (item?.reticleMesh) this._disposeObject(item.reticleMesh);
        if (item?.dormantRing) this._disposeObject(item.dormantRing);
      }
      list.length = 0;
    }
    for (const tp of this.pendingTeleports) {
      if (tp.startRing) this._disposeObject(tp.startRing);
      if (tp.destRing) this._disposeObject(tp.destRing);
    }
    this.pendingTeleports.length = 0;
    for (const anc of this.anchors.values()) {
      if (anc?.mesh) this._disposeObject(anc.mesh);
    }
    this.anchors.clear();
    for (const st of this.tejoStrikes.values()) {
      if (st?.beaconMesh) this._disposeObject(st.beaconMesh);
    }
    this.tejoStrikes.clear();
    for (const dc of this.delayedCasts) {
      try { dc?.onCancel?.(); } catch (_) {}
    }
    this.delayedCasts.length = 0;
    this.activeDashes.length = 0;
    if (this.isoDuel) this.endIsoDuel('reset');
    this.isoDuel = null;
    this.vfx?.clearAll?.();
  }

  cancelDelayedCastsForUnit(unit) {
    if (!unit || !Array.isArray(this.delayedCasts)) return;
    for (let i = this.delayedCasts.length - 1; i >= 0; i--) {
      const dc = this.delayedCasts[i];
      if (dc?.unit === unit || (dc?.unit && !dc.unit.alive)) {
        try { dc?.onCancel?.(); } catch (_) {}
        this.delayedCasts.splice(i, 1);
      }
    }
  }

  isUnitInIsoDuel(unit) {
    return !!(this.isoDuel && unit && (this.isoDuel.caster === unit || this.isoDuel.target === unit));
  }

  _spawnIsoArenaWall({ x, z, width, halfDepth = 0.45, height = 6.2, createdAt, until, color = 0xa855f7 }) {
    const grp = this.vfx?.createIsoArenaWallMesh
      ? this.vfx.createIsoArenaWallMesh(width, height, halfDepth * 2, color)
      : new THREE.Group();
    if (grp.children.length === 0) {
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, halfDepth * 2),
        new THREE.MeshBasicMaterial({ color: 0x3b0f7a })
      );
      core.position.y = height * 0.5;
      grp.add(core);
    }
    grp.position.set(x, ISO_ARENA_Y, z);
    grp.userData.isVisionOccluder = true;
    this.game.scene.add(grp);
    this.vfx?.trackAnimatedGroup?.(grp);
    this.walls.push({
      x,
      z,
      yaw: 0,
      width,
      halfDepth,
      height,
      baseY: ISO_ARENA_Y,
      solid: true,
      blockBullets: true,
      occludesVision: true,
      hp: Infinity,
      createdAt,
      until,
      mesh: grp,
      isIsoArenaWall: true,
    });
  }

  _buildIsoArenaWalls(tNow) {
    for (let i = this.walls.length - 1; i >= 0; i--) {
      if (this.walls[i]?.isIsoArenaWall) {
        this._disposeObject(this.walls[i].mesh);
        this.walls.splice(i, 1);
      }
    }
    // Valorant Kill Contract exact 3-wall Contingency layout (5s temporary barriers that dissolve into open duel):
    // 2 barriers on Iso's side (left/right) + 1 single centered barrier on the opponent's side
    const barrierEnd = tNow + 5.0;
    this._spawnIsoArenaWall({ x: -6.8, z: -8, width: 10.5, createdAt: tNow, until: barrierEnd, color: 0xc084fc });
    this._spawnIsoArenaWall({ x: 6.8, z: -8, width: 10.5, createdAt: tNow, until: barrierEnd, color: 0xc084fc });
    this._spawnIsoArenaWall({ x: 0, z: 8, width: 13.0, createdAt: tNow, until: barrierEnd, color: 0xa855f7 });
  }

  endIsoDuel(reason = 'end') {
    const d = this.isoDuel;
    if (!d) return;
    d._timeoutEnding = reason === 'timeout';
    this.isoDuel = null;
    this.clearAbilityActiveDuration(d.caster, 'X');
    for (let i = this.walls.length - 1; i >= 0; i--) {
      if (this.walls[i]?.isIsoArenaWall) {
        this._disposeObject(this.walls[i].mesh);
        this.walls.splice(i, 1);
      }
    }
    if (this.game.mapRefs?.isoArena) {
      this.game.mapRefs.isoArena.visible = false;
    }

    const casterName = d.caster?.agent?.name || d.caster?.name || 'Iso';
    const targetName = d.target?.agent?.name || d.target?.name || 'Hình nhân';

    if (reason === 'timeout') {
      this.game.hud?.showAnnouncement('HẾT 60S — TỬ CHIẾN HÒA', `${casterName} & ${targetName} đều bị hạ gục!`, d.caster?.agent, d.target?.agent);
      for (const u of [d.caster, d.target]) {
        if (u?.alive) {
          u.hp = 0;
          u.shield = 0;
          u.alive = false;
          if (u.isDummy) {
            const orig = u === d.caster ? d.cOrig : d.tOrig;
            if (orig) u.pos.set(orig.x, getGroundHeight(orig.x, orig.z), orig.z);
          } else {
            this.game.handleChampionDeath(u, null);
          }
        }
      }
      return;
    }

    if (d.caster?.alive && d.cOrig) {
      d.caster.pos.set(d.cOrig.x, getGroundHeight(d.cOrig.x, d.cOrig.z), d.cOrig.z);
      d.caster.velY = 0;
    }
    if (d.target && d.tOrig && (d.target.alive || d.target.isDummy)) {
      d.target.pos.set(d.tOrig.x, getGroundHeight(d.tOrig.x, d.tOrig.z), d.tOrig.z);
      d.target.velY = 0;
    }
    if (reason === 'kill') {
      const winner = d.caster?.alive ? d.caster : d.target?.alive ? d.target : null;
      if (winner) {
        const winName = winner.agent?.name || winner.name || 'Chiến binh';
        this.game.hud?.showAnnouncement('CHIẾN THẮNG ĐẤU TRƯỜNG 1V1', `${winName} sống sót trở về chiến trường!`, winner.agent, null);
      }
    }
  }

  setAbilityActiveDuration(unit, slotKey, dur, start = this.game.time) {
    if (!unit || !slotKey || !(dur > 0)) return;
    if (!unit.activeAbilityEffects) unit.activeAbilityEffects = {};
    unit.activeAbilityEffects[slotKey] = { start, until: start + dur, dur };
  }

  clearAbilityActiveDuration(unit, slotKey) {
    if (!unit?.activeAbilityEffects || !slotKey) return;
    delete unit.activeAbilityEffects[slotKey];
  }

  getMaxCharges(ab) {
    if (!ab) return 1;
    if (ab.kind === 'smoke' || ab.kind === 'multi_smoke' || ab.kind === 'flash') return 2;
    return ab.params?.maxCharges || 1;
  }

  ensureCharges(unit) {
    if (!unit?.agent?.abilities) return;
    if (!unit.abilityCharges) unit.abilityCharges = {};
    for (const k of ['C', 'Q', 'E', 'X']) {
      const ab = unit.agent.abilities[k];
      const maxCh = this.getMaxCharges(ab);
      if (maxCh > 1) {
        const prev = unit.abilityCharges[k];
        if (!prev || typeof prev !== 'object' || prev.max !== maxCh) {
          unit.abilityCharges[k] = { cur: maxCh, max: maxCh, rechargeStart: 0, rechargeDur: 0 };
        }
      } else {
        delete unit.abilityCharges[k];
      }
    }
  }

  isInstantCastAbility(agentId, slotKey, ab) {
    if (!ab) return true;
    if (agentId === 'chamber' && slotKey === 'E') return false;
    if (agentId === 'yoru' && slotKey === 'E') return false;
    if (agentId === 'tejo' && slotKey === 'C') return false;
    const instantKinds = new Set([
      'blink', 'dash', 'updraft', 'anchor_tp', 'recall_beacon',
      'buff', 'neon_sprint', 'neon_overdrive', 'heal_ally', 'aoe_heal',
      'resurrect', 'zone_buff', 'chamber_q', 'chamber_ult', 'sova_ult',
      'raze_ult', 'jett_ult',
      'freddy_q_buff', 'freddy_ult',
      'steve_rod', 'steve_shield', 'steve_apple', 'steve_ult',
    ]);
    return instantKinds.has(ab.kind);
  }

  _isMinimapTargetedAbility(unit, slotKey, ab) {
    if (!ab) return null;
    if (ab.kind === 'smoke' || ab.kind === 'multi_smoke') {
      if (ab.params?.thrown || (unit?.agent?.id === 'jett' && slotKey === 'C')) return null;
      return { kind: 'smoke', radius: 60 };
    }
    if (unit?.agent?.id === 'omen' && slotKey === 'X') {
      return { kind: 'teleport', radius: ab.params?.range || 80 };
    }
    return null;
  }

  _disposeObject(obj) {
    if (!obj) return;
    this.game.scene.remove(obj);
    const disposeRec = (node) => {
      if (!node || node.userData?.preserveSharedAssets) return;
      if (node.geometry && !node.userData?.sharedGeometry) node.geometry.dispose();
      if (node.material && !node.userData?.sharedMaterial) {
        if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose());
        else node.material.dispose();
      }
      if (node.children) {
        for (const ch of node.children) disposeRec(ch);
      }
    };
    disposeRec(obj);
  }

  hasActiveAnchor(unitId, slotKey) {
    if (slotKey === 'X') {
      const ts = this.tejoStrikes.get(unitId);
      if (ts && ts.until > this.game.time) return true;
    }
    const anc = this.anchors.get(`${unitId}_${slotKey}`);
    return Boolean(anc && anc.until > this.game.time);
  }

  hasDormantYoruClone(unitId, slotKey) {
    if (slotKey !== 'C') return false;
    const now = this.game.time;
    return this.yoruClones.some((cl) => cl.owner?.id === unitId && cl.slotKey === 'C' && cl.dormant && cl.alive && now < (cl.dormantUntil || 0));
  }

  tryInterceptDeath(unit) {
    if (!unit || !unit.isChampion) return false;
    const now = this.game.time;

    // Phoenix Run It Back (X) — intercept lethal hit while anchor OR expiry return channel is active
    const phxAnchor = this.anchors.get(`${unit.id}_X`);
    const phxPendingIdx = this.pendingTeleports.findIndex((tp) => tp.unit === unit && tp.isPhoenixReturn);
    if (unit.agent.id === 'phoenix' && ((phxAnchor && phxAnchor.until > now) || phxPendingIdx >= 0)) {
      const fromX = unit.pos.x;
      const fromZ = unit.pos.z;
      const pendingTp = phxPendingIdx >= 0 ? this.pendingTeleports[phxPendingIdx] : null;
      const destX = phxAnchor ? phxAnchor.x : pendingTp.tx;
      const destZ = phxAnchor ? phxAnchor.z : pendingTp.tz;
      const healFrac = phxAnchor ? (phxAnchor.healOnReturn ?? 1.0) : (pendingTp?.healOnReturn ?? 1.0);
      unit.alive = true;
      unit.velY = 0;
      unit.knockup = null;
      unit.burnUntil = 0;
      unit.redBurnUntil = 0;
      unit.liandryUntil = 0;
      unit.stunUntil = 0;
      unit.rootUntil = 0;
      unit.detainUntil = 0;
      unit.suppressUntil = 0;
      unit.fragileUntil = 0;
      unit.pullLockUntil = 0;
      unit.blindUntil = 0;
      unit.nearsightUntil = 0;
      unit.concussUntil = 0;
      unit.tpChannelUntil = 0;
      unit.chamberTpUntil = 0;
      unit.tpDarknessActive = false;
      unit.pos.set(destX, getGroundHeight(destX, destZ), destZ);
      resolveCircleCollisions(unit.pos, unit.radius || 0.75, this.walls);
      unit.pos.y = getGroundHeight(unit.pos.x, unit.pos.z);
      unit.hp = healFrac >= 1 ? unit.maxHp : Math.max(1, Math.round(unit.maxHp * healFrac));
      unit.invulnUntil = now + 1.2;
      unit.phoenixTpFlashUntil = now + 0.55;
      if (phxAnchor) {
        this._disposeObject(phxAnchor.mesh);
        this.anchors.delete(`${unit.id}_X`);
      }
      if (pendingTp) {
        this._disposeObject(pendingTp.startRing);
        this._disposeObject(pendingTp.destRing);
        this.pendingTeleports.splice(phxPendingIdx, 1);
      }
      this.clearAbilityActiveDuration(unit, 'X');
      this.vfx.spawnPhoenixRebirthTeleport?.(fromX, fromZ, unit.pos.x, unit.pos.z);
      soundEngine.playAbility('blink', { agentId: 'phoenix', slotKey: 'X', isLocal: !!unit.isLocalPlayer, isEnemy: this._isEnemyUnit(unit), dist: this._distToLocal(unit), variantKey: 'X_return', skipVoice: this._isEnemyUnit(unit), forceVoice: !this._isEnemyUnit(unit) });
      this.game.hud?.showAnnouncement('TÁI SINH!', `${unit.agent.name} đã hồi sinh tại điểm neo với đầy Máu!`, unit.agent, null);
      return true;
    }

    // Clove Not Dead Yet (X)
    if (unit.reviveGraceUntil > now) {
      unit.reviveGraceUntil = 0;
      unit.alive = true;
      unit.hp = Math.round(unit.maxHp * 0.5);
      unit.shield = (unit.shield || 0) + 250;
      unit.shieldUntil = now + 4.0;
      unit.invulnUntil = now + 1.2;
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 3.5, 0xf43f5e, 0.6);
      soundEngine.playAbility('heal', { agentId: 'clove', slotKey: 'X', isLocal: !!unit.isLocalPlayer, isEnemy: this._isEnemyUnit(unit), dist: this._distToLocal(unit), variantKey: 'X_survived', skipVoice: this._isEnemyUnit(unit), forceVoice: !this._isEnemyUnit(unit) });
      this.game.hud?.showAnnouncement('VẪN CHƯA CHẾT!', `${unit.agent.name} bất tử tái nhập giao tranh!`, unit.agent, null);
      return true;
    }

    return false;
  }

  _forwardDir(unit) {
    const yaw = unit.yaw || 0;
    const pitch = unit.pitch || 0;
    const cosP = Math.cos(pitch);
    return new THREE.Vector3(-Math.sin(yaw) * cosP, Math.sin(pitch), -Math.cos(yaw) * cosP).normalize();
  }

  _aimGroundPoint(unit, maxRange = 22) {
    const dir = this._forwardDir(unit);
    const flatLen = Math.hypot(dir.x, dir.z) || 1;
    const ux = dir.x / flatLen;
    const uz = dir.z / flatLen;
    let dist;
    if (dir.y < -0.05) {
      const groundT = -(unit.pos.y + 1.55) / dir.y;
      const flatDist = groundT * flatLen;
      dist = Math.max(4.0, Math.min(maxRange, flatDist));
    } else {
      dist = Math.max(4.0, Math.min(maxRange, maxRange * Math.min(1.0, 0.78 + dir.y * 0.45)));
    }
    const flatOrigin = new THREE.Vector3(unit.pos.x, 1.0, unit.pos.z);
    const flatDir = new THREE.Vector3(ux, 0, uz);
    const wallT = raycastMapWalls(flatOrigin, flatDir, dist);
    if (wallT !== null && wallT < dist) {
      dist = Math.max(2.0, wallT - 1.1);
    }
    return {
      x: Math.max(-114, Math.min(114, unit.pos.x + ux * dist)),
      z: Math.max(-114, Math.min(114, unit.pos.z + uz * dist)),
    };
  }

  _groundTarget(unit, range = 22) {
    return this._aimGroundPoint(unit, range);
  }

  _launchParabolicThrow(unit, tx, tz, element, color, onLand, opts = {}) {
    unit.throwAnimUntil = this.game.time + 0.34;
    const sx = unit.pos.x;
    const sy = unit.pos.y + 1.45;
    const sz = unit.pos.z;
    const ty = 0.15;
    const T = opts.flightTime || THROW_FLIGHT_TIME;
    const g = THROW_GRAVITY;
    const vx = (tx - sx) / T;
    const vz = (tz - sz) / T;
    const vy = (ty - sy + 0.5 * g * T * T) / T;
    const dLen = Math.hypot(tx - sx, tz - sz) || 1;
    const perpX = -(tz - sz) / dLen;
    const perpZ = (tx - sx) / dLen;

    const mesh = this.vfx.createThrownOrb(element, color, { style: opts.orbStyle || null });
    if (mesh.userData?.orientToVelocity) {
      mesh.lookAt(sx + vx, sy + vy, sz + vz);
    }
    mesh.position.set(sx, sy, sz);
    this.game.scene.add(mesh);
    const reticleMesh = this.vfx.createLandingReticle(tx, tz, opts.reticleRadius || 3.5, color);

    this.thrownProjectiles.push({
      owner: unit,
      team: unit.team,
      sx, sy, sz,
      vx, vy, vz,
      x: sx, y: sy, z: sz,
      tx, tz,
      elapsed: 0,
      flightTime: T,
      nextTrailAt: 0,
      element,
      color,
      detonateOnHit: !!opts.detonateOnHit,
      bounceOnWall: !!opts.bounceOnWall,
      pierceWalls: !!opts.pierceWalls,
      lateralCurve: opts.lateralCurve || 0,
      perpX,
      perpZ,
      bounced: false,
      mesh,
      reticleMesh,
      onLand,
    });
  }

  _stampCastAnim(unit, slotKey, ab, now) {
    if (!unit || !ab) return;
    const id = unit.agent?.id;
    let kind = 'arm_raise_cast';
    let dur = 0.38;
    if (ab.kind === 'yoru_ult') {
      kind = 'mask_don';
      dur = 1.5;
    } else if (id === 'sova' && (slotKey === 'Q' || slotKey === 'E' || slotKey === 'X')) {
      kind = 'bow_draw';
      dur = 0.45;
    } else if (
      ab.kind === 'channel_two_hand' ||
      ab.kind === 'resurrect' ||
      ab.kind === 'skye_heal' ||
      (id === 'omen' && slotKey === 'X') ||
      (id === 'veto' && slotKey === 'X') ||
      (id === 'astra' && slotKey === 'X') ||
      (id === 'clove' && slotKey === 'X')
    ) {
      kind = 'channel_two_hand';
      dur = 0.65;
    } else if (
      (id === 'breach' && (slotKey === 'E' || slotKey === 'X')) ||
      (id === 'fade' && slotKey === 'X') ||
      (id === 'harbor' && slotKey === 'X') ||
      (id === 'waylay' && slotKey === 'X') ||
      (id === 'mario' && slotKey === 'E') ||
      (id === 'freddy' && (slotKey === 'C' || slotKey === 'X')) ||
      (id === 'kirby' && slotKey === 'E')
    ) {
      kind = 'slam_ground';
      dur = 0.55;
    } else if (
      (id === 'brimstone' && (slotKey === 'C' || slotKey === 'E' || slotKey === 'X')) ||
      id === 'tejo' ||
      (id === 'astra' && (slotKey === 'C' || slotKey === 'Q' || slotKey === 'E'))
    ) {
      kind = 'bracer_tap';
      dur = 0.45;
    } else if (
      ab.kind === 'neon_sprint' ||
      ab.kind === 'neon_overdrive' ||
      ab.kind === 'waylay_q' ||
      (id === 'jett' && slotKey === 'E') ||
      (id === 'freddy' && slotKey === 'E') ||
      (id === 'kirby' && slotKey === 'X')
    ) {
      kind = 'sprint_lean';
      dur = 0.42;
    }
    this._castSeq = (this._castSeq || 0) + 1;
    unit.castAnim = { kind, stamp: now + this._castSeq * 1e-5, dur };
  }

  _pushOutOverlappingUnits(newWall) {
    if (!newWall || !newWall.solid) return;
    const singleWall = [newWall];
    const groups = [
      this.game.champions || [],
      this.game.entities?.minions || [],
      this.game.entities?.dummies || [],
    ];
    for (const list of groups) {
      for (const u of list) {
        if (!u || !u.alive || !u.pos) continue;
        resolveCircleCollisions(u.pos, u.radius || 0.75, singleWall);
      }
    }
  }

  _computeSafeBlinkPos(unit, dirX, dirZ, maxDist) {
    const flatLen = Math.hypot(dirX, dirZ) || 1;
    const ux = dirX / flatLen;
    const uz = dirZ / flatLen;
    const ox = unit.pos.x;
    const oz = unit.pos.z;
    const tmp = unit.pos.clone();
    for (let d = maxDist; d >= 0; d -= 0.5) {
      const nx = Math.max(-115, Math.min(115, ox + ux * d));
      const nz = Math.max(-115, Math.min(115, oz + uz * d));
      if (!isPointInsideWall(nx, nz, 0.75, this.walls)) {
        tmp.set(nx, unit.pos.y, nz);
        resolveCircleCollisions(tmp, 0.75, this.walls);
        return { x: tmp.x, z: tmp.z };
      }
    }
    return { x: ox, z: oz };
  }

  _safeBlinkMove(unit, dirX, dirZ, maxDist) {
    const pos = this._computeSafeBlinkPos(unit, dirX, dirZ, maxDist);
    unit.pos.x = pos.x;
    unit.pos.z = pos.z;
    resolveCircleCollisions(unit.pos, 0.75, this.walls);
  }

  _computeSafeTargetPos(unit, tx, tz, maxRange = 80) {
    const ox = unit.pos.x;
    const oz = unit.pos.z;
    const dx = tx - ox;
    const dz = tz - oz;
    const d = Math.hypot(dx, dz);
    const scale = d > maxRange && d > 1e-6 ? maxRange / d : 1;
    const cx = Math.max(-115, Math.min(115, ox + dx * scale));
    const cz = Math.max(-115, Math.min(115, oz + dz * scale));
    const tmp = new THREE.Vector3(cx, 0, cz);
    if (!isPointInsideWall(cx, cz, 0.75, this.walls)) {
      resolveCircleCollisions(tmp, 0.75, this.walls);
      return { x: tmp.x, z: tmp.z };
    }
    for (let rad = 0.75; rad <= 18; rad += 0.75) {
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const px = Math.max(-115, Math.min(115, cx + Math.cos(ang) * rad));
        const pz = Math.max(-115, Math.min(115, cz + Math.sin(ang) * rad));
        if (Math.hypot(px - ox, pz - oz) > maxRange) continue;
        if (!isPointInsideWall(px, pz, 0.75, this.walls)) {
          tmp.set(px, 0, pz);
          resolveCircleCollisions(tmp, 0.75, this.walls);
          return { x: tmp.x, z: tmp.z };
        }
      }
    }
    resolveCircleCollisions(tmp, 0.75, this.walls);
    return { x: tmp.x, z: tmp.z };
  }

  _scheduleTeleport(unit, tx, tz, opts = {}) {
    const now = this.game.time;
    const delay = opts.tpDelay || 1.5;
    const color = opts.color || 0x6366f1;
    const elem = opts.elem || 'shadow';
    const startRing = this.vfx.createLandingReticle(unit.pos.x, unit.pos.z, 2.0, color);
    const destRing = this.vfx.createLandingReticle(tx, tz, 2.3, color);
    this._spawnRingVfx(unit.pos.x, 0.2, unit.pos.z, 2.4, color, delay * 0.8, elem);

    unit.tpChannelUntil = now + delay;
    if (opts.tpGold) unit.chamberTpUntil = now + delay;
    if (opts.tpDarkness) {
      unit.tpDarknessActive = true;
      unit.tpDarknessStart = now;
      unit.tpDarknessDur = delay;
      unit.tpDarknessOpenStart = 0;
      unit.tpDarknessTint = opts.tpTint || '';
    }

    this.pendingTeleports.push({
      unit,
      slotKey: opts.slotKey || null,
      tx,
      tz,
      executeAt: now + delay,
      tpDarkness: !!opts.tpDarkness,
      tpGold: !!opts.tpGold,
      yoruRift: !!opts.yoruRift,
      isPhoenixReturn: !!opts.isPhoenixReturn,
      color,
      elem,
      startRing,
      destRing,
      shield: opts.shield || 0,
      healOnReturn: opts.healOnReturn || 0,
      aoedmg: opts.aoedmg || 0,
      aoeRadius: opts.aoeRadius || 7.0,
      onComplete: opts.onComplete || null,
    });
  }

  spawnChamberSlowField(owner, x, z, radius = 5.5, duration = 4.0) {
    const now = this.game.time;
    const zm = this.vfx.createChamberSlowField
      ? this.vfx.createChamberSlowField(radius, 0xfacc15, { duration })
      : this.vfx.createElementalZone('cosmic', radius, 0xfacc15, { pulseStyle: 'chamber_gold', agentId: 'chamber', duration });
    zm.position.set(x, 0, z);
    this.game.scene.add(zm);
    this.vfx.trackAnimatedGroup(zm);
    this.zones.push({
      x, z, radius,
      until: now + duration, nextTick: now, interval: 0.4,
      dmgPerTick: 12, dmgType: 'magic', cc: 'slow', ccDur: 1.0,
      owner, mesh: zm, element: 'cosmic', color: 0xfacc15,
    });
  }

  _spawnRingVfx(x, y, z, radius, color, duration = 0.5, element = 'electric', opts = {}) {
    this.vfx.spawnImpactBurst(x, y, z, radius, element, color, duration, opts);
  }

  _spawnBeamVfx(start, end, color, radius = 0.25, duration = 0.35, element = 'electric') {
    this.vfx.spawnElementalBeam(start, end, element, color, radius, duration);
  }

  spawnLevelUpVfx(x, z) {
    this.vfx.spawnImpactBurst(x, 0, z, 3.2, 'cosmic', 0xfacc15, 0.9);
    this.vfx.spawnElementalBeam(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 12, z), 'cosmic', 0xfacc15, 0.55, 0.9);
  }

  spawnPingVfx(x, z, color = 0x0ac8b9) {
    this.vfx.spawnElementalBeam(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 16, z), 'electric', color, 0.22, 2.2);
    this.vfx.spawnImpactBurst(x, 0, z, 2.2, 'electric', color, 1.8);
  }

  spawnImpactSpark(pos, hitKind = 'world', isHeadshot = false) {
    this.vfx.spawnBulletImpact(pos, hitKind, isHeadshot);
  }

  _calcSkillDmg(unit, p, rank) {
    const base = (p.dmg ?? p.aoedmg ?? 0) + (p.dmgPerRank || 0) * (rank - 1);
    const adBonus = (p.adRatio || 0) * (unit.stats?.ad || 0);
    const apBonus = (p.apRatio || 0) * (unit.stats?.ap || 0);
    const astraPassive = unit.agent.id === 'astra' ? 22 + 0.16 * (unit.stats?.ap || 0) : 0;
    return base + adBonus + apBonus + astraPassive;
  }

  _segmentBlockedByBulletBlocker(x1, z1, x2, z2, y1 = 1.0, y2 = 1.0) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    for (const dw of this.walls) {
      if (!dw || !dw.blockBullets) continue;
      if (typeof dw.hp === 'number' && dw.hp <= 0) continue;
      const wallH = dw.height ?? 5.0;
      if (y1 > wallH && y2 > wallH) continue;
      const yaw = dw.yaw || 0;
      const oL = worldToWallLocal(x1 - dw.x, z1 - dw.z, yaw);
      const dL = worldToWallLocal(dx, dz, yaw);
      const hw = (dw.width || 0) * 0.5;
      const hd = dw.halfDepth ?? (dw.solid ? 0.95 : 0.65);
      let tEnter = 0;
      let tExit = 1;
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
      if (tEnter <= tExit && tEnter >= 0 && tEnter <= 1) return true;
    }
    for (const sm of this.smokes) {
      if (!sm || !sm.blockBullets) continue;
      if (typeof sm.hp === 'number' && sm.hp <= 0) continue;
      const r = sm.radius || 5.8;
      const cy = sm.y ?? 0.5;
      const ox = x1 - sm.x;
      const oy = y1 - cy;
      const oz = z1 - sm.z;
      const a = dx * dx + dy * dy + dz * dz;
      if (a < 1e-9) continue;
      const b = 2 * (ox * dx + oy * dy + oz * dz);
      const c = ox * ox + oy * oy + oz * oz - r * r;
      if (c <= 0) continue;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const t0 = (-b - Math.sqrt(disc)) / (2 * a);
      if (t0 >= 0 && t0 <= 1) return true;
    }
    return false;
  }

  _triggerProjectileHitVoice(pr, hits) {
    if (!hits || !pr?.owner || this._isEnemyUnit(pr.owner)) return;
    const aid = pr.owner.agent?.id;
    const slot = pr.slotKey;
    let vk = null;
    if (aid === 'skye' && slot === 'E') vk = 'E_hit';
    else if (aid === 'skye' && slot === 'X') vk = 'X_hit';
    else if (aid === 'gekko' && slot === 'X') vk = 'X_hit';
    else if (aid === 'killjoy' && slot === 'Q') vk = 'Q_trigger';
    if (!vk) return;
    soundEngine.playChampionVoice(aid, slot, {
      isLocal: !!pr.owner.isLocalPlayer,
      isEnemy: false,
      dist: this._distToLocal(pr.owner),
      variantKey: vk,
      force: true,
    });
  }

  _hitEnemyUnitsInRadiusFiltered(attacker, cx, cz, radius, dmg, dmgType, opts = {}) {
    const targets = this.game.getEnemyTargets(attacker.team);
    const now = this.game.time;
    let hits = 0;
    const srcY = opts.srcY ?? 1.0;
    for (const t of targets) {
      if (!t.alive || (t.reynaDismissUntil || 0) > now) continue;
      const dist = Math.hypot(t.pos.x - cx, t.pos.z - cz);
      if (dist <= radius + (t.radius || 0.7)) {
        if (opts.checkWallLOS && this._segmentBlockedByBulletBlocker(cx, cz, t.pos.x, t.pos.z, srcY, Math.max(0.5, (t.pos.y || 0) + 1.0))) {
          continue;
        }
        const res = applyDamage(attacker, t, dmg, dmgType, opts);
        if (res.dealt > 0) {
          hits++;
          this.game.onUnitDamaged(attacker, t, res.dealt, res.crit, res.killed, false, { dmgType });
          if (attacker?.items?.includes('rylai') && !t.isStructure) {
            this._applyCC(attacker, t, 'rylai_slow', 1.5);
          }
          if (attacker?.items?.includes('liandry') && !t.isStructure) {
            t.liandryUntil = this.game.time + 3.0;
            t.liandryOwner = attacker;
          }
        }
        if (opts.knockup && (t.isChampion || t.isDummy)) {
          this.applyKnockup(attacker, t, cx, cz, { landStunDur: 2.0, landSlowDur: 2.0 });
        } else if (opts.cc && opts.ccDur) {
          this._applyCC(attacker, t, opts.cc, opts.ccDur);
        }
        if (opts.reveal && (t.isChampion || t.isDummy)) t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + 5.0);
        if (opts.knockback && (t.isChampion || t.isDummy)) {
          const prevX = t.pos.x;
          const prevZ = t.pos.z;
          const kdx = t.pos.x - cx;
          const kdz = t.pos.z - cz;
          const kl = Math.hypot(kdx, kdz) || 1;
          t.pos.x += (kdx / kl) * 4.0;
          t.pos.z += (kdz / kl) * 4.0;
          resolveSweptWallCollisions(prevX, prevZ, t.pos, t.radius || 0.75, this.walls);
        }
      }
    }
    if (hits > 0 && attacker.agent?.id === 'breach' && attacker.buffs) {
      attacker.buffs.push({ armorBonus: 15, until: this.game.time + 5.0 });
      recalcStats(attacker);
    }
    return hits;
  }

  applyKnockup(attacker, target, sourceX, sourceZ, opts = {}) {
    if (!target || !target.alive || (target.immuneCCUntil || 0) > this.game.time) return false;
    if (!target.isChampion && !target.isDummy) return false;
    const now = this.game.time;
    const GRAVITY = 21.0;
    const KNOCKUP_HEIGHT = opts.height ?? 6.0;
    const KNOCKUP_PUSH = opts.pushDist ?? 8.0;
    const launchVelY = Math.sqrt(2 * GRAVITY * KNOCKUP_HEIGHT) + 0.15;
    const estAirTime = (2 * launchVelY) / GRAVITY;

    let dx = target.pos.x - sourceX;
    let dz = target.pos.z - sourceZ;
    let d = Math.hypot(dx, dz);
    if (d < 0.05 && attacker?.yaw !== undefined) {
      dx = -Math.sin(attacker.yaw);
      dz = -Math.cos(attacker.yaw);
      d = Math.hypot(dx, dz);
    }
    const dirX = d > 1e-4 ? dx / d : 0;
    const dirZ = d > 1e-4 ? dz / d : 1;

    target.recallTimer = 0;
    target.dashingUntil = 0;
    target.dashing3D = false;
    target.hoverUntil = 0;
    if (target.equippedAbility?.charging) target.equippedAbility.charging = false;
    if (target.skyeHealChannel?.active) this.stopSkyeHealChannel(target);
    for (let i = this.activeDashes.length - 1; i >= 0; i--) {
      if (this.activeDashes[i]?.unit === target) this.activeDashes.splice(i, 1);
    }

    target.velY = Math.max(target.velY || 0, launchVelY);
    target.knockup = {
      dirX,
      dirZ,
      speed: KNOCKUP_PUSH / Math.max(0.25, estAirTime),
      remainingDist: KNOCKUP_PUSH,
      landStunDur: opts.landStunDur ?? 2.0,
      landSlowDur: opts.landSlowDur ?? 2.0,
      startedAt: now,
      maxUntil: now + Math.max(2.4, estAirTime + 0.9),
    };
    return true;
  }

  _onKnockupLanded(target, ku) {
    if (!target || !target.alive || !ku) return;
    const stunDur = ku.landStunDur ?? 2.0;
    const slowDur = ku.landSlowDur ?? 2.0;
    this._applyCC(null, target, 'stun', stunDur);
    this._applyCC(null, target, 'slow', slowDur);
    this._spawnRingVfx(target.pos.x, 0.2, target.pos.z, 2.2, 0xfacc15, 0.4, 'electric');
  }

  _applyCC(attacker, target, cc, dur) {
    if (!target || !target.alive || target.immuneCCUntil > this.game.time) return;
    const now = this.game.time;
    if (cc === 'knockup') {
      this.applyKnockup(attacker, target, attacker?.pos?.x ?? target.pos.x, attacker?.pos?.z ?? target.pos.z, {
        landStunDur: dur || 2.0,
        landSlowDur: dur || 2.0,
      });
      return;
    }
    if (cc === 'stun') {
      target.stunUntil = Math.max(target.stunUntil || 0, now + dur);
    } else if (cc === 'root') {
      target.rootUntil = Math.max(target.rootUntil || 0, now + dur);
    } else if (cc === 'detain') {
      target.rootUntil = Math.max(target.rootUntil || 0, now + dur);
      target.detainUntil = Math.max(target.detainUntil || 0, now + dur);
    } else if (cc === 'suppress') {
      target.suppressUntil = Math.max(target.suppressUntil || 0, now + dur);
    } else if (cc === 'concuss') {
      target.concussUntil = Math.max(target.concussUntil || 0, now + dur);
      if (target.buffs) target.buffs.push({ slow: 0.35, until: now + dur });
    } else if (cc === 'slow') {
      if (target.buffs) target.buffs.push({ slow: 0.48, until: now + dur });
    } else if (cc === 'rylai_slow') {
      if (target.buffs) target.buffs.push({ slow: 0.25, until: now + dur });
    } else if (cc === 'hinder') {
      if (target.buffs) target.buffs.push({ hinder: true, until: now + dur });
    } else if (cc === 'fragile') {
      target.fragileUntil = Math.max(target.fragileUntil || 0, now + dur);
    } else if (cc === 'nearsight') {
      target.nearsightUntil = Math.max(target.nearsightUntil || 0, now + dur);
    } else if (cc === 'blind') {
      target.blindUntil = Math.max(target.blindUntil || 0, now + dur);
    }
    if (target.isChampion) recalcStats(target);
  }

  _hitEnemyUnitsInRadius(attacker, cx, cz, radius, dmg, dmgType, opts = {}) {
    const targets = this.game.getEnemyTargets(attacker.team);
    const now = this.game.time;
    const attackerUnder = !!this.isUnitInIsoDuel(attacker) || ((attacker?.pos?.y ?? 0) < -5.0);
    let hits = 0;
    for (const t of targets) {
      if (!t.alive || (t.reynaDismissUntil || 0) > now) continue;
      const targetUnder = !!this.isUnitInIsoDuel(t) || ((t.pos?.y ?? 0) < -5.0);
      if (attackerUnder !== targetUnder) continue;
      const dist = Math.hypot(t.pos.x - cx, t.pos.z - cz);
      if (dist <= radius + (t.radius || 0.7)) {
        const res = applyDamage(attacker, t, dmg, dmgType, opts);
        if (res.dealt > 0) {
          hits++;
          this.game.onUnitDamaged(attacker, t, res.dealt, res.crit, res.killed, false, { dmgType });
          if (attacker?.items?.includes('rylai') && !t.isStructure) {
            this._applyCC(attacker, t, 'rylai_slow', 1.5);
          }
          if (attacker?.items?.includes('liandry') && !t.isStructure) {
            t.liandryUntil = this.game.time + 3.0;
            t.liandryOwner = attacker;
          }
        }
        if (opts.knockup && (t.isChampion || t.isDummy)) {
          this.applyKnockup(attacker, t, cx, cz, { landStunDur: 2.0, landSlowDur: 2.0 });
        } else if (opts.cc && opts.ccDur) {
          this._applyCC(attacker, t, opts.cc, opts.ccDur);
        }
        if (opts.reveal && (t.isChampion || t.isDummy)) t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + 5.0);
        if (opts.knockback && (t.isChampion || t.isDummy)) {
          const prevX = t.pos.x;
          const prevZ = t.pos.z;
          const kdx = t.pos.x - cx;
          const kdz = t.pos.z - cz;
          const kl = Math.hypot(kdx, kdz) || 1;
          t.pos.x += (kdx / kl) * 4.0;
          t.pos.z += (kdz / kl) * 4.0;
          resolveSweptWallCollisions(prevX, prevZ, t.pos, t.radius || 0.75, this.walls);
        }
        if (opts.pullCenter && (t.isChampion || t.isDummy)) {
          const prevX = t.pos.x;
          const prevZ = t.pos.z;
          t.pos.x += (cx - t.pos.x) * 0.55;
          t.pos.z += (cz - t.pos.z) * 0.55;
          resolveSweptWallCollisions(prevX, prevZ, t.pos, t.radius || 0.75, this.walls);
        }
      }
    }
    if (hits > 0 && attacker.agent?.id === 'breach' && attacker.buffs) {
      attacker.buffs.push({ armorBonus: 15, until: this.game.time + 5.0 });
      recalcStats(attacker);
    }
    return hits;
  }

  _distToLocal(posOrUnit) {
    const lp = this.game?.localPlayer;
    if (!lp?.pos || !posOrUnit) return 0;
    const p = posOrUnit.pos || posOrUnit;
    if (typeof p.x !== 'number' || typeof p.z !== 'number') return 0;
    return Math.hypot(p.x - lp.pos.x, p.z - lp.pos.z);
  }

  _isEnemyUnit(unit) {
    const lp = this.game?.localPlayer;
    return !!(lp && unit?.team && lp.team && unit.team !== lp.team);
  }

  _audioCtx(unit, slotKey, ab, extra = {}) {
    const isLocal = !!unit?.isLocalPlayer;
    const dist = !isLocal ? this._distToLocal(unit) : 0;
    return {
      agentId: unit?.agent?.id,
      slotKey,
      abKind: ab?.kind,
      isLocal,
      isEnemy: this._isEnemyUnit(unit),
      dist,
      ...extra,
    };
  }

  castAbility(unit, slotKey, isRemote = false, opts = {}) {
    if (!unit.alive || unit.stasis || unit.knockup || unit.stunUntil > this.game.time || unit.suppressUntil > this.game.time) return false;
    if (this.isUnitInIsoDuel(unit) && !opts.allowDuringDuel) return false;

    const ab = unit.agent.abilities[slotKey];
    if (!ab) return false;
    const rank = unit.skillRanks[slotKey] || 0;
    if (rank <= 0 && !isRemote) return false;
    const effRank = Math.max(1, rank);

    const now = this.game.time;
    const p = ab.params || {};
    const elem = getAgentElement(unit.agent?.id);
    const color = p.color || 0x38bdf8;
    const maxCharges = this.getMaxCharges(ab);
    this.ensureCharges(unit);

    if (ab.kind === 'chamber_ult' && unit.chamberUlt?.active) {
      return false;
    }
    if (unit.sovaUlt?.active) {
      return false;
    }
    if (ab.kind === 'freddy_q_buff' && (unit.freddyQUntil || 0) > now) {
      return false;
    }
    if (ab.kind === 'freddy_ult' && (unit.freddyXUntil || 0) > now) {
      return false;
    }

    const existingAnchor = this.anchors.get(`${unit.id}_${slotKey}`);
    if ((ab.kind === 'anchor_tp' || ab.kind === 'recall_beacon') && existingAnchor && existingAnchor.until > now) {
      this.clearAbilityActiveDuration(unit, slotKey);
      const tx = existingAnchor.x;
      const tz = existingAnchor.z;
      const shield = existingAnchor.shield || 0;
      const healOnReturn = existingAnchor.healOnReturn || 0;
      const aoedmg = existingAnchor.aoedmg || 0;
      const aColor = existingAnchor.color;
      const tpGold = !!existingAnchor.tpGold;
      this._disposeObject(existingAnchor.mesh);
      this.anchors.delete(`${unit.id}_${slotKey}`);

      const applyArrivalBonuses = () => {
        this.clearAbilityActiveDuration(unit, slotKey);
        if (unit.agent.id === 'yoru') {
          unit.buffs.push({ lethalityBonus: 15, until: this.game.time + 3.0 });
          recalcStats(unit);
        }
      };

      const tpVariant = existingAnchor.isRecallBeacon ? 'X_return' : `${slotKey}_tp`;
      const skipTpVoice = existingAnchor.isRecallBeacon && this._isEnemyUnit(unit);
      if (existingAnchor.tpDelay > 0) {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab, { variantKey: tpVariant, skipVoice: skipTpVoice, forceVoice: !skipTpVoice }));
        if (unit.isLocalPlayer && p.fpProp) {
          this.game.triggerFirstPersonAbilityAnim?.(p.fpProp, aColor, p);
        }
        this.setAbilityActiveDuration(unit, slotKey, existingAnchor.tpDelay, now);
        this._scheduleTeleport(unit, tx, tz, {
          slotKey,
          tpDelay: existingAnchor.tpDelay,
          tpDarkness: !!existingAnchor.tpDarkness,
          tpGold,
          tpTint: existingAnchor.tpTint || '',
          yoruRift: unit.agent?.id === 'yoru' && slotKey === 'E',
          isPhoenixReturn: !!existingAnchor.isRecallBeacon,
          color: aColor,
          elem,
          shield,
          healOnReturn,
          aoedmg,
          aoeRadius: 6.0,
          onComplete: applyArrivalBonuses,
        });
      } else {
        const oldX = unit.pos.x;
        const oldZ = unit.pos.z;
        this._spawnRingVfx(oldX, 0, oldZ, 2.2, aColor, 0.45, elem);
        unit.pos.x = tx;
        unit.pos.z = tz;
        resolveCircleCollisions(unit.pos, unit.radius || 0.75, this.walls);
        unit.pos.y = getGroundHeight(unit.pos.x, unit.pos.z);
        if (unit.agent?.id === 'yoru' && slotKey === 'E') {
          this.vfx.spawnYoruTeleportRift?.(oldX, oldZ, unit.pos.x, unit.pos.z, aColor || 0x2563eb);
          unit.yoruTpFlashUntil = now + 0.36;
        } else if (existingAnchor.isRecallBeacon) {
          this.vfx.spawnPhoenixRebirthTeleport?.(oldX, oldZ, unit.pos.x, unit.pos.z);
          unit.phoenixTpFlashUntil = now + 0.55;
        }
        if (shield) {
          unit.shield = (unit.shield || 0) + shield;
          unit.shieldUntil = now + 4.0;
        }
        if (healOnReturn) {
          unit.hp = healOnReturn >= 1 ? unit.maxHp : Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * healOnReturn));
        }
        applyArrivalBonuses();
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.5, aColor, 0.5, elem);
        soundEngine.playAbility('blink', this._audioCtx(unit, slotKey, ab, { variantKey: tpVariant, skipVoice: skipTpVoice, forceVoice: !skipTpVoice }));
      }
      if (!isRemote && unit.isLocalPlayer && this.game.network?.roomId) {
        this.game.network.send({
          type: 'ability_event',
          slot: slotKey,
          anchorRecast: true,
          pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
          yaw: unit.yaw,
          pitch: unit.pitch,
        });
      }
      return true;
    }

    // Yoru C (Fakeout): pressing C while a dormant clone is placed releases it forward (no double charge/cooldown)
    if (unit.agent?.id === 'yoru' && slotKey === 'C' && !opts.placeDormant) {
      const dormantClone = this.yoruClones.find(
        (cl) => cl.owner === unit && cl.slotKey === 'C' && cl.dormant && cl.alive && now < (cl.dormantUntil || 0)
      );
      if (dormantClone) {
        if (unit.equippedAbility?.slotKey === 'C') unit.equippedAbility = null;
        dormantClone.dormant = false;
        dormantClone.dist = 0;
        dormantClone.vx = dormantClone.dirX * dormantClone.speed;
        dormantClone.vz = dormantClone.dirZ * dormantClone.speed;
        if (dormantClone.dormantRing) {
          dormantClone.mesh?.remove(dormantClone.dormantRing);
          dormantClone.dormantRing.geometry?.dispose?.();
          dormantClone.dormantRing.material?.dispose?.();
          dormantClone.dormantRing = null;
        }
        const runDur = (dormantClone.maxRange || 30) / Math.max(1, dormantClone.speed || 10);
        this.setAbilityActiveDuration(unit, 'C', runDur, now);
        this._stampCastAnim(unit, slotKey, ab, now);
        if (unit.isLocalPlayer && p.fpProp) {
          this.game.triggerFirstPersonAbilityAnim?.(p.fpProp, color, p);
        }
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        if (!isRemote && unit.isLocalPlayer && this.game.network?.roomId) {
          this.game.network.send({
            type: 'ability_event',
            slot: slotKey,
            pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
            yaw: unit.yaw,
            pitch: unit.pitch,
            releaseDormant: true,
          });
        }
        return true;
      }
      if (opts.releaseDormant) return false;
    }

    // Yoru X: pressing X while in Dimensional Drift triggers 1.0s mask-removal exit
    if (ab.kind === 'yoru_ult' && (unit.yoruUltUntil || 0) > now) {
      if (unit.yoruExiting) return false;
      unit.yoruExiting = true;
      this._castSeq = (this._castSeq || 0) + 1;
      unit.castAnim = { kind: 'mask_don', stamp: now + this._castSeq * 1e-5, dur: 1.0 };
      soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab, { skipVoice: true }));
      if (unit.isLocalPlayer) {
        this.game.triggerFirstPersonAbilityAnim?.('yoru_mask', color, { duration: 1.0 });
      }
      this.delayedCasts.push({
        unit,
        executeAt: now + 1.0,
        onExecute: () => {
          unit.yoruExiting = false;
          unit.yoruUltUntil = 0;
          unit.skillStealthUntil = 0;
          unit.invulnUntil = 0;
          unit.immuneCCUntil = 0;
          this.clearAbilityActiveDuration(unit, slotKey);
          const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 80;
          unit.cooldowns[slotKey] = this.game.time + calcCooldown(baseCd, unit);
          unit._yoruPostUltKillUntil = this.game.time + 6.0;
          recalcStats(unit);
          soundEngine.playAbility('blink', this._audioCtx(unit, slotKey, ab, { variantKey: 'X_exit', skipVoice: this._isEnemyUnit(unit), forceVoice: !this._isEnemyUnit(unit) }));
        },
      });
      return true;
    }

    if (isRemote && unit.skyeHealChannel?.active && slotKey !== 'C') {
      this.stopSkyeHealChannel(unit, true);
    }

    if (!isRemote) {
      const chObj = maxCharges > 1 ? unit.abilityCharges?.[slotKey] : null;
      if (ab.kind === 'chamber_q') {
        if (!unit.chamberQActive && (!chObj || chObj.cur <= 0)) return false;
      } else if (maxCharges > 1) {
        if (!chObj || chObj.cur <= 0) return false;
      } else if ((unit.cooldowns[slotKey] || 0) > now) {
        return false;
      }
      if (!unit.agent?.usesEnergy) {
        const manaCost = ab.mana[Math.min(ab.mana.length - 1, effRank - 1)] || 0;
        if (unit.mp < manaCost) return false;
      } else if (ab.kind === 'neon_sprint' && !unit.neonSprintActive && (unit.mp ?? 100) <= 2) {
        return false;
      }

      if (unit.skyeHealChannel?.active && slotKey !== 'C') {
        this.stopSkyeHealChannel(unit);
      }

      // Minimap Targeting for all Smoke abilities (60m) and Omen X Ultimate (80m)
      const mapTargetCfg = this._isMinimapTargetedAbility(unit, slotKey, ab);
      if (unit.isLocalPlayer && !unit.isBot && !opts.fromMapTarget && mapTargetCfg) {
        if (this.game.hud?.isMapTargeting?.(slotKey)) {
          this.game.hud.closeExpandedMap();
          return true;
        }
        unit.equippedAbility = null;
        const pending = this.tejoStrikes.get(unit.id);
        if (pending) {
          this._disposeObject(pending.beaconMesh);
          this.tejoStrikes.delete(unit.id);
          this.clearAbilityActiveDuration(unit, slotKey);
        }
        soundEngine.playAbilityEquip(this._audioCtx(unit, slotKey, ab));
        this.game.hud?.openMapTargeting?.({
          slotKey,
          ab,
          kind: mapTargetCfg.kind,
          radius: mapTargetCfg.radius,
          color,
        });
        return true;
      }

      // Equip-to-Cast for non-teleport / non-speed / non-buff abilities (Local Human Player)
      if (unit.isLocalPlayer && !unit.isBot && !opts.executeEquipped && !opts.fromMapTarget && !this.isInstantCastAbility(unit.agent?.id, slotKey, ab)) {
        if (ab.kind === 'skye_heal' && unit.skyeHealChannel?.active) {
          this.stopSkyeHealChannel(unit);
          return true;
        }
        if (unit.equippedAbility?.slotKey === slotKey) {
          unit.equippedAbility = null;
          if (ab.kind === 'tejo_armageddon') {
            const pending = this.tejoStrikes.get(unit.id);
            if (pending) {
              this._disposeObject(pending.beaconMesh);
              this.tejoStrikes.delete(unit.id);
              this.clearAbilityActiveDuration(unit, slotKey);
            }
          }
          soundEngine.playAbilityEquip(this._audioCtx(unit, slotKey, ab));
        } else {
          const isSovaBow = unit.agent?.id === 'sova' && p.fpProp === 'sova_bow';
          unit.equippedAbility = {
            slotKey,
            ab,
            p,
            elem,
            color,
            isSovaBow,
            isSkyeHeal: ab.kind === 'skye_heal',
            isYoruClone: p.petType === 'yoru_clone',
            charge01: 0,
            charging: false,
          };
          soundEngine.playAbilityEquip(this._audioCtx(unit, slotKey, ab));
        }
        return true;
      }

      // Tejo 2-Click Ultimate (Armageddon): Left-Click 1 locks start point, Left-Click 2 fires wave
      const existingStrike = ab.kind === 'tejo_armageddon' ? this.tejoStrikes.get(unit.id) : null;
      if (ab.kind === 'tejo_armageddon' && !unit.isBot && (!existingStrike || existingStrike.until <= now)) {
        if (existingStrike) this._disposeObject(existingStrike.beaconMesh);
        const originPt = this._aimGroundPoint(unit, p.range || 32);
        const beaconMesh = this.vfx.createLandingReticle(originPt.x, originPt.z, p.width || 6.5, p.color || 0xfacc15);
        this.tejoStrikes.set(unit.id, {
          ox: originPt.x,
          oz: originPt.z,
          until: now + 8.0,
          beaconMesh,
        });
        this.setAbilityActiveDuration(unit, slotKey, 8.0, now);
        if (unit.isLocalPlayer) {
          soundEngine.playAbilityEquip(this._audioCtx(unit, slotKey, ab));
          this.game.hud?.showAnnouncement(
            'ARMAGEDDON — ĐIỂM 1/2',
            'Đã chọn điểm khởi phát! Nhấn Chuột trái lần 2 để nổ, hoặc [X] để huỷ!',
            unit.agent,
            null
          );
        }
        return true;
      }

      if (unit.equippedAbility?.slotKey === slotKey) {
        unit.equippedAbility = null;
      }

      if (!unit.agent?.usesEnergy) {
        const manaCost = ab.mana[Math.min(ab.mana.length - 1, effRank - 1)] || 0;
        unit.mp -= manaCost;
      }
      if (!unit.lichBaneCdUntil || unit.lichBaneCdUntil <= now) {
        unit.lichBaneUntil = now + 6.0;
      }

      if (ab.kind === 'chamber_ult' || ab.kind === 'chamber_q' || ab.kind === 'sova_ult' || ab.kind === 'neon_sprint' || ab.kind === 'jett_ult' || ab.kind === 'freddy_q_buff' || ab.kind === 'freddy_ult') {
        if (ab.kind !== 'chamber_q') unit.cooldowns[slotKey] = 0;
      } else if (maxCharges > 1 && chObj) {
        chObj.cur = Math.max(0, chObj.cur - 1);
        const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 12;
        if (chObj.rechargeDur <= 0) {
          const dur = calcCooldown(baseCd, unit);
          chObj.rechargeStart = now;
          chObj.rechargeDur = dur;
          unit.cooldowns[slotKey] = now + dur;
        }
      } else {
        const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 10;
        unit.cooldowns[slotKey] = now + calcCooldown(baseCd, unit);
      }
    }

    // Only reveal from brush when dealing damage to an enemy champion (handled in GameEngine.onUnitDamaged)

    if (slotKey === 'X') {
      this.game.hud?.showAnnouncement(ab.name, '', unit.agent, null);
    }

    if (!isRemote && unit.isLocalPlayer && this.game.network?.roomId) {
      this.game.network.send({
        type: 'ability_event',
        slot: slotKey,
        pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
        yaw: unit.yaw,
        pitch: unit.pitch,
        placeDormant: !!opts.placeDormant,
        rightClick: !!opts.rightClick,
        targetPos: opts.targetPos ? { x: opts.targetPos.x, z: opts.targetPos.z } : null,
      });
    }

    const dir = this._forwardDir(unit);
    const chargeScale = opts.charge01 !== undefined ? (0.45 + 0.55 * Math.max(0.2, Math.min(1, opts.charge01))) : 1.0;
    const dmg = this._calcSkillDmg(unit, p, effRank) * chargeScale;
    const mapTargetCfg = this._isMinimapTargetedAbility(unit, slotKey, ab);
    let tgt;
    if (opts.targetPos && typeof opts.targetPos.x === 'number' && typeof opts.targetPos.z === 'number') {
      const maxR = mapTargetCfg?.radius || p.range || 60;
      const tdx = opts.targetPos.x - unit.pos.x;
      const tdz = opts.targetPos.z - unit.pos.z;
      const td = Math.hypot(tdx, tdz);
      const tScale = td > maxR && td > 1e-6 ? maxR / td : 1;
      tgt = {
        x: Math.max(-114, Math.min(114, unit.pos.x + tdx * tScale)),
        z: Math.max(-114, Math.min(114, unit.pos.z + tdz * tScale)),
      };
    } else {
      tgt = this._aimGroundPoint(unit, (p.range || 20) * (opts.charge01 !== undefined ? (0.65 + 0.5 * Math.max(0.2, opts.charge01)) : 1.0));
    }
    this._stampCastAnim(unit, slotKey, ab, now);

    if (unit.isLocalPlayer && p.fpProp && ab.kind !== 'chamber_ult' && ab.kind !== 'sova_ult' && ab.kind !== 'neon_overdrive') {
      if (!(opts.executeEquipped && p.fpProp === 'sova_bow')) {
        this.game.triggerFirstPersonAbilityAnim?.(p.fpProp, color, p);
      }
    }

    switch (ab.kind) {
      case 'sova_ult': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 75;
        const dur = p.duration || 7.5;
        unit.sovaUlt = {
          active: true,
          slotKey,
          shots: p.shots || 3,
          maxShots: p.shots || 3,
          until: now + dur,
          cdDur: calcCooldown(baseCd, unit),
          dmg,
          range: p.range || 70,
          width: p.width || 4.0,
          color,
          nextShotAt: unit.isBot ? now : now + 0.12,
          drawing: false,
          drawStart: 0,
          drawUntil: 0,
          drawDuration: 1.0,
        };
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        if (unit.isLocalPlayer && !unit.isBot) {
          unit.equippedAbility = {
            slotKey,
            ab,
            p,
            elem,
            color,
            isSovaBow: true,
            isSovaUlt: true,
            charge01: 0.15,
            charging: false,
          };
        } else if (unit.isBot) {
          this.fireSovaUltShot(unit);
        }
        break;
      }

      case 'chamber_ult': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 70;
        const cdDur = calcCooldown(baseCd, unit);
        unit.chamberUlt = {
          active: true,
          slotKey,
          ammo: p.ammo || 5,
          maxAmmo: p.ammo || 5,
          cdDur,
          dmg,
          adRatio: p.adRatio || 1.35,
          apRatio: p.apRatio || 0.5,
          headshotMult: p.headshotMult || 1.65,
          slowRadius: p.slowRadius || 5.5,
          slowDuration: p.slowDuration || 4.0,
          nextShotAt: now + 0.25,
        };
        this.game.equipChamberTourDeForce?.(unit);
        break;
      }

      case 'dash': {
        soundEngine.playAbility('dash', this._audioCtx(unit, slotKey, ab));
        const dist = p.distance || 13;
        const dur = p.dashDuration || 0.36;
        if (p.aoeOnStart) {
          this._hitEnemyUnitsInRadius(unit, unit.pos.x, unit.pos.z, p.aoeOnStart, dmg, p.dmgType || 'physical', { cc: p.cc, ccDur: p.ccDur });
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, p.aoeOnStart, color, 0.45, elem);
        }

        let moveF = 0;
        let moveR = 0;
        if (unit.isLocalPlayer && this.game.keysDown) {
          const kb = this.game.settings?.keybinds || {};
          if (this.game.keysDown.has(kb.moveForward)) moveF += 1;
          if (this.game.keysDown.has(kb.moveBackward)) moveF -= 1;
          if (this.game.keysDown.has(kb.moveRight)) moveR += 1;
          if (this.game.keysDown.has(kb.moveLeft)) moveR -= 1;
        }
        let ux, uz;
        if (moveF !== 0 || moveR !== 0) {
          const len = Math.hypot(moveF, moveR);
          moveF /= len; moveR /= len;
          const sinY = Math.sin(unit.yaw), cosY = Math.cos(unit.yaw);
          ux = -sinY * moveF + cosY * moveR;
          uz = -cosY * moveF - sinY * moveR;
        } else {
          const flatLen = Math.hypot(dir.x, dir.z) || 1;
          ux = dir.x / flatLen;
          uz = dir.z / flatLen;
        }

        if (p.verticalLift) unit.velY = p.verticalLift;
        if (p.msBoost) {
          const bDur = p.boostDur || 3.5;
          unit.buffs.push({ msBoost: p.msBoost, until: now + bDur });
          recalcStats(unit);
          this.setAbilityActiveDuration(unit, slotKey, bDur, now);
        }
        if (p.shield) {
          unit.shield = (unit.shield || 0) + p.shield + (p.shieldPerRank || 0) * (effRank - 1);
          unit.shieldUntil = now + 4.0;
          if (!p.msBoost) this.setAbilityActiveDuration(unit, slotKey, 4.0, now);
        }

        unit.dashingUntil = now + dur;
        unit.dashWindFxUntil = now + Math.max(0.65, dur + 0.30);
        this.activeDashes.push({
          unit,
          dirX: ux,
          dirZ: uz,
          speed: dist / dur,
          duration: dur,
          elapsed: 0,
          windTrail: p.windTrail !== false,
          dmg,
          dmgType: p.dmgType || 'physical',
          cc: p.cc,
          ccDur: p.ccDur || 1.4,
          aoeOnEnd: p.aoeOnEnd || 0,
          healAllies: p.healAllies || 0,
          color,
          elem,
          hitSet: new Set(),
          nextTrailAt: 0,
        });
        break;
      }

      case 'updraft': {
        soundEngine.playAbility('dash', this._audioCtx(unit, slotKey, ab));
        unit.velY = p.height || 10.0;
        unit.dashWindFxUntil = now + 0.55;
        if (p.asBoost) {
          const uDur = p.duration || 3.0;
          unit.buffs.push({ asBoost: p.asBoost, until: now + uDur });
          recalcStats(unit);
          this.setAbilityActiveDuration(unit, slotKey, uDur, now);
        }
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.8, color, 0.48, elem, { agentId: unit.agent?.id, slotKey });
        this.vfx.spawnDashWindTrail(unit.pos, -Math.sin(unit.yaw), -Math.cos(unit.yaw), color, unit.agent?.id, elem);
        break;
      }

      case 'blink': {
        const range = p.range || 18;
        const dest = opts.targetPos
          ? this._computeSafeTargetPos(unit, tgt.x, tgt.z, range)
          : this._computeSafeBlinkPos(unit, dir.x, dir.z, range);
        const shieldAmt = p.shield ? p.shield + (p.shieldPerRank || 0) * (effRank - 1) : 0;
        const aoeDmg = p.aoedmg ? p.aoedmg + (p.dmgPerRank || 0) * (effRank - 1) + (p.apRatio || 0) * (unit.stats?.ap || 0) : 0;

        if (p.tpDelay > 0) {
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          this.setAbilityActiveDuration(unit, slotKey, p.tpDelay, now);
          this._scheduleTeleport(unit, dest.x, dest.z, {
            slotKey,
            tpDelay: p.tpDelay,
            tpDarkness: !!p.tpDarkness,
            tpGold: !!p.tpGold,
            tpTint: p.tpTint || '',
            color,
            elem,
            shield: shieldAmt,
            aoedmg: aoeDmg,
            aoeRadius: p.radius || 7,
            onComplete: shieldAmt > 0 ? () => this.setAbilityActiveDuration(unit, slotKey, 4.5, this.game.time) : null,
          });
        } else {
          soundEngine.playAbility('blink', this._audioCtx(unit, slotKey, ab));
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.2, color, 0.42, elem);
          unit.pos.x = dest.x;
          unit.pos.z = dest.z;
          resolveCircleCollisions(unit.pos, 0.75, this.walls);
          unit.pos.y = getGroundHeight(unit.pos.x, unit.pos.z);
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.8, color, 0.55, elem);
          if (shieldAmt) {
            unit.shield = (unit.shield || 0) + shieldAmt;
            unit.shieldUntil = now + 5.0;
            this.setAbilityActiveDuration(unit, slotKey, 5.0, now);
          }
          if (aoeDmg) {
            this._hitEnemyUnitsInRadius(unit, unit.pos.x, unit.pos.z, p.radius || 7, aoeDmg, 'magic', { cc: 'blind', ccDur: 1.4 });
          }
        }
        break;
      }

      case 'anchor_tp':
      case 'recall_beacon': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        let ax, az;
        let isMoving = !!p.moving;
        if (ab.kind === 'recall_beacon' || unit.agent?.id === 'waylay') {
          ax = unit.pos.x;
          az = unit.pos.z;
          isMoving = false;
        } else if (opts.placeStatic && unit.agent?.id === 'yoru') {
          const staticPt = this._aimGroundPoint(unit, 4.0);
          ax = staticPt.x;
          az = staticPt.z;
          isMoving = false;
        } else if (p.aimGroundPlace || unit.agent?.id === 'tejo') {
          const gp = this._aimGroundPoint(unit, p.range || 24);
          const safe = new THREE.Vector3(gp.x, 0, gp.z);
          resolveCircleCollisions(safe, 0.75, this.walls);
          ax = safe.x;
          az = safe.z;
          isMoving = false;
        } else {
          ax = unit.pos.x + dir.x * 2.0;
          az = unit.pos.z + dir.z * 2.0;
        }
        const mesh = this.vfx.createAnchorBeaconMesh
          ? this.vfx.createAnchorBeaconMesh(unit.agent?.id, color)
          : this.vfx.createThrownOrb(elem, color);
        mesh.position.set(ax, getGroundHeight(ax, az) + 1.0, az);
        this.game.scene.add(mesh);
        this.vfx.trackAnimatedGroup?.(mesh);
        const anchorDur = p.duration || 12;
        this.anchors.set(`${unit.id}_${slotKey}`, {
          x: ax, z: az, until: now + anchorDur,
          moving: isMoving, dirX: dir.x, dirZ: dir.z, speed: p.speed || 10,
          tpDelay: p.tpDelay || 0, tpDarkness: !!p.tpDarkness, tpGold: !!p.tpGold, tpTint: p.tpTint || '',
          aoedmg: p.aoedmg ? dmg : 0,
          color, mesh,
          owner: unit,
          isRecallBeacon: ab.kind === 'recall_beacon',
          shield: p.shield ? p.shield + (p.shieldPerRank || 0) * (effRank - 1) : 0,
          healOnReturn: p.healOnReturn || 0,
        });
        this.setAbilityActiveDuration(unit, slotKey, anchorDur, now);
        if (ab.kind === 'recall_beacon') {
          unit.buffs.push({ msBoost: p.msBoost || 0.25, asBoost: p.asBoost || 0.25, until: now + p.duration });
          if (p.shield) {
            unit.shield = (unit.shield || 0) + p.shield + (p.shieldPerRank || 0) * (effRank - 1);
            unit.shieldUntil = now + p.duration;
          }
          recalcStats(unit);
        }
        break;
      }

      case 'smoke':
      case 'multi_smoke': {
        soundEngine.playAbility('smoke', this._audioCtx(unit, slotKey, ab));
        const count = 1;
        const r = p.radius || 6.0;
        const smokeHp = p.hp || (p.blockBullets ? 500 : 0);
        const spawnSmokeAt = (lx, lz) => {
          const dur = p.duration || 10;
          this.setAbilityActiveDuration(unit, slotKey, dur, this.game.time);
          for (let i = 0; i < count; i++) {
            const sx = lx;
            const sz = lz;
            const mesh = this.vfx.createElementalSmoke(elem, r, color, unit.agent?.id);
            mesh.position.set(sx, 0, sz);
            mesh.scale.set(0.15, 0.15, 0.15);
            mesh.userData.isVisionOccluder = true;
            this.game.scene.add(mesh);
            this.vfx.trackAnimatedGroup(mesh);
            this.smokes.push({
              x: sx, z: sz, radius: r,
              createdAt: this.game.time,
              duration: dur,
              until: this.game.time + dur,
              mesh, owner: unit, slotKey, dmgPerSec: p.dmgPerSec || 0, apRatio: p.apRatio || 0, cc: p.cc,
              blockBullets: !!p.blockBullets,
              hp: smokeHp,
              maxHp: smokeHp,
              nextTick: this.game.time + 0.5,
            });
          }
          this._spawnRingVfx(lx, 0, lz, r * 0.65, color, 0.45, elem);
        };
        if (p.shieldSelf) {
          const sh = p.shieldSelf + (p.shieldPerRank || 0) * (effRank - 1);
          unit.shield = (unit.shield || 0) + sh;
          unit.shieldUntil = now + (p.duration || 5.0);
        }
        const skyDropAgents = new Set(['clove', 'omen', 'brimstone', 'astra', 'miks']);
        if (!opts.fromMapTarget && (p.range || 0) <= 10) {
          spawnSmokeAt(tgt.x, tgt.z);
        } else if (skyDropAgents.has(unit.agent?.id)) {
          const dropDur = 0.36;
          if (unit.agent?.id === 'astra') {
            this.vfx.spawnAstraStarPlacement(tgt.x, tgt.z, color, dropDur);
          } else {
            this.vfx.spawnSkySmokeDrop(tgt.x, tgt.z, r, color, dropDur);
          }
          this.delayedCasts.push({
            unit,
            executeAt: now + dropDur,
            onExecute: () => {
              if (unit.alive || unit.agent?.id === 'clove') spawnSmokeAt(tgt.x, tgt.z);
            },
          });
        } else {
          const smokeOrbStyle = (unit.agent?.id === 'jett' && slotKey === 'C') ? 'jett_smoke' : null;
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, spawnSmokeAt, { reticleRadius: r * 0.6, orbStyle: smokeOrbStyle, pierceWalls: !!opts.fromMapTarget });
        }
        break;
      }

      case 'wall': {
        soundEngine.playAbility('wall', this._audioCtx(unit, slotKey, ab));
        const w = p.width || 14;
        const h = p.height || (unit.agent?.id === 'astra' ? 10.0 : ['sage', 'harbor', 'viper', 'deadlock'].includes(unit.agent?.id) ? 5.0 : 4.5);
        const halfDepth = p.solid ? 0.95 : 0.65;
        const yawSnap = unit.yaw;
        const occludesVision = ['phoenix', 'neon', 'viper', 'iso', 'astra', 'sage', 'harbor'].includes(unit.agent?.id);
        if (p.twinWalls) {
          const ux = -Math.sin(yawSnap);
          const uz = -Math.cos(yawSnap);
          const rx = Math.cos(yawSnap);
          const rz = -Math.sin(yawSnap);
          const dur = p.duration || 6;
          this.setAbilityActiveDuration(unit, slotKey, dur, now);
          for (const side of [-1.6, 1.6]) {
            const ox = unit.pos.x + rx * side;
            const oz = unit.pos.z + rz * side;
            const cx = ox + ux * (w * 0.5);
            const cz = oz + uz * (w * 0.5);
            const mesh = this.vfx.createElementalWall(elem, w, h, color, unit.agent?.id, { alongZ: true });
            mesh.position.set(ox, 0, oz);
            mesh.rotation.y = yawSnap;
            mesh.scale.set(1, 0.08, 1);
            if (occludesVision) mesh.userData.isVisionOccluder = true;
            this.game.scene.add(mesh);
            this.vfx.trackAnimatedGroup(mesh);
            this.walls.push({
              x: cx, z: cz, width: w, height: h, halfDepth, yaw: yawSnap + Math.PI / 2,
              solid: !!p.solid, blockBullets: !!p.blockBullets, occludesVision,
              hp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
              maxHp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
              createdAt: now, duration: dur, until: now + dur,
              mesh, owner: unit, slotKey, dmgPerSec: p.dmgPerSec || 0, apRatio: p.apRatio || 0,
              moving: false, nextTick: now + 0.5,
            });
          }
          this._spawnRingVfx(unit.pos.x + ux * 3, 0, unit.pos.z + uz * 3, 4.0, color, 0.45, elem);
          break;
        }
        const deployWall = (lx, lz) => {
          const dur = p.duration || 7;
          this.setAbilityActiveDuration(unit, slotKey, dur, this.game.time);
          const mesh = this.vfx.createElementalWall(elem, w, h, color, unit.agent?.id);
          mesh.position.set(lx, 0, lz);
          mesh.rotation.y = yawSnap;
          mesh.scale.set(1, 0.08, 1);
          if (occludesVision) mesh.userData.isVisionOccluder = true;
          this.game.scene.add(mesh);
          this.vfx.trackAnimatedGroup(mesh);
          this._spawnRingVfx(lx, 0, lz, Math.min(6, w * 0.35), color, 0.45, elem);
          const flatDirLen = Math.hypot(dir.x, dir.z) || 1;
          const wallObj = {
            x: lx, z: lz, width: w, height: h, halfDepth, yaw: yawSnap,
            solid: !!p.solid, blockBullets: !!p.blockBullets, occludesVision,
            hp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
            maxHp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
            createdAt: this.game.time,
            duration: dur,
            until: this.game.time + dur, mesh, owner: unit, slotKey,
            dmgPerSec: p.dmgPerSec || 0, apRatio: p.apRatio || 0,
            moving: !!p.moving, speed: p.speed || 0,
            dirX: dir.x / flatDirLen, dirZ: dir.z / flatDirLen,
            healSelf: !!p.healSelf, nextTick: this.game.time + 0.5,
          };
          this.walls.push(wallObj);
          if (wallObj.solid) this._pushOutOverlappingUnits(wallObj);
        };
        if (unit.agent.id === 'harbor') {
          unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * 0.05));
        }
        // All walls deploy directly onto the ground rectangle preview (no parabolic throw)
        deployWall(tgt.x, tgt.z);
        break;
      }

      case 'deadlock_wall': {
        soundEngine.playAbility('wall', this._audioCtx(unit, slotKey, ab));
        const w = p.width || 14;
        const h = p.height || 5.0;
        const dur = p.duration || 9.0;
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        const yawSnap = unit.yaw;
        const mesh = this.vfx.createDeadlockBarrierMesh(w, h, color);
        mesh.position.set(tgt.x, 0, tgt.z);
        mesh.rotation.y = yawSnap;
        this.game.scene.add(mesh);
        this.vfx.trackAnimatedGroup?.(mesh);
        this._spawnRingVfx(tgt.x, 0.2, tgt.z, 3.5, 0x38bdf8, 0.5, 'electric', { agentId: 'deadlock', slotKey });
        const dlWall = {
          x: tgt.x,
          z: tgt.z,
          width: w,
          height: h,
          halfDepth: 0.95,
          yaw: yawSnap,
          solid: true,
          blockBullets: true,
          occludesVision: false,
          hp: (p.hp || 800) + (p.hpPerRank || 500) * (effRank - 1),
          maxHp: (p.hp || 800) + (p.hpPerRank || 500) * (effRank - 1),
          createdAt: now,
          duration: dur,
          until: now + dur,
          mesh,
          owner: unit,
          slotKey,
          dmgPerSec: 0,
          apRatio: 0,
          moving: false,
          nextTick: now + 0.5,
        };
        this.walls.push(dlWall);
        this._pushOutOverlappingUnits(dlWall);
        break;
      }

      case 'chamber_q': {
        if (unit.chamberQActive) {
          soundEngine.playAbilityEquip(this._audioCtx(unit, slotKey, ab));
          this.game.unequipChamberHeadhunter?.(unit);
        } else {
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          if (unit.chamberUlt?.active) this.game.unequipChamberTourDeForce?.(unit, true);
          this.game.equipChamberHeadhunter?.(unit);
        }
        break;
      }

      case 'neon_sprint': {
        if (unit.neonUltUntil > now) break;
        unit.neonSprintActive = !unit.neonSprintActive;
        soundEngine.playAbility('dash', this._audioCtx(unit, slotKey, ab, { skipVoice: !unit.neonSprintActive }));
        recalcStats(unit);
        if (unit.neonSprintActive) {
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.6, color, 0.45, elem);
        }
        break;
      }

      case 'neon_overdrive': {
        soundEngine.playAbility('flash', this._audioCtx(unit, slotKey, ab));
        const dur = p.duration || 12;
        unit.mp = unit.maxMp || 100;
        unit.energy = unit.mp;
        unit.neonSprintActive = true;
        unit.neonUltUntil = now + dur;
        unit.neonUltAmmo = p.maxAmmo || 40;
        unit.neonUltMaxAmmo = p.maxAmmo || 40;
        unit.neonUltReloadUntil = 0;
        unit.equippedAbility = null;
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        recalcStats(unit);
        this.game.equipNeonUltHands?.(unit);
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 4.2, color, 0.65, elem);
        if (unit.isLocalPlayer) {
          this.game.hud?.showAnnouncement('OVERDRIVE!', '40 đạn tia laze tay phải (12s) — Giữ chuột trái để bắn!', unit.agent, null);
        }
        break;
      }

      case 'yoru_ult': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const castDelay = p.castDelay || 1.5;
        const dur = p.duration || 12.0;
        unit.equippedAbility = null;
        this.setAbilityActiveDuration(unit, slotKey, castDelay, now);
        if (unit.isLocalPlayer) {
          this.game.triggerFirstPersonAbilityAnim?.('yoru_mask', color, { duration: castDelay });
        }
        this.delayedCasts.push({
          unit,
          executeAt: now + castDelay,
          onExecute: () => {
            if (!unit.alive) return;
            const tNow = this.game.time;
            unit.yoruUltUntil = tNow + dur;
            this.setAbilityActiveDuration(unit, slotKey, dur, tNow);
            unit.skillStealthUntil = Math.max(unit.skillStealthUntil || 0, tNow + dur);
            unit.invulnUntil = Math.max(unit.invulnUntil || 0, tNow + dur);
            unit.immuneCCUntil = Math.max(unit.immuneCCUntil || 0, tNow + dur);
            unit.blindUntil = 0;
            unit.stunUntil = 0;
            unit.buffs.push({ msBoost: p.msBoost || 0.45, until: tNow + dur });
            recalcStats(unit);
            this.vfx.spawnBuffAura?.(unit.pos, 'yoru', 'shadow', 0x2563eb, Math.min(1.2, dur * 0.25), { slotKey });
            this._spawnRingVfx(unit.pos.x, 0.5, unit.pos.z, 3.2, 0x1d4ed8, 0.55, 'shadow');
            soundEngine.playAbility('blink', this._audioCtx(unit, slotKey, ab, { skipVoice: true }));
          },
        });
        break;
      }

      case 'raze_ult': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        unit.razeUlt = { active: true, ammo: 1, dmg, radius: p.radius || 8.0, range: p.range || 45, color };
        this.game.equipRazeShowstopper?.(unit);
        break;
      }

      case 'jett_ult': {
        soundEngine.playAbility('slash', this._audioCtx(unit, slotKey, ab));
        const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 75;
        const knifeDmg = (p.dmgPerKnife || 55) + (p.dmgPerRank || 20) * (effRank - 1) + (p.adRatio || 0.35) * (unit.stats?.ad || 65);
        unit.jettUlt = {
          active: true,
          slotKey,
          knives: p.count || 5,
          maxKnives: p.count || 5,
          dmg: knifeDmg,
          range: p.range || 45,
          headshotMult: p.headshotMult || 1.8,
          nextFireAt: 0,
          cdDur: calcCooldown(baseCd, unit),
          color,
        };
        this.game.equipJettKnives?.(unit);
        break;
      }

      case 'omen_paranoia': {
        soundEngine.playAbility('smoke', this._audioCtx(unit, slotKey, ab));
        const rad = p.radius || 2.5;
        const range = p.range || 10.0;
        const flatLen = Math.hypot(dir.x, dir.z) || 1;
        const ux = dir.x / flatLen;
        const uz = dir.z / flatLen;
        this.vfx.spawnOmenParanoia?.(unit.pos.x, unit.pos.z, ux, uz, range, rad, 0.55);
        for (const t of this.game.getEnemyTargets(unit.team)) {
          if (!t.alive || (t.reynaDismissUntil || 0) > now) continue;
          const vx = t.pos.x - unit.pos.x;
          const vz = t.pos.z - unit.pos.z;
          const proj = vx * ux + vz * uz;
          if (proj >= 0 && proj <= range + rad) {
            const perp = Math.abs(vx * (-uz) + vz * ux);
            if (perp <= rad + (t.radius || 0.7)) {
              const res = applyDamage(unit, t, dmg, 'magic', {});
              this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed);
              this._applyCC(unit, t, 'blind', p.duration || 2.4);
            }
          }
        }
        break;
      }

      case 'waylay_q': {
        soundEngine.playAbility('dash', this._audioCtx(unit, slotKey, ab));
        const isDouble = !!opts.rightClick;
        const dist = isDouble ? (p.distDouble || 14) : (p.distSingle || 15);
        const dur = 0.24;
        const d3 = dir.clone().normalize();
        const launch3D = (vec, dLen) => {
          unit.dashingUntil = this.game.time + dur;
          unit.dashing3D = vec.y > 0.08;
          unit.dashWindFxUntil = this.game.time + 0.5;
          this.activeDashes.push({
            unit, dirX: vec.x, dirY: vec.y, dirZ: vec.z,
            speed: dLen / dur, duration: dur, elapsed: 0,
            windTrail: true, is3D: true, dmg, dmgType: p.dmgType || 'physical', color, elem,
            hitSet: new Set(), nextTrailAt: 0,
          });
        };
        launch3D(d3, dist);
        if (isDouble) {
          unit.hoverUntil = now + (p.doubleDelay || 0.7);
          this.delayedCasts.push({
            unit,
            executeAt: now + (p.doubleDelay || 0.7),
            onExecute: () => {
              if (!unit.alive) return;
              unit.hoverUntil = 0;
              const newDir = this._forwardDir(unit).normalize();
              soundEngine.playAbility('dash', this._audioCtx(unit, slotKey, ab, { skipVoice: true }));
              launch3D(newDir, dist);
            },
          });
        }
        break;
      }

      case 'reyna_leer': {
        soundEngine.playAbility('flash', this._audioCtx(unit, slotKey, ab));
        const dist = Math.min(8.0, p.range || 4.0);
        const ex = unit.pos.x + dir.x * dist;
        const ey = Math.max(1.8, unit.pos.y + 1.85 + dir.y * dist * 0.6);
        const ez = unit.pos.z + dir.z * dist;
        const eyeMesh = this.vfx.createReynaLeerEyeMesh
          ? this.vfx.createReynaLeerEyeMesh(color)
          : new THREE.Group();
        if (eyeMesh.children.length === 0) {
          const orb = new THREE.Mesh(
            new THREE.SphereGeometry(0.42, 16, 14),
            new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0xc084fc, emissiveIntensity: 1.4, roughness: 0.2 })
          );
          eyeMesh.add(orb);
        }
        eyeMesh.position.set(ex, ey, ez);
        this.game.scene.add(eyeMesh);
        this.vfx.trackAnimatedGroup?.(eyeMesh);
        const blindRad = p.blindRadius || 40.0;
        this._spawnRingVfx(ex, 0.2, ez, blindRad, color, 0.5, 'shadow', { agentId: 'reyna', slotKey });
        const reticleMesh = this.vfx.createLandingReticle(ex, ez, blindRad, color);
        if (reticleMesh?.material) reticleMesh.material.opacity = 0.42;
        const hitSet = new Set();
        const leerDur = p.duration || 2.5;
        for (const e of this.game.getEnemyTargets(unit.team)) {
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.reynaDismissUntil || 0) > now) continue;
          if (Math.hypot(e.pos.x - ex, e.pos.z - ez) <= blindRad) {
            hitSet.add(e.id);
            e.nearsightUntil = Math.max(e.nearsightUntil || 0, now + 0.35);
            if (dmg > 0) {
              const res = applyDamage(unit, e, dmg, p.dmgType || 'magic', {});
              if (res.dealt > 0) this.game.onUnitDamaged(unit, e, res.dealt, res.crit, res.killed, false, { dmgType: p.dmgType || 'magic' });
            }
          }
        }
        this.reynaEyes.push({
          id: `reyna_eye_${Date.now()}`,
          owner: unit, slotKey, team: unit.team, isReynaEye: true, alive: true,
          hp: p.hp || 2, maxHp: p.hp || 2, armor: 0, mr: 0,
          radius: 0.55, hitRadius: 0.75, hitHeight: 0.9,
          pos: eyeMesh.position, mesh: eyeMesh, reticleMesh, until: now + leerDur, blindRadius: blindRad,
          dmg, dmgType: p.dmgType || 'magic', hitSet,
        });
        this.setAbilityActiveDuration(unit, slotKey, leerDur, now);
        break;
      }

      case 'sage_heal': {
        soundEngine.playAbility('heal', this._audioCtx(unit, slotKey, ab));
        const healAmt = (p.heal || 150) + (p.healPerRank || 40) * (effRank - 1) + (p.apRatio || 0.65) * (unit.stats?.ap || 0);
        let target = unit;
        if (!opts.rightClick) {
          const allies = this.game.getAllies(unit.team).filter((a) => a.id !== unit.id && a.alive && Math.hypot(a.pos.x - unit.pos.x, a.pos.z - unit.pos.z) <= 20);
          if (allies.length) {
            allies.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
            target = allies[0];
          }
        }
        target.hp = Math.min(target.maxHp, target.hp + Math.round(healAmt));
        this.vfx.spawnSageHealOrb?.(unit.pos, target.pos, 0.65);
        this._spawnRingVfx(target.pos.x, 0.3, target.pos.z, 2.4, 0x22c55e, 0.55, 'heal', { agentId: 'sage', slotKey });
        break;
      }

      case 'skye_heal': {
        soundEngine.playAbility('heal', this._audioCtx(unit, slotKey, ab));
        const dur = p.maxChannel || 5.0;
        const rad = p.radius || 4.0;
        const totalHps = (p.heal || 55) + (p.healPerRank || 15) * (effRank - 1) + (p.apRatio || 0.35) * (unit.stats?.ap || 0);
        const poolMax = totalHps * dur;
        unit.skyeHealChannel = {
          active: true,
          isAutoChannel: true,
          consumedResources: true,
          slotKey,
          ab,
          p,
          effRank,
          radius: rad,
          hps: totalHps,
          maxDur: dur,
          remaining: dur,
          poolMax,
          poolRemaining: poolMax,
          nextTick: now,
          nextVfxAt: now + 0.5,
          nextSfxAt: now + 0.85,
          startTime: now,
          until: now + dur,
        };
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        this._spawnRingVfx(unit.pos.x, 0.2, unit.pos.z, rad, 0x4ade80, 0.6, 'heal');
        break;
      }

      case 'gekko_dizzy':
      case 'fade_haunt': {
        const isFade = ab.kind === 'fade_haunt';
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const dist = p.range || (isFade ? 8.0 : 5.0);
        const ex = unit.pos.x + dir.x * dist;
        const ey = Math.max(1.8, unit.pos.y + 2.1);
        const ez = unit.pos.z + dir.z * dist;
        const r = isFade ? (p.revealRadius || 40.0) : (p.radius || 40.0);
        const orb = isFade
          ? this.vfx.createThrownOrb(elem, color, { style: 'fade_haunt' })
          : this.vfx.createPetMesh('gekko_dizzy', color);
        orb.position.set(ex, ey, ez);
        if (!isFade) orb.rotation.y = Math.atan2(dir.x, dir.z);
        this.game.scene.add(orb);
        const reticle = this.vfx.createLandingReticle(ex, ez, r, color);
        if (reticle?.material) reticle.material.opacity = 0.42;
        const hauntDur = p.duration || 6.0;
        if (isFade) this.setAbilityActiveDuration(unit, slotKey, p.delay || 0.5, now);
        this.delayedCasts.push({
          unit,
          extraMeshes: [orb, reticle],
          executeAt: now + (p.delay || 0.5),
          onCancel: () => {
            this._disposeObject(orb);
            this._disposeObject(reticle);
          },
          onExecute: () => {
            this._disposeObject(orb);
            this._disposeObject(reticle);
            if (isFade) this.setAbilityActiveDuration(unit, slotKey, hauntDur, this.game.time);
            if (!isFade) soundEngine.playAbility('flash', { agentId: unit.agent?.id, slotKey, isLocal: !!unit.isLocalPlayer, dist: this._distToLocal({ x: ex, z: ez }), skipVoice: true });
            this._spawnRingVfx(ex, 0.5, ez, r, color, 0.6, elem, { style: isFade ? 'fade_haunt' : 'gekko_dizzy', agentId: unit.agent?.id, slotKey });
            let fadeSpotted = 0;
            for (const t of this.game.getEnemyTargets(unit.team)) {
              if (!t.alive || (!t.isChampion && !t.isDummy) || (t.reynaDismissUntil || 0) > this.game.time) continue;
              if (!isFade && (t.yoruUltUntil || 0) > this.game.time) continue;
              if (Math.hypot(t.pos.x - ex, t.pos.z - ez) <= r) {
                if (dmg > 0) {
                  const res = applyDamage(unit, t, dmg, p.dmgType || 'magic', {});
                  if (res.dealt > 0) this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed, false, { dmgType: p.dmgType || 'magic' });
                }
                if (isFade) {
                  t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + hauntDur);
                  t.sovaGlowUntil = Math.max(t.sovaGlowUntil || 0, this.game.time + hauntDur);
                  if (t.isChampion || t.isDummy) fadeSpotted++;
                } else {
                  this._applyCC(unit, t, 'blind', p.ccDur || 1.8);
                  if (this.vfx.spawnGekkoDizzyBolt) {
                    this.vfx.spawnGekkoDizzyBolt(new THREE.Vector3(ex, ey, ez), new THREE.Vector3(t.pos.x, 1.4, t.pos.z), 0.28);
                  } else {
                    this._spawnBeamVfx(new THREE.Vector3(ex, ey, ez), new THREE.Vector3(t.pos.x, 1.4, t.pos.z), 0x38bdf8, 0.14, 0.3, 'water');
                  }
                }
              }
            }
            if (isFade && fadeSpotted > 0 && !this._isEnemyUnit(unit)) {
              const ctxInfo = this._audioCtx(unit, slotKey, ab, { variantKey: 'E_spotted', forceVoice: true });
              setTimeout(() => soundEngine.playChampionVoice(ctxInfo.agentId, slotKey, ctxInfo), 420);
            }
          },
        });
        break;
      }

      case 'kj_turret': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const flip = opts.turretFlip ? Math.PI : 0;
        const tYaw = Math.atan2(-Math.sin(unit.yaw || 0), -Math.cos(unit.yaw || 0)) + flip;
        const mesh = createKilljoyTurretMesh(false);
        mesh.position.set(tgt.x, 0, tgt.z);
        mesh.rotation.y = tYaw;
        this.game.scene.add(mesh);
        const maxHp = Math.round(100 + 20 * effRank + 0.10 * (unit.stats?.ap || 0));
        this.deployables.push({
          id: `kj_turret_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: 'Trụ Súng (Turret)',
          kind: 'kj_turret', owner: unit, slotKey, team: unit.team, x: tgt.x, z: tgt.z,
          isDeployable: true, isKilljoyTurret: true,
          alive: true, hp: maxHp, maxHp, armor: 0, mr: 0, radius: 0.72,
          pos: mesh.position,
          yaw: tYaw, range: p.range || 14.0, cosHalfCone: Math.cos(((p.coneDeg || 150) * 0.5) * Math.PI / 180),
          dmg: (p.dmg || 22) + (p.dmgPerRank || 6) * (effRank - 1) + (p.apRatio || 0.2) * (unit.stats?.ap || 0),
          dmgType: p.dmgType || 'magic',
          nextFire: now + 0.4, interval: 1 / (p.fireRate || 3.0),
          until: now + (p.duration || 22), mesh, color,
        });
        if (this.game) this.game._enemyTargetCacheFrame = -1;
        this.setAbilityActiveDuration(unit, slotKey, p.duration || 22, now);
        break;
      }

      case 'steve_rod': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab, { skipVoice: !!unit.steveRodActive }));
        if (unit.steveRodActive) this.game.unequipSteveSpecial?.(unit);
        else this.game.equipSteveRod?.(unit);
        break;
      }

      case 'steve_shield': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const dur = p.duration || 10.0;
        unit.steveShieldUntil = now + dur;
        unit.steveShieldEndHealPct = p.endHealPct || 0.10;
        unit.steveShieldReduce = p.dmgReduce || 0.30;
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        this.game.attachSteveShield?.(unit, true);
        this.vfx.spawnBuffAura?.(unit.pos, 'steve', 'earth', 0x38bdf8, Math.min(1.0, dur * 0.2), { slotKey });
        break;
      }

      case 'steve_apple': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab, { skipVoice: !!unit.steveAppleActive }));
        if (unit.steveAppleActive) this.game.unequipSteveSpecial?.(unit);
        else this.game.equipSteveApple?.(unit, p);
        break;
      }

      case 'steve_ult': {
        soundEngine.playAbility('heal', this._audioCtx(unit, slotKey, ab));
        const dur = p.duration || 20.0;
        const adPct = (p.adPct || 0.20) + (p.adPctPerRank || 0.025) * (effRank - 1);
        const resist = (p.resistFlat || 30) + (p.resistPerRank || 15) * (effRank - 1);
        const regenPct = (p.regenPct || 0.015) + (p.regenPctPerRank || 0.003) * (effRank - 1);
        const bonusHp = Math.round(unit.maxHp * (p.maxHpPct || 0.30));
        unit.steveUltUntil = now + dur;
        unit.steveUltRegenPct = regenPct;
        unit.steveUltBonusHp = bonusHp;
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        unit.maxHp += bonusHp;
        unit.hp = Math.min(unit.maxHp, unit.hp + bonusHp);
        const msBoost = (p.msFlat || 30) / Math.max(300, unit.agent?.baseStats?.ms || 342);
        unit.buffs.push({ hpFlat: bonusHp, adBoost: adPct, msBoost, armorBonus: resist, until: now + dur });
        recalcStats(unit);
        this.vfx.spawnBuffAura?.(unit.pos, 'steve', 'electric', 0x22d3ee, Math.min(1.2, dur * 0.2), { slotKey });
        this._spawnRingVfx(unit.pos.x, 0.3, unit.pos.z, 3.8, 0x22d3ee, 0.7, 'electric');
        if (unit.isLocalPlayer) {
          this.game.hud?.showAnnouncement('CHIẾN THẦN SINH TỒN!', '+30% Máu tối đa, Hồi máu/s, +AD, +Tốc chạy & Song giáp (20s)!', unit.agent, null);
        }
        break;
      }

      case 'flash':
      case 'nearsight': {
        const isNear = ab.kind === 'nearsight';
        const rad = p.radius || p.width || 7.5;
        let _flashVoicePlayed = false;
        const detonateFlash = (lx, lz) => {
          soundEngine.playAbility('flash', this._audioCtx(unit, slotKey, ab, { skipVoice: _flashVoicePlayed }));
          _flashVoicePlayed = true;
          if (p.blackShockwave) {
            this.vfx.spawnBlackShockwave(lx, lz, rad);
          } else if (unit.agent?.id === 'yoru' && slotKey === 'Q' && this.vfx.spawnYoruFlashBurst) {
            this.vfx.spawnYoruFlashBurst(lx, 0.8, lz, rad, color, 0.6);
          } else {
            this._spawnRingVfx(lx, 0.8, lz, rad, color, 0.6, elem, { agentId: unit.agent?.id, slotKey });
          }
          this._hitEnemyUnitsInRadius(unit, lx, lz, rad, dmg, 'magic', {
            cc: isNear ? 'nearsight' : 'blind',
            ccDur: p.duration || 2.0,
            reveal: !!p.reveal,
          });
        };
        if (p.msBoost) {
          unit.buffs.push({ msBoost: p.msBoost, until: now + 3.0 });
          recalcStats(unit);
          this.setAbilityActiveDuration(unit, slotKey, 3.0, now);
        }
        if (ab.kind === 'flash' && !p.decoy) {
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          _flashVoicePlayed = true;
          const isPhoenixCurve = unit.agent?.id === 'phoenix' && slotKey === 'E';
          const isBreachFlash = unit.agent?.id === 'breach' && slotKey === 'Q';
          const flashAid = unit.agent?.id;
          const flashOrbStyle = isPhoenixCurve ? 'phoenix_curveball'
            : flashAid === 'waylay' ? 'waylay_light'
            : flashAid === 'kayo' ? 'kayo_frag'
            : isBreachFlash ? 'raze_paint'
            : flashAid === 'yoru' ? 'neon_bolt'
            : null;
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, detonateFlash, {
            reticleRadius: rad * 0.55,
            bounceOnWall: !!p.bounceOnWall,
            flightTime: (isPhoenixCurve || isBreachFlash) ? 0.45 : undefined,
            lateralCurve: isPhoenixCurve ? (opts.rightClick ? -3.2 : 3.2) : 0,
            pierceWalls: isBreachFlash,
            orbStyle: flashOrbStyle,
          });
        } else {
          detonateFlash(tgt.x, tgt.z);
        }
        break;
      }

      case 'fade_nightfall':
      case 'line_cc': {
        const range = p.range || 24;
        const width = p.width || 5.0;
        const flatLen = Math.hypot(dir.x, dir.z) || 1;
        const ux = dir.x / flatLen;
        const uz = dir.z / flatLen;
        const ox = unit.pos.x;
        const oz = unit.pos.z;
        const isBreachFault = unit.agent?.id === 'breach' && slotKey === 'E';
        const isBreachRoll = unit.agent?.id === 'breach' && slotKey === 'X';
        const isFadeNightfall = ab.kind === 'fade_nightfall' || (unit.agent?.id === 'fade' && slotKey === 'X');
        const isHarborCascade = unit.agent?.id === 'harbor' && slotKey === 'C';
        const effectiveDelay = p.castDelay ?? ((isBreachFault || isBreachRoll || isFadeNightfall) ? 0.45 : 0);

        let _lineVoicePlayed = false;
        const executeLineCC = () => {
          soundEngine.playAbility(p.tripleClaw ? 'generic' : 'explosion', this._audioCtx(unit, slotKey, ab, { skipVoice: _lineVoicePlayed }));
          _lineVoicePlayed = true;
          if (p.tripleClaw) {
            this.vfx.spawnWhiteTripleClawSlash(unit.pos, unit.yaw, range);
          } else if (isBreachFault) {
            this.vfx.spawnBreachFaultLine?.(ox, oz, ux, uz, range, width, color);
          } else if (isBreachRoll) {
            this.vfx.spawnBreachRollingThunder?.(ox, oz, ux, uz, range, width, color);
          } else if (isFadeNightfall) {
            this.vfx.spawnBreachRollingThunder?.(ox, oz, ux, uz, range, width, color, {
              style: 'fade_nightfall',
              secondaryColor: p.secondaryColor || 0xef4444,
            });
          } else if (isHarborCascade) {
            this.vfx.spawnHarborCascadeWave?.(ox, oz, ux, uz, width, range, 1.2);
          } else if (unit.agent?.id === 'miks' && this.vfx.spawnMiksBassquake) {
            this.vfx.spawnMiksBassquake(ox, oz, ux, uz, range, width, 0.72);
          } else if (unit.agent?.id === 'iso' && this.vfx.spawnIsoUndercut) {
            this.vfx.spawnIsoUndercut(ox, oz, ux, uz, range, width, 0.62);
          } else if (unit.agent?.id === 'waylay' && this.vfx.spawnWaylayConvergentPaths) {
            this.vfx.spawnWaylayConvergentPaths(ox, oz, ux, uz, range, width, 0.75);
          } else {
            const endPos = new THREE.Vector3(ox + ux * range, 1.0, oz + uz * range);
            this._spawnBeamVfx(new THREE.Vector3(ox, 1.0, oz), endPos, color, width * 0.32, 0.48, elem);
            for (let k = 1; k <= 4; k++) {
              const sx = ox + ux * (range * (k / 4.2));
              const sz = oz + uz * (range * (k / 4.2));
              this.vfx.spawnImpactBurst(sx, 0.2, sz, width * 0.65, elem, color, 0.45, { agentId: unit.agent?.id, slotKey });
            }
          }
          const tNow = this.game.time;
          for (const t of this.game.getEnemyTargets(unit.team)) {
            if (!t.alive || (t.reynaDismissUntil || 0) > tNow) continue;
            const vx = t.pos.x - ox;
            const vz = t.pos.z - oz;
            const proj = vx * ux + vz * uz;
            if (proj >= 0 && proj <= range) {
              const perp = Math.abs(vx * (-uz) + vz * ux);
              if (perp <= width * 0.5 + (t.radius || 0.7)) {
                const res = applyDamage(unit, t, dmg, p.dmgType || 'magic', {});
                this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed);
                if (p.knockup && (t.isChampion || t.isDummy)) {
                  this.applyKnockup(unit, t, ox, oz, { landStunDur: 2.0, landSlowDur: 2.0 });
                } else {
                  if (p.cc) this._applyCC(unit, t, p.cc, p.ccDur || 2.0);
                  if (p.fragile) this._applyCC(unit, t, 'fragile', p.ccDur || 6.0);
                }
                if (p.reveal && (t.isChampion || t.isDummy)) t.revealedUntil = Math.max(t.revealedUntil || 0, tNow + (p.revealDur || 5.0));
                if (p.knockback && (t.isChampion || t.isDummy)) {
                  const prevX = t.pos.x;
                  const prevZ = t.pos.z;
                  t.pos.x += ux * 5.0;
                  t.pos.z += uz * 5.0;
                  resolveSweptWallCollisions(prevX, prevZ, t.pos, t.radius || 0.75, this.walls);
                }
              }
            }
          }
          if (p.msBoost || p.selfBuffArmor || p.asBoost) {
            const buffDur = p.duration || 4.0;
            unit.buffs.push({
              msBoost: p.msBoost || 0,
              armorBonus: p.selfBuffArmor || 0,
              asBoost: p.asBoost || 0,
              until: tNow + buffDur,
            });
            recalcStats(unit);
            this.setAbilityActiveDuration(unit, slotKey, buffDur, tNow);
          }
        };

        if (effectiveDelay > 0) {
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          _lineVoicePlayed = true;
          this.setAbilityActiveDuration(unit, slotKey, effectiveDelay, now);
          const warnGrp = new THREE.Group();
          const planeGeo = new THREE.PlaneGeometry(width, range);
          const warnFill = new THREE.Mesh(
            planeGeo,
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
          );
          warnFill.rotation.x = -Math.PI / 2;
          const warnEdge = new THREE.LineSegments(
            new THREE.EdgesGeometry(planeGeo),
            new THREE.LineBasicMaterial({ color: isFadeNightfall ? (p.secondaryColor || 0xef4444) : 0xfef08a, transparent: true, opacity: 0.92 })
          );
          warnEdge.rotation.x = -Math.PI / 2;
          warnGrp.add(warnFill, warnEdge);
          warnGrp.position.set(ox + ux * (range * 0.5), 0.14, oz + uz * (range * 0.5));
          warnGrp.rotation.y = Math.atan2(ux, uz);
          this.game.scene.add(warnGrp);
          this.delayedCasts.push({
            unit,
            warnMesh: warnGrp,
            executeAt: now + effectiveDelay,
            onCancel: () => {
              this._disposeObject(warnGrp);
            },
            onExecute: () => {
              this._disposeObject(warnGrp);
              if (unit.alive) executeLineCC();
            },
          });
        } else {
          executeLineCC();
        }
        if (p.shieldSelf) {
          unit.shield = (unit.shield || 0) + p.shieldSelf + (p.shieldPerRank || 0) * (effRank - 1);
          unit.shieldUntil = now + 4.0;
        }
        break;
      }

      case 'tejo_armageddon': {
        soundEngine.playAbility('explosion', this._audioCtx(unit, slotKey, ab));
        const strike = this.tejoStrikes.get(unit.id);
        let ox, oz, ux, uz;
        if (strike && !unit.isBot) {
          ox = strike.ox;
          oz = strike.oz;
          this._disposeObject(strike.beaconMesh);
          this.tejoStrikes.delete(unit.id);
          this.clearAbilityActiveDuration(unit, slotKey);
          const ddx = tgt.x - ox;
          const ddz = tgt.z - oz;
          const dlen = Math.hypot(ddx, ddz);
          if (dlen > 1.5) {
            ux = ddx / dlen;
            uz = ddz / dlen;
          } else {
            const fl = Math.hypot(dir.x, dir.z) || 1;
            ux = dir.x / fl;
            uz = dir.z / fl;
          }
        } else {
          const fl = Math.hypot(dir.x, dir.z) || 1;
          ux = dir.x / fl;
          uz = dir.z / fl;
          ox = unit.pos.x + ux * 4.0;
          oz = unit.pos.z + uz * 4.0;
        }

        const waves = p.waves || 7;
        const stepDist = (p.range || 36) / waves;
        const wRad = (p.width || 7.0) * 0.75;
        const dmgType = p.dmgType || 'magic';
        const hitTotals = new Map();
        this.vfx.spawnTejoArmageddonCorridor?.(ox, oz, ux, uz, p.range || 36, p.width || 7.0, waves, color);
        for (let i = 0; i < waves; i++) {
          const mx = Math.max(-114, Math.min(114, ox + ux * (i * stepDist)));
          const mz = Math.max(-114, Math.min(114, oz + uz * (i * stepDist)));
          this.vfx.spawnSkyMissile(mx, mz, color, i * 0.22, wRad, (ix, iz) => {
            soundEngine.playAbility('explosion', { agentId: 'tejo', slotKey: 'X', isLocal: !!unit.isLocalPlayer, dist: this._distToLocal({ x: ix, z: iz }), skipVoice: true });
            for (const t of this.game.getEnemyTargets(unit.team)) {
              if (!t.alive || (t.reynaDismissUntil || 0) > this.game.time) continue;
              const dist = Math.hypot(t.pos.x - ix, t.pos.z - iz);
              if (dist <= wRad + (t.radius || 0.7)) {
                const prev = hitTotals.get(t.id) || 0;
                const remaining = Math.max(0, dmg - prev);
                const waveDmg = Math.min(dmg * 0.65, remaining);
                if (waveDmg > 0) {
                  hitTotals.set(t.id, prev + waveDmg);
                  const res = applyDamage(unit, t, waveDmg, dmgType, {});
                  if (res.dealt > 0) {
                    this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed, false, { dmgType });
                    if (unit?.items?.includes('rylai') && !t.isStructure) {
                      this._applyCC(unit, t, 'rylai_slow', 1.5);
                    }
                    if (unit?.items?.includes('liandry') && !t.isStructure) {
                      t.liandryUntil = this.game.time + 3.0;
                      t.liandryOwner = unit;
                    }
                  }
                }
                this._applyCC(unit, t, p.cc || 'stun', p.ccDur || 2.0);
              }
            }
          });
        }
        if (unit.isLocalPlayer) {
          this.game.hud?.showAnnouncement('ARMAGEDDON — KHAI HỎA!', 'Chuỗi tên lửa oanh tạc đang trút xuống!', unit.agent, null);
        }
        break;
      }

      case 'beam':
      case 'sniper_shot': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        soundEngine.playShot('phantom', { volumeMult: unit.isLocalPlayer ? 1.0 : Math.max(0.08, (1 - this._distToLocal(unit) / 28) * 0.35) });
        const range = p.range || 65;
        const start = new THREE.Vector3(unit.pos.x, 1.5, unit.pos.z);
        const end = start.clone().addScaledVector(dir, range);
        this._spawnBeamVfx(start, end, color, ab.kind === 'beam' ? 0.55 : 0.14, 0.38, elem);
        const hit = this.game.raycastTargets(unit.team, start, dir, range, true);
        if (hit && hit.target) {
          const res = applyDamage(unit, hit.target, dmg, p.dmgType || 'physical', {
            canCrit: ab.kind === 'sniper_shot',
            headshotMult: p.headshotMult || 1.5,
            isHeadshot: hit.isHeadshot,
          });
          this.game.onUnitDamaged(unit, hit.target, res.dealt, res.crit, res.killed);
          this._spawnRingVfx(hit.point.x, hit.point.y, hit.point.z, 2.5, color, 0.35, elem);
          if (p.reveal && (hit.target.isChampion || hit.target.isDummy)) hit.target.revealedUntil = Math.max(hit.target.revealedUntil || 0, now + 5.0);
          if (p.slowZone) {
            const zm = this.vfx.createElementalZone('cosmic', p.slowZone, color);
            zm.position.set(hit.point.x, 0, hit.point.z);
            this.game.scene.add(zm);
            this.vfx.trackAnimatedGroup(zm);
            this.zones.push({
              x: hit.point.x, z: hit.point.z, radius: p.slowZone,
              until: now + (p.slowDur || 4.0), nextTick: now, interval: 0.5,
              dmgPerTick: 10, dmgType: 'magic', cc: 'slow', ccDur: 1.0,
              owner: unit, mesh: zm,
            });
          }
        }
        if (p.msBoost) {
          const bDur = p.duration || 4.0;
          unit.buffs.push({ msBoost: p.msBoost, until: now + bDur });
          recalcStats(unit);
          this.setAbilityActiveDuration(unit, slotKey, bDur, now);
        }
        break;
      }

      case 'knives': {
        soundEngine.playAbility('dash', this._audioCtx(unit, slotKey, ab));
        const count = p.count || 5;
        const start = new THREE.Vector3(unit.pos.x, 1.5, unit.pos.z);
        const perKnife = (p.dmgPerKnife || 48) + (p.dmgPerRank || 20) * (effRank - 1) + (p.adRatio || 0.3) * (unit.stats?.ad || 0);
        let gotKill = false;
        for (let i = 0; i < count; i++) {
          const spreadDir = dir.clone();
          spreadDir.x += (Math.random() - 0.5) * 0.06;
          spreadDir.z += (Math.random() - 0.5) * 0.06;
          spreadDir.normalize();
          this._spawnBeamVfx(start, start.clone().addScaledVector(spreadDir, 32), color, 0.08, 0.25, elem);
          const hit = this.game.raycastTargets(unit.team, start, spreadDir, p.range || 45, false);
          if (hit && hit.target) {
            const res = applyDamage(unit, hit.target, perKnife, 'physical', { canCrit: true });
            this.game.onUnitDamaged(unit, hit.target, res.dealt, res.crit, res.killed);
            this._spawnRingVfx(hit.point.x, hit.point.y, hit.point.z, 1.8, color, 0.25, elem);
            if (res.killed && hit.target.isChampion) gotKill = true;
          }
        }
        if (gotKill) unit.cooldowns[slotKey] = now + 0.5;
        break;
      }

      case 'projectile_aoe':
      case 'hook': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const isAstraQ = unit.agent?.id === 'astra' && slotKey === 'Q';
        const isCloveQ = unit.agent?.id === 'clove' && slotKey === 'Q';
        const isTejoQ = unit.agent?.id === 'tejo' && slotKey === 'Q';
        const isThrownProj = ab.kind === 'projectile_aoe' && (p.speed || 32) <= 38;
        if (isAstraQ) {
          const rad = p.radius || 5.5;
          const starDelay = 0.42;
          this.vfx.spawnAstraStarPlacement?.(tgt.x, tgt.z, color, starDelay);
          this.delayedCasts.push({
            unit,
            executeAt: now + starDelay,
            onExecute: () => {
              if (!unit.alive) return;
              soundEngine.playAbility('explosion', { agentId: 'astra', slotKey: 'Q', isLocal: !!unit.isLocalPlayer, dist: this._distToLocal(tgt), skipVoice: true });
              this._hitEnemyUnitsInRadius(unit, tgt.x, tgt.z, rad, dmg, p.dmgType || 'magic', {
                cc: p.cc, ccDur: p.ccDur || 2.0,
              });
              this._spawnRingVfx(tgt.x, 0, tgt.z, rad, color, 0.55, elem);
            },
          });
        } else if (isThrownProj) {
          const rad = p.radius || 5.0;
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, (lx, lz) => {
            soundEngine.playAbility('explosion', { agentId: unit.agent?.id, slotKey, isLocal: !!unit.isLocalPlayer, dist: this._distToLocal({ x: lx, z: lz }), skipVoice: true });
            this._hitEnemyUnitsInRadius(unit, lx, lz, rad, dmg, p.dmgType || 'magic', {
              cc: p.cc, ccDur: p.ccDur || 1.8, pullCenter: !!p.pullCenter, knockback: !!p.knockback,
            });
            if (isTejoQ) {
              this.vfx.spawnTejoDomeExplosion?.(lx, lz, rad, 1.15, color);
            } else {
              this._spawnRingVfx(lx, 0, lz, rad, color, 0.55, elem);
            }
            if (isCloveQ) {
              this.vfx.spawnCloveDecaySphere?.(lx, lz, rad, p.ccDur || 4.0);
            }
            if (p.cluster) {
              const cCount = p.clusterCount || 4;
              const cDelay = p.clusterDelay || 0.7;
              const cDmg = dmg * (p.clusterDmgRatio || 0.125);
              for (let c = 0; c < cCount; c++) {
                const ang = (c / cCount) * Math.PI * 2 + 0.4;
                const cx = lx + Math.cos(ang) * 2.8;
                const cz = lz + Math.sin(ang) * 2.8;
                this.delayedCasts.push({
                  unit,
                  executeAt: this.game.time + cDelay,
                  onExecute: () => {
                    soundEngine.playAbility('explosion', { agentId: 'raze', slotKey: 'E', isLocal: !!unit.isLocalPlayer, dist: this._distToLocal({ x: cx, z: cz }), skipVoice: true });
                    this._hitEnemyUnitsInRadius(unit, cx, cz, rad * 0.6, cDmg, p.dmgType || 'magic', {});
                    this._spawnRingVfx(cx, 0.2, cz, rad * 0.6, 0xfacc15, 0.4, 'fire');
                  },
                });
              }
            }
          }, {
            reticleRadius: rad * 0.65,
            detonateOnHit: true,
            orbStyle: isCloveQ ? 'clove_orb'
              : (unit.agent?.id === 'raze' && slotKey === 'E') ? 'raze_paint'
              : (unit.agent?.id === 'tejo' && (slotKey === 'C' || slotKey === 'Q')) ? 'tejo_sticky'
              : null,
          });
        } else {
          const aid = unit.agent?.id;
          const projStyle = ab.kind === 'hook' ? 'deadlock_hook'
            : (aid === 'sova' && slotKey === 'Q') ? 'sova_shock'
            : (aid === 'sova' && slotKey === 'E') ? 'sova_recon'
            : (aid === 'mario' && slotKey === 'Q') ? 'mario_fireball'
            : (aid === 'kirby' && slotKey === 'E') ? 'kirby_star'
            : (aid === 'neon' && slotKey === 'Q') ? 'neon_bolt'
            : null;
          const mesh = this.vfx.createThrownOrb(elem, color, { style: projStyle });
          const pSpeed = p.speed || 32;
          const pvx = dir.x * pSpeed;
          const pvy = dir.y * pSpeed;
          const pvz = dir.z * pSpeed;
          mesh.position.set(unit.pos.x, 1.4, unit.pos.z);
          if (mesh.userData?.orientToVelocity) {
            mesh.lookAt(unit.pos.x + pvx, 1.4 + pvy, unit.pos.z + pvz);
          }
          this.game.scene.add(mesh);
          this.projectiles.push({
            owner: unit, team: unit.team, slotKey, x: unit.pos.x, y: 1.4, z: unit.pos.z,
            vx: pvx, vy: pvy, vz: pvz,
            dist: 0, maxRange: p.range || 28,
            radius: p.radius || 5.0, dmg, dmgType: p.dmgType || 'magic',
            cc: p.cc, ccDur: p.ccDur || 1.8,
            isHook: ab.kind === 'hook', pullCenter: !!p.pullCenter,
            aoeOnHit: ab.kind === 'projectile_aoe',
            knockback: !!p.knockback, tntExplosion: !!p.tntExplosion,
            isNeonBolt: aid === 'neon' && slotKey === 'Q',
            orientToVelocity: !!mesh.userData?.orientToVelocity,
            element: elem, color, mesh,
          });
        }
        break;
      }

      case 'seeker':
      case 'multi_seeker': {
        const isYoruDormantPlace = p.petType === 'yoru_clone' && !!opts.placeDormant;
        soundEngine.playAbility(
          isYoruDormantPlace ? 'deploy' : 'generic',
          this._audioCtx(unit, slotKey, ab, isYoruDormantPlace ? { skipVoice: true } : {})
        );
        const count = ab.kind === 'multi_seeker' ? (p.count || 3) : 1;
        const globalSeek = !!p.globalSeek;
        const enemies = this.game.getEnemyTargets(unit.team).filter((t) => t.alive && (t.isChampion || t.isDummy) && !(t.yoruUltUntil > now) && !((t.reynaDismissUntil || 0) > now));
        const fallback = enemies.length ? enemies : this.game.getEnemyTargets(unit.team).filter((t) => t.alive && !((t.reynaDismissUntil || 0) > now));
        const aimX = -Math.sin(unit.yaw || 0);
        const aimZ = -Math.cos(unit.yaw || 0);
        const spd = (p.speed || 15) * (opts.charge01 !== undefined ? (0.65 + 0.65 * Math.max(0.2, opts.charge01)) : 1.0);
        const spawnY = p.flying ? 1.85 : 0.25;

        if (p.petType === 'boombot' || p.petType === 'gekko_wingman' || p.petType === 'fade_prowler' || p.petType === 'skye_wolf') {
          const wallHit = raycastMapWalls(new THREE.Vector3(unit.pos.x, 0.9, unit.pos.z), new THREE.Vector3(aimX, 0, aimZ), 1.35);
          const spawnOffset = wallHit !== null ? Math.max(0.15, wallHit - 0.65) : 1.25;
          const spawnPos = new THREE.Vector3(unit.pos.x + aimX * spawnOffset, 0, unit.pos.z + aimZ * spawnOffset);
          resolveCircleCollisions(spawnPos, 0.55, this.walls);
          const spawnX = spawnPos.x;
          const spawnZ = spawnPos.z;
          const isBoomBot = p.petType === 'boombot';
          const detectRange = Math.max(8.0, p.detectRange || (isBoomBot ? 8.0 : 15.0));
          const mesh = this.vfx.createPetMesh(p.petType, color, { showCone: !!unit.isLocalPlayer, detectRange });
          mesh.position.set(spawnX, 0, spawnZ);
          mesh.rotation.y = Math.atan2(aimX, aimZ);
          this.game.scene.add(mesh);
          if (isBoomBot) {
            loadRazeBoombotMesh()
              .then((botMesh) => {
                if (mesh.userData.fallback) mesh.userData.fallback.visible = false;
                mesh.userData.wheels = [];
                mesh.userData.spinner = null;
                mesh.add(botMesh);
              })
              .catch(() => {});
          }
          const maxHp = p.hp || (isBoomBot ? 250 : 200);
          const triggerRadius = p.triggerRadius || (isBoomBot ? (p.explodeRadius || 1.0) : 1.4);
          const effectRadius = isBoomBot ? ((p.explodeRadius || 1.0) + 0.65) : (p.radius || 4.8);
          this.boomBots.push({
            id: `${p.petType}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            owner: unit,
            slotKey,
            team: unit.team,
            petType: p.petType,
            isBoomBot: true,
            alive: true,
            hp: maxHp,
            maxHp,
            armor: 0,
            mr: 0,
            radius: 0.65,
            hitRadius: 0.85,
            hitHeight: 1.0,
            pos: mesh.position,
            mesh,
            vx: aimX * spd,
            vz: aimZ * spd,
            speed: spd,
            dist: 0,
            maxRange: p.range || 28,
            detectRange,
            chaseSpeedMult: p.chaseSpeedMult || 1.15,
            explodeDelay: p.explodeDelay || (isBoomBot ? 0.5 : 0.45),
            jumpHeight: p.jumpHeight || 1.0,
            explodeRadius: triggerRadius,
            effectRadius,
            dmg,
            dmgType: isBoomBot ? 'magic' : (p.dmgType || 'magic'),
            cc: p.cc || null,
            ccDur: p.ccDur || 1.8,
            reveal: !!p.reveal,
            element: elem,
            color,
            homingTarget: null,
            bounceWalls: !!p.bounceWalls,
            bouncesLeft: p.bounceWalls ? 3 : 0,
            detonating: false,
            detonateElapsed: 0,
            animPhase: 0,
          });
          this.setAbilityActiveDuration(unit, slotKey, (p.range || 28) / Math.max(1, spd), now);
          break;
        }

        if (p.petType === 'yoru_clone') {
          let spawnX = unit.pos.x + aimX * 1.25;
          let spawnZ = unit.pos.z + aimZ * 1.25;
          const isDormant = !!opts.placeDormant;
          if (isDormant) {
            const pt = this._aimGroundPoint(unit, p.placeRange || 14);
            const tmpPos = new THREE.Vector3(pt.x, 0, pt.z);
            resolveCircleCollisions(tmpPos, 0.72, this.walls);
            spawnX = tmpPos.x;
            spawnZ = tmpPos.z;
          }
          const isAllyView = unit.team === this.game.localPlayer?.team;
          const mesh = createChampionMesh(AGENT_MAP.yoru, unit.team, {
            hologramColor: isAllyView ? 0x38bdf8 : null,
            showWeapon: !isAllyView,
          });
          mesh.userData.isAllyHologram = isAllyView;
          mesh.position.set(spawnX, 0, spawnZ);
          mesh.rotation.y = Math.atan2(aimX, aimZ);
          let dormantRing = null;
          if (isDormant) {
            dormantRing = new THREE.Mesh(
              new THREE.RingGeometry(0.65, 0.95, 24),
              new THREE.MeshBasicMaterial({
                color: isAllyView ? 0x38bdf8 : 0x2563eb,
                transparent: true,
                opacity: isAllyView ? 0.85 : 0.28,
                side: THREE.DoubleSide,
                depthWrite: false,
              })
            );
            dormantRing.rotation.x = -Math.PI / 2;
            dormantRing.position.y = 0.08;
            mesh.add(dormantRing);
            this._spawnRingVfx(spawnX, 0.15, spawnZ, 1.6, 0x38bdf8, 0.35, 'cosmic');
          }
          this.game.scene.add(mesh);
          const dormantDur = p.dormantDuration || 20.0;
          const runDur = (p.range || 30) / Math.max(1, spd);
          this.yoruClones.push({
            id: `yoru_clone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            owner: unit,
            slotKey,
            team: unit.team,
            isYoruClone: true,
            alive: true,
            dormant: isDormant,
            dormantUntil: isDormant ? now + dormantDur : 0,
            dormantRing,
            hp: 150,
            maxHp: 150,
            armor: 0,
            mr: 0,
            radius: 0.75,
            hitRadius: 0.95,
            hitHeight: 2.15,
            pos: mesh.position,
            mesh,
            dirX: aimX,
            dirZ: aimZ,
            vx: isDormant ? 0 : aimX * spd,
            vz: isDormant ? 0 : aimZ * spd,
            speed: spd,
            dist: 0,
            maxRange: p.range || 30,
            dmg,
            radiusDmg: p.radius || 7.5,
            ccDur: p.ccDur || 2.0,
            color: color || 0x38bdf8,
          });
          this.setAbilityActiveDuration(unit, slotKey, isDormant ? dormantDur : runDur, now);
          break;
        }

        for (let i = 0; i < count; i++) {
          const target = globalSeek ? (fallback[i % Math.max(1, fallback.length)] || null) : null;
          const fanAng = count > 1 ? (i - (count - 1) * 0.5) * 0.35 : 0;
          const fx = aimX * Math.cos(fanAng) - aimZ * Math.sin(fanAng);
          const fz = aimX * Math.sin(fanAng) + aimZ * Math.cos(fanAng);
          const spawnX = unit.pos.x + fx * 1.1;
          const spawnZ = unit.pos.z + fz * 1.1;

          const mesh = p.petType
            ? this.vfx.createPetMesh(p.petType, color)
            : this.vfx.createThrownOrb(elem, color);
          mesh.position.set(spawnX, spawnY, spawnZ);
          mesh.rotation.y = Math.atan2(fx, fz);
          this.game.scene.add(mesh);
          const isSovaDrone = p.petType === 'sova_drone' || p.petType === 'owl_drone';
          this.projectiles.push({
            owner: unit, team: unit.team, slotKey,
            x: spawnX, y: spawnY, z: spawnZ,
            vx: fx * spd, vy: 0, vz: fz * spd,
            dist: 0, maxRange: (p.range || 30) * (opts.charge01 !== undefined ? (0.65 + 0.5 * Math.max(0.2, opts.charge01)) : 1.0), speed: spd,
            homingTarget: target,
            globalSeek,
            detectRange: Math.max(8.0, p.detectRange || 8.0),
            isPet: !!p.petType,
            petType: p.petType || null,
            flying: !!p.flying,
            pierceOnce: isSovaDrone,
            glowDur: p.glowDur || (isSovaDrone ? 3.0 : 0),
            hitSet: new Set(),
            bounceWalls: !!p.bounceWalls,
            bouncesLeft: p.bounceWalls ? 3 : 0,
            flashOnDetonate: !!p.flashOnDetonate,
            animPhase: Math.random() * 4,
            radius: p.radius || 4.8,
            dmg, dmgType: p.dmgType || 'magic', cc: p.cc, ccDur: p.ccDur || 1.8,
            reveal: !!p.reveal, element: elem, color, mesh,
          });
        }
        const seekerDur = p.duration || ((p.range || 30) / Math.max(1, spd));
        this.setAbilityActiveDuration(unit, slotKey, seekerDur, now);
        break;
      }

      case 'zone_dot':
      case 'zone_cc':
      case 'zone_buff': {
        const isBreachAftershock = p.pulseStyle === 'breach_aftershock';
        let zx = p.range === 0 ? unit.pos.x : tgt.x;
        let zz = p.range === 0 ? unit.pos.z : tgt.z;
        if (isBreachAftershock) {
          const fl = Math.hypot(dir.x, dir.z) || 1;
          const dist = Math.min(p.range || 16, Math.max(4.0, Math.hypot(tgt.x - unit.pos.x, tgt.z - unit.pos.z)));
          zx = Math.max(-114, Math.min(114, unit.pos.x + (dir.x / fl) * dist));
          zz = Math.max(-114, Math.min(114, unit.pos.z + (dir.z / fl) * dist));
        }
        const rad = p.radius || 5.5;
        const dur = isBreachAftershock ? 1.5 : (p.duration || 4.0);
        const ticks = p.ticks || Math.max(1, Math.round(dur * 2));
        const healAllies = p.healAllies ? p.healAllies + (p.healAlliesPerRank || 0) * (effRank - 1) : 0;
        const healApRatio = p.healApRatio || 0;
        const zoneElem = p.element || elem;
        let _zoneVoicePlayed = false;
        const deployZone = (lx, lz) => {
          soundEngine.playAbility(ab.kind === 'zone_dot' ? 'explosion' : 'generic', this._audioCtx(unit, slotKey, ab, { skipVoice: _zoneVoicePlayed }));
          _zoneVoicePlayed = true;
          this.setAbilityActiveDuration(unit, slotKey, dur, this.game.time);
          const zm = this.vfx.createElementalZone(zoneElem, rad, color, {
            pillar: !!p.pillar,
            pulseStyle: p.pulseStyle,
            agentId: unit.agent?.id,
            slotKey,
            fpProp: p.fpProp,
            healSelf: !!p.healSelf,
            isBuffZone: ab.kind === 'zone_buff',
            smokeEffect: !!p.smokeEffect,
            viperPit: !!p.viperPit,
            duration: dur,
          });
          zm.position.set(lx, 0, lz);
          if (p.fpProp === 'miks_grenade') {
            loadMiksGrenadeMesh().then((gMesh) => zm.add(gMesh)).catch(() => {});
          }
          this.game.scene.add(zm);
          this.vfx.trackAnimatedGroup(zm);
          this._spawnRingVfx(lx, 0, lz, rad * 0.85, color, 0.55, zoneElem, { agentId: unit.agent?.id, slotKey });
          if (p.pulseStyle === 'stim_beacon') {
            this.vfx.spawnDashWindTrail(new THREE.Vector3(lx, 0.5, lz), 0, -1, 0xfacc15, 'brimstone', 'ordnance');
          }
          if (p.pulseStyle === 'shadow_seize') {
            const trapped = this.game.getEnemyTargets(unit.team).filter(
              (t) => t.alive && (t.isChampion || t.isDummy) && Math.hypot(t.pos.x - lx, t.pos.z - lz) <= rad + (t.radius || 0.7)
            );
            if (trapped.length) this.vfx.spawnInkTethers?.(lx, lz, trapped, 0x1e1b4b, Math.min(2.0, dur));
          }
          this.zones.push({
            x: lx, z: lz, radius: rad, until: this.game.time + dur, slotKey,
            nextTick: this.game.time + 0.05, interval: dur / ticks,
            dmgPerTick: p.finaleExplosion ? (dmg * 0.35) / ticks : dmg / ticks,
            finaleDmg: p.finaleExplosion ? dmg * 0.65 : 0,
            dmgType: p.dmgType || 'magic',
            cc: p.cc, ccDur: p.ccDur || 1.5,
            pullCenter: !!p.pullCenter, healSelf: !!p.healSelf,
            healAllies,
            healApRatio,
            pulseStyle: p.pulseStyle || null,
            pulseExplosion: !!p.pulseExplosion,
            finaleExplosion: !!p.finaleExplosion,
            tickCount: 0,
            totalTicks: ticks,
            element: elem,
            color,
            isBuffZone: ab.kind === 'zone_buff',
            asBoost: p.asBoost || 0, msBoost: p.msBoost || 0,
            smokeEffect: !!p.smokeEffect,
            viperPit: !!p.viperPit,
            owner: unit, mesh: zm,
          });
          if (p.smokeEffect) {
            const dome = this.vfx.createElementalSmoke(elem, rad, color, unit.agent?.id || 'viper');
            dome.position.set(lx, 0, lz);
            dome.userData.isVisionOccluder = true;
            this.game.scene.add(dome);
            this.vfx.trackAnimatedGroup(dome);
            this.smokes.push({
              x: lx, z: lz, radius: rad,
              createdAt: this.game.time,
              duration: dur,
              until: this.game.time + dur,
              mesh: dome, owner: unit, slotKey, dmgPerSec: 0, apRatio: 0, blockBullets: false,
              viperPit: !!p.viperPit,
              nextTick: this.game.time + 99,
            });
            unit.buffs.push({ asBoost: 0.25, until: this.game.time + dur });
            recalcStats(unit);
          }
        };

        if (p.pillar && unit.agent.id === 'tejo') {
          // Tejo Guided Salvo: 2 guided missiles rain down from the sky
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          _zoneVoicePlayed = true;
          for (let m = 0; m < 2; m++) {
            const mx = zx + (m === 0 ? -1.4 : 1.4);
            const mz = zz + (m === 0 ? -1.4 : 1.4);
            this.vfx.spawnSkyMissile(mx, mz, color, m * 0.28, rad * 0.85, () => {
              if (m === 0) deployZone(zx, zz);
            });
          }
        } else if (isBreachAftershock || (p.castDelay && p.castDelay > 0)) {
          const castDelay = isBreachAftershock ? 0.6 : p.castDelay;
          if (p.pulseStyle === 'orbital_laser' && unit.agent?.id === 'brimstone') {
            unit._brimUltUntil = now + castDelay + dur + 0.6;
          }
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          _zoneVoicePlayed = true;
          const teleStyle = isBreachAftershock
            ? 'breach_aftershock'
            : (unit.agent?.id === 'brimstone' ? 'orbital_laser' : (p.pulseStyle || elem || 'default'));
          const teleCol = isBreachAftershock ? 0xf97316 : (color || 0xef4444);
          const warnGrp = this.vfx.createZoneTelegraph
            ? this.vfx.createZoneTelegraph(teleStyle, rad, teleCol, { duration: castDelay })
            : new THREE.Group();
          if (warnGrp.children.length === 0) {
            const warnDisc = new THREE.Mesh(
              new THREE.CircleGeometry(rad, 40),
              new THREE.MeshBasicMaterial({ color: teleCol, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
            );
            warnDisc.rotation.x = -Math.PI / 2;
            warnDisc.position.y = 0.12;
            warnGrp.add(warnDisc);
          }
          warnGrp.position.set(zx, 0, zz);
          this.game.scene.add(warnGrp);
          this.vfx.trackAnimatedGroup?.(warnGrp);
          this.delayedCasts.push({
            unit,
            warnMesh: warnGrp,
            executeAt: now + castDelay,
            onCancel: () => {
              this._disposeObject(warnGrp);
            },
            onExecute: () => {
              this._disposeObject(warnGrp);
              if (unit.alive) deployZone(zx, zz);
            },
          });
        } else if ((p.range || 0) > 0 && !p.pillar) {
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          _zoneVoicePlayed = true;
          const zAid = unit.agent?.id;
          const zoneOrbStyle = p.pulseStyle === 'gekko_mosh' ? 'gekko_mosh'
            : p.pulseStyle === 'kayo_frag' ? 'kayo_frag'
            : p.pulseStyle === 'astra_well' ? 'astra_star'
            : p.pulseStyle === 'waylay_saturate' ? 'waylay_light'
            : (zAid === 'brimstone' && slotKey === 'Q') ? 'brimstone_molly'
            : zAid === 'phoenix' ? 'phoenix_fire'
            : zAid === 'viper' ? 'viper_vial'
            : zAid === 'killjoy' ? 'tejo_sticky'
            : zAid === 'fade' ? 'fade_haunt'
            : zAid === 'clove' ? 'clove_orb'
            : null;
          this._launchParabolicThrow(unit, zx, zz, zoneElem, color, deployZone, { reticleRadius: rad * 0.65, orbStyle: zoneOrbStyle });
        } else {
          deployZone(zx, zz);
        }
        break;
      }

      case 'deploy_trap':
      case 'deploy_turret':
      case 'deploy_interceptor': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const deployObj = (lx, lz) => {
          const objDur = ab.kind === 'deploy_trap' ? (p.duration || 25) : (p.duration || 16);
          this.setAbilityActiveDuration(unit, slotKey, objDur, this.game.time);
          const mesh = this.vfx.createDeployableMesh(ab.kind, elem, color, { agentId: unit.agent?.id, radius: p.radius });
          mesh.position.set(lx, 0, lz);
          this.game.scene.add(mesh);
          this.vfx.trackAnimatedGroup(mesh);
          this._spawnRingVfx(lx, 0, lz, 2.2, color, 0.35, elem);
          if (ab.kind === 'deploy_trap') {
            this.traps.push({
              owner: unit, slotKey, team: unit.team, x: lx, z: lz,
              radius: p.radius || 5.5, dmg, cc: p.cc, ccDur: p.ccDur || 2.0,
              reveal: !!p.reveal, until: this.game.time + (p.duration || 25), element: elem, color, mesh,
            });
          } else {
            this.deployables.push({
              kind: ab.kind, owner: unit, slotKey, team: unit.team,
              x: lx, z: lz, radius: p.radius || 10, range: p.range || 22,
              dmg, fireRate: p.fireRate || 2.5, nextShot: this.game.time + 0.3,
              until: this.game.time + (p.duration || 16), mesh,
            });
          }
        };
        if (p.shield) {
          unit.shield = (unit.shield || 0) + p.shield;
          unit.shieldUntil = now + 5.0;
        }
        this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, deployObj, { reticleRadius: 2.2 });
        break;
      }

      case 'recon_pulse': {
        const rad = p.radius || 12;
        const dmgType = p.dmgType || 'magic';
        let _reconVoicePlayed = false;
        const triggerRecon = (rx, rz) => {
          soundEngine.playAbility('flash', this._audioCtx(unit, slotKey, ab, { skipVoice: _reconVoicePlayed }));
          _reconVoicePlayed = true;
          if (p.duration) this.setAbilityActiveDuration(unit, slotKey, p.duration, this.game.time);
          this._spawnRingVfx(rx, 0, rz, rad, color, 0.72, elem);
          if (unit.agent?.id === 'kayo' && slotKey === 'E') {
            this.vfx.spawnKayoSonarPulse?.(rx, rz, rad, p.duration || 5.0, color);
          }
          let reconHitCount = 0;
          for (const t of this.game.getEnemyTargets(unit.team)) {
            if (!t.alive || (t.reynaDismissUntil || 0) > this.game.time) continue;
            const d = Math.hypot(t.pos.x - rx, t.pos.z - rz);
            if (p.globalReveal || d <= rad) {
              if (t.isChampion || t.isDummy) {
                t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + (p.duration || 6.0));
                if (p.suppressDur && (t.isChampion || t.isDummy)) this._applyCC(unit, t, 'suppress', p.suppressDur);
                if (t.isChampion || t.isDummy) reconHitCount++;
              }
              if (dmg > 0 && (!p.globalReveal || d <= 20 || t.isChampion || t.isDummy)) {
                const res = applyDamage(unit, t, dmg, dmgType, {});
                this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed, false, { dmgType });
              }
            }
          }
          if (reconHitCount > 0 && !this._isEnemyUnit(unit) && (unit.agent?.id === 'sova' || unit.agent?.id === 'kayo') && slotKey === 'E') {
            const vk = unit.agent.id === 'kayo' ? 'E_hit' : 'E_spotted';
            const ctxInfo = this._audioCtx(unit, slotKey, ab, { variantKey: vk, forceVoice: true });
            setTimeout(() => soundEngine.playChampionVoice(ctxInfo.agentId, slotKey, ctxInfo), 420);
          }
        };
        if (p.globalReveal || (p.range || 0) === 0) {
          triggerRecon(unit.pos.x, unit.pos.z);
        } else {
          soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
          _reconVoicePlayed = true;
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, triggerRecon, {
            reticleRadius: rad * 0.45,
            orbStyle: unit.agent?.id === 'kayo' ? 'kayo_knife' : null,
          });
        }
        break;
      }

      case 'buff': {
        soundEngine.playAbility('heal', this._audioCtx(unit, slotKey, ab));
        const dur = p.duration || 4.0;
        const healAmt = (p.heal || 0) + (p.healPerRank || 0) * (effRank - 1) + (p.healPct ? unit.maxHp * p.healPct : 0);
        if (healAmt > 0) unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(healAmt));
        if (p.shield) {
          unit.shield = (unit.shield || 0) + p.shield + (p.shieldPerRank || 0) * (effRank - 1);
          unit.shieldUntil = now + dur;
        }
        if (p.invuln) {
          unit.invuln = true;
          unit.invulnUntil = Math.max(unit.invulnUntil || 0, now + dur);
        }
        if (p.immuneCC) unit.immuneCCUntil = Math.max(unit.immuneCCUntil || 0, now + dur);
        const isReynaE = unit.agent?.id === 'reyna' && slotKey === 'E';
        if (isReynaE) {
          unit.reynaDismissUntil = Math.max(unit.reynaDismissUntil || 0, now + dur);
          if ((unit.reynaUltUntil || 0) > now && p.stealth) {
            unit.skillStealthUntil = Math.max(unit.skillStealthUntil || 0, now + dur);
          }
        } else if (p.stealth) {
          unit.skillStealthUntil = Math.max(unit.skillStealthUntil || 0, now + dur);
        }
        if (unit.agent.id === 'yoru' && p.stealth && p.invuln) unit.yoruUltUntil = Math.max(unit.yoruUltUntil || 0, now + dur);
        if (p.rainbow) unit.marioUltUntil = Math.max(unit.marioUltUntil || 0, now + dur);
        if (p.kayoUlt) {
          unit.kayoUltUntil = Math.max(unit.kayoUltUntil || 0, now + dur);
          unit.kayoPulseRadius = p.pulseRadius || 24.0;
          unit.kayoNextPulse = now;
        }
        if (p.reynaUlt) {
          unit.reynaUltUntil = Math.max(unit.reynaUltUntil || 0, now + dur);
        }
        if (p.reviveGrace) unit.reviveGraceUntil = now + dur;
        if (p.reloadBoost && unit.ammo !== undefined) unit.ammo = unit.maxAmmo;
        if (unit.agent.id === 'veto' && p.immuneCC) {
          unit.ultFormUntil = now + dur;
          if (this.vfx.spawnVetoEvolutionBurst) {
            this.vfx.spawnVetoEvolutionBurst(unit.pos, 0.85);
          } else {
            this.vfx.spawnImpactBurst(unit.pos.x, 0.5, unit.pos.z, 5.5, 'shadow', 0xa855f7, 0.85);
          }
          if (unit.isLocalPlayer) {
            this.game.hud?.showAnnouncement('TIẾN HÓA TỐI THƯỢNG!', 'Veto hóa quái vật đột biến miễn nhiễm khống chế!', unit.agent, null);
          }
        }
        unit.buffs.push({
          msBoost: p.msBoost || 0, asBoost: p.asBoost || 0,
          lifeStealBoost: p.lifeStealBoost || 0, dmgReduce: p.dmgReduce || 0,
          healPerSec: (p.healPerSec || 0) + (p.healPerSecPerRank || 0) * (effRank - 1),
          auraDmg: p.auraDmg || 0, auraRadius: p.auraRadius || 0,
          auraSuppress: !!p.auraSuppress, nextTick: now + 0.5,
          until: now + dur,
        });
        recalcStats(unit);
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        if (this.vfx.spawnBuffAura) {
          this.vfx.spawnBuffAura(unit.pos, unit.agent?.id, elem, color, Math.min(1.1, dur * 0.4), { slotKey });
        }
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 3.2, color, 0.55, elem, { agentId: unit.agent?.id, slotKey });
        break;
      }

      case 'freddy_q_buff': {
        soundEngine.playAbility('generic', this._audioCtx(unit, slotKey, ab));
        const dur = p.duration || 5.0;
        unit.freddyQUntil = now + dur;
        unit.freddyQBonusDmg = dmg;
        unit.freddyQRange = p.range || 6.2;
        unit.freddyQSlowDur = p.ccDur || 2.0;
        unit.freddyQRank = effRank;
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        this.vfx.spawnBuffAura?.(unit.pos, 'freddy', 'shadow', 0xdc2626, 0.8, { slotKey });
        this._spawnRingVfx(unit.pos.x, 0.25, unit.pos.z, 2.8, 0xdc2626, 0.45, 'shadow', { agentId: 'freddy', slotKey });
        break;
      }

      case 'freddy_ult': {
        soundEngine.playAbility('flash', this._audioCtx(unit, slotKey, ab));
        const rad = p.radius || 40.0;
        const dur = p.duration || 30.0;
        this.vfx.spawnBlackShockwave(unit.pos.x, unit.pos.z, rad);
        for (const t of this.game.getEnemyTargets(unit.team)) {
          if (!t.alive || (!t.isChampion && !t.isDummy) || (t.reynaDismissUntil || 0) > now) continue;
          if (Math.hypot(t.pos.x - unit.pos.x, t.pos.z - unit.pos.z) <= rad + (t.radius || 0.7)) {
            this._applyCC(unit, t, 'nearsight', p.blindDur || 3.5);
          }
        }
        unit.freddyXUntil = now + dur;
        unit.freddyXDmg = dmg;
        unit.freddyXStunDur = p.ccDur || 2.0;
        unit.freddyXRank = effRank;
        unit.skillStealthUntil = now + dur;
        if (p.shield) {
          unit.shield = (unit.shield || 0) + p.shield;
          unit.shieldUntil = now + dur;
        }
        unit.buffs.push({
          msBoost: p.msBoost || 0.45,
          asBoost: p.asBoost || 0.40,
          until: now + dur,
          isFreddyX: true,
        });
        this.setAbilityActiveDuration(unit, slotKey, dur, now);
        recalcStats(unit);
        this.vfx.spawnBuffAura?.(unit.pos, 'freddy', 'shadow', 0xdc2626, Math.min(1.2, dur * 0.2), { slotKey });
        break;
      }

      case 'heal_ally':
      case 'aoe_heal': {
        soundEngine.playAbility('heal', this._audioCtx(unit, slotKey, ab));
        const baseHeal = (p.heal || 140) + (p.healPerRank || 40) * (effRank - 1) + (p.apRatio || 0.8) * (unit.stats?.ap || 0);
        const mult = unit.agent.id === 'sage' || unit.agent.id === 'kirby' ? 1.15 : 1.0;
        const finalHeal = Math.round(baseHeal * mult);
        const rad = ab.kind === 'aoe_heal' ? (p.radius || 10) : (p.range || 24);
        let healed = false;
        for (const ally of this.game.getAllies(unit.team)) {
          if (!ally.alive) continue;
          if (ally.agent?.id === 'kirby' && NON_VALORANT_AGENTS.has(unit.agent?.id)) continue;
          if (Math.hypot(ally.pos.x - unit.pos.x, ally.pos.z - unit.pos.z) <= rad) {
            if (ab.kind === 'aoe_heal' || ally !== unit) {
              ally.hp = Math.min(ally.maxHp, ally.hp + finalHeal);
              healed = true;
            }
          }
        }
        if (ab.kind === 'heal_ally' && !healed) {
          unit.hp = Math.min(unit.maxHp, unit.hp + finalHeal);
        }
        if (p.dmgEnemies) {
          this._hitEnemyUnitsInRadius(unit, unit.pos.x, unit.pos.z, rad, p.dmgEnemies + (p.apRatio || 0.6) * (unit.stats?.ap || 0), 'magic', { cc: p.cc, ccDur: p.ccDur });
        }
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, ab.kind === 'aoe_heal' ? rad : 3.4, color, 0.65, elem, {
          agentId: unit.agent?.id,
          slotKey,
          style: unit.agent?.id === 'kirby' ? 'kirby_tomato' : undefined,
        });
        break;
      }

      case 'resurrect': {
        soundEngine.playAbility('heal', this._audioCtx(unit, slotKey, ab));
        let revPos = unit.pos;
        const deadAlly = this.game.champions.find((c) => c.team === unit.team && !c.alive);
        if (deadAlly) {
          this.game.respawnChampion(deadAlly, unit.pos.x + 2, unit.pos.z + 2);
          deadAlly.hp = Math.round(deadAlly.maxHp * (p.healPct || 0.7));
          deadAlly.shield = (deadAlly.shield || 0) + (p.shield || 300);
          deadAlly.shieldUntil = now + 5.0;
          revPos = deadAlly.pos;
          this.game.hud?.showAnnouncement('HỒI SINH!', `${unit.agent.name} đã hồi sinh ${deadAlly.agent.name}`, unit.agent, deadAlly.agent);
        } else {
          for (const ally of this.game.getAllies(unit.team)) {
            if (ally.alive && Math.hypot(ally.pos.x - unit.pos.x, ally.pos.z - unit.pos.z) <= (p.radius || 14)) {
              ally.hp = Math.min(ally.maxHp, ally.hp + Math.round(ally.maxHp * 0.45));
              ally.shield = (ally.shield || 0) + (p.shield || 300);
              ally.shieldUntil = now + 5.0;
            }
          }
        }
        this.vfx.spawnSageResurrection?.(revPos, 1.1);
        this._spawnRingVfx(revPos.x, 0, revPos.z, 6.0, color, 0.75, elem, { agentId: unit.agent?.id, slotKey });
        break;
      }

      case 'iso_duel': {
        soundEngine.playAbility('flash', this._audioCtx(unit, slotKey, ab));
        const range = p.range || 32.0;
        const width = p.width || 20.0;
        const ux = -Math.sin(unit.yaw || 0);
        const uz = -Math.cos(unit.yaw || 0);
        const castX = unit.pos.x;
        const castZ = unit.pos.z;
        this.vfx.spawnIsoUltSweep?.(unit.pos, unit.yaw, width, range);
        this.delayedCasts.push({
          unit,
          executeAt: now + 1.0,
          onExecute: () => {
            if (!unit.alive || unit.agent?.id !== 'iso') return;
            const tNow = this.game.time;
            const candidates = [
              ...this.game.champions,
              ...(this.game.mode === 'practice' ? (this.game.entities?.dummies || []) : []),
            ];
            const enemy = candidates
              .filter((c) => {
                if (c.team === unit.team || !c.alive || (c.reynaDismissUntil || 0) > tNow) return false;
                const vx = c.pos.x - castX;
                const vz = c.pos.z - castZ;
                const proj = vx * ux + vz * uz;
                const perp = Math.abs(vx * (-uz) + vz * ux);
                return proj >= -1.0 && proj <= range && perp <= width * 0.5;
              })
              .sort((a, b) => Math.hypot(a.pos.x - castX, a.pos.z - castZ) - Math.hypot(b.pos.x - castX, b.pos.z - castZ))[0];
            if (!enemy) {
              unit.shield = (unit.shield || 0) + 220;
              unit.shieldUntil = tNow + 5.0;
              this.setAbilityActiveDuration(unit, slotKey, 5.0, tNow);
              return;
            }
            const duelDur = p.duration || 60.0;
            const duelEndAt = tNow + duelDur;
            this.isoDuel = {
              caster: unit,
              target: enemy,
              until: duelEndAt,
              barrierUntil: tNow + 5.0,
              cOrig: { x: unit.pos.x, z: unit.pos.z },
              tOrig: { x: enemy.pos.x, z: enemy.pos.z },
            };
            for (const duelist of [unit, enemy]) {
              duelist.equippedAbility = null;
              duelist._minimapTargetState = null;
              duelist.skyeHealChannel = null;
              if (duelist.sovaUlt) duelist.sovaUlt.active = false;
              if (duelist.chamberUlt) duelist.chamberUlt.active = false;
              if (duelist.jettUlt) duelist.jettUlt.active = false;
              if (duelist.razeUlt) duelist.razeUlt.active = false;
              duelist.dashingUntil = 0;
              duelist.velY = 0;
              duelist.lastAttackedAllyTurretRangeUntil = 0;
              for (const tur of (this.game.entities?.turrets || [])) {
                if (tur.currentTarget === duelist) tur.currentTarget = null;
              }
            }
            this._buildIsoArenaWalls(tNow);
            this.setAbilityActiveDuration(unit, slotKey, duelDur, tNow);
            unit.pos.set(0, ISO_ARENA_Y, -24);
            unit.yaw = Math.PI;
            enemy.pos.set(0, ISO_ARENA_Y, 24);
            enemy.yaw = 0;
            if (enemy.isDummy && enemy.mesh) enemy.mesh.rotation.y = Math.PI;
            unit.shield = (unit.shield || 0) + (p.shield || 150);
            unit.shieldUntil = duelEndAt;
            unit.buffs.push({ adBoost: p.adBoost || 0.2, until: duelEndAt });
            if (unit.ammo !== undefined) unit.ammo = unit.maxAmmo;
            recalcStats(unit);
            const targetLabel = enemy.agent?.name || enemy.name || 'Hình nhân';
            this.game.hud?.showAnnouncement('KILL CONTRACT — LÃNH ĐỊA ISO 35M', `${unit.agent.name} vs ${targetLabel} · KHÓA TẤT CẢ CHIÊU (60S)`, unit.agent, enemy.agent);
          },
        });
        break;
      }
    }
    return true;
  }

  fireSovaUltShot(unit, opts = {}) {
    if (this.isUnitInIsoDuel(unit)) return false;
    const su = unit?.sovaUlt;
    const now = this.game.time;
    if (
      !su ||
      !su.active ||
      !unit.alive ||
      unit.stasis ||
      unit.knockup ||
      (unit.stunUntil || 0) > now ||
      (unit.suppressUntil || 0) > now ||
      su.shots <= 0 ||
      su.drawing ||
      now < (su.nextShotAt || 0)
    ) {
      return false;
    }

    const drawDur = su.drawDuration || 1.0;
    su.drawing = true;
    su.drawStart = now;
    su.drawUntil = now + drawDur;
    su.drawDuration = drawDur;

    if (unit.equippedAbility?.isSovaUlt) {
      unit.equippedAbility.charging = true;
      unit.equippedAbility.charge01 = 0;
    }

    this._castSeq = (this._castSeq || 0) + 1;
    unit.castAnim = { kind: 'bow_draw', dur: drawDur, stamp: now + this._castSeq * 1e-5 };

    soundEngine.playAbility('generic', {
      agentId: 'sova',
      slotKey: su.slotKey || 'X',
      isLocal: !!unit.isLocalPlayer,
      isEnemy: this._isEnemyUnit(unit),
      dist: this._distToLocal(unit),
      skipVoice: true,
    });

    if (unit.isLocalPlayer && !opts.isRemote && this.game.network?.roomId) {
      this.game.network.send({
        type: 'ability_event',
        slot: su.slotKey || 'X',
        sovaDraw: true,
        pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
        yaw: unit.yaw,
        pitch: unit.pitch,
      });
    }
    return true;
  }

  _executeSovaUltShot(unit, opts = {}) {
    const su = unit?.sovaUlt;
    if (!su || !su.active || !unit.alive || su.shots <= 0) {
      if (su) su.drawing = false;
      return false;
    }
    const now = this.game.time;
    su.drawing = false;
    su.nextShotAt = now + 0.18;
    su.shots--;

    if (unit.equippedAbility?.isSovaUlt) {
      unit.equippedAbility.charging = false;
      unit.equippedAbility.charge01 = 0.15;
    }

    const dir = this._forwardDir(unit);
    const range = su.range || 70;
    const width = su.width || 4.0;
    const start = new THREE.Vector3(unit.pos.x, 1.5, unit.pos.z);
    const end = start.clone().addScaledVector(dir, range);
    if (this.vfx.spawnSovaFuryBeam) {
      this.vfx.spawnSovaFuryBeam(start, end, 0.45);
    } else {
      this._spawnBeamVfx(start, end, su.color || 0x38bdf8, 0.58, 0.42, 'electric');
    }
    soundEngine.playShot('chamber_q', {
      volumeMult: unit.isLocalPlayer
        ? 0.92
        : (this._distToLocal(unit) <= 28 ? Math.max(0.12, (1 - this._distToLocal(unit) / 28) * 0.45) : 0),
    });

    const flatLen = Math.hypot(dir.x, dir.z) || 1;
    const ux = dir.x / flatLen;
    const uz = dir.z / flatLen;
    for (const t of this.game.getEnemyTargets(unit.team)) {
      if (!t.alive || (t.reynaDismissUntil || 0) > now) continue;
      const vx = t.pos.x - unit.pos.x;
      const vz = t.pos.z - unit.pos.z;
      const proj = vx * ux + vz * uz;
      if (proj >= 0 && proj <= range) {
        const perp = Math.abs(vx * (-uz) + vz * ux);
        if (perp <= width * 0.5 + (t.radius || 0.7)) {
          const res = applyDamage(unit, t, su.dmg, 'magic', {});
          if (res.dealt > 0) {
            this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed, false, { dmgType: 'magic' });
          }
          if (t.isChampion || t.isDummy) t.revealedUntil = Math.max(t.revealedUntil || 0, now + 5.0);
          this._spawnRingVfx(t.pos.x, 0.8, t.pos.z, 2.2, su.color || 0x38bdf8, 0.35, 'electric');
        }
      }
    }

    if (unit.isLocalPlayer && !opts.skipRemoteSend && this.game.network?.roomId) {
      this.game.network.send({
        type: 'ability_event',
        slot: su.slotKey || 'X',
        sovaFire: true,
        pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
        yaw: unit.yaw,
        pitch: unit.pitch,
      });
    }

    if (su.shots <= 0) {
      this.endSovaUlt(unit, true);
    }
    return true;
  }

  endSovaUlt(unit, startCooldown = true) {
    const su = unit?.sovaUlt;
    if (!su) return;
    const wasActive = !!su.active;
    su.active = false;
    su.drawing = false;
    su.shots = 0;
    this.clearAbilityActiveDuration(unit, su.slotKey || 'X');
    if (startCooldown && wasActive && su.slotKey) {
      unit.cooldowns[su.slotKey] = this.game.time + (su.cdDur || 75);
    }
    if (unit.equippedAbility?.isSovaUlt) {
      unit.equippedAbility = null;
    }
  }

  startSkyeHealChannel(unit) {
    if (!unit || !unit.alive || unit.stasis || unit.knockup || (unit.stunUntil || 0) > this.game.time || (unit.suppressUntil || 0) > this.game.time) {
      return false;
    }
    if (unit.skyeHealChannel?.active) return false;
    const ab = unit.agent?.abilities?.C;
    if (!ab || ab.kind !== 'skye_heal') return false;
    const rank = unit.skillRanks?.C || 0;
    if (rank <= 0) return false;
    const now = this.game.time;
    if ((unit.cooldowns?.C || 0) > now) return false;
    const manaCost = ab.mana?.[Math.min((ab.mana?.length || 1) - 1, rank - 1)] || 0;
    if (!unit.agent?.usesEnergy && unit.mp < manaCost) return false;

    const p = ab.params || {};
    const dur = p.maxChannel || 5.0;
    const rad = p.radius || 4.0;
    const totalHps = (p.heal || 55) + (p.healPerRank || 15) * (rank - 1) + (p.apRatio || 0.35) * (unit.stats?.ap || 0);
    const poolMax = totalHps * dur;

    unit.skyeHealChannel = {
      active: true,
      isAutoChannel: false,
      consumedResources: false,
      slotKey: 'C',
      ab,
      p,
      effRank: rank,
      radius: rad,
      hps: totalHps,
      maxDur: dur,
      remaining: dur,
      poolMax,
      poolRemaining: poolMax,
      nextTick: now + 0.05,
      nextVfxAt: now + 0.45,
      nextSfxAt: now + 0.85,
      startTime: now,
      until: now + dur,
    };

    this.setAbilityActiveDuration(unit, 'C', dur, now);
    this._stampCastAnim(unit, 'C', ab, now);
    soundEngine.playAbility('heal', this._audioCtx(unit, 'C', ab));
    this._spawnRingVfx(unit.pos.x, 0.2, unit.pos.z, rad, 0x4ade80, 0.55, 'heal');

    if (unit.isLocalPlayer && this.game.network?.roomId) {
      this.game.network.send({
        type: 'ability_event',
        slot: 'C',
        pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
        yaw: unit.yaw,
        pitch: unit.pitch,
      });
    }
    return true;
  }

  stopSkyeHealChannel(unit, skipCooldown = false) {
    const ch = unit?.skyeHealChannel;
    if (!ch) return false;
    unit.skyeHealChannel = null;
    if (unit.equippedAbility?.isSkyeHeal) {
      unit.equippedAbility = null;
    }
    this.clearAbilityActiveDuration(unit, ch.slotKey || 'C');
    if (unit._skyeChannelAura) {
      this._disposeObject(unit._skyeChannelAura);
      unit._skyeChannelAura = null;
    }

    if (!ch.isRemoteStop && unit.isLocalPlayer && this.game.network?.roomId) {
      this.game.network.send({
        type: 'ability_event',
        slot: ch.slotKey || 'C',
        pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
        yaw: unit.yaw,
        pitch: unit.pitch,
        skyeHealStop: true,
      });
    }

    if (!skipCooldown && !ch.consumedResources) {
      ch.consumedResources = true;
      const now = this.game.time;
      const ab = ch.ab || unit.agent?.abilities?.C;
      const effRank = Math.max(1, ch.effRank || unit.skillRanks?.C || 1);
      const manaCost = ab?.mana?.[Math.min((ab.mana?.length || 1) - 1, effRank - 1)] || 0;
      if (!unit.agent?.usesEnergy) {
        unit.mp = Math.max(0, unit.mp - manaCost);
      }
      if (!unit.lichBaneCdUntil || unit.lichBaneCdUntil <= now) {
        unit.lichBaneUntil = now + 6.0;
      }
      const baseCd = ab?.cd?.[Math.min((ab.cd?.length || 1) - 1, effRank - 1)] || 16;
      unit.cooldowns[ch.slotKey || 'C'] = now + calcCooldown(baseCd, unit);
    }
    return true;
  }

  castSummonerSpell(unit, keySlot) {
    if (!unit.alive || unit.stasis || unit.knockup || (unit.stunUntil || 0) > this.game.time || (unit.suppressUntil || 0) > this.game.time) return false;
    if (this.isUnitInIsoDuel(unit)) return false;
    const spellId = keySlot === 'F' ? unit.spellF : unit.spellG;
    const now = this.game.time;
    const cdKey = `spell_${keySlot}`;
    if ((unit.cooldowns[cdKey] || 0) > now) return false;

    const dir = this._forwardDir(unit);
    const spCtx = { isLocal: !!unit.isLocalPlayer, dist: this._distToLocal(unit) };
    if (spellId === 'flash') {
      unit.cooldowns[cdKey] = now + 180;
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.0, 0xfacc15, 0.35);
      this._safeBlinkMove(unit, dir.x, dir.z, 14);
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.0, 0xfacc15, 0.45);
      soundEngine.playAbility('blink', spCtx);
    } else if (spellId === 'ignite') {
      const enemy = this.game.getEnemyTargets(unit.team)
        .filter((t) => t.alive && (t.isChampion || t.isDummy) && !((t.reynaDismissUntil || 0) > now) && Math.hypot(t.pos.x - unit.pos.x, t.pos.z - unit.pos.z) <= 22)
        .sort((a, b) => Math.hypot(a.pos.x - unit.pos.x, a.pos.z - unit.pos.z) - Math.hypot(b.pos.x - unit.pos.x, b.pos.z - unit.pos.z))[0];
      if (!enemy) return false;
      unit.cooldowns[cdKey] = now + 120;
      enemy.burnDmg = 20 + unit.level * 4;
      enemy.burnUntil = now + 5.0;
      enemy.burnOwner = unit;
      enemy.grievousUntil = now + 5.0;
      soundEngine.playAbility('explosion', spCtx);
    } else if (spellId === 'smite') {
      const mob = this.game.getEnemyTargets(unit.team)
        .filter((t) => t.alive && !t.isChampion && !t.isDummy && !t.isStructure && Math.hypot(t.pos.x - unit.pos.x, t.pos.z - unit.pos.z) <= 18)
        .sort((a, b) => Math.hypot(a.pos.x - unit.pos.x, a.pos.z - unit.pos.z) - Math.hypot(b.pos.x - unit.pos.x, b.pos.z - unit.pos.z))[0];
      if (!mob) return false;
      unit.cooldowns[cdKey] = now + 60;
      const smiteDmg = 600 + unit.level * 35;
      const res = applyDamage(unit, mob, smiteDmg, 'true', {});
      this.game.onUnitDamaged(unit, mob, res.dealt, false, res.killed);
      unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * 0.15));
      this._spawnBeamVfx(new THREE.Vector3(mob.pos.x, 18, mob.pos.z), new THREE.Vector3(mob.pos.x, 0, mob.pos.z), 0xfacc15, 0.4, 0.35);
      soundEngine.playAbility('flash', spCtx);
    } else if (spellId === 'heal') {
      unit.cooldowns[cdKey] = now + 150;
      const amt = 90 + unit.level * 15;
      unit.hp = Math.min(unit.maxHp, unit.hp + amt);
      unit.buffs.push({ msBoost: 0.30, until: now + 1.5 });
      recalcStats(unit);
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 5.0, 0x22c55e, 0.5);
      soundEngine.playAbility('heal', spCtx);
    } else if (spellId === 'ghost') {
      unit.cooldowns[cdKey] = now + 120;
      unit.buffs.push({ msBoost: 0.35, until: now + 8.0 });
      recalcStats(unit);
      soundEngine.playAbility('dash', spCtx);
    } else if (spellId === 'barrier') {
      unit.cooldowns[cdKey] = now + 120;
      unit.shield = (unit.shield || 0) + 120 + unit.level * 20;
      unit.shieldUntil = now + 2.5;
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.5, 0xfde047, 0.5);
      soundEngine.playAbility('heal', spCtx);
    } else if (spellId === 'teleport') {
      unit.cooldowns[cdKey] = now + 210;
      const fountain = FOUNTAIN_POS[unit.team] || FOUNTAIN_POS.blue;
      unit.pos.x = fountain.x;
      unit.pos.z = fountain.z;
      unit.pos.y = getGroundHeight(fountain.x, fountain.z);
      soundEngine.playAbility('blink', spCtx);
    }
    return true;
  }

  consumeFreddyQ(unit, hitTarget = null) {
    if (!unit || !(unit.freddyQUntil > 0)) return;
    const now = this.game.time;
    const rank = unit.freddyQRank || unit.skillRanks?.Q || 1;
    unit.freddyQUntil = 0;
    this.clearAbilityActiveDuration(unit, 'Q');
    const ab = unit.agent?.abilities?.Q;
    if (ab) {
      const baseCd = ab.cd?.[Math.min((ab.cd?.length || 1) - 1, rank - 1)] || 11;
      unit.cooldowns.Q = now + calcCooldown(baseCd, unit);
    }
  }

  consumeFreddyX(unit, hitTarget) {
    if (!unit || !(unit.freddyXUntil > 0)) return;
    const now = this.game.time;
    const dmg = unit.freddyXDmg || 250;
    const stunDur = unit.freddyXStunDur || 2.0;
    const rank = unit.freddyXRank || 1;
    unit.freddyXUntil = 0;
    this.clearAbilityActiveDuration(unit, 'X');
    unit.skillStealthUntil = 0;
    if (Array.isArray(unit.buffs)) {
      unit.buffs = unit.buffs.filter((b) => !b.isFreddyX);
    }
    if (hitTarget && hitTarget.alive) {
      const res = applyDamage(unit, hitTarget, dmg, 'physical', {});
      this.game.onUnitDamaged(unit, hitTarget, res.dealt, res.crit, res.killed);
      this._applyCC(unit, hitTarget, 'stun', stunDur);
      hitTarget.freddyScratchUntil = now + 1.2;
      this.vfx.spawnRedTripleClawSlash(unit.pos, unit.yaw, 6.2);
      soundEngine.playAbility('explosion', { agentId: 'freddy', slotKey: 'X', isLocal: !!unit.isLocalPlayer, dist: this._distToLocal(unit), skipVoice: true });
    }
    const ab = unit.agent?.abilities?.X;
    if (ab) {
      const baseCd = ab.cd?.[Math.min((ab.cd?.length || 1) - 1, rank - 1)] || 80;
      unit.cooldowns.X = now + calcCooldown(baseCd, unit);
    }
    recalcStats(unit);
  }

  update(dt) {
    const now = this.game.time;

    // 0. Recover multi-charge ability charges & tick Sova Ult timer
    for (const ch of this.game.champions) {
      if (!ch.agent?.abilities) continue;
      if (ch.sovaUlt?.active) {
        const su = ch.sovaUlt;
        if (!ch.alive) {
          this.endSovaUlt(ch, true);
        } else {
          const interrupted = ch.stasis || ch.knockup || (ch.stunUntil || 0) > now || (ch.suppressUntil || 0) > now || this.isUnitInIsoDuel(ch);
          if (interrupted) {
            if (su.drawing) {
              su.drawing = false;
              if (ch.equippedAbility?.isSovaUlt) {
                ch.equippedAbility.charging = false;
                ch.equippedAbility.charge01 = 0.15;
              }
            }
            if (now >= su.until) {
              this.endSovaUlt(ch, true);
            }
          } else if (su.drawing) {
            const frac = Math.min(1, Math.max(0, (now - su.drawStart) / (su.drawDuration || 1.0)));
            if (ch.equippedAbility?.isSovaUlt) {
              ch.equippedAbility.charge01 = frac;
            }
            const isRemoteHuman = !ch.isLocalPlayer && !ch.isBot && !!this.game.network?.roomId;
            if (now >= su.drawUntil && !isRemoteHuman) {
              this._executeSovaUltShot(ch);
            } else if (now >= su.until + 1.05) {
              this.endSovaUlt(ch, true);
            }
          } else if (now >= su.until) {
            this.endSovaUlt(ch, true);
          } else if (ch.isBot && su.shots > 0 && now >= (su.nextShotAt || 0)) {
            this.fireSovaUltShot(ch);
          }
        }
      }
      if ((ch.freddyQUntil || 0) > 0 && (now >= ch.freddyQUntil || !ch.alive)) {
        this.consumeFreddyQ(ch, null);
      }
      if ((ch.freddyXUntil || 0) > 0 && (now >= ch.freddyXUntil || !ch.alive)) {
        this.consumeFreddyX(ch, null);
      }
      if (ch.activeAbilityEffects) {
        for (const k of ['C', 'Q', 'E', 'X']) {
          const eff = ch.activeAbilityEffects[k];
          if (eff && now >= eff.until) delete ch.activeAbilityEffects[k];
        }
      }
      this.ensureCharges(ch);
      for (const k of ['C', 'Q', 'E', 'X']) {
        const chObj = ch.abilityCharges?.[k];
        if (!chObj || chObj.max <= 1) continue;
        if (chObj.cur < chObj.max && chObj.rechargeDur > 0 && now >= chObj.rechargeStart + chObj.rechargeDur) {
          chObj.cur = Math.min(chObj.max, chObj.cur + 1);
          if (chObj.cur < chObj.max) {
            const ab = ch.agent.abilities[k];
            const r = Math.max(1, ch.skillRanks?.[k] || 1);
            const baseCd = ab.cd?.[Math.min((ab.cd?.length || 1) - 1, r - 1)] || 12;
            const dur = calcCooldown(baseCd, ch);
            chObj.rechargeStart = now;
            chObj.rechargeDur = dur;
            ch.cooldowns[k] = now + dur;
          } else {
            chObj.rechargeStart = 0;
            chObj.rechargeDur = 0;
            ch.cooldowns[k] = 0;
          }
        }
      }
    }

    // 1. Update delayed teleports (0.5s channel / Chamber 0.3s gold / Omen & Veto darkness)
    for (let i = this.pendingTeleports.length - 1; i >= 0; i--) {
      const tp = this.pendingTeleports[i];
      const u = tp.unit;
      if (tp.startRing) tp.startRing.rotation.z += dt * 3.0;
      if (tp.destRing) tp.destRing.rotation.z -= dt * 3.0;
      if (tp.tpGold && Math.random() < 0.55) {
        this.vfx.spawnChamberDissolve(u.pos, tp.color);
      }

      if (!tp.isPhoenixReturn && (!u.alive || u.knockup || u.stunUntil > now || u.suppressUntil > now)) {
        if (u.alive && u.agent?.id === 'omen' && tp.slotKey === 'X' && !this._isEnemyUnit(u)) {
          soundEngine.playChampionVoice('omen', 'X', {
            isLocal: !!u.isLocalPlayer,
            isEnemy: false,
            dist: this._distToLocal(u),
            variantKey: 'X_cancel',
            force: true,
          });
        }
        u.tpChannelUntil = 0;
        u.chamberTpUntil = 0;
        u.tpDarknessActive = false;
        if (tp.slotKey) this.clearAbilityActiveDuration(u, tp.slotKey);
        this._disposeObject(tp.startRing);
        this._disposeObject(tp.destRing);
        this.pendingTeleports.splice(i, 1);
        continue;
      }
      if (now >= tp.executeAt) {
        this._disposeObject(tp.startRing);
        this._disposeObject(tp.destRing);
        const oldX = u.pos.x;
        const oldZ = u.pos.z;
        if (tp.tpGold) this.vfx.spawnChamberDissolve(u.pos, tp.color);
        this._spawnRingVfx(oldX, 0.2, oldZ, 2.4, tp.color, 0.45, tp.elem);
        u.pos.x = tp.tx;
        u.pos.z = tp.tz;
        resolveCircleCollisions(u.pos, u.radius || 0.75, this.walls);
        u.pos.y = getGroundHeight(u.pos.x, u.pos.z);
        if (tp.tpGold) this.vfx.spawnChamberDissolve(u.pos, tp.color);
        if (u.agent?.id === 'yoru' || tp.yoruRift) {
          this.vfx.spawnYoruTeleportRift?.(oldX, oldZ, u.pos.x, u.pos.z, tp.color || 0x2563eb);
          u.yoruTpFlashUntil = now + 0.36;
        } else if (tp.isPhoenixReturn) {
          u.alive = true;
          u.velY = 0;
          u.knockup = null;
          u.burnUntil = 0;
          u.redBurnUntil = 0;
          u.liandryUntil = 0;
          u.stunUntil = 0;
          u.rootUntil = 0;
          u.detainUntil = 0;
          u.suppressUntil = 0;
          u.fragileUntil = 0;
          u.pullLockUntil = 0;
          u.blindUntil = 0;
          u.nearsightUntil = 0;
          u.concussUntil = 0;
          u.invulnUntil = Math.max(u.invulnUntil || 0, now + 0.8);
          u.phoenixTpFlashUntil = now + 0.55;
          this.vfx.spawnPhoenixRebirthTeleport?.(oldX, oldZ, u.pos.x, u.pos.z);
          this.clearAbilityActiveDuration(u, tp.slotKey || 'X');
        } else {
          this._spawnRingVfx(u.pos.x, 0.2, u.pos.z, 3.0, tp.color, 0.6, tp.elem);
        }
        const minDist = Math.min(this._distToLocal({ x: oldX, z: oldZ }), this._distToLocal(u));
        soundEngine.playAbility('blink', { agentId: u?.agent?.id, slotKey: tp.slotKey || undefined, isLocal: !!u?.isLocalPlayer, dist: minDist, skipVoice: true });
        u.tpChannelUntil = 0;
        u.chamberTpUntil = 0;
        if (tp.tpDarkness) {
          u.tpDarknessActive = false;
          u.tpDarknessOpenStart = now;
          u.tpDarknessOpenDur = 0.48;
        }
        if (u.agent?.id === 'omen' && tp.slotKey === 'X') {
          u._omenUltKillUntil = now + 8.0;
        }
        if (tp.shield) {
          u.shield = (u.shield || 0) + tp.shield;
          u.shieldUntil = now + 4.5;
        }
        if (tp.healOnReturn) {
          u.hp = tp.healOnReturn >= 1 ? u.maxHp : Math.min(u.maxHp, u.hp + Math.round(u.maxHp * tp.healOnReturn));
        }
        if (tp.aoedmg) {
          this._hitEnemyUnitsInRadius(u, u.pos.x, u.pos.z, tp.aoeRadius, tp.aoedmg, 'magic', { cc: 'blind', ccDur: 1.4 });
        }
        if (tp.onComplete) tp.onComplete();
        this.pendingTeleports.splice(i, 1);
      }
    }

    // 2. Update smooth gliding dashes (with continuous trailing wind ribbons behind unit)
    for (let i = this.activeDashes.length - 1; i >= 0; i--) {
      const d = this.activeDashes[i];
      const u = d.unit;
      if (!u.alive || u.stunUntil > now) {
        u.dashingUntil = 0;
        u.dashing3D = false;
        this.activeDashes.splice(i, 1);
        continue;
      }
      const stepDt = Math.min(dt, Math.max(0, d.duration - d.elapsed));
      d.elapsed += dt;
      const prevX = u.pos.x;
      const prevZ = u.pos.z;
      u.pos.x += d.dirX * d.speed * stepDt;
      if (d.is3D && d.dirY > 0.08) {
        u.pos.y = Math.min(18, u.pos.y + d.dirY * d.speed * stepDt);
        u.velY = 0;
      }
      u.pos.z += d.dirZ * d.speed * stepDt;
      if (u.pos.y >= 3.2) {
        u.velY = Math.max(0, u.velY || 0);
      }
      resolveSweptWallCollisions(prevX, prevZ, u.pos, 0.75, this.walls);

      if (d.windTrail && d.elapsed >= d.nextTrailAt) {
        d.nextTrailAt = d.elapsed + 0.032;
        this.vfx.spawnDashWindTrail(u.pos, d.dirX, d.dirZ, d.color, u.agent?.id, d.elem);
      }
      if (d.dmg > 0) {
        for (const e of this.game.getEnemyTargets(u.team)) {
          if (!e.alive || d.hitSet.has(e.id) || (e.reynaDismissUntil || 0) > now) continue;
          if (Math.hypot(e.pos.x - u.pos.x, e.pos.z - u.pos.z) <= 2.4 + (e.radius || 0.7)) {
            d.hitSet.add(e.id);
            const res = applyDamage(u, e, d.dmg, d.dmgType, {});
            this.game.onUnitDamaged(u, e, res.dealt, res.crit, res.killed);
            if (d.cc) this._applyCC(u, e, d.cc, d.ccDur);
            if ((u.freddyXUntil || 0) > now && u.agent?.id === 'freddy') {
              this.consumeFreddyX(u, e);
            }
          }
        }
      }

      if (d.elapsed >= d.duration) {
        u.dashingUntil = 0;
        u.dashing3D = false;
        if (d.aoeOnEnd || d.dmg > 0) {
          if (u.agent?.id === 'freddy') {
            this.vfx.spawnRedTripleClawSlash?.(u.pos, u.yaw, d.aoeOnEnd || 5.5);
          } else if (u.agent?.id === 'mario' || u.agent?.id === 'kirby') {
            this.vfx.spawnImpactBurst(u.pos.x, 0.25, u.pos.z, d.aoeOnEnd || 4.5, d.elem, d.color, 0.48, {
              agentId: u.agent.id,
              style: u.agent.id === 'mario' ? 'mario_stomp' : 'kirby_warpstar',
            });
          } else {
            this.vfx.spawnMeleeSlash(u.pos, u.yaw, d.elem, d.color, d.aoeOnEnd || 4.0);
          }
          if (d.aoeOnEnd) {
            for (const e of this.game.getEnemyTargets(u.team)) {
              if (!e.alive || d.hitSet.has(e.id) || (e.reynaDismissUntil || 0) > now) continue;
              if (Math.hypot(e.pos.x - u.pos.x, e.pos.z - u.pos.z) <= d.aoeOnEnd + (e.radius || 0.7)) {
                d.hitSet.add(e.id);
                const res = applyDamage(u, e, d.dmg, d.dmgType, {});
                this.game.onUnitDamaged(u, e, res.dealt, res.crit, res.killed);
                if (d.cc) this._applyCC(u, e, d.cc, d.ccDur);
              }
            }
          }
        }
        if (d.healAllies) {
          for (const ally of this.game.getAllies(u.team)) {
            if (ally.agent?.id === 'kirby' && NON_VALORANT_AGENTS.has(u.agent?.id)) continue;
            if (ally.alive && Math.hypot(ally.pos.x - u.pos.x, ally.pos.z - u.pos.z) <= 10) {
              ally.hp = Math.min(ally.maxHp, ally.hp + d.healAllies);
            }
          }
        }
        this.activeDashes.splice(i, 1);
      }
    }

    for (const [uid, st] of this.tejoStrikes.entries()) {
      if (st.until <= now) {
        this._disposeObject(st.beaconMesh);
        this.tejoStrikes.delete(uid);
      } else if (st.beaconMesh) {
        st.beaconMesh.rotation.z += dt * 1.4;
      }
    }

    for (const [key, anc] of this.anchors.entries()) {
      if (anc.until <= now) {
        if (anc.isRecallBeacon && anc.owner) {
          if (!this._isEnemyUnit(anc.owner)) {
            soundEngine.playChampionVoice(anc.owner.agent?.id, 'X', {
              isLocal: !!anc.owner.isLocalPlayer,
              isEnemy: false,
              dist: this._distToLocal(anc.owner),
              variantKey: 'X_return',
              force: true,
            });
          }
          const tpDel = anc.tpDelay || 0.5;
          this.setAbilityActiveDuration(anc.owner, 'X', tpDel, now);
          this._scheduleTeleport(anc.owner, anc.x, anc.z, {
            slotKey: 'X',
            isPhoenixReturn: true,
            tpDelay: tpDel,
            healOnReturn: anc.healOnReturn ?? 1.0,
            color: anc.color || 0xf97316,
            elem: 'fire',
          });
        }
        this._disposeObject(anc.mesh);
        this.anchors.delete(key);
        continue;
      }
      anc.mesh.rotation.y += dt * 3.0;
      if (anc.moving) {
        const nx = Math.max(-115, Math.min(115, anc.x + anc.dirX * anc.speed * dt));
        const nz = Math.max(-115, Math.min(115, anc.z + anc.dirZ * anc.speed * dt));
        if (!isPointInsideWall(nx, nz, 0.5, this.walls)) {
          anc.x = nx;
          anc.z = nz;
          anc.mesh.position.set(anc.x, 1.0, anc.z);
        }
      }
    }

    // Parabolic thrown abilities with uniform flight time (THROW_FLIGHT_TIME)
    for (let i = this.thrownProjectiles.length - 1; i >= 0; i--) {
      const tp = this.thrownProjectiles[i];
      tp.elapsed += dt;
      const t = Math.min(tp.elapsed, tp.flightTime);
      const curveOff = tp.lateralCurve ? Math.sin((t / tp.flightTime) * Math.PI) * tp.lateralCurve : 0;
      tp.x = tp.sx + tp.vx * t + (tp.perpX || 0) * curveOff;
      tp.y = tp.sy + tp.vy * t - 0.5 * THROW_GRAVITY * t * t;
      tp.z = tp.sz + tp.vz * t + (tp.perpZ || 0) * curveOff;
      tp.mesh.position.set(tp.x, Math.max(0.15, tp.y), tp.z);
      tp.mesh.rotation.x += dt * 7.5;
      tp.mesh.rotation.y += dt * 5.0;
      if (tp.reticleMesh) tp.reticleMesh.rotation.z += dt * 1.6;

      if (t >= tp.nextTrailAt) {
        tp.nextTrailAt = t + 0.032;
        this.vfx.emitThrowTrail(tp.mesh.position, tp.element, tp.color);
      }

      let intercepted = false;
      let interceptorDep = null;
      for (const dep of this.deployables) {
        if (dep.kind === 'deploy_interceptor' && dep.team !== tp.team) {
          if (Math.hypot(dep.x - tp.x, dep.z - tp.z) <= dep.radius) {
            intercepted = true;
            interceptorDep = dep;
            break;
          }
        }
      }

      let directHit = false;
      if (!intercepted && tp.detonateOnHit && tp.elapsed > 0.12) {
        for (const e of this.game.getEnemyTargets(tp.team)) {
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.reynaDismissUntil || 0) > now) continue;
          if (Math.hypot(e.pos.x - tp.x, e.pos.z - tp.z) <= 1.2 + (e.radius || 0.7) && tp.y <= 2.4) {
            directHit = true;
            break;
          }
        }
      }

      let wallHit = false;
      if (!intercepted && !tp.pierceWalls && tp.elapsed > 0.08 && tp.y < 4.0) {
        const tallWalls = this.walls.filter((dw) => dw.solid && (dw.height || 4.5) >= 4.0);
        if (isPointInsideWall(tp.x, tp.z, 0.3, tallWalls)) {
          if (tp.bounceOnWall && !tp.bounced) {
            tp.bounced = true;
            tp.vx = -tp.vx;
            tp.vz = -tp.vz;
            tp.vy = Math.max(1.5, tp.vy * 0.45);
            tp.sx = tp.x;
            tp.sy = tp.y;
            tp.sz = tp.z;
            tp.elapsed = 0;
            tp.flightTime = 0.2;
            tp.tx = tp.x + tp.vx * 0.2;
            tp.tz = tp.z + tp.vz * 0.2;
            if (tp.reticleMesh) tp.reticleMesh.position.set(tp.tx, 0.12, tp.tz);
            soundEngine.playAbility('generic', { agentId: tp.owner?.agent?.id, isLocal: !!tp.owner?.isLocalPlayer, dist: this._distToLocal(tp), skipVoice: true });
            continue;
          }
          wallHit = true;
        }
      }

      if (intercepted || directHit || wallHit || tp.elapsed >= tp.flightTime) {
        const lx = (directHit || wallHit) ? tp.x : tp.tx;
        const lz = (directHit || wallHit) ? tp.z : tp.tz;
        this._disposeObject(tp.mesh);
        if (tp.reticleMesh) this._disposeObject(tp.reticleMesh);
        if (!intercepted && tp.onLand) {
          tp.onLand(lx, lz);
        } else if (intercepted) {
          if (interceptorDep) {
            if (this.vfx.spawnVetoInterceptorZap) {
              this.vfx.spawnVetoInterceptorZap(new THREE.Vector3(interceptorDep.x, 0.9, interceptorDep.z), new THREE.Vector3(tp.x, Math.max(0.3, tp.y), tp.z), 0.24);
            } else {
              this._spawnBeamVfx(new THREE.Vector3(interceptorDep.x, 0.9, interceptorDep.z), new THREE.Vector3(tp.x, Math.max(0.3, tp.y), tp.z), 0x22d3ee, 0.14, 0.24, 'electric');
            }
          }
          this.vfx.spawnImpactBurst(tp.x, tp.y, tp.z, 2.0, 'electric', 0x22d3ee, 0.35, { agentId: 'veto' });
        }
        this.thrownProjectiles.splice(i, 1);
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.isPet && !pr.homingTarget && !pr.globalSeek) {
        // Crosshair-first pathing: only acquire enemies inside forward detection cone!
        const spdNow = Math.hypot(pr.vx, pr.vz) || pr.speed || 14;
        const hx = pr.vx / spdNow;
        const hz = pr.vz / spdNow;
        let bestEnemy = null;
        let bestDist = Math.max(8.0, pr.detectRange || 16);
        for (const e of this.game.getEnemyTargets(pr.team)) {
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.yoruUltUntil > now) || (e.reynaDismissUntil || 0) > now) continue;
          const dx = e.pos.x - pr.x;
          const dz = e.pos.z - pr.z;
          const d = Math.hypot(dx, dz);
          if (d <= bestDist && d > 0.1) {
            const dot = (dx * hx + dz * hz) / d;
            if (dot >= 0.45 || d <= 2.5) {
              const wHit = raycastMapWalls(new THREE.Vector3(pr.x, 1.0, pr.z), new THREE.Vector3(dx / d, 0, dz / d), d);
              if (wHit === null) {
                bestDist = d;
                bestEnemy = e;
              }
            }
          }
        }
        if (bestEnemy) {
          pr.homingTarget = bestEnemy;
          pr.speed *= 1.2;
          this._spawnRingVfx(pr.x, 0.2, pr.z, 1.8, pr.color, 0.28, pr.element || 'electric');
        }
      }

      if (pr.homingTarget && (!pr.homingTarget.alive || (pr.homingTarget.yoruUltUntil || 0) > now || (pr.homingTarget.reynaDismissUntil || 0) > now)) {
        pr.homingTarget = null;
      }
      if (pr.homingTarget && pr.homingTarget.alive) {
        const dx = pr.homingTarget.pos.x - pr.x;
        const dz = pr.homingTarget.pos.z - pr.z;
        const d = Math.hypot(dx, dz) || 1;
        pr.vx = (dx / d) * pr.speed;
        pr.vz = (dz / d) * pr.speed;
      }

      const stepX = pr.vx * dt;
      const stepY = pr.vy * dt;
      const stepZ = pr.vz * dt;
      const prevX = pr.x;
      const prevY = pr.y;
      const prevZ = pr.z;
      let nx = prevX + stepX;
      let ny = prevY + stepY;
      let nz = prevZ + stepZ;

      if (pr.isPet && !pr.flying && isPointInsideWall(nx, nz, 0.55, this.walls)) {
        if (pr.bounceWalls && pr.bouncesLeft > 0) {
          const blockX = isPointInsideWall(nx, pr.z, 0.55, this.walls);
          const blockZ = isPointInsideWall(pr.x, nz, 0.55, this.walls);
          if (blockX) pr.vx = -pr.vx;
          if (blockZ || (!blockX && !blockZ)) pr.vz = -pr.vz;
          pr.bouncesLeft--;
          nx = pr.x + pr.vx * dt;
          nz = pr.z + pr.vz * dt;
        } else {
          const slide = new THREE.Vector3(nx, 0, nz);
          resolveCircleCollisions(slide, 0.55, this.walls);
          nx = slide.x;
          nz = slide.z;
        }
      }

      if (!pr.pierceWalls && !pr.isPet) {
        const dx = nx - prevX;
        const dy = ny - prevY;
        const dz = nz - prevZ;
        let bestT = 1.0001;
        let hitBlocker = null;

        for (const dw of this.walls) {
          if (!dw || !dw.blockBullets) continue;
          if (typeof dw.hp === 'number' && dw.hp <= 0) continue;
          if (dw.moving && dw.owner === pr.owner && pr.dist < 1.5) continue;
          const wallH = dw.height ?? 5.0;
          const yaw = dw.yaw || 0;
          const oL = worldToWallLocal(prevX - dw.x, prevZ - dw.z, yaw);
          const dL = worldToWallLocal(dx, dz, yaw);
          const hw = (dw.width || 0) * 0.5;
          const hd = dw.halfDepth ?? (dw.solid ? 0.95 : 0.65);

          let tEnter = 0;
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

          if (Math.abs(dy) < 1e-8) {
            if (prevY < 0 || prevY > wallH) continue;
          } else {
            const invY = 1 / dy;
            let ty0 = (0 - prevY) * invY;
            let ty1 = (wallH - prevY) * invY;
            if (ty0 > ty1) { const tmp = ty0; ty0 = ty1; ty1 = tmp; }
            tEnter = Math.max(tEnter, ty0);
            tExit = Math.min(tExit, ty1);
            if (tEnter > tExit) continue;
          }

          const hy = prevY + dy * tEnter;
          if (tEnter >= 0 && tEnter < bestT && hy >= 0 && hy <= wallH) {
            bestT = tEnter;
            hitBlocker = dw;
          }
        }

        for (const sm of this.smokes) {
          if (!sm || !sm.blockBullets) continue;
          if (typeof sm.hp === 'number' && sm.hp <= 0) continue;
          const r = sm.radius || 5.8;
          const cy = sm.y ?? 0.5;
          const ox = prevX - sm.x;
          const oy = prevY - cy;
          const oz = prevZ - sm.z;
          const a = dx * dx + dy * dy + dz * dz;
          if (a < 1e-9) continue;
          const b = 2 * (ox * dx + oy * dy + oz * dz);
          const c = ox * ox + oy * oy + oz * oz - r * r;
          const disc = b * b - 4 * a * c;
          if (disc < 0) continue;
          const sd = Math.sqrt(disc);
          const t0 = (-b - sd) / (2 * a);
          const t1 = (-b + sd) / (2 * a);
          let tHit = -1;
          if (c > 0) {
            if (t0 >= 0 && t0 <= 1) tHit = t0;
          } else if (sm.owner?.team !== pr.team) {
            if (t1 >= 0 && t1 <= 1) tHit = t1;
          }
          if (tHit >= 0 && tHit < bestT) {
            const hy = prevY + dy * tHit;
            if (hy >= -0.2 && hy <= cy + r + 0.2) {
              bestT = tHit;
              hitBlocker = sm;
            }
          }
        }

        if (hitBlocker) {
          const stopT = Math.max(0, bestT - 0.02);
          nx = prevX + dx * stopT;
          ny = prevY + dy * stopT;
          nz = prevZ + dz * stopT;
          pr.hitWall = true;
          pr.hitBlocker = hitBlocker;
        }
      }

      pr.x = nx;
      pr.y = ny;
      pr.z = nz;
      pr.dist += Math.hypot(nx - prevX, ny - prevY, nz - prevZ);

      if (pr.isPet) {
        const py = pr.flying ? Math.max(1.2, pr.y + Math.sin((pr.animPhase || 0) * 0.6) * 0.04) : 0;
        pr.mesh.position.set(pr.x, py, pr.z);
        pr.mesh.rotation.y = Math.atan2(pr.vx, pr.vz);
        pr.animPhase = (pr.animPhase || 0) + dt * 12;
        const ud = pr.mesh.userData || {};
        if (ud.mixer) ud.mixer.update(dt);
        if (ud.legs) ud.legs.forEach((l, idx) => { l.rotation.x = Math.sin(pr.animPhase + idx * Math.PI) * 0.55; });
        if (ud.wings) ud.wings.forEach((w, idx) => { w.rotation.z = (idx === 0 ? 1 : -1) * Math.sin(pr.animPhase * 1.4) * 0.45; });
        if (ud.wheels) ud.wheels.forEach((w) => { w.rotation.x += dt * 18; });
        if (ud.spinner) ud.spinner.rotation.y += dt * 9;
        if (ud.rotors) ud.rotors.forEach((r) => { r.rotation.y += dt * 28; });
        if (ud.tail) ud.tail.rotation.y = Math.sin(pr.animPhase) * 0.45;
        if (ud.petals) ud.petals.forEach((pt, idx) => { pt.rotation.x = Math.sin(pr.animPhase + idx) * 0.25; });
      } else {
        const py = Math.max(0.5, pr.y);
        pr.mesh.position.set(pr.x, py, pr.z);
        if (pr.orientToVelocity || pr.mesh.userData?.orientToVelocity) {
          pr.mesh.lookAt(pr.x + (pr.vx || 0), py + (pr.vy || 0), pr.z + (pr.vz || 0));
        } else {
          pr.mesh.rotation.y += dt * 6;
        }
      }
      if (Math.random() < (pr.isPet ? 0.35 : 0.65)) {
        this.vfx.emitThrowTrail(pr.mesh.position, pr.element || 'electric', pr.color);
      }

      let intercepted = false;
      let interceptorDep = null;
      for (const dep of this.deployables) {
        if (dep.kind === 'deploy_interceptor' && dep.team !== pr.team) {
          if (Math.hypot(dep.x - pr.x, dep.z - pr.z) <= dep.radius) {
            intercepted = true;
            interceptorDep = dep;
            break;
          }
        }
      }

      let hitTarget = null;
      if (!intercepted) {
        for (const t of this.game.getEnemyTargets(pr.team)) {
          if (!t.alive || (t.reynaDismissUntil || 0) > now) continue;
          if (pr.pierceOnce && pr.hitSet?.has(t.id)) continue;
          if (Math.hypot(t.pos.x - pr.x, t.pos.z - pr.z) <= 1.2 + (t.radius || 0.7)) {
            if (pr.pierceOnce) {
              pr.hitSet.add(t.id);
              const res = applyDamage(pr.owner, t, pr.dmg, pr.dmgType, {});
              if (res.dealt > 0) this.game.onUnitDamaged(pr.owner, t, res.dealt, res.crit, res.killed, false, { dmgType: pr.dmgType });
              if (pr.cc) this._applyCC(pr.owner, t, pr.cc, pr.ccDur || 1.5);
              if (pr.reveal && (t.isChampion || t.isDummy)) t.revealedUntil = Math.max(t.revealedUntil || 0, now + 5.0);
              if (pr.glowDur && (t.isChampion || t.isDummy)) t.glowingUntil = Math.max(t.glowingUntil || 0, now + pr.glowDur);
              this._spawnRingVfx(t.pos.x, 0.8, t.pos.z, 1.8, pr.color, 0.32, pr.element || 'electric');
            } else {
              hitTarget = t;
              break;
            }
          }
        }
      }

      const maxReached = pr.hitWall || pr.dist >= pr.maxRange || (!pr.isPet && pr.y <= 0.25);
      if (intercepted || hitTarget || maxReached) {
        if (intercepted) {
          if (interceptorDep) {
            if (this.vfx.spawnVetoInterceptorZap) {
              this.vfx.spawnVetoInterceptorZap(new THREE.Vector3(interceptorDep.x, 0.9, interceptorDep.z), new THREE.Vector3(pr.x, Math.max(0.3, pr.y), pr.z), 0.24);
            } else {
              this._spawnBeamVfx(new THREE.Vector3(interceptorDep.x, 0.9, interceptorDep.z), new THREE.Vector3(pr.x, Math.max(0.3, pr.y), pr.z), 0x22d3ee, 0.14, 0.24, 'electric');
            }
          }
          this.vfx.spawnImpactBurst(pr.x, Math.max(0.3, pr.y), pr.z, 2.0, 'electric', 0x22d3ee, 0.35, { agentId: 'veto' });
        } else if (pr.hitWall && pr.hitBlocker) {
          const blockerDmg = Math.max(30, Math.round((pr.dmg || 60) * (pr.isRazeRocket ? 1.0 : 0.5)));
          if (typeof this.game._damageBulletBlocker === 'function') {
            this.game._damageBulletBlocker(pr.hitBlocker, blockerDmg);
          } else if (typeof pr.hitBlocker.hp === 'number') {
            pr.hitBlocker.hp -= blockerDmg;
          }
          this.spawnImpactSpark(new THREE.Vector3(pr.x, Math.max(0.4, pr.y), pr.z), 'world', false);
          if (pr.isRazeRocket) {
            soundEngine.playAbility('explosion', { agentId: 'raze', slotKey: 'X', isLocal: !!pr.owner?.isLocalPlayer, dist: this._distToLocal(pr), skipVoice: true });
            const blastRad = pr.radius || 8.5;
            this._hitEnemyUnitsInRadiusFiltered(pr.owner, pr.x, pr.z, blastRad, pr.dmg, pr.dmgType || 'physical', {
              knockback: true,
              checkWallLOS: true,
              srcY: Math.max(0.5, pr.y || 1.0),
            });
            this.vfx.spawnRazeUltExplosion?.(pr.x, pr.z, blastRad);
          } else if (pr.aoeOnHit) {
            const wallHits = this._hitEnemyUnitsInRadiusFiltered(pr.owner, pr.x, pr.z, pr.radius, pr.dmg, pr.dmgType, {
              cc: pr.flashOnDetonate ? 'blind' : pr.cc,
              ccDur: pr.ccDur,
              knockback: pr.knockback,
              reveal: pr.reveal,
              checkWallLOS: true,
              srcY: Math.max(0.5, pr.y || 1.0),
            });
            if (pr.isNeonBolt) {
              this.vfx.spawnNeonRelayBolt?.(pr.x, pr.z, pr.radius, pr.color);
            }
            this._spawnRingVfx(pr.x, 0, pr.z, pr.radius, pr.color, 0.55, pr.element || 'electric');
            soundEngine.playAbility(pr.flashOnDetonate ? 'flash' : 'explosion', { agentId: pr.owner?.agent?.id, slotKey: pr.slotKey, isLocal: !!pr.owner?.isLocalPlayer, dist: this._distToLocal(pr), skipVoice: true });
            this._triggerProjectileHitVoice?.(pr, wallHits);
          } else {
            this._spawnRingVfx(pr.x, Math.max(0.3, pr.y), pr.z, 1.8, pr.color, 0.32, pr.element || 'electric');
            soundEngine.playAbility('generic', { agentId: pr.owner?.agent?.id, slotKey: pr.slotKey, isLocal: !!pr.owner?.isLocalPlayer, dist: this._distToLocal(pr), skipVoice: true });
          }
        } else if (!pr.pierceOnce) {
          if (pr.isRazeRocket) {
            soundEngine.playAbility('explosion', { agentId: 'raze', slotKey: 'X', isLocal: !!pr.owner?.isLocalPlayer, dist: this._distToLocal(pr), skipVoice: true });
            const blastRad = pr.radius || 8.5;
            this._hitEnemyUnitsInRadius(pr.owner, pr.x, pr.z, blastRad, pr.dmg, pr.dmgType || 'physical', { knockback: true });
            this.vfx.spawnRazeUltExplosion?.(pr.x, pr.z, blastRad);
          } else if (pr.isHook && hitTarget) {
            const res = applyDamage(pr.owner, hitTarget, pr.dmg, pr.dmgType, {});
            this.game.onUnitDamaged(pr.owner, hitTarget, res.dealt, res.crit, res.killed, false, { dmgType: pr.dmgType });
            this.vfx.spawnDeadlockHookTether?.(pr.owner.pos, hitTarget.pos, 0.45);
            this._spawnRingVfx(hitTarget.pos.x, 0.4, hitTarget.pos.z, 3.0, pr.color, 0.45, pr.element || 'electric', { agentId: pr.owner?.agent?.id });
            if (hitTarget.isChampion || hitTarget.isDummy) {
              const prevX = hitTarget.pos.x;
              const prevZ = hitTarget.pos.z;
              const dx = pr.owner.pos.x - hitTarget.pos.x;
              const dz = pr.owner.pos.z - hitTarget.pos.z;
              const d = Math.hypot(dx, dz) || 1;
              hitTarget.pos.x = pr.owner.pos.x - (dx / d) * 3.0;
              hitTarget.pos.z = pr.owner.pos.z - (dz / d) * 3.0;
              resolveSweptWallCollisions(prevX, prevZ, hitTarget.pos, hitTarget.radius || 0.75, this.walls);
            }
            if (pr.owner?.agent?.id === 'deadlock' && this.vfx.createDeadlockCocoon) {
              const cocoon = this.vfx.createDeadlockCocoon(1.05);
              cocoon.position.copy(hitTarget.pos);
              this.game.scene.add(cocoon);
              this.vfx.effects.push({
                mesh: cocoon,
                age: 0,
                duration: pr.ccDur || 2.5,
                onUpdate: (e) => {
                  e.mesh.position.copy(hitTarget.pos);
                },
              });
            }
            if (pr.cc) this._applyCC(pr.owner, hitTarget, pr.cc, pr.ccDur);
            if (pr.owner?.agent?.id === 'deadlock') {
              const isEnemyDl = this._isEnemyUnit(pr.owner);
              soundEngine.playChampionVoice('deadlock', 'X', {
                isLocal: !!pr.owner.isLocalPlayer,
                isEnemy: isEnemyDl,
                dist: this._distToLocal(pr.owner),
                variantKey: isEnemyDl ? 'X_enemy_caught' : 'X_caught',
                force: true,
              });
            }
          } else {
            if (pr.isHook && !hitTarget && pr.owner?.agent?.id === 'deadlock' && !this._isEnemyUnit(pr.owner)) {
              soundEngine.playChampionVoice('deadlock', 'X', {
                isLocal: !!pr.owner.isLocalPlayer,
                isEnemy: false,
                dist: this._distToLocal(pr.owner),
                variantKey: 'X_miss',
                force: true,
              });
            }
            const detHits = this._hitEnemyUnitsInRadius(pr.owner, pr.x, pr.z, pr.radius, pr.dmg, pr.dmgType, {
              cc: pr.flashOnDetonate ? 'blind' : pr.cc, ccDur: pr.ccDur, pullCenter: pr.pullCenter, knockback: pr.knockback, reveal: pr.reveal,
            });
            if (pr.isNeonBolt) {
              this.vfx.spawnNeonRelayBolt?.(pr.x, pr.z, pr.radius, pr.color);
            }
            this._spawnRingVfx(pr.x, 0, pr.z, pr.radius, pr.color, 0.55, pr.element || 'electric');
            soundEngine.playAbility(pr.flashOnDetonate ? 'flash' : 'explosion', { agentId: pr.owner?.agent?.id, slotKey: pr.slotKey, isLocal: !!pr.owner?.isLocalPlayer, dist: this._distToLocal(pr), skipVoice: true });
            this._triggerProjectileHitVoice?.(pr, detHits);
          }
        } else if (pr.pierceOnce && !intercepted) {
          this._spawnRingVfx(pr.x, 0.8, pr.z, 2.0, pr.color, 0.35, pr.element || 'electric');
        }
        this._disposeObject(pr.mesh);
        this.projectiles.splice(i, 1);
        if (pr.isPet && pr.slotKey && pr.owner && !this.projectiles.some((x) => x.isPet && x.owner === pr.owner && x.slotKey === pr.slotKey)) {
          this.clearAbilityActiveDuration(pr.owner, pr.slotKey);
        }
      }
    }

    // 4b. Update Boom Bot & Ground Hunter Pet entities (scan cone -> +15% speed chase -> 1m jump & short delay -> effect/dmg, or destroyed by gunfire)
    for (let i = this.boomBots.length - 1; i >= 0; i--) {
      const b = this.boomBots[i];
      const petAgentId = b.owner?.agent?.id || 'raze';
      const petSlot = b.slotKey || 'C';
      const petElem = b.element || 'fire';
      if (!b.alive || b.hp <= 0) {
        this._spawnRingVfx(b.pos.x, 0.4, b.pos.z, 2.2, b.color, 0.45, petElem);
        soundEngine.playAbility('explosion', { agentId: petAgentId, slotKey: petSlot, isLocal: !!b.owner?.isLocalPlayer, dist: this._distToLocal(b), skipVoice: true });
        this._disposeObject(b.mesh);
        this.boomBots.splice(i, 1);
        if (b.slotKey && !this.boomBots.some((x) => x.owner === b.owner && x.slotKey === b.slotKey)) {
          this.clearAbilityActiveDuration(b.owner, b.slotKey);
        }
        continue;
      }

      const ud = b.mesh.userData || {};
      if (b.detonating) {
        b.detonateElapsed += dt;
        const frac = Math.min(1, b.detonateElapsed / b.explodeDelay);
        b.mesh.position.y = Math.sin(frac * Math.PI) * b.jumpHeight;
        if (ud.searchCone) ud.searchCone.visible = false;
        if (ud.mixer) ud.mixer.update(dt);
        if (ud.spinner) ud.spinner.rotation.y += dt * 20;
        if (b.detonateElapsed >= b.explodeDelay) {
          const hitRad = b.effectRadius ?? (b.explodeRadius + 0.65);
          this._hitEnemyUnitsInRadius(b.owner, b.pos.x, b.pos.z, hitRad, b.dmg, b.dmgType || 'magic', {
            cc: b.cc,
            ccDur: b.ccDur,
            reveal: b.reveal,
          });
          this._spawnRingVfx(b.pos.x, 0.35, b.pos.z, Math.max(2.0, hitRad), b.color, 0.55, petElem);
          const detSfx = (b.cc === 'nearsight' || b.cc === 'blind') ? 'flash' : 'explosion';
          soundEngine.playAbility(detSfx, { agentId: petAgentId, slotKey: petSlot, isLocal: !!b.owner?.isLocalPlayer, dist: this._distToLocal(b), skipVoice: true });
          this._disposeObject(b.mesh);
          this.boomBots.splice(i, 1);
          if (b.slotKey && !this.boomBots.some((x) => x.owner === b.owner && x.slotKey === b.slotKey)) {
            this.clearAbilityActiveDuration(b.owner, b.slotKey);
          }
        }
        continue;
      }

      if (!b.homingTarget) {
        const spdNow = Math.hypot(b.vx, b.vz) || b.speed;
        const hx = b.vx / spdNow;
        const hz = b.vz / spdNow;
        let bestEnemy = null;
        let bestDist = Math.max(8.0, b.detectRange || 8.0);
        for (const e of this.game.getEnemyTargets(b.team)) {
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.yoruUltUntil > now) || (e.reynaDismissUntil || 0) > now) continue;
          const dx = e.pos.x - b.pos.x;
          const dz = e.pos.z - b.pos.z;
          const d = Math.hypot(dx, dz);
          if (d <= bestDist && d > 0.1) {
            const dot = (dx * hx + dz * hz) / d;
            if (dot >= 0.45 || d <= 2.5) {
              const wHit = raycastMapWalls(new THREE.Vector3(b.pos.x, 0.9, b.pos.z), new THREE.Vector3(dx / d, 0, dz / d), d);
              if (wHit === null) { bestDist = d; bestEnemy = e; }
            }
          }
        }
        if (bestEnemy) {
          b.homingTarget = bestEnemy;
          b.speed *= b.chaseSpeedMult;
          if (ud.searchConeFill?.material) {
            ud.searchConeFill.material.color.setHex(0xef4444);
          }
          this._spawnRingVfx(b.pos.x, 0.25, b.pos.z, 1.5, 0xef4444, 0.28, petElem);
        }
      }

      if (b.homingTarget) {
        if (!b.homingTarget.alive || (b.homingTarget.yoruUltUntil || 0) > now || (b.homingTarget.reynaDismissUntil || 0) > now) {
          b.homingTarget = null;
        } else {
          const dx = b.homingTarget.pos.x - b.pos.x;
          const dz = b.homingTarget.pos.z - b.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          b.vx = (dx / d) * b.speed;
          b.vz = (dz / d) * b.speed;
          if (d <= b.explodeRadius + (b.homingTarget.radius || 0.7)) {
            b.detonating = true;
            b.detonateElapsed = 0;
            soundEngine.playAbility('generic', { agentId: petAgentId, slotKey: petSlot, isLocal: !!b.owner?.isLocalPlayer, dist: this._distToLocal(b), skipVoice: true });
            continue;
          }
        }
      }

      let nx = b.pos.x + b.vx * dt;
      let nz = b.pos.z + b.vz * dt;
      if (isPointInsideWall(nx, nz, 0.55, this.walls)) {
        if (b.bounceWalls && b.bouncesLeft > 0) {
          const blockX = isPointInsideWall(nx, b.pos.z, 0.55, this.walls);
          const blockZ = isPointInsideWall(b.pos.x, nz, 0.55, this.walls);
          if (blockX) b.vx = -b.vx;
          if (blockZ || (!blockX && !blockZ)) b.vz = -b.vz;
          b.bouncesLeft--;
          nx = b.pos.x + b.vx * dt;
          nz = b.pos.z + b.vz * dt;
        } else {
          const slide = new THREE.Vector3(nx, 0, nz);
          resolveCircleCollisions(slide, 0.55, this.walls);
          nx = slide.x;
          nz = slide.z;
        }
      }
      b.dist += Math.hypot(nx - b.pos.x, nz - b.pos.z);
      b.pos.set(nx, 0, nz);
      b.mesh.rotation.y = Math.atan2(b.vx, b.vz);
      b.animPhase = (b.animPhase || 0) + dt * 12;
      if (ud.mixer) ud.mixer.update(dt);
      if (ud.legs) ud.legs.forEach((l, idx) => { l.rotation.x = Math.sin(b.animPhase + idx * Math.PI) * 0.55; });
      if (ud.wings) ud.wings.forEach((w, idx) => { w.rotation.z = (idx === 0 ? 1 : -1) * Math.sin(b.animPhase * 1.4) * 0.45; });
      if (ud.tail) ud.tail.rotation.y = Math.sin(b.animPhase) * 0.45;
      if (ud.wheels) ud.wheels.forEach((w) => { w.rotation.x += dt * 18; });
      if (ud.spinner) ud.spinner.rotation.y += dt * 9;

      if (b.dist >= b.maxRange) {
        this._disposeObject(b.mesh);
        this.boomBots.splice(i, 1);
        if (b.slotKey && !this.boomBots.some((x) => x.owner === b.owner && x.slotKey === b.slotKey)) {
          this.clearAbilityActiveDuration(b.owner, b.slotKey);
        }
      }
    }

    // Yoru Fakeout Clone: allies see blue hologram, enemies see real Yoru; detonates ONLY when shot
    for (let i = this.yoruClones.length - 1; i >= 0; i--) {
      const cl = this.yoruClones[i];
      if (!cl.alive || cl.hp < cl.maxHp) {
        const stunDur = cl.ccDur || 2.0;
        this._hitEnemyUnitsInRadius(cl.owner, cl.pos.x, cl.pos.z, cl.radiusDmg, cl.dmg, 'magic', {
          cc: 'stun',
          ccDur: stunDur,
        });
        for (const t of this.game.getEnemyTargets(cl.team)) {
          if (!t.alive || (!t.isChampion && !t.isDummy) || (t.reynaDismissUntil || 0) > now) continue;
          if (Math.hypot(t.pos.x - cl.pos.x, t.pos.z - cl.pos.z) <= cl.radiusDmg) {
            this._applyCC(cl.owner, t, 'blind', stunDur);
          }
        }
        if (this.vfx.spawnYoruFlashBurst) {
          this.vfx.spawnYoruFlashBurst(cl.pos.x, 1.0, cl.pos.z, cl.radiusDmg, 0x38bdf8, 0.65);
        } else {
          this._spawnRingVfx(cl.pos.x, 1.0, cl.pos.z, cl.radiusDmg, 0x38bdf8, 0.65, 'cosmic');
        }
        soundEngine.playAbility('flash', { agentId: 'yoru', slotKey: 'C', isLocal: !!cl.owner?.isLocalPlayer, dist: this._distToLocal(cl), skipVoice: true });
        this._disposeObject(cl.mesh);
        this.yoruClones.splice(i, 1);
        if (cl.slotKey && !this.yoruClones.some((x) => x.owner === cl.owner && x.slotKey === cl.slotKey)) {
          this.clearAbilityActiveDuration(cl.owner, cl.slotKey);
        }
        continue;
      }

      if (cl.dormant) {
        if (now >= (cl.dormantUntil || 0)) {
          this._disposeObject(cl.mesh);
          this.yoruClones.splice(i, 1);
          if (cl.slotKey && !this.yoruClones.some((x) => x.owner === cl.owner && x.slotKey === cl.slotKey)) {
            this.clearAbilityActiveDuration(cl.owner, cl.slotKey);
          }
          continue;
        }
        cl.mesh.rotation.y = Math.atan2(cl.dirX || 0, cl.dirZ || 1);
        if (cl.dormantRing) cl.dormantRing.rotation.z += dt * 1.8;
        animateChampionMesh(cl.mesh, dt, { alive: true, moving: false, visible: true });
        continue;
      }

      let nx = cl.pos.x + cl.vx * dt;
      let nz = cl.pos.z + cl.vz * dt;
      if (isPointInsideWall(nx, nz, 0.72, this.walls)) {
        const slide = new THREE.Vector3(nx, 0, nz);
        resolveCircleCollisions(slide, 0.72, this.walls);
        nx = slide.x;
        nz = slide.z;
      }
      const moved = Math.hypot(nx - cl.pos.x, nz - cl.pos.z);
      cl.dist += Math.max(moved, cl.speed * dt * 0.25);
      cl.pos.set(nx, 0, nz);
      cl.mesh.rotation.y = Math.atan2(cl.vx, cl.vz);
      animateChampionMesh(cl.mesh, dt, { alive: true, moving: moved > 0.001, visible: true });

      if (cl.dist >= cl.maxRange) {
        this._disposeObject(cl.mesh);
        this.yoruClones.splice(i, 1);
        if (cl.slotKey && !this.yoruClones.some((x) => x.owner === cl.owner && x.slotKey === cl.slotKey)) {
          this.clearAbilityActiveDuration(cl.owner, cl.slotKey);
        }
      }
    }

    // Delayed casts (Yoru X mask, Waylay Q 2nd dash, Raze E sub-grenades, Gekko/Fade/Brim delays)
    for (let i = this.delayedCasts.length - 1; i >= 0; i--) {
      if (now >= this.delayedCasts[i].executeAt) {
        const dc = this.delayedCasts[i];
        this.delayedCasts.splice(i, 1);
        try { dc.onExecute(); } catch (_) {}
      }
    }

    // Reyna C Floating Purple Eye entities (2.5s duration, 2 shots to destroy, blinds & damages enemies in range)
    for (let i = this.reynaEyes.length - 1; i >= 0; i--) {
      const eye = this.reynaEyes[i];
      if (!eye.alive || eye.hp <= 0 || now >= eye.until) {
        this._disposeObject(eye.mesh);
        if (eye.reticleMesh) this._disposeObject(eye.reticleMesh);
        this.reynaEyes.splice(i, 1);
        if (eye.slotKey && !this.reynaEyes.some((x) => x.owner === eye.owner && x.slotKey === eye.slotKey)) {
          this.clearAbilityActiveDuration(eye.owner, eye.slotKey);
        }
        continue;
      }
      eye.mesh.rotation.y += dt * 3.2;
      for (const e of this.game.getEnemyTargets(eye.team)) {
        if (!e.alive || (!e.isChampion && !e.isDummy) || (e.reynaDismissUntil || 0) > now) continue;
        const d = Math.hypot(e.pos.x - eye.pos.x, e.pos.z - eye.pos.z);
        if (d <= (eye.blindRadius || 40.0)) {
          e.nearsightUntil = Math.max(e.nearsightUntil || 0, now + 0.25);
          if (eye.dmg > 0 && eye.hitSet && !eye.hitSet.has(e.id)) {
            eye.hitSet.add(e.id);
            const res = applyDamage(eye.owner, e, eye.dmg, eye.dmgType || 'magic', {});
            if (res.dealt > 0) this.game.onUnitDamaged(eye.owner, e, res.dealt, res.crit, res.killed, false, { dmgType: eye.dmgType || 'magic' });
          }
        }
      }
    }

    // Fade Nightfall moving black waves (6m/s, 28m, fragile + nearsight 6s)
    for (let i = this.movingWaves.length - 1; i >= 0; i--) {
      const w = this.movingWaves[i];
      const step = w.speed * dt;
      w.x += w.ux * step;
      w.z += w.uz * step;
      w.dist += step;
      w.mesh.position.set(w.x, 1.1, w.z);
      for (const t of this.game.getEnemyTargets(w.team)) {
        if (!t.alive || w.hitSet.has(t.id) || (t.reynaDismissUntil || 0) > now) continue;
        if (Math.hypot(t.pos.x - w.x, t.pos.z - w.z) <= w.halfWidth + (t.radius || 0.7)) {
          w.hitSet.add(t.id);
          const res = applyDamage(w.owner, t, w.dmg, 'magic', {});
          this.game.onUnitDamaged(w.owner, t, res.dealt, res.crit, res.killed);
          this._applyCC(w.owner, t, 'fragile', w.ccDur);
          this._applyCC(w.owner, t, 'nearsight', w.ccDur);
        }
      }
      if (w.dist >= w.maxRange) {
        this._disposeObject(w.mesh);
        this.movingWaves.splice(i, 1);
      }
    }

    // Skye C channeled 4m split heal + KAY/O X 2s suppress pulse + Clove X wings + Iso E prism
    for (const c of this.game.champions) {
      const wantWings = c.alive && (c.reviveGraceUntil || 0) > now;
      if (wantWings) {
        if (!c._cloveWingsMesh && this.vfx.createCloveButterflyAura) {
          c._cloveWingsMesh = this.vfx.createCloveButterflyAura();
          this.game.scene.add(c._cloveWingsMesh);
        }
        if (c._cloveWingsMesh) {
          c._cloveWingsMesh.position.copy(c.pos);
          c._cloveWingsMesh.rotation.y = c.yaw || 0;
          if (c._cloveWingsMesh.userData.spinMesh) c._cloveWingsMesh.userData.spinMesh.rotation.z += dt * 3.5;
        }
      } else if (c._cloveWingsMesh) {
        this._disposeObject(c._cloveWingsMesh);
        c._cloveWingsMesh = null;
      }

      const wantPrism = c.alive && c.agent?.id === 'iso' && (c.shield || 0) > 0 && (c.shieldUntil || 0) > now;
      if (wantPrism) {
        if (!c._isoPrismMesh && this.vfx.createIsoShieldPrism) {
          c._isoPrismMesh = this.vfx.createIsoShieldPrism();
          this.game.scene.add(c._isoPrismMesh);
        }
        if (c._isoPrismMesh) {
          c._isoPrismMesh.position.copy(c.pos);
          c._isoPrismMesh.rotation.y += dt * 2.4;
        }
      } else if (c._isoPrismMesh) {
        this._disposeObject(c._isoPrismMesh);
        c._isoPrismMesh = null;
      }

      if (!c.alive) {
        if (c.skyeHealChannel?.active) this.stopSkyeHealChannel(c);
        else if (c._skyeChannelAura) {
          this._disposeObject(c._skyeChannelAura);
          c._skyeChannelAura = null;
        }
        continue;
      }
      if (c.skyeHealChannel?.active) {
        const ch = c.skyeHealChannel;
        const interrupted = c.stasis || !!c.knockup || (c.stunUntil || 0) > now || (c.suppressUntil || 0) > now;
        const releasedMouse = !ch.isAutoChannel && c.isLocalPlayer && (
          !this.game.mouseDownLeft ||
          this.game.shop?.isOpen?.() ||
          this.game.hud?.isChatOpen?.() ||
          this.game.hud?.isExpandedMapOpen?.()
        );
        if (interrupted || releasedMouse || ch.remaining <= 0 || ch.poolRemaining <= 0) {
          this.stopSkyeHealChannel(c);
        } else {
          ch.remaining = Math.max(0, ch.remaining - dt);
          if (!c._skyeChannelAura && this.vfx.createSkyeChannelAura) {
            c._skyeChannelAura = this.vfx.createSkyeChannelAura(ch.radius || 4.0);
            this.game.scene.add(c._skyeChannelAura);
          }
          if (c._skyeChannelAura) {
            c._skyeChannelAura.position.set(c.pos.x, 0.08, c.pos.z);
            c._skyeChannelAura.rotation.y += dt * 1.6;
            const nodes = c._skyeChannelAura.userData?.nodes;
            if (nodes) {
              for (const n of nodes) {
                n.position.y = 0.65 + Math.sin(now * 5.0 + (n.userData?.phase || 0)) * 0.25;
                n.rotation.y += dt * 4.5;
              }
            }
          }
          if (now >= ch.nextTick) {
            const tickDt = 0.25;
            ch.nextTick = now + tickDt;
            const injuredAllies = this.game.getAllies(c.team).filter(
              (a) => a.id !== c.id && a.alive && a.hp < a.maxHp && Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) <= ch.radius
            );
            if (injuredAllies.length && ch.poolRemaining > 0) {
              const tickBudget = Math.min(ch.poolRemaining, ch.hps * tickDt);
              const perAlly = tickBudget / injuredAllies.length;
              let totalSpent = 0;
              for (const a of injuredAllies) {
                const missing = a.maxHp - a.hp;
                const healFloat = Math.min(missing, perAlly);
                const healInt = Math.min(missing, Math.max(1, Math.round(healFloat)));
                if (healInt > 0) {
                  a.hp = Math.min(a.maxHp, a.hp + healInt);
                  totalSpent += Math.min(healFloat, healInt);
                  this.vfx.spawnSkyeHealTether?.(c.pos, a.pos);
                }
              }
              if (totalSpent > 0) {
                ch.poolRemaining = Math.max(0, ch.poolRemaining - totalSpent);
              }
            }
          }
          if (now >= (ch.nextVfxAt || 0)) {
            ch.nextVfxAt = now + 0.5;
            this._spawnRingVfx(c.pos.x, 0.2, c.pos.z, ch.radius, 0x4ade80, 0.38, 'heal');
          }
          if (now >= (ch.nextSfxAt || 0)) {
            ch.nextSfxAt = now + 0.85;
            soundEngine.playAbility('heal', { agentId: 'skye', slotKey: 'C', isLocal: !!c.isLocalPlayer, dist: this._distToLocal(c), skipVoice: true });
          }
          if (ch.remaining <= 0 || ch.poolRemaining <= 0) {
            this.stopSkyeHealChannel(c);
          }
        }
      } else if (c._skyeChannelAura) {
        this._disposeObject(c._skyeChannelAura);
        c._skyeChannelAura = null;
      }
      if (c.kayoUltUntil && now < c.kayoUltUntil && now >= (c.kayoNextPulse || 0)) {
        const kRad = c.kayoPulseRadius || 24.0;
        c.kayoNextPulse = now + 2.0;
        this.vfx.spawnKayoShockwavePulse?.(c.pos.x, c.pos.z, kRad);
        soundEngine.playAbility('flash', { agentId: 'kayo', slotKey: 'X', isLocal: !!c.isLocalPlayer, dist: this._distToLocal(c), skipVoice: true });
        for (const e of this.game.getEnemyTargets(c.team)) {
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.reynaDismissUntil || 0) > now) continue;
          if (Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) <= kRad) {
            this._applyCC(c, e, 'suppress', 4.0);
          }
        }
      }
    }

    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (z.until <= now) {
        if (z.finaleExplosion) {
          this._hitEnemyUnitsInRadius(z.owner, z.x, z.z, z.radius, z.finaleDmg || z.dmgPerTick * 2, z.dmgType, {
            cc: z.cc, ccDur: z.ccDur, pullCenter: z.pullCenter,
          });
          this.vfx.spawnPulseDetonation(z.x, z.z, z.radius, z.element || 'poison', z.color || 0x84cc16, true);
          soundEngine.playAbility('explosion', { agentId: z.owner?.agent?.id, slotKey: z.slotKey, isLocal: !!z.owner?.isLocalPlayer, dist: this._distToLocal(z), skipVoice: true });
        }
        this._disposeObject(z.mesh);
        this.zones.splice(i, 1);
        continue;
      }
      if (z.pullCenter) {
        for (const t of this.game.getEnemyTargets(z.owner.team)) {
          if (!t.alive || (!t.isChampion && !t.isDummy) || (t.immuneCCUntil || 0) > now || (t.reynaDismissUntil || 0) > now) continue;
          const dx = z.x - t.pos.x;
          const dz = z.z - t.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= z.radius + (t.radius || 0.7)) {
            if (t.buffs) {
              let pb = t.buffs.find((b) => b.isPullSlow);
              if (!pb) {
                pb = { slow: 0.50, until: now + 0.25, isPullSlow: true };
                t.buffs.push(pb);
                if (t.isChampion) recalcStats(t);
              } else {
                pb.until = now + 0.25;
              }
            }
            if (dist <= 1.25) {
              t.pullLockUntil = Math.max(t.pullLockUntil || 0, now + 0.15);
              const prevX = t.pos.x;
              const prevZ = t.pos.z;
              t.pos.x += dx * Math.min(1, dt * 8);
              t.pos.z += dz * Math.min(1, dt * 8);
              resolveSweptWallCollisions(prevX, prevZ, t.pos, t.radius || 0.75, this.walls);
            } else {
              const prevX = t.pos.x;
              const prevZ = t.pos.z;
              const step = Math.min(dist - 1.0, 3.2 * dt);
              t.pos.x += (dx / dist) * step;
              t.pos.z += (dz / dist) * step;
              resolveSweptWallCollisions(prevX, prevZ, t.pos, t.radius || 0.75, this.walls);
            }
          }
        }
      }
      if (now >= z.nextTick) {
        z.nextTick = now + z.interval;
        z.tickCount = (z.tickCount || 0) + 1;
        if (z.isBuffZone) {
          for (const ally of this.game.getAllies(z.owner.team)) {
            if (ally.agent?.id === 'kirby' && NON_VALORANT_AGENTS.has(z.owner?.agent?.id)) continue;
            if (ally.alive && ally.buffs && Math.hypot(ally.pos.x - z.x, ally.pos.z - z.z) <= z.radius) {
              ally.buffs.push({ asBoost: z.asBoost, msBoost: z.msBoost, until: now + z.interval + 0.3 });
              recalcStats(ally);
            }
          }
        } else {
          this._hitEnemyUnitsInRadius(z.owner, z.x, z.z, z.radius, z.dmgPerTick, z.dmgType, {
            cc: z.cc, ccDur: z.ccDur, pullCenter: z.pullCenter,
          });
          if (z.pulseStyle === 'shadow_seize') {
            const trapped = this.game.getEnemyTargets(z.owner.team).filter(
              (t) => t.alive && (t.isChampion || t.isDummy) && Math.hypot(t.pos.x - z.x, t.pos.z - z.z) <= z.radius + (t.radius || 0.7)
            );
            if (trapped.length) this.vfx.spawnInkTethers?.(z.x, z.z, trapped, 0x1e1b4b, Math.min(0.6, z.interval));
          }
          const healAmt = Math.round((z.healAllies || 0) + (z.healApRatio || 0) * (z.owner.stats?.ap || 0));
          if (healAmt > 0) {
            for (const ally of this.game.getAllies(z.owner.team)) {
              if (ally.agent?.id === 'kirby' && NON_VALORANT_AGENTS.has(z.owner?.agent?.id)) continue;
              if (ally.alive && Math.hypot(ally.pos.x - z.x, ally.pos.z - z.z) <= z.radius) {
                ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
              }
            }
          }
          if (z.healSelf && z.owner.alive && Math.hypot(z.owner.pos.x - z.x, z.owner.pos.z - z.z) <= z.radius) {
            z.owner.hp = Math.min(z.owner.maxHp, z.owner.hp + 20);
          }
          if (z.pulseExplosion) {
            this.vfx.spawnPulseDetonation(z.x, z.z, z.radius, z.element || 'electric', z.color || 0x38bdf8, false);
            soundEngine.playAbility('explosion', { agentId: z.owner?.agent?.id, slotKey: z.slotKey, isLocal: !!z.owner?.isLocalPlayer, dist: this._distToLocal(z), skipVoice: true });
          }
        }
      }
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      if (sm.until <= now || (sm.blockBullets && sm.maxHp > 0 && sm.hp <= 0)) {
        if (sm.blockBullets && sm.maxHp > 0 && sm.hp <= 0) {
          this._spawnRingVfx(sm.x, 0.5, sm.z, sm.radius, 0x22d3ee, 0.45, 'water');
        }
        this._disposeObject(sm.mesh);
        this.smokes.splice(i, 1);
        if (sm.slotKey && sm.owner && !this.smokes.some((x) => x.owner === sm.owner && x.slotKey === sm.slotKey)) {
          this.clearAbilityActiveDuration(sm.owner, sm.slotKey);
        }
        continue;
      }
      // Valorant smoke lifecycle: rapid pop-in expand -> steady swirl -> final 1.5s warning flicker & collapse
      const age = now - (sm.createdAt ?? (sm.until - 10));
      const rem = sm.until - now;
      if (age < 0.35) {
        const s = 0.15 + 0.85 * Math.min(1, age / 0.35);
        sm.mesh.scale.set(s, s, s);
      } else if (rem < 1.5) {
        const fade = Math.max(0, rem / 1.5);
        const pulse = 0.92 + Math.sin(now * 26) * 0.08;
        const sc = rem < 0.45 ? Math.max(0.12, rem / 0.45) : pulse;
        sm.mesh.scale.set(sc, sc, sc);
        sm.mesh.traverse((o) => {
          if (o.material && o.userData.baseOp !== undefined) {
            o.material.opacity = o.userData.baseOp * (0.55 + 0.45 * fade) * (0.78 + Math.sin(now * 30) * 0.22);
          }
        });
      } else {
        sm.mesh.scale.set(1, 1, 1);
      }
      if (sm.dmgPerSec > 0 && now >= sm.nextTick) {
        sm.nextTick = now + 0.5;
        const d = (sm.dmgPerSec + sm.apRatio * (sm.owner.stats?.ap || 0)) * 0.5;
        this._hitEnemyUnitsInRadius(sm.owner, sm.x, sm.z, sm.radius, d, 'magic', { cc: sm.cc, ccDur: 0.7 });
      }
      if (sm.viperPit && sm.owner) {
        for (const t of this.game.getEnemyTargets(sm.owner.team)) {
          if (!t.alive || (!t.isChampion && !t.isDummy)) continue;
          if ((t.reynaDismissUntil || 0) > now || (t.pos?.y ?? 0) < -5.0) continue;
          if (Math.hypot(t.pos.x - sm.x, t.pos.z - sm.z) <= sm.radius) {
            t.nearsightUntil = Math.max(t.nearsightUntil || 0, now + 0.45);
          }
        }
      }
    }

    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      if (w.until <= now || w.hp <= 0) {
        this._disposeObject(w.mesh);
        this.walls.splice(i, 1);
        if (w.slotKey && w.owner && !this.walls.some((x) => x.owner === w.owner && x.slotKey === w.slotKey)) {
          this.clearAbilityActiveDuration(w.owner, w.slotKey);
        }
        continue;
      }
      // Valorant wall lifecycle: erupt upward on deploy -> shimmer while active -> warn flicker & sink/dissolve in final 1.4s
      const age = now - (w.createdAt ?? (w.until - 8));
      const rem = w.until - now;
      if (age < 0.35) {
        w.mesh.scale.set(1, 0.08 + 0.92 * Math.min(1, age / 0.35), 1);
        w.mesh.userData.fadeAlpha = 1.0;
      } else if (rem < 1.4) {
        const sy = rem < 0.5 ? Math.max(0.05, rem / 0.5) : 1.0;
        w.mesh.scale.set(1, sy, 1);
        const flick = 0.72 + Math.sin(now * 28) * 0.28;
        const fade = Math.max(0, Math.min(1, rem / 1.0)) * flick;
        w.mesh.userData.fadeAlpha = fade;
        w.mesh.traverse((o) => {
          if (o.material && o.userData.baseOp !== undefined) {
            o.material.opacity = o.userData.baseOp * fade;
          }
        });
      } else {
        w.mesh.scale.set(1, 1, 1);
        w.mesh.userData.fadeAlpha = 1.0;
      }
      this.vfx.updateWallState?.(w, dt);
      if (w.moving) {
        w.x += w.dirX * w.speed * dt;
        w.z += w.dirZ * w.speed * dt;
        w.mesh.position.set(w.x, w.mesh.position.y, w.z);
      }
      if (w.dmgPerSec > 0 && now >= w.nextTick) {
        w.nextTick = now + 0.5;
        const d = (w.dmgPerSec + w.apRatio * (w.owner.stats?.ap || 0)) * 0.5;
        this._hitEnemyUnitsInRadius(w.owner, w.x, w.z, w.width * 0.45, d, 'magic', {});
        if (w.healSelf && w.owner.alive && Math.hypot(w.owner.pos.x - w.x, w.owner.pos.z - w.z) <= 4.5) {
          w.owner.hp = Math.min(w.owner.maxHp, w.owner.hp + 15);
        }
      }
    }

    for (let i = this.traps.length - 1; i >= 0; i--) {
      const tr = this.traps[i];
      if (tr.until <= now) {
        this._disposeObject(tr.mesh);
        this.traps.splice(i, 1);
        if (tr.slotKey && tr.owner && !this.traps.some((x) => x.owner === tr.owner && x.slotKey === tr.slotKey)) {
          this.clearAbilityActiveDuration(tr.owner, tr.slotKey);
        }
        continue;
      }
      for (const e of this.game.getEnemyTargets(tr.team)) {
        if (!e.alive || (!e.isChampion && !e.isDummy) || (e.reynaDismissUntil || 0) > now) continue;
        const trigRad = Math.max(2.4, tr.radius || 5.5) + (e.radius || 0.7);
        if (Math.hypot(e.pos.x - tr.x, e.pos.z - tr.z) <= trigRad) {
          this._hitEnemyUnitsInRadius(tr.owner, tr.x, tr.z, tr.radius, tr.dmg, 'magic', { cc: tr.cc, ccDur: tr.ccDur, reveal: tr.reveal });
          if (this.vfx.spawnTrapTriggerBurst) {
            this.vfx.spawnTrapTriggerBurst(tr.x, tr.z, tr.owner?.agent?.id || 'chamber', tr.radius, tr.color || 0xfacc15);
          } else {
            this._spawnRingVfx(tr.x, 0, tr.z, tr.radius, tr.color || 0xfacc15, 0.55, tr.element || 'electric');
          }
          if (tr.owner && !this._isEnemyUnit(tr.owner) && tr.slotKey) {
            const aid = tr.owner.agent?.id;
            if ((aid === 'chamber' && tr.slotKey === 'C') || (aid === 'deadlock' && tr.slotKey === 'Q')) {
              soundEngine.playChampionVoice(aid, tr.slotKey, {
                isLocal: !!tr.owner.isLocalPlayer,
                isEnemy: false,
                dist: this._distToLocal(tr.owner),
                variantKey: `${tr.slotKey}_trigger`,
                force: true,
              });
            }
          }
          this._disposeObject(tr.mesh);
          this.traps.splice(i, 1);
          if (tr.slotKey && tr.owner && !this.traps.some((x) => x.owner === tr.owner && x.slotKey === tr.slotKey)) {
            this.clearAbilityActiveDuration(tr.owner, tr.slotKey);
          }
          break;
        }
      }
    }

    for (let i = this.deployables.length - 1; i >= 0; i--) {
      const dep = this.deployables[i];
      const destroyed = dep.kind === 'kj_turret' && (!dep.alive || (dep.hp !== undefined && dep.hp <= 0));
      if (dep.until <= now || destroyed) {
        dep.alive = false;
        if (destroyed) {
          this._spawnRingVfx(dep.x, 0.4, dep.z, 2.2, 0xfacc15, 0.35, 'electric');
        }
        this._disposeObject(dep.mesh);
        this.deployables.splice(i, 1);
        if (this.game) this.game._enemyTargetCacheFrame = -1;
        if (dep.slotKey && dep.owner && !this.deployables.some((x) => x.owner === dep.owner && x.slotKey === dep.slotKey)) {
          this.clearAbilityActiveDuration(dep.owner, dep.slotKey);
        }
        continue;
      }
      if (dep.kind === 'kj_turret' && now >= (dep.nextFire || 0)) {
        const fx = Math.sin(dep.yaw || 0);
        const fz = Math.cos(dep.yaw || 0);
        const cosCone = dep.cosHalfCone ?? Math.cos((75 * Math.PI) / 180);
        const tgt = this.game.getEnemyTargets(dep.team)
          .filter((t) => {
            if (!t.alive || (t.reynaDismissUntil || 0) > now) return false;
            const dx = t.pos.x - dep.x;
            const dz = t.pos.z - dep.z;
            const d = Math.hypot(dx, dz);
            if (d > dep.range || d < 0.05) return d <= 0.05;
            const dot = (dx / d) * fx + (dz / d) * fz;
            return dot >= cosCone;
          })
          .sort((a, b) => Math.hypot(a.pos.x - dep.x, a.pos.z - dep.z) - Math.hypot(b.pos.x - dep.x, b.pos.z - dep.z))[0];
        if (tgt) {
          dep.nextFire = now + (dep.interval || 0.33);
          const dx = tgt.pos.x - dep.x;
          const dz = tgt.pos.z - dep.z;
          if (dep.mesh) dep.mesh.rotation.y = Math.atan2(dx, dz);
          const res = applyDamage(dep.owner, tgt, dep.dmg, dep.dmgType || 'magic', {});
          if (res.dealt > 0) {
            this.game.onUnitDamaged(dep.owner, tgt, res.dealt, res.crit, res.killed, false, { dmgType: dep.dmgType || 'magic' });
          }
          const muzzle = new THREE.Vector3(dep.x + Math.sin(Math.atan2(dx, dz)) * 0.48, 1.05, dep.z + Math.cos(Math.atan2(dx, dz)) * 0.48);
          const hitPt = new THREE.Vector3(tgt.pos.x, (tgt.pos.y || 0) + 1.15, tgt.pos.z);
          if (this.vfx.spawnTurretPulseTracer) {
            this.vfx.spawnTurretPulseTracer(muzzle, hitPt, 0.14);
          } else {
            this._spawnBeamVfx(muzzle, hitPt, 0x22d3ee, 0.09, 0.14, 'electric');
          }
          this.spawnImpactSpark(hitPt, 'unit', false);
          if (tgt.isChampion || tgt.isDummy) {
            tgt.revealedUntil = Math.max(tgt.revealedUntil || 0, now + 2.5);
          }
          if ((tgt.isChampion || tgt.isDummy) && dep.owner && !this._isEnemyUnit(dep.owner) && now - (dep._lastSpottedVoiceAt || -99) > 9.0) {
            dep._lastSpottedVoiceAt = now;
            soundEngine.playChampionVoice('killjoy', 'E', {
              isLocal: !!dep.owner.isLocalPlayer,
              isEnemy: false,
              dist: this._distToLocal(dep.owner),
              variantKey: 'E_spotted',
              force: true,
            });
          }
        }
      } else if (dep.kind === 'deploy_turret' && now >= (dep.nextShot || 0)) {
        const tgt = this.game.getEnemyTargets(dep.team)
          .filter((t) => t.alive && !((t.reynaDismissUntil || 0) > now) && Math.hypot(t.pos.x - dep.x, t.pos.z - dep.z) <= dep.range)
          .sort((a, b) => Math.hypot(a.pos.x - dep.x, a.pos.z - dep.z) - Math.hypot(b.pos.x - dep.x, b.pos.z - dep.z))[0];
        if (tgt) {
          dep.nextShot = now + 1 / dep.fireRate;
          const res = applyDamage(dep.owner, tgt, dep.dmg, 'magic', {});
          this.game.onUnitDamaged(dep.owner, tgt, res.dealt, false, res.killed);
          if (this.vfx.spawnTurretPulseTracer) {
            this.vfx.spawnTurretPulseTracer(new THREE.Vector3(dep.x, 1.5, dep.z), new THREE.Vector3(tgt.pos.x, 1.2, tgt.pos.z), 0.15);
          } else {
            this._spawnBeamVfx(new THREE.Vector3(dep.x, 1.5, dep.z), new THREE.Vector3(tgt.pos.x, 1.2, tgt.pos.z), 0xfacc15, 0.08, 0.15, 'electric');
          }
        }
      }
    }

    this.vfx.update(dt);

    if (this.game.mapRefs?.isoArena) {
      this.game.mapRefs.isoArena.visible = !!this.isoDuel;
    }

    if (this.isoDuel) {
      const d = this.isoDuel;
      if (!d.caster.alive || !d.target.alive) {
        this.endIsoDuel('kill');
      } else if (now >= d.until) {
        this.endIsoDuel('timeout');
      } else {
        const maxArenaR = ISO_ARENA_RADIUS - 1.5;
        for (const u of [d.caster, d.target]) {
          const dist = Math.hypot(u.pos.x, u.pos.z);
          if (dist > maxArenaR) {
            u.pos.x = (u.pos.x / dist) * maxArenaR;
            u.pos.z = (u.pos.z / dist) * maxArenaR;
          }
          if (u.pos.y < ISO_ARENA_Y) u.pos.y = ISO_ARENA_Y;
          // Hard ceiling: no jump-spamming over the walls or out of the dome
          if (u.pos.y > ISO_ARENA_Y + 2.2) {
            u.pos.y = ISO_ARENA_Y + 2.2;
            if ((u.velY || 0) > 0) u.velY = 0;
          }
        }
      }
    }
  }

  applyLocalOcclusion(isVisibleFn) {
    if (typeof isVisibleFn !== 'function') return;
    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      if (pr?.mesh) pr.mesh.visible = isVisibleFn(pr.x, pr.z, pr.y ?? 0);
    }
    for (let i = 0; i < this.thrownProjectiles.length; i++) {
      const tp = this.thrownProjectiles[i];
      if (tp?.mesh) tp.mesh.visible = isVisibleFn(tp.x, tp.z, tp.y ?? 0);
      if (tp?.reticleMesh) tp.reticleMesh.visible = isVisibleFn(tp.tx, tp.tz, 0);
    }
    for (let i = 0; i < this.boomBots.length; i++) {
      const b = this.boomBots[i];
      if (b?.mesh) b.mesh.visible = isVisibleFn(b.pos.x, b.pos.z, b.pos.y ?? 0);
    }
    for (let i = 0; i < this.yoruClones.length; i++) {
      const cl = this.yoruClones[i];
      const vis = cl?.pos ? isVisibleFn(cl.pos.x, cl.pos.z, cl.pos.y ?? 0) : true;
      if (cl?.mesh) cl.mesh.visible = vis;
      if (cl?.dormantRing) cl.dormantRing.visible = vis;
    }
    for (let i = 0; i < this.reynaEyes.length; i++) {
      const eye = this.reynaEyes[i];
      if (eye?.mesh && eye.pos) eye.mesh.visible = isVisibleFn(eye.pos.x, eye.pos.z, eye.pos.y ?? 0);
      if (eye?.reticleMesh && eye.pos) eye.reticleMesh.visible = isVisibleFn(eye.pos.x, eye.pos.z, 0);
    }
    for (let i = 0; i < this.movingWaves.length; i++) {
      const w = this.movingWaves[i];
      if (w?.mesh) w.mesh.visible = isVisibleFn(w.x, w.z, w.mesh.position.y ?? 0);
    }
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z?.mesh) z.mesh.visible = isVisibleFn(z.x, z.z, z.baseY ?? 0);
    }
    for (let i = 0; i < this.traps.length; i++) {
      const tr = this.traps[i];
      if (tr?.mesh) tr.mesh.visible = isVisibleFn(tr.x, tr.z, tr.mesh.position.y ?? 0);
    }
    for (let i = 0; i < this.deployables.length; i++) {
      const dep = this.deployables[i];
      if (dep?.mesh) dep.mesh.visible = isVisibleFn(dep.x, dep.z, dep.mesh.position.y ?? 0);
    }
    for (const anc of this.anchors.values()) {
      if (anc?.mesh) anc.mesh.visible = isVisibleFn(anc.x, anc.z, anc.mesh.position.y ?? 0);
    }
    for (const st of this.tejoStrikes.values()) {
      if (st?.beaconMesh) st.beaconMesh.visible = isVisibleFn(st.ox, st.oz, 0);
    }
    for (let i = 0; i < this.pendingTeleports.length; i++) {
      const tp = this.pendingTeleports[i];
      if (tp?.startRing) tp.startRing.visible = isVisibleFn(tp.startRing.position.x, tp.startRing.position.z, 0);
      if (tp?.destRing) tp.destRing.visible = isVisibleFn(tp.tx, tp.tz, 0);
    }
    for (let i = 0; i < this.delayedCasts.length; i++) {
      const dc = this.delayedCasts[i];
      if (dc?.warnMesh) dc.warnMesh.visible = isVisibleFn(dc.warnMesh.position.x, dc.warnMesh.position.z, dc.warnMesh.position.y ?? 0);
      if (Array.isArray(dc?.extraMeshes)) {
        for (let k = 0; k < dc.extraMeshes.length; k++) {
          const m = dc.extraMeshes[k];
          if (m) m.visible = isVisibleFn(m.position.x, m.position.z, m.position.y ?? 0);
        }
      }
    }
    const champs = this.game?.champions || [];
    for (let i = 0; i < champs.length; i++) {
      const c = champs[i];
      if (!c) continue;
      const vis = c.alive && c.pos ? isVisibleFn(c.pos.x, c.pos.z, c.pos.y ?? 0) : false;
      if (c._cloveWingsMesh) c._cloveWingsMesh.visible = vis;
      if (c._isoPrismMesh) c._isoPrismMesh.visible = vis;
      if (c._skyeChannelAura) c._skyeChannelAura.visible = vis;
    }
  }
}
