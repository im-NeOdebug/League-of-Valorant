import { WEAPONS } from '../config/weapons.js';
import { ITEM_MAP } from '../config/items.js';

export const XP_TABLE = [
  0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040,
  6120, 7300, 8580, 9960, 11440, 13020, 14700, 16480, 18360,
];

export function xpNeededForLevel(level) {
  if (level >= 18) return Infinity;
  return XP_TABLE[level] - XP_TABLE[level - 1];
}

export function recalcStats(unit) {
  const b = unit.agent.baseStats;
  const lvlBonus = Math.max(0, unit.level - 1);

  let maxHp = b.hp + b.hpLvl * lvlBonus;
  let maxMp = b.mp + b.mpLvl * lvlBonus;
  let ad = b.ad + b.adLvl * lvlBonus;
  // Natural AP scaling for Mages & Supports so AP casters stay strong throughout the match
  let ap = (unit.agent.role === 'mage' ? 20 + lvlBonus * 6.5 : unit.agent.role === 'support' ? 14 + lvlBonus * 4.5 : 0);
  let armor = b.armor + b.armorLvl * lvlBonus;
  let mr = b.mr + b.mrLvl * lvlBonus;
  let moveSpeed = b.ms;
  let bonusAs = (b.asLvl || 0.02) * lvlBonus;
  let critChance = 0;
  let critDmg = 1.75;
  let lethality = 0;
  let armorPenPct = 0;
  let magicPenFlat = 0;
  let magicPenPct = 0;
  let lifeSteal = unit.agent.id === 'reyna' ? 0.06 : 0;
  let omnivamp = 0;
  let abilityHaste = unit.agent.id === 'killjoy' ? 12 : 0;
  let hpRegen = 2.0 + lvlBonus * 0.25;
  let mpRegen = 2.2 + lvlBonus * 0.25;

  // Weapon bonus stats (only for gun-using champions)
  const gun = unit.agent?.noGun ? null : WEAPONS[unit.gunId || 'spectre'];
  if (gun && gun.bonusStats) {
    const gs = gun.bonusStats;
    ad += gs.ad || 0;
    bonusAs += gs.attackSpeed || 0;
    critChance += gs.critChance || 0;
  }

  // Neon uses fixed 100 Energy pool (Nội năng)
  if (unit.agent?.usesEnergy) {
    maxMp = 100;
    mpRegen = 10;
  }

  // Item stats (skip empty drag-and-drop null slots cleanly)
  let hasRabadon = false;
  for (const itemId of unit.items || []) {
    if (!itemId) continue;
    const it = ITEM_MAP[itemId];
    if (!it) continue;
    if (it.passive === 'rabadon') hasRabadon = true;
    const s = it.stats || {};
    maxHp += s.hp || 0;
    if (!unit.agent?.usesEnergy) maxMp += s.mp || 0;
    ad += s.ad || 0;
    ap += s.ap || 0;
    armor += s.armor || 0;
    mr += s.mr || 0;
    moveSpeed += s.moveSpeed || 0;
    bonusAs += s.attackSpeed || 0;
    critChance += s.critChance || 0;
    critDmg += s.critDmg || 0;
    lethality += s.lethality || 0;
    armorPenPct = 1 - (1 - armorPenPct) * (1 - (s.armorPenPct || 0));
    magicPenFlat += s.magicPenFlat || 0;
    magicPenPct = 1 - (1 - magicPenPct) * (1 - (s.magicPenPct || 0));
    lifeSteal += s.lifeSteal || 0;
    omnivamp += s.omnivamp || 0;
    abilityHaste += s.abilityHaste || 0;
    hpRegen += s.hpRegen || 0;
    if (!unit.agent?.usesEnergy) mpRegen += s.mpRegen || 0;
  }

  if (hasRabadon) ap *= 1.35;

  // Jungle Buffs & Active Timed Buffs (using match clock _matchTime for exact sync!)
  const now = unit._matchTime ?? 0;
  let cdrPct = 0;
  if (unit.blueBuffUntil > now) {
    abilityHaste += 20;
    cdrPct += 0.20;
    mpRegen += 8;
  }
  if (unit.redBuffUntil > now) {
    hpRegen += 6;
  }
  if (unit.frozenHeartDebuffUntil > now) {
    bonusAs -= 0.20;
  }
  if (unit.fonUntil > now && unit.items?.includes('force_of_nature')) {
    mr += 25;
  }
  if (unit.jakshoUntil > now && unit.items?.includes('jaksho')) {
    armor *= 1.15;
    mr *= 1.15;
  }
  // Elemental Drake Buff: +2% ALL stats per stack, max 3 stacks (+6%)
  const drakeStacks = Math.min(3, unit.drakeStacks || 0);
  if (drakeStacks > 0) {
    const dMult = 1 + 0.02 * drakeStacks;
    maxHp *= dMult;
    if (!unit.agent?.usesEnergy) maxMp *= dMult;
    ad *= dMult;
    ap *= dMult;
    armor *= dMult;
    mr *= dMult;
    moveSpeed *= dMult;
    bonusAs += 0.02 * drakeStacks;
    hpRegen *= dMult;
    if (!unit.agent?.usesEnergy) mpRegen *= dMult;
  }
  if (unit.baronUntil > now) {
    ad += 24;
    ap += 36;
  }

  let msMult = 1.0;
  if (unit.neonSprintActive) msMult += 0.40;
  if (unit.fonUntil > now && unit.items?.includes('force_of_nature')) msMult += 0.08;
  let dmgReduce = 0;

  for (const buff of unit.buffs || []) {
    if (unit._matchTime !== undefined && buff.until <= unit._matchTime) continue;
    if (buff.msBoost) msMult += buff.msBoost;
    if (buff.asBoost) bonusAs += buff.asBoost;
    if (buff.adBoost) ad *= 1 + buff.adBoost;
    if (buff.hpFlat) maxHp += buff.hpFlat;
    if (buff.adFlat) ad += buff.adFlat;
    if (buff.apFlat) ap += buff.apFlat;
    if (buff.mpRegenFlat && !unit.agent?.usesEnergy) mpRegen += buff.mpRegenFlat;
    if (buff.armorBonus) {
      armor += buff.armorBonus;
      mr += buff.armorBonus;
    }
    if (buff.lifeStealBoost) lifeSteal += buff.lifeStealBoost;
    if (buff.lethalityBonus) lethality += buff.lethalityBonus;
    if (buff.dmgReduce) dmgReduce = Math.max(dmgReduce, buff.dmgReduce);
    if (buff.slow) msMult *= 1 - buff.slow;
    if (buff.hinder) {
      msMult *= 0.6;
      bonusAs -= 0.25;
    }
  }

  if (unit.agent.id === 'jett') moveSpeed += 15;
  if (unit.agent.id === 'skye' && unit.brushId) msMult += 0.12;

  const finalAs = Math.max(0.40, Math.min(2.5, b.as * (1 + bonusAs)));
  const finalMs = Math.max(120, moveSpeed * Math.max(0.35, msMult));

  const prevMaxHp = unit.maxHp || maxHp;
  unit.maxHp = Math.round(maxHp);
  unit.maxMp = Math.round(maxMp);
  if (unit.hp === undefined) unit.hp = unit.maxHp;
  else if (unit.maxHp > prevMaxHp) unit.hp += unit.maxHp - prevMaxHp;
  unit.hp = Math.min(unit.maxHp, unit.hp);
  if (unit.mp === undefined) unit.mp = unit.maxMp;
  unit.mp = Math.min(unit.maxMp, unit.mp);

  unit.stats = {
    ad: Math.round(ad),
    ap: Math.round(ap),
    armor: Math.round(armor),
    mr: Math.round(mr),
    moveSpeed: Math.round(finalMs),
    attackSpeed: Number(finalAs.toFixed(2)),
    bonusAs,
    critChance: Math.min(1, critChance),
    critDmg,
    lethality,
    armorPenPct,
    magicPenFlat,
    magicPenPct,
    lifeSteal,
    omnivamp,
    abilityHaste,
    cdrPct,
    hpRegen,
    mpRegen,
    dmgReduce,
  };
  return unit.stats;
}

