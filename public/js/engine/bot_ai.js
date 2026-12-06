import { LANE_WAYPOINTS, FOUNTAIN_POS, resolveSweptWallCollisions } from './map.js';
import { isInTurretRange } from './entities.js';
import { WEAPONS } from '../config/weapons.js';

const ROLES_BY_SLOT = ['top', 'jungle', 'mid', 'bot', 'bot'];

const ROLE_BUILD = {
  tank: ['doran_shield', 'boots_steel', 'sunfire', 'thornmail', 'warmog', 'jaksho'],
  marksman: ['doran_blade', 'boots_greaves', 'kraken', 'infinity_edge', 'bloodthirster', 'ldr'],
  assassin: ['doran_blade', 'boots_lucidity', 'youmuu', 'collector', 'infinity_edge', 'bloodthirster'],
  mage: ['doran_ring', 'boots_sorc', 'luden', 'rabadon', 'liandry', 'void_staff'],
  support: ['doran_ring', 'boots_lucidity', 'redemption', 'locket', 'ardent', 'warmog'],
};

const ROLE_GUN_UPGRADE = {
  tank: ['spectre', 'ares', 'odin'],
  marksman: ['spectre', 'phantom', 'odin'],
  assassin: ['spectre', 'bucky', 'phantom'],
  mage: ['spectre', 'phantom'],
  support: ['spectre', 'judge'],
};

function getBotAttackProfile(bot) {
  if (bot.agent?.noGun) {
    const mode = bot.agent.weaponMode || 'fist';
    if (mode === 'kirby_orb') {
      return { isMelee: false, attackRange: 16.5, engageDist: 13.0 };
    }
    const meleeRange = mode === 'sword' ? 5.2 : 4.5;
    return { isMelee: true, attackRange: meleeRange, engageDist: meleeRange - 1.2 };
  }
  const gun = WEAPONS[bot.gunId || 'spectre'];
  const maxR = gun?.range || 14.0;
  return { isMelee: false, attackRange: maxR, engageDist: Math.min(11.0, maxR * 0.72) };
}

