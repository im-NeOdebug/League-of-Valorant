import * as THREE from 'three';
import { applyDamage, recalcStats, calcCooldown } from './stats.js';
import { FOUNTAIN_POS, resolveCircleCollisions, isPointInsideWall, raycastMapWalls } from './map.js';
import { soundEngine } from './audio.js';
import { ElementalVFX, getAgentElement } from './vfx.js';
import { createChampionMesh, animateChampionMesh, createKilljoyTurretMesh, loadMiksGrenadeMesh, loadRazeBoombotMesh } from './models.js';
import { AGENT_MAP } from '../config/agents.js';

export const THROW_FLIGHT_TIME = 0.72;
const THROW_GRAVITY = 26.0;
const NON_VALORANT_AGENTS = new Set(['kirby', 'steve', 'doomguy', 'freddy']);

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
    const instantKinds = new Set([
      'blink', 'dash', 'updraft', 'anchor_tp', 'recall_beacon',
      'buff', 'neon_sprint', 'neon_overdrive', 'heal_ally', 'aoe_heal',
      'resurrect', 'zone_buff', 'chamber_q', 'chamber_ult', 'sova_ult',
      'raze_ult', 'jett_ult', 'skye_heal',
      'steve_rod', 'steve_shield', 'steve_apple', 'steve_ult',
    ]);
    return instantKinds.has(ab.kind);
  }

  _disposeObject(obj) {
    if (!obj) return;
    this.game.scene.remove(obj);
    obj.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  hasActiveAnchor(unitId, slotKey) {
    if (slotKey === 'X') {
      const ts = this.tejoStrikes.get(unitId);
      if (ts && ts.until > this.game.time) return true;
    }
    const anc = this.anchors.get(`${unitId}_${slotKey}`);
    return Boolean(anc && anc.until > this.game.time);
  }

  tryInterceptDeath(unit) {
    if (!unit || !unit.isChampion) return false;
    const now = this.game.time;

    // Phoenix Run It Back (X)
    const phxAnchor = this.anchors.get(`${unit.id}_X`);
    if (unit.agent.id === 'phoenix' && phxAnchor && phxAnchor.until > now) {
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 3.0, 0xf97316, 0.5);
      unit.alive = true;
      unit.pos.set(phxAnchor.x, 0, phxAnchor.z);
      unit.hp = Math.round(unit.maxHp * (phxAnchor.healOnReturn || 0.6));
      unit.invulnUntil = now + 1.2;
      this._disposeObject(phxAnchor.mesh);
      this.anchors.delete(`${unit.id}_X`);
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 3.2, 0xf97316, 0.6);
      soundEngine.playAbility('blink');
      this.game.hud?.showAnnouncement('TÁI SINH!', `${unit.agent.name} đã hồi sinh tại điểm neo!`, unit.agent, null);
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
      soundEngine.playAbility('heal');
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
    const T = THROW_FLIGHT_TIME;
    const g = THROW_GRAVITY;
    const vx = (tx - sx) / T;
    const vz = (tz - sz) / T;
    const vy = (ty - sy + 0.5 * g * T * T) / T;

    const mesh = this.vfx.createThrownOrb(element, color);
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
      bounced: false,
      mesh,
      reticleMesh,
      onLand,
    });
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
      tx,
      tz,
      executeAt: now + delay,
      tpDarkness: !!opts.tpDarkness,
      tpGold: !!opts.tpGold,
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
    const zm = this.vfx.createElementalZone('cosmic', radius, 0xfacc15, { pulseStyle: 'ice_slow' });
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

  _spawnRingVfx(x, y, z, radius, color, duration = 0.5, element = 'electric') {
    this.vfx.spawnImpactBurst(x, y, z, radius, element, color, duration);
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
    const isApSkill = (p.apRatio || 0) > 0;
    const base = ((p.dmg || 0) + (p.dmgPerRank || 0) * (rank - 1)) * (isApSkill ? 1.28 : 1.0);
    const adBonus = (p.adRatio || 0) * (unit.stats?.ad || 0);
    const apBonus = (p.apRatio || 0) * (isApSkill ? 1.45 : 1.0) * (unit.stats?.ap || 0);
    const astraPassive = unit.agent.id === 'astra' ? 22 + 0.16 * (unit.stats?.ap || 0) : 0;
    return base + adBonus + apBonus + astraPassive;
  }

  _applyCC(attacker, target, cc, dur) {
    if (!target || !target.alive || target.immuneCCUntil > this.game.time) return;
    const now = this.game.time;
    if (cc === 'stun') {
      target.stunUntil = Math.max(target.stunUntil || 0, now + dur);
    } else if (cc === 'root') {
      target.rootUntil = Math.max(target.rootUntil || 0, now + dur);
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
    let hits = 0;
    for (const t of targets) {
      if (!t.alive) continue;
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
        if (opts.cc && opts.ccDur) this._applyCC(attacker, t, opts.cc, opts.ccDur);
        if (opts.reveal && t.isChampion) t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + 5.0);
        if (opts.knockback && t.isChampion) {
          const kdx = t.pos.x - cx;
          const kdz = t.pos.z - cz;
          const kl = Math.hypot(kdx, kdz) || 1;
          t.pos.x += (kdx / kl) * 4.0;
          t.pos.z += (kdz / kl) * 4.0;
          resolveCircleCollisions(t.pos, 0.75, this.walls);
        }
        if (opts.pullCenter && t.isChampion) {
          t.pos.x += (cx - t.pos.x) * 0.55;
          t.pos.z += (cz - t.pos.z) * 0.55;
          resolveCircleCollisions(t.pos, 0.75, this.walls);
        }
      }
    }
    if (hits > 0 && attacker.agent?.id === 'breach' && attacker.buffs) {
      attacker.buffs.push({ armorBonus: 15, until: this.game.time + 5.0 });
      recalcStats(attacker);
    }
    return hits;
  }

  castAbility(unit, slotKey, isRemote = false, opts = {}) {
    if (!unit.alive || unit.stasis || unit.stunUntil > this.game.time || unit.suppressUntil > this.game.time) return false;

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

    const existingAnchor = this.anchors.get(`${unit.id}_${slotKey}`);
    if ((ab.kind === 'anchor_tp' || ab.kind === 'recall_beacon') && existingAnchor && existingAnchor.until > now) {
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
        if (unit.agent.id === 'yoru') {
          unit.buffs.push({ lethalityBonus: 15, until: this.game.time + 3.0 });
          recalcStats(unit);
        }
      };

      if (existingAnchor.tpDelay > 0) {
        soundEngine.playAbility('generic');
        if (unit.isLocalPlayer && p.fpProp) {
          this.game.triggerFirstPersonAbilityAnim?.(p.fpProp, aColor, p);
        }
        this._scheduleTeleport(unit, tx, tz, {
          tpDelay: existingAnchor.tpDelay,
          tpDarkness: !!existingAnchor.tpDarkness,
          tpGold,
          tpTint: existingAnchor.tpTint || '',
          color: aColor,
          elem,
          shield,
          healOnReturn,
          aoedmg,
          aoeRadius: 6.0,
          onComplete: applyArrivalBonuses,
        });
      } else {
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.2, aColor, 0.45, elem);
        unit.pos.x = tx;
        unit.pos.z = tz;
        unit.pos.y = 0;
        if (shield) {
          unit.shield = (unit.shield || 0) + shield;
          unit.shieldUntil = now + 4.0;
        }
        if (healOnReturn) {
          unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * healOnReturn));
        }
        applyArrivalBonuses();
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.5, aColor, 0.5, elem);
        soundEngine.playAbility('blink');
      }
      return true;
    }

    // Yoru X: pressing X while in Dimensional Drift triggers 1.0s mask-removal exit
    if (ab.kind === 'yoru_ult' && (unit.yoruUltUntil || 0) > now) {
      if (unit.yoruExiting) return false;
      unit.yoruExiting = true;
      soundEngine.playAbility('generic');
      if (unit.isLocalPlayer) {
        this.game.triggerFirstPersonAbilityAnim?.('yoru_mask', color, { duration: 1.0 });
      }
      this.delayedCasts.push({
        executeAt: now + 1.0,
        onExecute: () => {
          unit.yoruExiting = false;
          unit.yoruUltUntil = 0;
          unit.skillStealthUntil = 0;
          unit.invulnUntil = 0;
          unit.immuneCCUntil = 0;
          const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 80;
          unit.cooldowns[slotKey] = this.game.time + calcCooldown(baseCd, unit);
          recalcStats(unit);
          soundEngine.playAbility('blink');
        },
      });
      return true;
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

      // Equip-to-Cast for non-teleport / non-speed / non-buff abilities (Local Human Player)
      if (unit.isLocalPlayer && !unit.isBot && !opts.executeEquipped && !this.isInstantCastAbility(unit.agent?.id, slotKey, ab)) {
        if (unit.equippedAbility?.slotKey === slotKey) {
          unit.equippedAbility = null;
          if (ab.kind === 'tejo_armageddon') {
            const pending = this.tejoStrikes.get(unit.id);
            if (pending) {
              this._disposeObject(pending.beaconMesh);
              this.tejoStrikes.delete(unit.id);
            }
          }
          soundEngine.playAbility('generic');
        } else {
          const isSovaBow = unit.agent?.id === 'sova' && p.fpProp === 'sova_bow';
          unit.equippedAbility = {
            slotKey,
            ab,
            p,
            elem,
            color,
            isSovaBow,
            charge01: 0,
            charging: false,
          };
          soundEngine.playAbility('generic');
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
        if (unit.isLocalPlayer) {
          soundEngine.playAbility('generic');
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

      if (ab.kind === 'chamber_ult' || ab.kind === 'chamber_q' || ab.kind === 'sova_ult' || ab.kind === 'neon_sprint' || ab.kind === 'jett_ult' || ab.kind === 'freddy_ult') {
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

    if (!isRemote && unit.isLocalPlayer && this.game.network?.roomId) {
      this.game.network.send({
        type: 'ability_event',
        slot: slotKey,
        pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
        yaw: unit.yaw,
        pitch: unit.pitch,
      });
    }

    const dir = this._forwardDir(unit);
    const chargeScale = opts.charge01 !== undefined ? (0.45 + 0.55 * Math.max(0.2, Math.min(1, opts.charge01))) : 1.0;
    const dmg = this._calcSkillDmg(unit, p, effRank) * chargeScale;
    const tgt = this._aimGroundPoint(unit, (p.range || 20) * (opts.charge01 !== undefined ? (0.65 + 0.5 * Math.max(0.2, opts.charge01)) : 1.0));

    if (unit.isLocalPlayer && p.fpProp && ab.kind !== 'chamber_ult' && ab.kind !== 'sova_ult' && ab.kind !== 'neon_overdrive') {
      if (!(opts.executeEquipped && p.fpProp === 'sova_bow')) {
        this.game.triggerFirstPersonAbilityAnim?.(p.fpProp, color, p);
      }
    }

    switch (ab.kind) {
      case 'sova_ult': {
        soundEngine.playAbility('generic');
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
          width: p.width || 3.5,
          color,
          nextShotAt: now + 0.12,
        };
        if (unit.isLocalPlayer && !unit.isBot) {
          unit.equippedAbility = {
            slotKey,
            ab,
            p,
            elem,
            color,
            isSovaBow: true,
            isSovaUlt: true,
            charge01: 0.85,
            charging: false,
          };
        } else if (unit.isBot) {
          this.fireSovaUltShot(unit);
          this.endSovaUlt(unit, true);
        }
        break;
      }

      case 'chamber_ult': {
        soundEngine.playAbility('generic');
        const baseCd = ab.cd[Math.min(ab.cd.length - 1, effRank - 1)] || 70;
        const ah = unit.stats?.abilityHaste || 0;
        const cdDur = baseCd * (100 / (100 + ah));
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
        soundEngine.playAbility('dash');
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
          unit.buffs.push({ msBoost: p.msBoost, until: now + (p.boostDur || 3.5) });
          recalcStats(unit);
        }
        if (p.shield) {
          unit.shield = (unit.shield || 0) + p.shield + (p.shieldPerRank || 0) * (effRank - 1);
          unit.shieldUntil = now + 4.0;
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
        soundEngine.playAbility('dash');
        unit.velY = p.height || 10.0;
        unit.dashWindFxUntil = now + 0.55;
        if (p.asBoost) {
          unit.buffs.push({ asBoost: p.asBoost, until: now + (p.duration || 3.0) });
          recalcStats(unit);
        }
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.8, color, 0.48, elem);
        this.vfx.spawnDashWindTrail(unit.pos, -Math.sin(unit.yaw), -Math.cos(unit.yaw), color);
        break;
      }

      case 'blink': {
        const range = p.range || 18;
        const dest = this._computeSafeBlinkPos(unit, dir.x, dir.z, range);
        const shieldAmt = p.shield ? p.shield + (p.shieldPerRank || 0) * (effRank - 1) : 0;
        const aoeDmg = p.aoedmg ? p.aoedmg + (p.dmgPerRank || 0) * (effRank - 1) + (p.apRatio || 0) * (unit.stats?.ap || 0) : 0;

        if (p.tpDelay > 0) {
          soundEngine.playAbility('generic');
          this._scheduleTeleport(unit, dest.x, dest.z, {
            tpDelay: p.tpDelay,
            tpDarkness: !!p.tpDarkness,
            tpGold: !!p.tpGold,
            tpTint: p.tpTint || '',
            color,
            elem,
            shield: shieldAmt,
            aoedmg: aoeDmg,
            aoeRadius: p.radius || 7,
          });
        } else {
          soundEngine.playAbility('blink');
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.2, color, 0.42, elem);
          unit.pos.x = dest.x;
          unit.pos.z = dest.z;
          resolveCircleCollisions(unit.pos, 0.75, this.walls);
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.8, color, 0.55, elem);
          if (shieldAmt) {
            unit.shield = (unit.shield || 0) + shieldAmt;
            unit.shieldUntil = now + 5.0;
          }
          if (aoeDmg) {
            this._hitEnemyUnitsInRadius(unit, unit.pos.x, unit.pos.z, p.radius || 7, aoeDmg, 'magic', { cc: 'blind', ccDur: 1.4 });
          }
        }
        break;
      }

      case 'anchor_tp':
      case 'recall_beacon': {
        soundEngine.playAbility('generic');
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
        } else {
          ax = unit.pos.x + dir.x * 2.0;
          az = unit.pos.z + dir.z * 2.0;
        }
        const mesh = this.vfx.createThrownOrb(elem, color);
        mesh.position.set(ax, 1.0, az);
        this.game.scene.add(mesh);
        this.anchors.set(`${unit.id}_${slotKey}`, {
          x: ax, z: az, until: now + (p.duration || 12),
          moving: isMoving, dirX: dir.x, dirZ: dir.z, speed: p.speed || 10,
          tpDelay: p.tpDelay || 0, tpDarkness: !!p.tpDarkness, tpGold: !!p.tpGold, tpTint: p.tpTint || '',
          aoedmg: p.aoedmg ? dmg : 0,
          color, mesh,
          shield: p.shield ? p.shield + (p.shieldPerRank || 0) * (effRank - 1) : 0,
          healOnReturn: p.healOnReturn || 0,
        });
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
        soundEngine.playAbility('generic');
        const count = ab.kind === 'multi_smoke' ? (p.count || 2) : 1;
        const r = p.radius || 6.0;
        const spawnSmokeAt = (lx, lz) => {
          const dur = p.duration || 10;
          for (let i = 0; i < count; i++) {
            const sx = lx + (i === 0 ? 0 : (Math.random() - 0.5) * 9);
            const sz = lz + (i === 0 ? 0 : (Math.random() - 0.5) * 9);
            const mesh = this.vfx.createElementalSmoke(elem, r, color, unit.agent?.id);
            mesh.position.set(sx, 0, sz);
            mesh.scale.set(0.15, 0.15, 0.15);
            this.game.scene.add(mesh);
            this.vfx.trackAnimatedGroup(mesh);
            this.smokes.push({
              x: sx, z: sz, radius: r,
              createdAt: this.game.time,
              duration: dur,
              until: this.game.time + dur,
              mesh, owner: unit, dmgPerSec: p.dmgPerSec || 0, apRatio: p.apRatio || 0, cc: p.cc,
              blockBullets: !!p.blockBullets, nextTick: this.game.time + 0.5,
            });
          }
          this._spawnRingVfx(lx, 0, lz, r * 0.65, color, 0.45, elem);
        };
        if (p.shieldSelf) {
          unit.shield = (unit.shield || 0) + p.shieldSelf;
          unit.shieldUntil = now + 5.0;
        }
        if ((p.range || 0) <= 10) {
          spawnSmokeAt(tgt.x, tgt.z);
        } else {
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, spawnSmokeAt, { reticleRadius: r * 0.6 });
        }
        break;
      }

      case 'wall': {
        soundEngine.playAbility('generic');
        const w = p.width || 14;
        const h = p.height || 4.8;
        const yawSnap = unit.yaw;
        if (p.twinWalls) {
          const ux = -Math.sin(yawSnap);
          const uz = -Math.cos(yawSnap);
          const rx = Math.cos(yawSnap);
          const rz = -Math.sin(yawSnap);
          const dur = p.duration || 6;
          for (const side of [-1.6, 1.6]) {
            const ox = unit.pos.x + rx * side;
            const oz = unit.pos.z + rz * side;
            const cx = ox + ux * (w * 0.5);
            const cz = oz + uz * (w * 0.5);
            const mesh = this.vfx.createElementalWall(elem, w, h, color, unit.agent?.id, { alongZ: true });
            mesh.position.set(ox, 0, oz);
            mesh.rotation.y = yawSnap;
            mesh.scale.set(1, 0.08, 1);
            this.game.scene.add(mesh);
            this.vfx.trackAnimatedGroup(mesh);
            this.walls.push({
              x: cx, z: cz, width: w, yaw: -Math.PI / 2 - yawSnap,
              solid: !!p.solid, blockBullets: p.blockBullets !== false,
              hp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
            maxHp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
              createdAt: now, duration: dur, until: now + dur,
              mesh, owner: unit, dmgPerSec: p.dmgPerSec || 0, apRatio: p.apRatio || 0,
              moving: false, nextTick: now + 0.5,
            });
          }
          this._spawnRingVfx(unit.pos.x + ux * 3, 0, unit.pos.z + uz * 3, 4.0, color, 0.45, elem);
          break;
        }
        const deployWall = (lx, lz) => {
          const dur = p.duration || 7;
          const mesh = this.vfx.createElementalWall(elem, w, h, color, unit.agent?.id);
          mesh.position.set(lx, 0, lz);
          mesh.rotation.y = yawSnap;
          mesh.scale.set(1, 0.08, 1);
          this.game.scene.add(mesh);
          this.vfx.trackAnimatedGroup(mesh);
          this._spawnRingVfx(lx, 0, lz, Math.min(6, w * 0.35), color, 0.45, elem);
          this.walls.push({
            x: lx, z: lz, width: w, yaw: yawSnap,
            solid: !!p.solid, blockBullets: !!p.blockBullets,
            hp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
            maxHp: (p.hp || 9999) + (p.hpPerRank || 0) * (effRank - 1),
            createdAt: this.game.time,
            duration: dur,
            until: this.game.time + dur, mesh, owner: unit,
            dmgPerSec: p.dmgPerSec || 0, apRatio: p.apRatio || 0,
            moving: !!p.moving, speed: p.speed || 0, dirX: dir.x, dirZ: dir.z,
            healSelf: !!p.healSelf, nextTick: this.game.time + 0.5,
          });
        };
        if (unit.agent.id === 'harbor') {
          unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * 0.05));
        }
        // All walls deploy directly onto the ground rectangle preview (no parabolic throw)
        deployWall(tgt.x, tgt.z);
        break;
      }

      case 'deadlock_wall': {
        soundEngine.playAbility('wall');
        const w = p.width || 14;
        const h = p.height || 5.0;
        const dur = p.duration || 9.0;
        const yawSnap = unit.yaw;
        const mesh = this.vfx.createDeadlockBarrierMesh(w, h);
        mesh.position.set(tgt.x, 0, tgt.z);
        mesh.rotation.y = yawSnap;
        this.game.scene.add(mesh);
        this._spawnRingVfx(tgt.x, 0.2, tgt.z, 3.5, 0x38bdf8, 0.5, 'electric');
        this.walls.push({
          x: tgt.x,
          z: tgt.z,
          width: w,
          yaw: yawSnap,
          solid: true,
          blockBullets: true,
          hp: (p.hp || 800) + (p.hpPerRank || 500) * (effRank - 1),
          maxHp: (p.hp || 800) + (p.hpPerRank || 500) * (effRank - 1),
          createdAt: now,
          duration: dur,
          until: now + dur,
          mesh,
          owner: unit,
          dmgPerSec: 0,
          apRatio: 0,
          moving: false,
          nextTick: now + 0.5,
        });
        break;
      }

      case 'chamber_q': {
        soundEngine.playAbility('generic');
        if (unit.chamberQActive) {
          this.game.unequipChamberHeadhunter?.(unit);
        } else {
          if (unit.chamberUlt?.active) this.game.unequipChamberTourDeForce?.(unit, true);
          this.game.equipChamberHeadhunter?.(unit);
        }
        break;
      }

      case 'neon_sprint': {
        if (unit.neonUltUntil > now) break;
        unit.neonSprintActive = !unit.neonSprintActive;
        soundEngine.playAbility('dash');
        recalcStats(unit);
        if (unit.neonSprintActive) {
          this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.6, color, 0.45, elem);
        }
        break;
      }

      case 'neon_overdrive': {
        soundEngine.playAbility('flash');
        const dur = p.duration || 12;
        unit.mp = unit.maxMp || 100;
        unit.energy = unit.mp;
        unit.neonSprintActive = true;
        unit.neonUltUntil = now + dur;
        unit.neonUltAmmo = p.maxAmmo || 40;
        unit.neonUltMaxAmmo = p.maxAmmo || 40;
        unit.neonUltReloadUntil = 0;
        unit.equippedAbility = null;
        recalcStats(unit);
        this.game.equipNeonUltHands?.(unit);
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 4.2, color, 0.65, elem);
        if (unit.isLocalPlayer) {
          this.game.hud?.showAnnouncement('OVERDRIVE!', '40 đạn tia laze tay phải (12s) — Giữ chuột trái để bắn!', unit.agent, null);
        }
        break;
      }

      case 'yoru_ult': {
        soundEngine.playAbility('generic');
        const castDelay = p.castDelay || 1.5;
        const dur = p.duration || 12.0;
        unit.equippedAbility = null;
        if (unit.isLocalPlayer) {
          this.game.triggerFirstPersonAbilityAnim?.('yoru_mask', color, { duration: castDelay });
        }
        this.delayedCasts.push({
          executeAt: now + castDelay,
          onExecute: () => {
            if (!unit.alive) return;
            const tNow = this.game.time;
            unit.yoruUltUntil = tNow + dur;
            unit.skillStealthUntil = Math.max(unit.skillStealthUntil || 0, tNow + dur);
            unit.invulnUntil = Math.max(unit.invulnUntil || 0, tNow + dur);
            unit.immuneCCUntil = Math.max(unit.immuneCCUntil || 0, tNow + dur);
            unit.blindUntil = 0;
            unit.stunUntil = 0;
            unit.buffs.push({ msBoost: p.msBoost || 0.45, until: tNow + dur });
            recalcStats(unit);
            this._spawnRingVfx(unit.pos.x, 0.5, unit.pos.z, 3.2, 0x1d4ed8, 0.55, 'shadow');
            soundEngine.playAbility('blink');
          },
        });
        break;
      }

      case 'raze_ult': {
        soundEngine.playAbility('generic');
        unit.razeUlt = { active: true, ammo: 1, dmg, radius: p.radius || 8.0, range: p.range || 45, color };
        this.game.equipRazeShowstopper?.(unit);
        break;
      }

      case 'jett_ult': {
        soundEngine.playAbility('slash');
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
        soundEngine.playAbility('smoke');
        const rad = p.radius || 2.5;
        const range = p.range || 10.0;
        const flatLen = Math.hypot(dir.x, dir.z) || 1;
        const ux = dir.x / flatLen;
        const uz = dir.z / flatLen;
        const endPos = new THREE.Vector3(unit.pos.x + ux * range, 1.3, unit.pos.z + uz * range);
        this._spawnBeamVfx(new THREE.Vector3(unit.pos.x, 1.3, unit.pos.z), endPos, 0x4c1d95, rad * 0.72, 0.65, 'shadow');
        for (const t of this.game.getEnemyTargets(unit.team)) {
          if (!t.alive) continue;
          const vx = t.pos.x - unit.pos.x;
          const vz = t.pos.z - unit.pos.z;
          const proj = vx * ux + vz * uz;
          if (proj >= 0 && proj <= range + rad) {
            const perp = Math.abs(vx * (-uz) + vz * ux);
            if (perp <= rad + (t.radius || 0.7)) {
              const res = applyDamage(unit, t, dmg, 'magic', {});
              this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed);
              this._applyCC(unit, t, 'blind', 2.4);
            }
          }
        }
        break;
      }

      case 'waylay_q': {
        soundEngine.playAbility('dash');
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
            windTrail: true, is3D: true, dmg: 0, dmgType: 'magic', color, elem,
            hitSet: new Set(), nextTrailAt: 0,
          });
        };
        launch3D(d3, dist);
        if (isDouble) {
          unit.hoverUntil = now + (p.doubleDelay || 0.7);
          this.delayedCasts.push({
            executeAt: now + (p.doubleDelay || 0.7),
            onExecute: () => {
              if (!unit.alive) return;
              unit.hoverUntil = 0;
              const newDir = this._forwardDir(unit).normalize();
              soundEngine.playAbility('dash');
              launch3D(newDir, dist);
            },
          });
        }
        break;
      }

      case 'reyna_leer': {
        soundEngine.playAbility('flash');
        const dist = p.range || 4.0;
        const ex = unit.pos.x + dir.x * dist;
        const ey = Math.max(1.8, unit.pos.y + 1.85 + dir.y * dist * 0.6);
        const ez = unit.pos.z + dir.z * dist;
        const eyeMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.42, 16, 14),
          new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0xc084fc, emissiveIntensity: 1.4, roughness: 0.2 })
        );
        eyeMesh.position.set(ex, ey, ez);
        this.game.scene.add(eyeMesh);
        this.reynaEyes.push({
          id: `reyna_eye_${Date.now()}`,
          owner: unit, team: unit.team, isReynaEye: true, alive: true,
          hp: p.hp || 2, maxHp: p.hp || 2, armor: 0, mr: 0,
          radius: 0.55, hitRadius: 0.75, hitHeight: 0.9,
          pos: eyeMesh.position, mesh: eyeMesh, until: now + (p.duration || 2.0), blindRadius: p.blindRadius || 15.0,
        });
        break;
      }

      case 'sage_heal': {
        soundEngine.playAbility('heal');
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
        this._spawnRingVfx(target.pos.x, 0.3, target.pos.z, 2.4, 0x22c55e, 0.55, 'heal');
        break;
      }

      case 'skye_heal': {
        soundEngine.playAbility('heal');
        const dur = p.maxChannel || 5.0;
        const rad = p.radius || 4.0;
        const totalHps = 55 + 15 * (effRank - 1) + 0.35 * (unit.stats?.ap || 0);
        unit.skyeHealChannel = { until: now + dur, radius: rad, hps: totalHps, nextTick: now };
        this._spawnRingVfx(unit.pos.x, 0.2, unit.pos.z, rad, 0x4ade80, 0.6, 'heal');
        break;
      }

      case 'gekko_dizzy':
      case 'fade_haunt': {
        const isFade = ab.kind === 'fade_haunt';
        soundEngine.playAbility('generic');
        const dist = p.range || (isFade ? 8.0 : 5.0);
        const ex = unit.pos.x + dir.x * dist;
        const ey = Math.max(1.8, unit.pos.y + 2.1);
        const ez = unit.pos.z + dir.z * dist;
        const orb = this.vfx.createThrownOrb(elem, color);
        orb.position.set(ex, ey, ez);
        this.game.scene.add(orb);
        this.delayedCasts.push({
          executeAt: now + (p.delay || 0.5),
          onExecute: () => {
            this._disposeObject(orb);
            const r = isFade ? (p.revealRadius || 16.0) : (p.radius || 16.0);
            if (!isFade) soundEngine.playAbility('flash');
            this._spawnRingVfx(ex, 0.5, ez, r, color, 0.6, elem);
            for (const t of this.game.getEnemyTargets(unit.team)) {
              if (!t.alive || (!t.isChampion && !t.isDummy)) continue;
              if (!isFade && (t.yoruUltUntil || 0) > this.game.time) continue;
              if (Math.hypot(t.pos.x - ex, t.pos.z - ez) <= r) {
                if (isFade) {
                  t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + 5.0);
                  t.sovaGlowUntil = Math.max(t.sovaGlowUntil || 0, this.game.time + 5.0);
                } else {
                  if (dmg > 0) {
                    const res = applyDamage(unit, t, dmg, p.dmgType || 'magic', {});
                    if (res.dealt > 0) this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed, false, { dmgType: p.dmgType || 'magic' });
                  }
                  this._applyCC(unit, t, 'blind', p.ccDur || 1.8);
                  this._spawnBeamVfx(new THREE.Vector3(ex, ey, ez), new THREE.Vector3(t.pos.x, 1.4, t.pos.z), 0x38bdf8, 0.14, 0.3, 'water');
                }
              }
            }
          },
        });
        break;
      }

      case 'fade_nightfall': {
        soundEngine.playAbility('generic');
        const flatLen = Math.hypot(dir.x, dir.z) || 1;
        const ux = dir.x / flatLen;
        const uz = dir.z / flatLen;
        const warnMesh = this.vfx.createLandingReticle(unit.pos.x + ux * 14, unit.pos.z + uz * 14, 4.0, 0x312e81);
        this.delayedCasts.push({
          executeAt: now + (p.castDelay || 1.0),
          onExecute: () => {
            this._disposeObject(warnMesh);
            soundEngine.playAbility('explosion');
            const waveMesh = new THREE.Mesh(
              new THREE.BoxGeometry((p.radius || 4.0) * 2, 2.2, 1.8),
              new THREE.MeshBasicMaterial({ color: 0x1e1b4b, transparent: true, opacity: 0.82 })
            );
            waveMesh.position.set(unit.pos.x, 1.1, unit.pos.z);
            waveMesh.rotation.y = Math.atan2(ux, uz);
            this.game.scene.add(waveMesh);
            this.movingWaves.push({
              owner: unit, team: unit.team, x: unit.pos.x, z: unit.pos.z,
              ux, uz, speed: p.speed || 6.0, dist: 0, maxRange: p.range || 28,
              halfWidth: p.radius || 4.0, dmg, ccDur: p.ccDur || 6.0,
              hitSet: new Set(), mesh: waveMesh,
            });
          },
        });
        break;
      }

      case 'kj_turret': {
        soundEngine.playAbility('generic');
        const flip = opts.turretFlip ? Math.PI : 0;
        const tYaw = Math.atan2(-Math.sin(unit.yaw || 0), -Math.cos(unit.yaw || 0)) + flip;
        const mesh = createKilljoyTurretMesh(false);
        mesh.position.set(tgt.x, 0, tgt.z);
        mesh.rotation.y = tYaw;
        this.game.scene.add(mesh);
        this.deployables.push({
          kind: 'kj_turret', owner: unit, team: unit.team, x: tgt.x, z: tgt.z,
          yaw: tYaw, range: p.range || 14.0, cosHalfCone: Math.cos(((p.coneDeg || 150) * 0.5) * Math.PI / 180),
          dmg: (p.dmg || 22) + (p.dmgPerRank || 6) * (effRank - 1) + (p.apRatio || 0.2) * (unit.stats?.ap || 0),
          nextFire: now + 0.4, interval: 1 / (p.fireRate || 3.0),
          until: now + (p.duration || 22), mesh, color,
        });
        break;
      }

      case 'steve_rod': {
        soundEngine.playAbility('generic');
        if (unit.steveRodActive) this.game.unequipSteveSpecial?.(unit);
        else this.game.equipSteveRod?.(unit);
        break;
      }

      case 'steve_shield': {
        soundEngine.playAbility('generic');
        const dur = p.duration || 10.0;
        unit.steveShieldUntil = now + dur;
        unit.steveShieldEndHealPct = p.endHealPct || 0.10;
        unit.steveShieldReduce = p.dmgReduce || 0.30;
        this.game.attachSteveShield?.(unit, true);
        break;
      }

      case 'steve_apple': {
        soundEngine.playAbility('generic');
        if (unit.steveAppleActive) this.game.unequipSteveSpecial?.(unit);
        else this.game.equipSteveApple?.(unit, p);
        break;
      }

      case 'steve_ult': {
        soundEngine.playAbility('heal');
        const dur = p.duration || 20.0;
        const adPct = (p.adPct || 0.20) + (p.adPctPerRank || 0.025) * (effRank - 1);
        const resist = (p.resistFlat || 30) + (p.resistPerRank || 15) * (effRank - 1);
        const regenPct = (p.regenPct || 0.015) + (p.regenPctPerRank || 0.003) * (effRank - 1);
        const bonusHp = Math.round(unit.maxHp * (p.maxHpPct || 0.30));
        unit.steveUltUntil = now + dur;
        unit.steveUltRegenPct = regenPct;
        unit.steveUltBonusHp = bonusHp;
        unit.maxHp += bonusHp;
        unit.hp = Math.min(unit.maxHp, unit.hp + bonusHp);
        unit.buffs.push({ adPct, msFlat: p.msFlat || 30, armor: resist, mr: resist, until: now + dur });
        recalcStats(unit);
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
        const detonateFlash = (lx, lz) => {
          soundEngine.playAbility('flash');
          if (p.blackShockwave) {
            this.vfx.spawnBlackShockwave(lx, lz, rad);
          } else {
            this._spawnRingVfx(lx, 0.8, lz, rad, color, 0.6, elem);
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
        }
        if (ab.kind === 'flash' && !p.decoy) {
          soundEngine.playAbility('generic');
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, detonateFlash, { reticleRadius: rad * 0.55, bounceOnWall: !!p.bounceOnWall });
        } else {
          detonateFlash(tgt.x, tgt.z);
        }
        break;
      }

      case 'line_cc': {
        const range = p.range || 24;
        const width = p.width || 5.0;
        const flatLen = Math.hypot(dir.x, dir.z) || 1;
        const ux = dir.x / flatLen;
        const uz = dir.z / flatLen;
        const ox = unit.pos.x;
        const oz = unit.pos.z;

        const executeLineCC = () => {
          soundEngine.playAbility(p.tripleClaw ? 'generic' : 'explosion');
          if (p.tripleClaw) {
            this.vfx.spawnWhiteTripleClawSlash(unit.pos, unit.yaw, range);
          } else {
            const endPos = new THREE.Vector3(ox + ux * range, 1.0, oz + uz * range);
            this._spawnBeamVfx(new THREE.Vector3(ox, 1.0, oz), endPos, color, width * 0.32, 0.48, elem);
            for (let k = 1; k <= 4; k++) {
              const sx = ox + ux * (range * (k / 4.2));
              const sz = oz + uz * (range * (k / 4.2));
              this.vfx.spawnImpactBurst(sx, 0.2, sz, width * 0.65, elem, color, 0.45);
            }
          }
          const tNow = this.game.time;
          for (const t of this.game.getEnemyTargets(unit.team)) {
            if (!t.alive) continue;
            const vx = t.pos.x - ox;
            const vz = t.pos.z - oz;
            const proj = vx * ux + vz * uz;
            if (proj >= 0 && proj <= range) {
              const perp = Math.abs(vx * (-uz) + vz * ux);
              if (perp <= width * 0.5 + (t.radius || 0.7)) {
                const res = applyDamage(unit, t, dmg, p.dmgType || 'magic', {});
                this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed);
                if (p.cc) this._applyCC(unit, t, p.cc, p.ccDur || 2.0);
                if (p.reveal && t.isChampion) t.revealedUntil = Math.max(t.revealedUntil || 0, tNow + 5.0);
                if (p.knockback && t.isChampion) {
                  t.pos.x += ux * 5.0;
                  t.pos.z += uz * 5.0;
                  resolveCircleCollisions(t.pos, 0.75, this.walls);
                }
              }
            }
          }
          if (p.msBoost || p.selfBuffArmor || p.asBoost) {
            unit.buffs.push({
              msBoost: p.msBoost || 0,
              armorBonus: p.selfBuffArmor || 0,
              asBoost: p.asBoost || 0,
              until: tNow + (p.duration || 4.0),
            });
            recalcStats(unit);
          }
        };

        if (p.castDelay && p.castDelay > 0) {
          soundEngine.playAbility('generic');
          const warnGrp = new THREE.Group();
          const planeGeo = new THREE.PlaneGeometry(width, range);
          const warnFill = new THREE.Mesh(
            planeGeo,
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
          );
          warnFill.rotation.x = -Math.PI / 2;
          const warnEdge = new THREE.LineSegments(
            new THREE.EdgesGeometry(planeGeo),
            new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 })
          );
          warnEdge.rotation.x = -Math.PI / 2;
          warnGrp.add(warnFill, warnEdge);
          warnGrp.position.set(ox + ux * (range * 0.5), 0.14, oz + uz * (range * 0.5));
          warnGrp.rotation.y = Math.atan2(ux, uz);
          this.game.scene.add(warnGrp);
          this.delayedCasts.push({
            executeAt: now + p.castDelay,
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
        soundEngine.playAbility('explosion');
        const strike = this.tejoStrikes.get(unit.id);
        let ox, oz, ux, uz;
        if (strike && !unit.isBot) {
          ox = strike.ox;
          oz = strike.oz;
          this._disposeObject(strike.beaconMesh);
          this.tejoStrikes.delete(unit.id);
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
        for (let i = 0; i < waves; i++) {
          const mx = Math.max(-114, Math.min(114, ox + ux * (i * stepDist)));
          const mz = Math.max(-114, Math.min(114, oz + uz * (i * stepDist)));
          this.vfx.spawnSkyMissile(mx, mz, color, i * 0.22, wRad, (ix, iz) => {
            soundEngine.playAbility('explosion');
            this._hitEnemyUnitsInRadius(unit, ix, iz, wRad, dmg * 0.65, p.dmgType || 'magic', {
              cc: p.cc || 'stun',
              ccDur: p.ccDur || 2.0,
            });
          });
        }
        if (unit.isLocalPlayer) {
          this.game.hud?.showAnnouncement('ARMAGEDDON — KHAI HỎA!', 'Chuỗi tên lửa oanh tạc đang trút xuống!', unit.agent, null);
        }
        break;
      }

      case 'beam':
      case 'sniper_shot': {
        soundEngine.playShot('phantom');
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
          if (p.reveal && hit.target.isChampion) hit.target.revealedUntil = now + 5.0;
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
          unit.buffs.push({ msBoost: p.msBoost, until: now + (p.duration || 4.0) });
          recalcStats(unit);
        }
        break;
      }

      case 'knives': {
        soundEngine.playAbility('dash');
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
        soundEngine.playAbility('generic');
        const isThrownProj = ab.kind === 'projectile_aoe' && (p.speed || 32) <= 38;
        if (isThrownProj) {
          const rad = p.radius || 5.0;
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, (lx, lz) => {
            soundEngine.playAbility('explosion');
            this._hitEnemyUnitsInRadius(unit, lx, lz, rad, dmg, p.dmgType || 'magic', {
              cc: p.cc, ccDur: p.ccDur || 1.8, pullCenter: !!p.pullCenter, knockback: !!p.knockback,
            });
            this._spawnRingVfx(lx, 0, lz, rad, color, 0.55, elem);
            if (p.cluster) {
              const cCount = p.clusterCount || 4;
              const cDelay = p.clusterDelay || 0.7;
              const cDmg = dmg * (p.clusterDmgRatio || 0.125);
              for (let c = 0; c < cCount; c++) {
                const ang = (c / cCount) * Math.PI * 2 + 0.4;
                const cx = lx + Math.cos(ang) * 2.8;
                const cz = lz + Math.sin(ang) * 2.8;
                this.delayedCasts.push({
                  executeAt: this.game.time + cDelay,
                  onExecute: () => {
                    soundEngine.playAbility('explosion');
                    this._hitEnemyUnitsInRadius(unit, cx, cz, rad * 0.6, cDmg, p.dmgType || 'magic', {});
                    this._spawnRingVfx(cx, 0.2, cz, rad * 0.6, 0xfacc15, 0.4, 'fire');
                  },
                });
              }
            }
          }, { reticleRadius: rad * 0.65, detonateOnHit: true });
        } else {
          const mesh = this.vfx.createThrownOrb(elem, color);
          mesh.position.set(unit.pos.x, 1.4, unit.pos.z);
          this.game.scene.add(mesh);
          this.projectiles.push({
            owner: unit, team: unit.team, x: unit.pos.x, y: 1.4, z: unit.pos.z,
            vx: dir.x * (p.speed || 32), vy: dir.y * (p.speed || 32), vz: dir.z * (p.speed || 32),
            dist: 0, maxRange: p.range || 28,
            radius: p.radius || 5.0, dmg, dmgType: p.dmgType || 'magic',
            cc: p.cc, ccDur: p.ccDur || 1.8,
            isHook: ab.kind === 'hook', pullCenter: !!p.pullCenter,
            knockback: !!p.knockback, tntExplosion: !!p.tntExplosion,
            element: elem, color, mesh,
          });
        }
        break;
      }

      case 'seeker':
      case 'multi_seeker': {
        soundEngine.playAbility('generic');
        const count = ab.kind === 'multi_seeker' ? (p.count || 3) : 1;
        const globalSeek = !!p.globalSeek;
        const enemies = this.game.getEnemyTargets(unit.team).filter((t) => t.alive && (t.isChampion || t.isDummy) && !(t.yoruUltUntil > now));
        const fallback = enemies.length ? enemies : this.game.getEnemyTargets(unit.team).filter((t) => t.alive);
        const aimX = -Math.sin(unit.yaw || 0);
        const aimZ = -Math.cos(unit.yaw || 0);
        const spd = (p.speed || 15) * (opts.charge01 !== undefined ? (0.65 + 0.65 * Math.max(0.2, opts.charge01)) : 1.0);
        const spawnY = p.flying ? 1.85 : 0.25;

        if (p.petType === 'boombot') {
          const spawnX = unit.pos.x + aimX * 1.25;
          const spawnZ = unit.pos.z + aimZ * 1.25;
          const detectRange = Math.max(8.0, p.detectRange || 8.0);
          const mesh = this.vfx.createPetMesh('boombot', color, { showCone: !!unit.isLocalPlayer, detectRange });
          mesh.position.set(spawnX, 0, spawnZ);
          mesh.rotation.y = Math.atan2(aimX, aimZ);
          this.game.scene.add(mesh);
          loadRazeBoombotMesh()
            .then((botMesh) => {
              if (mesh.userData.fallback) mesh.userData.fallback.visible = false;
              mesh.userData.wheels = [];
              mesh.userData.spinner = null;
              mesh.add(botMesh);
            })
            .catch(() => {});
          this.boomBots.push({
            id: `boombot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            owner: unit,
            team: unit.team,
            isBoomBot: true,
            alive: true,
            hp: 250,
            maxHp: 250,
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
            maxRange: p.range || 32,
            detectRange,
            chaseSpeedMult: p.chaseSpeedMult || 1.15,
            explodeDelay: p.explodeDelay || 0.5,
            jumpHeight: p.jumpHeight || 1.0,
            explodeRadius: p.explodeRadius || 1.0,
            dmg,
            element: elem,
            color,
            homingTarget: null,
            bounceWalls: true,
            bouncesLeft: 3,
            detonating: false,
            detonateElapsed: 0,
            animPhase: 0,
          });
          break;
        }

        if (p.petType === 'yoru_clone') {
          const spawnX = unit.pos.x + aimX * 1.25;
          const spawnZ = unit.pos.z + aimZ * 1.25;
          const isAllyView = unit.team === this.game.localPlayer?.team;
          const mesh = createChampionMesh(AGENT_MAP.yoru, unit.team, {
            hologramColor: isAllyView ? 0x38bdf8 : null,
            showWeapon: !isAllyView,
          });
          mesh.userData.isAllyHologram = isAllyView;
          mesh.position.set(spawnX, 0, spawnZ);
          mesh.rotation.y = Math.atan2(aimX, aimZ);
          this.game.scene.add(mesh);
          this.yoruClones.push({
            id: `yoru_clone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            owner: unit,
            team: unit.team,
            isYoruClone: true,
            alive: true,
            hp: 150,
            maxHp: 150,
            armor: 0,
            mr: 0,
            radius: 0.75,
            hitRadius: 0.95,
            hitHeight: 2.15,
            pos: mesh.position,
            mesh,
            vx: aimX * spd,
            vz: aimZ * spd,
            speed: spd,
            dist: 0,
            maxRange: p.range || 30,
            dmg,
            radiusDmg: p.radius || 7.5,
            ccDur: p.ccDur || 2.0,
            color: color || 0x38bdf8,
          });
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
          this.projectiles.push({
            owner: unit, team: unit.team,
            x: spawnX, y: spawnY, z: spawnZ,
            vx: fx * spd, vy: 0, vz: fz * spd,
            dist: 0, maxRange: (p.range || 30) * (opts.charge01 !== undefined ? (0.65 + 0.5 * Math.max(0.2, opts.charge01)) : 1.0), speed: spd,
            homingTarget: target,
            globalSeek,
            detectRange: Math.max(8.0, p.detectRange || 8.0),
            isPet: !!p.petType,
            petType: p.petType || null,
            flying: !!p.flying,
            pierceOnce: p.petType === 'owl_drone',
            glowDur: p.glowDur || (p.petType === 'owl_drone' ? 3.0 : 0),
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
        break;
      }

      case 'zone_dot':
      case 'zone_cc':
      case 'zone_buff': {
        const zx = p.range === 0 ? unit.pos.x : tgt.x;
        const zz = p.range === 0 ? unit.pos.z : tgt.z;
        const rad = p.radius || 5.5;
        const dur = p.duration || 4.0;
        const ticks = p.ticks || Math.max(1, Math.round(dur * 2));
        const healAllies = p.healAllies ? p.healAllies + (p.healAlliesPerRank || 0) * (effRank - 1) : 0;
        const zoneElem = p.element || elem;
        const deployZone = (lx, lz) => {
          soundEngine.playAbility(ab.kind === 'zone_dot' ? 'explosion' : 'generic');
          const zm = this.vfx.createElementalZone(zoneElem, rad, color, { pillar: !!p.pillar, pulseStyle: p.pulseStyle });
          zm.position.set(lx, 0, lz);
          if (p.fpProp === 'miks_grenade') {
            loadMiksGrenadeMesh().then((gMesh) => zm.add(gMesh)).catch(() => {});
          }
          this.game.scene.add(zm);
          this.vfx.trackAnimatedGroup(zm);
          this._spawnRingVfx(lx, 0, lz, rad * 0.85, color, 0.55, zoneElem);
          if (p.pulseStyle === 'stim_beacon') {
            this.vfx.spawnDashWindTrail(new THREE.Vector3(lx, 0.5, lz), 0, -1, 0xfacc15);
          }
          this.zones.push({
            x: lx, z: lz, radius: rad, until: this.game.time + dur,
            nextTick: this.game.time + 0.05, interval: dur / ticks,
            dmgPerTick: p.finaleExplosion ? (dmg * 0.35) / ticks : dmg / ticks,
            finaleDmg: p.finaleExplosion ? dmg * 0.65 : 0,
            dmgType: p.dmgType || 'magic',
            cc: p.cc, ccDur: p.ccDur || 1.5,
            pullCenter: !!p.pullCenter, healSelf: !!p.healSelf,
            healAllies,
            pulseExplosion: !!p.pulseExplosion,
            finaleExplosion: !!p.finaleExplosion,
            tickCount: 0,
            totalTicks: ticks,
            element: elem,
            color,
            isBuffZone: ab.kind === 'zone_buff',
            asBoost: p.asBoost || 0, msBoost: p.msBoost || 0,
            smokeEffect: !!p.smokeEffect,
            owner: unit, mesh: zm,
          });
          if (p.smokeEffect) {
            const dome = this.vfx.createElementalSmoke(elem, rad, color);
            dome.position.set(lx, 0, lz);
            this.game.scene.add(dome);
            this.smokes.push({
              x: lx, z: lz, radius: rad, until: this.game.time + dur,
              mesh: dome, owner: unit, dmgPerSec: 0, apRatio: 0, blockBullets: false, nextTick: this.game.time + 99,
            });
            unit.buffs.push({ asBoost: 0.25, until: this.game.time + dur });
            recalcStats(unit);
          }
        };

        if (p.pillar && unit.agent.id === 'tejo') {
          // Tejo Guided Salvo: 2 guided missiles rain down from the sky
          soundEngine.playAbility('generic');
          for (let m = 0; m < 2; m++) {
            const mx = zx + (m === 0 ? -1.4 : 1.4);
            const mz = zz + (m === 0 ? -1.4 : 1.4);
            this.vfx.spawnSkyMissile(mx, mz, color, m * 0.28, rad * 0.85, () => {
              if (m === 0) deployZone(zx, zz);
            });
          }
        } else if (p.castDelay && p.castDelay > 0) {
          soundEngine.playAbility('generic');
          const warnGrp = new THREE.Group();
          const warnDisc = new THREE.Mesh(
            new THREE.CircleGeometry(rad, 40),
            new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
          );
          warnDisc.rotation.x = -Math.PI / 2;
          warnDisc.position.set(zx, 0.12, zz);
          const warnRing = this.vfx.createLandingReticle(zx, zz, rad, 0xef4444);
          warnGrp.add(warnDisc, warnRing);
          this.game.scene.add(warnGrp);
          this.delayedCasts.push({
            executeAt: now + p.castDelay,
            onExecute: () => {
              this._disposeObject(warnGrp);
              if (unit.alive) deployZone(zx, zz);
            },
          });
        } else if ((p.range || 0) > 0 && !p.pillar) {
          soundEngine.playAbility('generic');
          this._launchParabolicThrow(unit, zx, zz, zoneElem, color, deployZone, { reticleRadius: rad * 0.65 });
        } else {
          deployZone(zx, zz);
        }
        break;
      }

      case 'deploy_trap':
      case 'deploy_turret':
      case 'deploy_interceptor': {
        soundEngine.playAbility('generic');
        const deployObj = (lx, lz) => {
          const mesh = this.vfx.createDeployableMesh(ab.kind, elem, color);
          mesh.position.set(lx, 0, lz);
          this.game.scene.add(mesh);
          this._spawnRingVfx(lx, 0, lz, 2.2, color, 0.35, elem);
          if (ab.kind === 'deploy_trap') {
            this.traps.push({
              owner: unit, team: unit.team, x: lx, z: lz,
              radius: p.radius || 5.5, dmg, cc: p.cc, ccDur: p.ccDur || 2.0,
              reveal: !!p.reveal, until: this.game.time + (p.duration || 25), element: elem, color, mesh,
            });
          } else {
            this.deployables.push({
              kind: ab.kind, owner: unit, team: unit.team,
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
        const triggerRecon = (rx, rz) => {
          soundEngine.playAbility('flash');
          this._spawnRingVfx(rx, 0, rz, rad, color, 0.72, elem);
          for (const t of this.game.getEnemyTargets(unit.team)) {
            if (!t.alive) continue;
            const d = Math.hypot(t.pos.x - rx, t.pos.z - rz);
            if (p.globalReveal || d <= rad) {
              if (t.isChampion) {
                t.revealedUntil = Math.max(t.revealedUntil || 0, this.game.time + (p.duration || 6.0));
                if (p.suppressDur) this._applyCC(unit, t, 'suppress', p.suppressDur);
              }
              if (dmg > 0 && (!p.globalReveal || d <= 20 || t.isChampion)) {
                const res = applyDamage(unit, t, dmg, 'magic', {});
                this.game.onUnitDamaged(unit, t, res.dealt, res.crit, res.killed);
              }
            }
          }
        };
        if (p.globalReveal || (p.range || 0) === 0) {
          triggerRecon(unit.pos.x, unit.pos.z);
        } else {
          soundEngine.playAbility('generic');
          this._launchParabolicThrow(unit, tgt.x, tgt.z, elem, color, triggerRecon, { reticleRadius: rad * 0.45 });
        }
        break;
      }

      case 'buff': {
        soundEngine.playAbility('heal');
        const dur = p.duration || 4.0;
        const healAmt = (p.heal || 0) + (p.healPerRank || 0) * (effRank - 1) + (p.healPct ? unit.maxHp * p.healPct : 0);
        if (healAmt > 0) unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(healAmt));
        if (p.shield) {
          unit.shield = (unit.shield || 0) + p.shield + (p.shieldPerRank || 0) * (effRank - 1);
          unit.shieldUntil = now + dur;
        }
        if (p.invuln) unit.invulnUntil = Math.max(unit.invulnUntil || 0, now + dur);
        if (p.immuneCC) unit.immuneCCUntil = Math.max(unit.immuneCCUntil || 0, now + dur);
        if (p.stealth) unit.skillStealthUntil = Math.max(unit.skillStealthUntil || 0, now + dur);
        if (unit.agent.id === 'yoru' && p.stealth && p.invuln) unit.yoruUltUntil = Math.max(unit.yoruUltUntil || 0, now + dur);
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
          this.vfx.spawnImpactBurst(unit.pos.x, 0.5, unit.pos.z, 5.5, 'shadow', 0xa855f7, 0.85);
          this.vfx.spawnElementalBeam(new THREE.Vector3(unit.pos.x, 0, unit.pos.z), new THREE.Vector3(unit.pos.x, 12, unit.pos.z), 'shadow', 0x22d3ee, 0.45, 0.7);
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
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 3.2, color, 0.55, elem);
        break;
      }

      case 'freddy_q_buff': {
        soundEngine.playAbility('generic');
        const dur = p.duration || 5.0;
        unit.freddyQUntil = now + dur;
        unit.freddyQBonusDmg = dmg;
        unit.freddyQRange = p.range || 6.2;
        unit.freddyQSlowDur = p.ccDur || 2.0;
        this._spawnRingVfx(unit.pos.x, 0.25, unit.pos.z, 2.8, 0xdc2626, 0.45, 'shadow');
        break;
      }

      case 'freddy_ult': {
        soundEngine.playAbility('flash');
        const rad = p.radius || 40.0;
        const dur = p.duration || 30.0;
        this.vfx.spawnBlackShockwave(unit.pos.x, unit.pos.z, rad);
        for (const t of this.game.getEnemyTargets(unit.team)) {
          if (!t.alive || (!t.isChampion && !t.isDummy)) continue;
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
        recalcStats(unit);
        break;
      }

      case 'heal_ally':
      case 'aoe_heal': {
        soundEngine.playAbility('heal');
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
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, ab.kind === 'aoe_heal' ? rad : 3.4, color, 0.65, elem);
        break;
      }

      case 'resurrect': {
        soundEngine.playAbility('heal');
        const deadAlly = this.game.champions.find((c) => c.team === unit.team && !c.alive);
        if (deadAlly) {
          this.game.respawnChampion(deadAlly, unit.pos.x + 2, unit.pos.z + 2);
          deadAlly.hp = Math.round(deadAlly.maxHp * (p.healPct || 0.7));
          deadAlly.shield = (deadAlly.shield || 0) + (p.shield || 300);
          deadAlly.shieldUntil = now + 5.0;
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
        this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 6.0, color, 0.75, elem);
        break;
      }

      case 'iso_duel': {
        soundEngine.playAbility('flash');
        const range = p.range || 32.0;
        const width = p.width || 20.0;
        const ux = -Math.sin(unit.yaw || 0);
        const uz = -Math.cos(unit.yaw || 0);
        const castX = unit.pos.x;
        const castZ = unit.pos.z;
        this.vfx.spawnIsoUltSweep?.(unit.pos, unit.yaw, width, range);
        this.delayedCasts.push({
          executeAt: now + 1.0,
          onExecute: () => {
            if (!unit.alive) return;
            const tNow = this.game.time;
            const enemy = this.game.champions
              .filter((c) => {
                if (c.team === unit.team || !c.alive) return false;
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
              return;
            }
            this.isoDuel = {
              caster: unit,
              target: enemy,
              until: tNow + (p.duration || 9.0),
              cOrig: { x: unit.pos.x, z: unit.pos.z },
              tOrig: { x: enemy.pos.x, z: enemy.pos.z },
            };
            unit.pos.set(-10, 85.4, 0);
            unit.yaw = -Math.PI / 2;
            enemy.pos.set(10, 85.4, 0);
            enemy.yaw = Math.PI / 2;
            unit.shield = (unit.shield || 0) + (p.shield || 150);
            unit.shieldUntil = tNow + 9.0;
            unit.buffs.push({ adBoost: p.adBoost || 0.2, until: tNow + 9.0 });
            if (unit.ammo !== undefined) unit.ammo = unit.maxAmmo;
            recalcStats(unit);
            this.game.hud?.showAnnouncement('KILL CONTRACT — ĐẤU TRƯỜNG 1V1', `${unit.agent.name} vs ${enemy.agent.name}`, unit.agent, enemy.agent);
          },
        });
        break;
      }
    }
    return true;
  }

  fireSovaUltShot(unit) {
    const su = unit?.sovaUlt;
    if (!su || !su.active || !unit.alive || su.shots <= 0) return false;
    const now = this.game.time;
    if (now < su.nextShotAt) return false;
    su.nextShotAt = now + 0.45;
    su.shots--;

    const dir = this._forwardDir(unit);
    const range = su.range || 70;
    const width = su.width || 3.5;
    const start = new THREE.Vector3(unit.pos.x, 1.5, unit.pos.z);
    const end = start.clone().addScaledVector(dir, range);
    this._spawnBeamVfx(start, end, su.color || 0x38bdf8, 0.58, 0.42, 'electric');
    soundEngine.playShot('phantom');

    const flatLen = Math.hypot(dir.x, dir.z) || 1;
    const ux = dir.x / flatLen;
    const uz = dir.z / flatLen;
    for (const t of this.game.getEnemyTargets(unit.team)) {
      if (!t.alive) continue;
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
          if (t.isChampion) t.revealedUntil = Math.max(t.revealedUntil || 0, now + 5.0);
          this._spawnRingVfx(t.pos.x, 0.8, t.pos.z, 2.2, su.color || 0x38bdf8, 0.35, 'electric');
        }
      }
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
    su.shots = 0;
    if (startCooldown && wasActive && su.slotKey) {
      unit.cooldowns[su.slotKey] = this.game.time + (su.cdDur || 75);
    }
    if (unit.equippedAbility?.isSovaUlt) {
      unit.equippedAbility = null;
    }
  }

  castSummonerSpell(unit, keySlot) {
    if (!unit.alive || unit.stasis) return false;
    const spellId = keySlot === 'F' ? unit.spellF : unit.spellG;
    const now = this.game.time;
    const cdKey = `spell_${keySlot}`;
    if ((unit.cooldowns[cdKey] || 0) > now) return false;

    const dir = this._forwardDir(unit);
    if (spellId === 'flash') {
      unit.cooldowns[cdKey] = now + 180;
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.0, 0xfacc15, 0.35);
      this._safeBlinkMove(unit, dir.x, dir.z, 14);
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.0, 0xfacc15, 0.45);
      soundEngine.playAbility('blink');
    } else if (spellId === 'ignite') {
      const enemy = this.game.getEnemyTargets(unit.team)
        .filter((t) => t.alive && t.isChampion && Math.hypot(t.pos.x - unit.pos.x, t.pos.z - unit.pos.z) <= 22)
        .sort((a, b) => Math.hypot(a.pos.x - unit.pos.x, a.pos.z - unit.pos.z) - Math.hypot(b.pos.x - unit.pos.x, b.pos.z - unit.pos.z))[0];
      if (!enemy) return false;
      unit.cooldowns[cdKey] = now + 120;
      enemy.burnDmg = 20 + unit.level * 4;
      enemy.burnUntil = now + 5.0;
      enemy.burnOwner = unit;
      enemy.grievousUntil = now + 5.0;
      soundEngine.playAbility('explosion');
    } else if (spellId === 'smite') {
      const mob = this.game.getEnemyTargets(unit.team)
        .filter((t) => t.alive && !t.isChampion && !t.isStructure && Math.hypot(t.pos.x - unit.pos.x, t.pos.z - unit.pos.z) <= 18)
        .sort((a, b) => Math.hypot(a.pos.x - unit.pos.x, a.pos.z - unit.pos.z) - Math.hypot(b.pos.x - unit.pos.x, b.pos.z - unit.pos.z))[0];
      if (!mob) return false;
      unit.cooldowns[cdKey] = now + 60;
      const smiteDmg = 600 + unit.level * 35;
      const res = applyDamage(unit, mob, smiteDmg, 'true', {});
      this.game.onUnitDamaged(unit, mob, res.dealt, false, res.killed);
      unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * 0.15));
      this._spawnBeamVfx(new THREE.Vector3(mob.pos.x, 18, mob.pos.z), new THREE.Vector3(mob.pos.x, 0, mob.pos.z), 0xfacc15, 0.4, 0.35);
      soundEngine.playAbility('flash');
    } else if (spellId === 'heal') {
      unit.cooldowns[cdKey] = now + 150;
      const amt = 90 + unit.level * 15;
      unit.hp = Math.min(unit.maxHp, unit.hp + amt);
      unit.buffs.push({ msBoost: 0.30, until: now + 1.5 });
      recalcStats(unit);
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 5.0, 0x22c55e, 0.5);
      soundEngine.playAbility('heal');
    } else if (spellId === 'ghost') {
      unit.cooldowns[cdKey] = now + 120;
      unit.buffs.push({ msBoost: 0.35, until: now + 8.0 });
      recalcStats(unit);
      soundEngine.playAbility('dash');
    } else if (spellId === 'barrier') {
      unit.cooldowns[cdKey] = now + 120;
      unit.shield = (unit.shield || 0) + 120 + unit.level * 20;
      unit.shieldUntil = now + 2.5;
      this._spawnRingVfx(unit.pos.x, 0, unit.pos.z, 2.5, 0xfde047, 0.5);
      soundEngine.playAbility('heal');
    } else if (spellId === 'teleport') {
      unit.cooldowns[cdKey] = now + 210;
      const fountain = FOUNTAIN_POS[unit.team] || FOUNTAIN_POS.blue;
      unit.pos.x = fountain.x;
      unit.pos.z = fountain.z;
      soundEngine.playAbility('blink');
    }
    return true;
  }

  consumeFreddyX(unit, hitTarget) {
    if (!unit || !(unit.freddyXUntil > 0)) return;
    const now = this.game.time;
    const dmg = unit.freddyXDmg || 250;
    const stunDur = unit.freddyXStunDur || 2.0;
    const rank = unit.freddyXRank || 1;
    unit.freddyXUntil = 0;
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
      soundEngine.playAbility('explosion');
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
      if (ch.sovaUlt?.active && (now >= ch.sovaUlt.until || !ch.alive)) {
        this.endSovaUlt(ch, true);
      }
      if ((ch.freddyXUntil || 0) > 0 && (now >= ch.freddyXUntil || !ch.alive)) {
        this.consumeFreddyX(ch, null);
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

      if (!u.alive || u.stunUntil > now || u.suppressUntil > now) {
        u.tpChannelUntil = 0;
        u.chamberTpUntil = 0;
        u.tpDarknessActive = false;
        this._disposeObject(tp.startRing);
        this._disposeObject(tp.destRing);
        this.pendingTeleports.splice(i, 1);
        continue;
      }
      if (now >= tp.executeAt) {
        this._disposeObject(tp.startRing);
        this._disposeObject(tp.destRing);
        if (tp.tpGold) this.vfx.spawnChamberDissolve(u.pos, tp.color);
        this._spawnRingVfx(u.pos.x, 0.2, u.pos.z, 2.4, tp.color, 0.45, tp.elem);
        u.pos.x = tp.tx;
        u.pos.z = tp.tz;
        resolveCircleCollisions(u.pos, 0.75, this.walls);
        if (tp.tpGold) this.vfx.spawnChamberDissolve(u.pos, tp.color);
        this._spawnRingVfx(u.pos.x, 0.2, u.pos.z, 3.0, tp.color, 0.6, tp.elem);
        soundEngine.playAbility('blink');
        u.tpChannelUntil = 0;
        u.chamberTpUntil = 0;
        if (tp.tpDarkness) {
          u.tpDarknessActive = false;
          u.tpDarknessOpenStart = now;
          u.tpDarknessOpenDur = 0.48;
        }
        if (tp.shield) {
          u.shield = (u.shield || 0) + tp.shield;
          u.shieldUntil = now + 4.5;
        }
        if (tp.healOnReturn) {
          u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * tp.healOnReturn));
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
      u.pos.x += d.dirX * d.speed * stepDt;
      if (d.is3D && d.dirY > 0.08) {
        u.pos.y = Math.min(18, u.pos.y + d.dirY * d.speed * stepDt);
        u.velY = 0;
      }
      u.pos.z += d.dirZ * d.speed * stepDt;
      if (u.pos.y >= 3.2) {
        u.velY = Math.max(0, u.velY || 0);
        u.pos.x = Math.max(-116.8, Math.min(116.8, u.pos.x));
        u.pos.z = Math.max(-116.8, Math.min(116.8, u.pos.z));
      } else {
        resolveCircleCollisions(u.pos, 0.75, this.walls);
      }

      if (d.windTrail && d.elapsed >= d.nextTrailAt) {
        d.nextTrailAt = d.elapsed + 0.032;
        this.vfx.spawnDashWindTrail(u.pos, d.dirX, d.dirZ, d.color);
      }
      if (d.dmg > 0) {
        for (const e of this.game.getEnemyTargets(u.team)) {
          if (!e.alive || d.hitSet.has(e.id)) continue;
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
          this.vfx.spawnMeleeSlash(u.pos, u.yaw, d.elem, d.color, d.aoeOnEnd || 4.0);
          if (d.aoeOnEnd) {
            for (const e of this.game.getEnemyTargets(u.team)) {
              if (!e.alive || d.hitSet.has(e.id)) continue;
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
      tp.x = tp.sx + tp.vx * t;
      tp.y = tp.sy + tp.vy * t - 0.5 * THROW_GRAVITY * t * t;
      tp.z = tp.sz + tp.vz * t;
      tp.mesh.position.set(tp.x, Math.max(0.15, tp.y), tp.z);
      tp.mesh.rotation.x += dt * 7.5;
      tp.mesh.rotation.y += dt * 5.0;
      if (tp.reticleMesh) tp.reticleMesh.rotation.z += dt * 1.6;

      if (t >= tp.nextTrailAt) {
        tp.nextTrailAt = t + 0.032;
        this.vfx.emitThrowTrail(tp.mesh.position, tp.element, tp.color);
      }

      let intercepted = false;
      for (const dep of this.deployables) {
        if (dep.kind === 'deploy_interceptor' && dep.team !== tp.team) {
          if (Math.hypot(dep.x - tp.x, dep.z - tp.z) <= dep.radius) {
            intercepted = true;
            break;
          }
        }
      }

      let directHit = false;
      if (!intercepted && tp.detonateOnHit && tp.elapsed > 0.12) {
        for (const e of this.game.getEnemyTargets(tp.team)) {
          if (!e.alive || !e.isChampion) continue;
          if (Math.hypot(e.pos.x - tp.x, e.pos.z - tp.z) <= 1.2 + (e.radius || 0.7) && tp.y <= 2.4) {
            directHit = true;
            break;
          }
        }
      }

      let wallHit = false;
      if (!intercepted && tp.elapsed > 0.08 && tp.y < 4.0) {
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
            soundEngine.playAbility('generic');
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
          this.vfx.spawnImpactBurst(tp.x, tp.y, tp.z, 2.0, 'electric', 0x22d3ee, 0.35);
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
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.yoruUltUntil > now)) continue;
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
      let nx = pr.x + stepX;
      let nz = pr.z + stepZ;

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

      pr.x = nx;
      pr.y += stepY;
      pr.z = nz;
      pr.dist += Math.hypot(stepX, stepY, stepZ);

      if (pr.isPet) {
        const py = pr.flying ? Math.max(1.2, pr.y + Math.sin((pr.animPhase || 0) * 0.6) * 0.04) : 0;
        pr.mesh.position.set(pr.x, py, pr.z);
        pr.mesh.rotation.y = Math.atan2(pr.vx, pr.vz);
        pr.animPhase = (pr.animPhase || 0) + dt * 12;
        const ud = pr.mesh.userData || {};
        if (ud.legs) ud.legs.forEach((l, idx) => { l.rotation.x = Math.sin(pr.animPhase + idx * Math.PI) * 0.55; });
        if (ud.wings) ud.wings.forEach((w, idx) => { w.rotation.z = (idx === 0 ? 1 : -1) * Math.sin(pr.animPhase * 1.4) * 0.45; });
        if (ud.wheels) ud.wheels.forEach((w) => { w.rotation.x += dt * 18; });
        if (ud.spinner) ud.spinner.rotation.y += dt * 9;
        if (ud.rotors) ud.rotors.forEach((r) => { r.rotation.y += dt * 28; });
        if (ud.tail) ud.tail.rotation.y = Math.sin(pr.animPhase) * 0.45;
        if (ud.petals) ud.petals.forEach((pt, idx) => { pt.rotation.x = Math.sin(pr.animPhase + idx) * 0.25; });
      } else {
        pr.mesh.position.set(pr.x, Math.max(0.5, pr.y), pr.z);
        pr.mesh.rotation.y += dt * 6;
      }
      if (Math.random() < (pr.isPet ? 0.35 : 0.65)) {
        this.vfx.emitThrowTrail(pr.mesh.position, pr.element || 'electric', pr.color);
      }

      let intercepted = false;
      for (const dep of this.deployables) {
        if (dep.kind === 'deploy_interceptor' && dep.team !== pr.team) {
          if (Math.hypot(dep.x - pr.x, dep.z - pr.z) <= dep.radius) { intercepted = true; break; }
        }
      }

      let hitTarget = null;
      if (!intercepted) {
        for (const t of this.game.getEnemyTargets(pr.team)) {
          if (!t.alive) continue;
          if (pr.pierceOnce && pr.hitSet?.has(t.id)) continue;
          if (Math.hypot(t.pos.x - pr.x, t.pos.z - pr.z) <= 1.2 + (t.radius || 0.7)) {
            if (pr.pierceOnce) {
              pr.hitSet.add(t.id);
              const res = applyDamage(pr.owner, t, pr.dmg, pr.dmgType, {});
              if (res.dealt > 0) this.game.onUnitDamaged(pr.owner, t, res.dealt, res.crit, res.killed, false, { dmgType: pr.dmgType });
              if (pr.cc) this._applyCC(pr.owner, t, pr.cc, pr.ccDur || 1.5);
              if (pr.reveal && t.isChampion) t.revealedUntil = Math.max(t.revealedUntil || 0, now + 5.0);
              if (pr.glowDur && t.isChampion) t.glowingUntil = Math.max(t.glowingUntil || 0, now + pr.glowDur);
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
        if (!intercepted && !pr.pierceOnce) {
          if (pr.isRazeRocket) {
            soundEngine.playAbility('explosion');
            const blastRad = pr.radius || 8.5;
            this._hitEnemyUnitsInRadius(pr.owner, pr.x, pr.z, blastRad, pr.dmg, pr.dmgType || 'physical', { knockback: true });
            this.vfx.spawnRazeUltExplosion?.(pr.x, pr.z, blastRad);
          } else if (pr.isHook && hitTarget) {
            const res = applyDamage(pr.owner, hitTarget, pr.dmg, pr.dmgType, {});
            this.game.onUnitDamaged(pr.owner, hitTarget, res.dealt, res.crit, res.killed, false, { dmgType: pr.dmgType });
            this._spawnRingVfx(hitTarget.pos.x, 0.4, hitTarget.pos.z, 3.0, pr.color, 0.45, pr.element || 'electric');
            if (hitTarget.isChampion) {
              const dx = pr.owner.pos.x - hitTarget.pos.x;
              const dz = pr.owner.pos.z - hitTarget.pos.z;
              const d = Math.hypot(dx, dz) || 1;
              hitTarget.pos.x = pr.owner.pos.x - (dx / d) * 3.0;
              hitTarget.pos.z = pr.owner.pos.z - (dz / d) * 3.0;
              resolveCircleCollisions(hitTarget.pos, 0.75, this.walls);
            }
            if (pr.cc) this._applyCC(pr.owner, hitTarget, pr.cc, pr.ccDur);
          } else {
            this._hitEnemyUnitsInRadius(pr.owner, pr.x, pr.z, pr.radius, pr.dmg, pr.dmgType, {
              cc: pr.flashOnDetonate ? 'blind' : pr.cc, ccDur: pr.ccDur, pullCenter: pr.pullCenter, knockback: pr.knockback, reveal: pr.reveal,
            });
            this._spawnRingVfx(pr.x, 0, pr.z, pr.radius, pr.color, 0.55, pr.element || 'electric');
            soundEngine.playAbility(pr.flashOnDetonate ? 'flash' : 'explosion');
          }
        } else if (pr.pierceOnce && !intercepted) {
          this._spawnRingVfx(pr.x, 0.8, pr.z, 2.0, pr.color, 0.35, pr.element || 'electric');
        }
        this._disposeObject(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 4b. Update Raze Boom Bot entities (4m/120deg cone search -> +15% speed chase -> 0.5s 1m jump detonate, or destroyed by gunfire)
    for (let i = this.boomBots.length - 1; i >= 0; i--) {
      const b = this.boomBots[i];
      if (!b.alive || b.hp <= 0) {
        this._spawnRingVfx(b.pos.x, 0.4, b.pos.z, 2.2, b.color, 0.45, 'fire');
        soundEngine.playAbility('explosion');
        this._disposeObject(b.mesh);
        this.boomBots.splice(i, 1);
        continue;
      }

      if (b.detonating) {
        b.detonateElapsed += dt;
        const frac = Math.min(1, b.detonateElapsed / b.explodeDelay);
        b.mesh.position.y = Math.sin(frac * Math.PI) * b.jumpHeight;
        if (b.mesh.userData.spinner) b.mesh.userData.spinner.rotation.y += dt * 20;
        if (b.detonateElapsed >= b.explodeDelay) {
          this._hitEnemyUnitsInRadius(b.owner, b.pos.x, b.pos.z, b.explodeRadius + 0.65, b.dmg, 'magic', {});
          this._spawnRingVfx(b.pos.x, 0.35, b.pos.z, Math.max(2.0, b.explodeRadius + 1.0), b.color, 0.55, 'fire');
          soundEngine.playAbility('explosion');
          this._disposeObject(b.mesh);
          this.boomBots.splice(i, 1);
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
          if (!e.alive || (!e.isChampion && !e.isDummy) || (e.yoruUltUntil > now)) continue;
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
          if (b.mesh.userData.searchConeFill?.material) {
            b.mesh.userData.searchConeFill.material.color.setHex(0xef4444);
          }
          this._spawnRingVfx(b.pos.x, 0.25, b.pos.z, 1.5, 0xef4444, 0.28, 'fire');
        }
      }

      if (b.homingTarget) {
        if (!b.homingTarget.alive) {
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
            soundEngine.playAbility('generic');
            continue;
          }
        }
      }

      let nx = b.pos.x + b.vx * dt;
      let nz = b.pos.z + b.vz * dt;
      if (isPointInsideWall(nx, nz, 0.55, this.walls)) {
        if (b.bouncesLeft > 0) {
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
      const ud = b.mesh.userData || {};
      if (ud.wheels) ud.wheels.forEach((w) => { w.rotation.x += dt * 18; });
      if (ud.spinner) ud.spinner.rotation.y += dt * 9;

      if (b.dist >= b.maxRange) {
        this._disposeObject(b.mesh);
        this.boomBots.splice(i, 1);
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
          if (!t.alive || !t.isChampion) continue;
          if (Math.hypot(t.pos.x - cl.pos.x, t.pos.z - cl.pos.z) <= cl.radiusDmg) {
            this._applyCC(cl.owner, t, 'blind', stunDur);
          }
        }
        this._spawnRingVfx(cl.pos.x, 1.0, cl.pos.z, cl.radiusDmg, 0x38bdf8, 0.65, 'electric');
        soundEngine.playAbility('flash');
        this._disposeObject(cl.mesh);
        this.yoruClones.splice(i, 1);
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

    // Reyna C Floating Purple Eye entities (2s duration, 2 shots to destroy, blinds enemies looking at it)
    for (let i = this.reynaEyes.length - 1; i >= 0; i--) {
      const eye = this.reynaEyes[i];
      if (!eye.alive || eye.hp <= 0 || now >= eye.until) {
        this._disposeObject(eye.mesh);
        this.reynaEyes.splice(i, 1);
        continue;
      }
      eye.mesh.rotation.y += dt * 3.2;
      for (const e of this.game.getEnemyTargets(eye.team)) {
        if (!e.alive || !e.isChampion) continue;
        const d = Math.hypot(e.pos.x - eye.pos.x, e.pos.z - eye.pos.z);
        if (d <= (eye.blindRadius || 15.0)) {
          e.nearsightUntil = Math.max(e.nearsightUntil || 0, now + 0.25);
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
        if (!t.alive || w.hitSet.has(t.id)) continue;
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

    // Skye C channeled 4m split heal + KAY/O X 2s suppress pulse
    for (const c of this.game.champions) {
      if (!c.alive) continue;
      if (c.skyeHealChannel && now < c.skyeHealChannel.until) {
        if (now >= c.skyeHealChannel.nextTick) {
          c.skyeHealChannel.nextTick = now + 0.5;
          const allies = this.game.getAllies(c.team).filter(
            (a) => a.id !== c.id && a.alive && Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) <= c.skyeHealChannel.radius
          );
          if (allies.length) {
            const perAlly = (c.skyeHealChannel.hps * 0.5) / allies.length;
            for (const a of allies) a.hp = Math.min(a.maxHp, a.hp + Math.round(perAlly));
            this._spawnRingVfx(c.pos.x, 0.2, c.pos.z, c.skyeHealChannel.radius, 0x4ade80, 0.35, 'heal');
          }
        }
      }
      if (c.kayoUltUntil && now < c.kayoUltUntil && now >= (c.kayoNextPulse || 0)) {
        const kRad = c.kayoPulseRadius || 24.0;
        c.kayoNextPulse = now + 2.0;
        this.vfx.spawnKayoShockwavePulse?.(c.pos.x, c.pos.z, kRad);
        soundEngine.playAbility('flash');
        for (const e of this.game.getEnemyTargets(c.team)) {
          if (!e.alive || !e.isChampion) continue;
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
          soundEngine.playAbility('explosion');
        }
        this._disposeObject(z.mesh);
        this.zones.splice(i, 1);
        continue;
      }
      if (z.pullCenter) {
        for (const t of this.game.getEnemyTargets(z.owner.team)) {
          if (!t.alive || (!t.isChampion && !t.isDummy) || (t.immuneCCUntil || 0) > now) continue;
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
              t.pos.x += dx * Math.min(1, dt * 8);
              t.pos.z += dz * Math.min(1, dt * 8);
            } else {
              const step = Math.min(dist - 1.0, 3.2 * dt);
              t.pos.x += (dx / dist) * step;
              t.pos.z += (dz / dist) * step;
              resolveCircleCollisions(t.pos, t.radius || 0.75, this.walls);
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
          if (z.healAllies > 0) {
            for (const ally of this.game.getAllies(z.owner.team)) {
              if (ally.agent?.id === 'kirby' && NON_VALORANT_AGENTS.has(z.owner?.agent?.id)) continue;
              if (ally.alive && Math.hypot(ally.pos.x - z.x, ally.pos.z - z.z) <= z.radius) {
                ally.hp = Math.min(ally.maxHp, ally.hp + z.healAllies);
              }
            }
          }
          if (z.healSelf && z.owner.alive && Math.hypot(z.owner.pos.x - z.x, z.owner.pos.z - z.z) <= z.radius) {
            z.owner.hp = Math.min(z.owner.maxHp, z.owner.hp + 20);
          }
          if (z.pulseExplosion) {
            this.vfx.spawnPulseDetonation(z.x, z.z, z.radius, z.element || 'electric', z.color || 0x38bdf8, false);
            soundEngine.playAbility('explosion');
          }
        }
      }
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      if (sm.until <= now) {
        this._disposeObject(sm.mesh);
        this.smokes.splice(i, 1);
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
    }

    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      if (w.until <= now || w.hp <= 0) {
        this._disposeObject(w.mesh);
        this.walls.splice(i, 1);
        continue;
      }
      // Valorant wall lifecycle: erupt upward on deploy -> shimmer while active -> warn flicker & sink/dissolve in final 1.4s
      const age = now - (w.createdAt ?? (w.until - 8));
      const rem = w.until - now;
      if (age < 0.35) {
        w.mesh.scale.set(1, 0.08 + 0.92 * Math.min(1, age / 0.35), 1);
      } else if (rem < 1.4) {
        const sy = rem < 0.5 ? Math.max(0.05, rem / 0.5) : 1.0;
        w.mesh.scale.set(1, sy, 1);
        const flick = 0.72 + Math.sin(now * 28) * 0.28;
        w.mesh.traverse((o) => {
          if (o.material && o.userData.baseOp !== undefined) {
            o.material.opacity = o.userData.baseOp * Math.min(1, rem / 1.0) * flick;
          }
        });
      } else {
        w.mesh.scale.set(1, 1, 1);
      }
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
        continue;
      }
      for (const e of this.game.getEnemyTargets(tr.team)) {
        if (!e.alive || !e.isChampion) continue;
        if (Math.hypot(e.pos.x - tr.x, e.pos.z - tr.z) <= 2.4) {
          this._hitEnemyUnitsInRadius(tr.owner, tr.x, tr.z, tr.radius, tr.dmg, 'magic', { cc: tr.cc, ccDur: tr.ccDur, reveal: tr.reveal });
          this._spawnRingVfx(tr.x, 0, tr.z, tr.radius, tr.color || 0xfacc15, 0.55, tr.element || 'electric');
          this._disposeObject(tr.mesh);
          this.traps.splice(i, 1);
          break;
        }
      }
    }

    for (let i = this.deployables.length - 1; i >= 0; i--) {
      const dep = this.deployables[i];
      if (dep.until <= now) {
        this._disposeObject(dep.mesh);
        this.deployables.splice(i, 1);
        continue;
      }
      if (dep.kind === 'deploy_turret' && now >= dep.nextShot) {
        const tgt = this.game.getEnemyTargets(dep.team)
          .filter((t) => t.alive && Math.hypot(t.pos.x - dep.x, t.pos.z - dep.z) <= dep.range)
          .sort((a, b) => Math.hypot(a.pos.x - dep.x, a.pos.z - dep.z) - Math.hypot(b.pos.x - dep.x, b.pos.z - dep.z))[0];
        if (tgt) {
          dep.nextShot = now + 1 / dep.fireRate;
          const res = applyDamage(dep.owner, tgt, dep.dmg, 'magic', {});
          this.game.onUnitDamaged(dep.owner, tgt, res.dealt, false, res.killed);
          this._spawnBeamVfx(new THREE.Vector3(dep.x, 1.5, dep.z), new THREE.Vector3(tgt.pos.x, 1.2, tgt.pos.z), 0xfacc15, 0.08, 0.15, 'electric');
        }
      }
    }

    this.vfx.update(dt);

    if (this.game.mapRefs?.isoArena) {
      this.game.mapRefs.isoArena.visible = !!this.isoDuel;
    }

    if (this.isoDuel) {
      const d = this.isoDuel;
      if (now >= d.until || !d.caster.alive || !d.target.alive) {
        if (d.caster.alive) d.caster.pos.set(d.cOrig.x, 0, d.cOrig.z);
        if (d.target.alive) d.target.pos.set(d.tOrig.x, 0, d.tOrig.z);
        this.isoDuel = null;
        if (this.game.mapRefs?.isoArena) this.game.mapRefs.isoArena.visible = false;
      } else {
        for (const u of [d.caster, d.target]) {
          const dist = Math.hypot(u.pos.x, u.pos.z);
          if (dist > 16.5) {
            u.pos.x = (u.pos.x / dist) * 16.5;
            u.pos.z = (u.pos.z / dist) * 16.5;
          }
          u.pos.y = 85.4;
        }
      }
    }
  }
}