export function calcCooldown(baseCd, unitOrHaste = 0) {
  const ah = typeof unitOrHaste === 'object' ? (unitOrHaste?.stats?.abilityHaste || 0) : (unitOrHaste || 0);
  const cdr = typeof unitOrHaste === 'object' ? (unitOrHaste?.stats?.cdrPct || 0) : 0;
  return baseCd * (100 / (100 + Math.max(0, ah))) * (1 - Math.min(0.4, cdr));
}

export function applyDamage(attacker, target, rawAmount, dmgType = 'physical', opts = {}) {
  if (!target || !target.alive || target.invuln || target.stasis) {
    return { dealt: 0, crit: false, killed: false };
  }

  // STRICT TURRET RULES:
  // 1) Turrets ONLY take damage from basic attacks (including gun bullets, melee strikes, minion autos).
  // 2) Champions can ONLY damage a Turret while standing INSIDE the Turret's attack range (12.8m)!
  if (target.isTurret) {
    if (!opts.isBasicAttack) {
      return { dealt: 0, crit: false, killed: false, blockedByTurretRule: true };
    }
    if (attacker?.isChampion) {
      const distToTurret = Math.hypot(attacker.pos.x - target.pos.x, attacker.pos.z - target.pos.z);
      if (distToTurret > 12.85) {
        return { dealt: 0, crit: false, killed: false, outOfTurretRange: true };
      }
    }
  }

  const now = attacker?._matchTime ?? target?._matchTime ?? 0;
  let dmg = rawAmount;
  let isCrit = false;

  if (opts.canCrit && attacker?.stats) {
    if (Math.random() < attacker.stats.critChance) {
      dmg *= attacker.stats.critDmg;
      isCrit = true;
    }
  }
  if (opts.headshotMult && opts.isHeadshot) {
    dmg *= opts.headshotMult;
    isCrit = true;
  }

  // Shadowflame passive: Magic & True damage below 35% HP crits +20%
  if (attacker?.items?.includes('shadowflame') && (dmgType === 'magic' || dmgType === 'true') && target.maxHp > 0 && target.hp / target.maxHp <= 0.35) {
    dmg *= 1.20;
    isCrit = true;
  }

  // Randuin's Omen passive: reduces incoming Critical Strike damage by 15%
  if (isCrit && target.items?.includes('randuin')) {
    dmg *= 0.85;
  }

  // Pre-5-min Outer Turret Fortification: -15% incoming damage
  if (target.isTurret && target.tier === 1 && now < 300) {
    dmg *= 0.85;
  }

  // Fragile / Vulnerability debuffs
  if (target.fragileUntil > now) {
    dmg *= 1.25;
  }

  // Force of Nature stack on magic damage
  if (dmgType === 'magic' && target.items?.includes('force_of_nature')) {
    target.fonUntil = now + 5.0;
  }

  // Jak'Sho extended combat armor/MR bonus
  if (target.items?.includes('jaksho')) {
    target.jakshoCombatHits = (target.jakshoCombatHits || 0) + 1;
    if (target.jakshoCombatHits >= 3) target.jakshoUntil = now + 5.0;
  }

  // Target armor / MR mitigation (authentic LoL formula)
  const tArmor = target.stats ? target.stats.armor : (target.armor || 0);
  const tMr = target.stats ? target.stats.mr : (target.mr || 0);

  let effectiveResist = 0;
  if (dmgType === 'physical') {
    const penPct = attacker?.stats?.armorPenPct || 0;
    const flatPen = (attacker?.stats?.lethality || 0) * (0.6 + 0.4 * ((attacker?.level || 1) / 18));
    effectiveResist = Math.max(0, tArmor * (1 - penPct) - flatPen);
    if (target.items && target.items.includes('boots_steel') && opts.isBasicAttack) {
      dmg *= 0.90;
    }
    dmg *= 100 / (100 + effectiveResist);
  } else if (dmgType === 'magic') {
    const mPenPct = attacker?.stats?.magicPenPct || 0;
    const mPenFlat = attacker?.stats?.magicPenFlat || 0;
    effectiveResist = Math.max(0, tMr * (1 - mPenPct) - mPenFlat);
    dmg *= 100 / (100 + effectiveResist);
  } else {
    // True damage ignores armor and MR
  }

  // Target damage reduction (Steve Shield, Veto passive, etc.)
  if (target.stats?.dmgReduce > 0) {
    dmg *= 1 - target.stats.dmgReduce;
  }
  if (target.agent?.id === 'veto' && !opts.isBasicAttack) {
    dmg *= 0.9;
  }

  // Collector execute
  if (attacker?.items?.includes('collector') && target.isChampion && target.hp / target.maxHp <= 0.05) {
    dmg = Math.max(dmg, target.hp + (target.shield || 0) + 10);
  }

  dmg = Math.max(1, Math.round(dmg));
  let backdoorCapped = false;
  if (target.isTurret && attacker?.isChampion && !target.hasEnemyMinionsInRange) {
    dmg = Math.min(dmg, 3);
    backdoorCapped = true;
  }
  target.lastCombatTime = now;
  if (attacker) {
    attacker.lastCombatTime = now;
    if (target.isChampion && attacker.isChampion && attacker.team !== target.team) {
      target.damageLog = target.damageLog || new Map();
      target.damageLog.set(attacker.id, now);
      target.lastAttacker = attacker;
      target.lastAttackerAt = now;
    } else if (target.isMonster && attacker.isChampion) {
      target.lastAttacker = attacker;
    }
  }

  // Cancel recall on damage
  if (target.recallTimer > 0) {
    target.recallTimer = 0;
  }

  // Sterak Lifeline passive (90s CD; 5s full shield then decays)
  if (target.isChampion && target.items?.includes('sterak') && (!target.sterakCdUntil || target.sterakCdUntil <= now)) {
    if (target.hp - dmg < target.maxHp * 0.30) {
      const bonusHp = Math.max(200, target.maxHp - target.agent.baseStats.hp);
      const visMult = target.items?.includes('spirit_visage') ? 1.25 : 1.0;
      const sterakAmt = Math.round(bonusHp * 0.6 * visMult);
      target.shield = (target.shield || 0) + sterakAmt;
      target.sterakShield = (target.sterakShield || 0) + sterakAmt;
      target.sterakShieldDecayStart = now + 5.0;
      target.sterakShieldDecayRate = Math.max(1, sterakAmt / 3.0);
      target.shieldUntil = Math.max(target.shieldUntil || 0, now + 8.5);
      target.sterakCdUntil = now + 90;
      if (target.cooldowns) {
        target.cooldowns.item_sterak = now + 90;
        target.cooldowns.item_sterak_dur = 90;
      }
    }
  }

  // Shield absorption (applies to all damage including true damage per LoL & Red Buff spec)
  let rem = dmg;
  if (target.shield > 0) {
    const abs = Math.min(target.shield, rem);
    target.shield -= abs;
    if (target.sterakShield > 0) target.sterakShield = Math.max(0, Math.min(target.sterakShield, target.shield));
    rem -= abs;
  }

  target.hp = Math.max(0, target.hp - rem);

  // Guardian Angel passive revive (before marking permanently dead)
  if (target.hp <= 0 && target.isChampion && target.items?.includes('guardian_angel') && (!target.gaCdUntil || target.gaCdUntil <= now)) {
    target.gaCdUntil = now + 180;
    target.hp = Math.max(1, Math.round(target.maxHp * 0.50));
    target.stasisUntil = now + 2.0;
    target.invulnUntil = now + 2.0;
  }

  // LifeSteal & Omnivamp healing
  if (attacker && attacker.alive && attacker.stats) {
    const vampRate = opts.isBasicAttack ? (attacker.stats.lifeSteal + attacker.stats.omnivamp) : attacker.stats.omnivamp;
    if (vampRate > 0) {
      const gw = attacker.grievousUntil > now ? 0.6 : 1.0;
      const visMult = attacker.items?.includes('spirit_visage') ? 1.25 : 1.0;
      const heal = Math.round(dmg * vampRate * gw * visMult);
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
    }
  }

  // Thornmail reflect
  if (opts.isBasicAttack && target.items?.includes('thornmail') && attacker && attacker.isChampion) {
    const reflect = Math.round(20 + (target.stats?.armor || 0) * 0.15);
    attacker.hp = Math.max(1, attacker.hp - reflect);
    attacker.grievousUntil = now + 3.0;
  }

  // Red buff passive: 1% maxHP/s true damage burn for 3s + 15% slow (only 1 active instance per target!)
  if (opts.isBasicAttack && attacker?.redBuffUntil > now && target.alive && (target.redBurnUntil || 0) <= now) {
    target.redBurnUntil = now + 3.0;
    target.redBurnNextTick = now + 1.0;
    target.redBurnOwner = attacker;
    if (target.buffs) {
      target.buffs.push({ slow: 0.15, until: now + 3.0 });
      if (target.isChampion) recalcStats(target);
    }
  }

  const killed = target.hp <= 0;
  if (killed) {
    target.alive = false;
  }
  return { dealt: dmg, crit: isCrit, killed, backdoorCapped };
}