export function updateBotAI(bot, game, dt) {
  if (!bot.alive || bot.stasis || bot.knockup || bot.stunUntil > game.time) return;

  const now = game.time;
  const lane = ROLES_BY_SLOT[bot.slot % 5] || 'mid';
  const fountain = FOUNTAIN_POS[bot.team];
  const distFountain = Math.hypot(bot.pos.x - fountain.x, bot.pos.z - fountain.z);
  const { isMelee, attackRange, engageDist } = getBotAttackProfile(bot);

  // Auto-level skills
  if (bot.skillPoints > 0) {
    for (const k of ['X', 'E', 'Q', 'C']) {
      if (game.canLevelSkill(bot, k)) {
        game.levelUpSkill(bot, k);
        break;
      }
    }
  }

  // Shop when at fountain
  if (distFountain <= 13) {
    if (!bot.agent?.noGun) {
      const gunPlan = ROLE_GUN_UPGRADE[bot.agent.role] || ['spectre', 'phantom'];
      for (let gi = gunPlan.length - 1; gi >= 0; gi--) {
        const gId = gunPlan[gi];
        const g = WEAPONS[gId];
        if (g && bot.gunId !== gId && bot.gold >= g.cost && !bot.ownedGuns?.has(gId)) {
          game.buyWeapon(bot, gId);
          break;
        }
      }
    }
    const build = ROLE_BUILD[bot.agent.role] || ROLE_BUILD.marksman;
    for (const itemId of build) {
      if (!bot.items.includes(itemId) && bot.items.length < 6) {
        if (game.buyItem(bot, itemId)) break;
      }
    }
  }

  // Retreat check
  if (bot.hp < bot.maxHp * 0.25 && distFountain > 14) {
    bot.aiRetreating = true;
  } else if (bot.hp > bot.maxHp * 0.85) {
    bot.aiRetreating = false;
  }

  // Anti-suicide turret safety: step out if targeted by enemy turret or inside turret with no allied minions
  const dangerousTurret = game.entities.turrets.find(
    (t) =>
      t.alive &&
      t.team !== bot.team &&
      isInTurretRange(t, bot.pos.x, bot.pos.z) &&
      (t.currentTarget === bot || !t.hasEnemyMinionsInRange)
  );

  let moveTarget = null;
  let shootTarget = null;

  const duel = game.abilities?.isoDuel;
  const botInDuel = !!(duel && (duel.caster === bot || duel.target === bot));

  if (botInDuel) {
    const opp = duel.caster === bot ? duel.target : duel.caster;
    if (opp && opp.alive) {
      const oppDist = Math.hypot(opp.pos.x - bot.pos.x, opp.pos.z - bot.pos.z);
      // Walls block sight: only shoot once the opponent is actually visible
      shootTarget = game.isUnitVisibleToTeam(opp, bot.team) ? opp : null;
      if (now >= (duel.barrierUntil || 0)) {
        if (oppDist > Math.min(engageDist, 20)) moveTarget = opp.pos;
      } else {
        // Peek laterally around the 3 Valorant Contingency barriers while they stand
        moveTarget = { x: Math.sin(now * 2.2) * 9, z: bot.pos.z };
      }
    }
  } else if (bot.aiRetreating) {
    moveTarget = fountain;
  } else if (dangerousTurret) {
    // Back away directly out of enemy turret range
    const bx = bot.pos.x - dangerousTurret.pos.x;
    const bz = bot.pos.z - dangerousTurret.pos.z;
    const bl = Math.hypot(bx, bz) || 1;
    moveTarget = {
      x: dangerousTurret.pos.x + (bx / bl) * 24,
      z: dangerousTurret.pos.z + (bz / bl) * 24,
    };
  } else {
    const enemies = game.getEnemyTargets(bot.team).filter((e) => {
      if (!e.alive) return false;
      if (game.abilities?.isUnitInIsoDuel?.(e)) return false;
      if (e.isChampion && !game.isUnitVisibleToTeam(e, bot.team)) return false;
      if (e.isStructure && !game.entities.isStructureVulnerable(e)) return false;
      return true;
    });

    const visibleChamps = enemies
      .filter((e) => e.isChampion)
      .sort((a, b) => Math.hypot(a.pos.x - bot.pos.x, a.pos.z - bot.pos.z) - Math.hypot(b.pos.x - bot.pos.x, b.pos.z - bot.pos.z));

    const nearestChamp = visibleChamps[0];
    const champDist = nearestChamp ? Math.hypot(nearestChamp.pos.x - bot.pos.x, nearestChamp.pos.z - bot.pos.z) : 999;

    const nearestOther = enemies
      .filter((e) => !e.isChampion)
      .sort((a, b) => Math.hypot(a.pos.x - bot.pos.x, a.pos.z - bot.pos.z) - Math.hypot(b.pos.x - bot.pos.x, b.pos.z - bot.pos.z))[0];
    const otherDist = nearestOther ? Math.hypot(nearestOther.pos.x - bot.pos.x, nearestOther.pos.z - bot.pos.z) : 999;

    if (nearestChamp && champDist < 25) {
      shootTarget = nearestChamp;
      if (champDist > engageDist) moveTarget = nearestChamp.pos;
    } else if (nearestOther && otherDist < 22) {
      shootTarget = nearestOther;
      const desired = nearestOther.isTurret
        ? Math.min(10.8, engageDist)
        : isMelee
          ? Math.max(2.6, (nearestOther.hitRadius || nearestOther.radius || 0.7) + 2.2)
          : Math.min(11, engageDist);
      if (otherDist > desired) moveTarget = nearestOther.pos;
    } else if (lane === 'jungle') {
      const aliveCamp = game.entities.camps
        .filter((c) => c.alive && c.type !== 'baron')
        .sort((a, b) => Math.hypot(a.pos.x - bot.pos.x, a.pos.z - bot.pos.z) - Math.hypot(b.pos.x - bot.pos.x, b.pos.z - bot.pos.z))[0];
      if (aliveCamp) {
        const cd = Math.hypot(aliveCamp.pos.x - bot.pos.x, aliveCamp.pos.z - bot.pos.z);
        const campDesired = isMelee ? (aliveCamp.hitRadius || 1.6) + 2.1 : 11;
        if (cd > campDesired) moveTarget = aliveCamp.pos;
        if (cd < Math.max(16, attackRange)) shootTarget = aliveCamp;
      }
    }

    // Default: march along assigned lane waypoints
    if (!moveTarget && !shootTarget) {
      const targetLane = lane === 'jungle' ? 'mid' : lane;
      const wps = bot.team === 'blue' ? LANE_WAYPOINTS[targetLane] : [...LANE_WAYPOINTS[targetLane]].reverse();
      if (bot.aiWp === undefined) bot.aiWp = 1;
      const wp = wps[Math.min(bot.aiWp, wps.length - 1)];
      if (Math.hypot(wp.x - bot.pos.x, wp.z - bot.pos.z) < 5.0 && bot.aiWp < wps.length - 1) {
        bot.aiWp++;
      }
      moveTarget = wps[Math.min(bot.aiWp, wps.length - 1)];
    }
  }

  // Movement with wall-unstuck lateral steering
  bot.isMoving = false;
  if (moveTarget) {
    let dx = moveTarget.x - bot.pos.x;
    let dz = moveTarget.z - bot.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1.0) {
      if (now >= (bot._stuckCheckAt || 0)) {
        if (bot._lastPos) {
          const moved = Math.hypot(bot.pos.x - bot._lastPos.x, bot.pos.z - bot._lastPos.z);
          if (moved < 0.35) {
            bot._unstuckUntil = now + 0.85;
            bot._unstuckSign = (bot._unstuckSign || 1) * -1;
          }
        }
        bot._lastPos = { x: bot.pos.x, z: bot.pos.z };
        bot._stuckCheckAt = now + 0.65;
      }

      let dirX = dx / dist;
      let dirZ = dz / dist;
      if ((bot._unstuckUntil || 0) > now) {
        const s = bot._unstuckSign || 1;
        // Blend 65% perpendicular sidestep to glide smoothly around wall corners
        const px = -dirZ * s;
        const pz = dirX * s;
        dirX = dirX * 0.45 + px * 0.89;
        dirZ = dirZ * 0.45 + pz * 0.89;
        const dl = Math.hypot(dirX, dirZ) || 1;
        dirX /= dl;
        dirZ /= dl;
      }

      if (!((bot.rootUntil || 0) > now) && !((bot.pullLockUntil || 0) > now)) {
        const speedUnits = (bot.stats?.moveSpeed || 340) / 36;
        const prevX = bot.pos.x;
        const prevZ = bot.pos.z;
        bot.pos.x += dirX * speedUnits * dt;
        bot.pos.z += dirZ * speedUnits * dt;
        resolveSweptWallCollisions(prevX, prevZ, bot.pos, 0.75, game.abilities.walls);
        bot.yaw = Math.atan2(-dirX, -dirZ);
        bot.isMoving = true;
      }
    }
  }

  // Combat Attacking & Skill Usage
  if (shootTarget && shootTarget.alive) {
    const dx = shootTarget.pos.x - bot.pos.x;
    const dz = shootTarget.pos.z - bot.pos.z;
    const targetDist = Math.hypot(dx, dz) - (shootTarget.hitRadius || shootTarget.radius || 0.7);
    bot.yaw = Math.atan2(-dx, -dz);
    bot.pitch = 0;

    if (!botInDuel && shootTarget.isChampion && now >= (bot.aiNextSkill || 0)) {
      bot.aiNextSkill = now + 2.4;
      for (const k of ['X', 'Q', 'E', 'C']) {
        if (game.abilities.castAbility(bot, k)) break;
      }
    }

    if (targetDist <= attackRange) {
      game.tryFireWeapon(bot, true);
    }
  }
}
