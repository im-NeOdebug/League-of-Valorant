import * as THREE from 'three';
import { attachGekkoCreatureMesh } from './models.js';
import { WATER_Y } from './map.js';
import {
  VFX_SHARED_TIME,
  updateVfxSharedTime,
  getSharedVfxTextures,
  getSharedAgentSmokeTexture,
  getSharedAgentWallTexture,
  getSharedVfxGeometries,
  markSharedGeometry,
  disposeVfxObject,
  warmupVfxShaders,
} from './vfx_shaders.js';
import {
  createElementalWallMesh,
  buildDeadlockBarrierMesh,
  buildIsoArenaWallMesh,
  updateWallVisual,
} from './vfx_walls.js';
import {
  buildElementalZoneMesh,
  buildChamberSlowFieldMesh,
  buildZoneTelegraphMesh,
  buildElementalSmokeMesh,
  buildBreachFaultLineVfx,
  buildBreachRollingThunderVfx,
  buildHarborCascadeWaveVfx,
  buildCloveDecaySphereVfx,
  buildReynaLeerOrbVfx,
  buildKayoShockwavePulseVfx,
  buildKayoSonarPulseVfx,
  buildRazeUltExplosionVfx,
  buildBlackShockwaveVfx,
  buildImpactBurstVfx,
  buildPulseDetonationVfx,
  buildSkyMissileVfx,
  buildTejoArmageddonCorridorVfx,
  buildTejoDomeExplosionVfx,
  buildTrapTriggerBurstVfx,
  buildDeployableMesh,
} from './vfx_zones.js';
import {
  spawnElementalBeamVfx,
  spawnMiksBassquake,
  spawnOmenParanoiaVfx,
  spawnIsoUndercut,
  spawnWaylayConvergentPaths,
  spawnSovaFuryBeam,
  spawnJettKnifeProj,
  spawnChamberShotBeam,
  spawnNeonRelayBolt,
  spawnDeadlockHookTetherVfx,
  createNeonOverdriveLaserGroup,
  updateNeonOverdriveLaserGroup,
  spawnInkTethersVfx,
  spawnSkyeHealTetherVfx,
  spawnGekkoDizzyBolt,
  spawnTurretPulseTracer,
  spawnVetoInterceptorZap,
  spawnSteveFishingLine,
  spawnYoruTeleportRiftVfx,
  spawnVetoEvolutionBurst,
  spawnSageHealOrbVfx,
  spawnSageResurrectionVfx,
  buildThrownOrbMesh,
  buildAnchorBeaconMesh,
  spawnThemedDashStepVfx,
  spawnThemedDashVfx,
  spawnFreddyClawSlash,
  spawnYoruFlashBurst,
  spawnTrapTriggerBurst,
  createReynaLeerEyeMesh,
  createThemedBuffAuraMesh,
  spawnThemedBuffAura,
} from './vfx_abilities.js';

const AGENT_ELEMENTS = {
  phoenix: 'fire',
  brimstone: 'fire',
  raze: 'fire',
  mario: 'fire',
  doomslayer: 'fire',
  sage: 'ice',
  viper: 'poison',
  gekko: 'poison',
  harbor: 'water',
  omen: 'shadow',
  fade: 'shadow',
  reyna: 'shadow',
  freddy: 'shadow',
  neon: 'electric',
  kayo: 'electric',
  breach: 'electric',
  killjoy: 'electric',
  deadlock: 'electric',
  sova: 'electric',
  miks: 'electric',
  jett: 'wind',
  waylay: 'wind',
  astra: 'cosmic',
  clove: 'cosmic',
  iso: 'cosmic',
  yoru: 'cosmic',
  chamber: 'cosmic',
  kirby: 'cosmic',
  skye: 'nature',
  steve: 'nature',
  tejo: 'ordnance',
  veto: 'shadow',
};

export function getAgentElement(agentId) {
  return AGENT_ELEMENTS[agentId] || 'electric';
}

function getVFXTextures() {
  return getSharedVfxTextures();
}

function disposeObj(scene, obj) {
  return disposeVfxObject(scene, obj);
}

export class ElementalVFX {
  constructor(scene) {
    this.scene = scene;
    this.tex = getSharedVfxTextures();
    this.particles = [];
    this.effects = [];
    this.animatedObjects = [];
    this.missiles = [];
    this.tracers = [];
    this.debris = [];
    this.maxParticles = 320;
    this._freeParticles = [];
    this._freeTracers = [];

    // Pre-allocate pooled tracer geometries & materials so the VERY FIRST BULLET triggers ZERO allocations/compiles!
    this._tracerGeoCore = new THREE.CylinderGeometry(0.015, 0.022, 1.0, 6);
    this._tracerGeoCore.rotateX(Math.PI / 2);
    this._tracerGeoHalo = new THREE.CylinderGeometry(0.032, 0.044, 1.0, 6);
    this._tracerGeoHalo.rotateX(Math.PI / 2);
    this._tracerMatCore = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._tracerMatHalo = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 24; i++) {
      this._freeTracers.push(this._makeTracerObj());
    }
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.tex.softGlow,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this._freeParticles.push(sprite);
    }
  }

  _makeTracerObj() {
    const mesh = new THREE.Group();
    const core = new THREE.Mesh(this._tracerGeoCore, this._tracerMatCore);
    const halo = new THREE.Mesh(this._tracerGeoHalo, this._tracerMatHalo);
    mesh.add(core, halo);
    mesh.visible = false;
    this.scene.add(mesh);
    return { mesh, core, halo };
  }

  warmup(renderer, scene, camera) {
    if (!renderer || !scene || !camera) return;
    // Place 1 pooled tracer + 2 particle types (additive softGlow & normal smoke) directly in front of camera so nothing is frustum-culled during single-pass compile/render!
    const ahead = new THREE.Vector3(0, 0, -2.5).applyQuaternion(camera.quaternion).add(camera.position);
    const tObj = this._freeTracers[0];
    const pGlow = this._freeParticles[0];
    const pSmoke = this._freeParticles[1];
    if (tObj) {
      tObj.mesh.visible = true;
      tObj.mesh.position.copy(ahead);
      tObj.core.scale.set(0.001, 0.001, 0.001);
      tObj.halo.scale.set(0.001, 0.001, 0.001);
    }
    if (pGlow) {
      pGlow.material.map = this.tex.softGlow;
      pGlow.material.blending = THREE.AdditiveBlending;
      pGlow.material.opacity = 0.001;
      pGlow.material.needsUpdate = true;
      pGlow.scale.set(0.001, 0.001, 0.001);
      pGlow.position.copy(ahead);
      pGlow.visible = true;
    }
    if (pSmoke) {
      pSmoke.material.map = this.tex.smoke;
      pSmoke.material.blending = THREE.NormalBlending;
      pSmoke.material.opacity = 0.001;
      pSmoke.material.needsUpdate = true;
      pSmoke.scale.set(0.001, 0.001, 0.001);
      pSmoke.position.copy(ahead);
      pSmoke.visible = true;
    }
    try {
      warmupVfxShaders(renderer, scene, camera);
    } finally {
      if (tObj) tObj.mesh.visible = false;
      if (pGlow) pGlow.visible = false;
      if (pSmoke) pSmoke.visible = false;
    }
  }

  clearAll() {
    for (let i = 0; i < this.effects.length; i++) {
      disposeVfxObject(this.scene, this.effects[i]?.mesh);
    }
    this.effects.length = 0;
    for (let i = 0; i < this.missiles.length; i++) {
      const m = this.missiles[i];
      if (m?.rocket) disposeVfxObject(this.scene, m.rocket);
      if (m?.beacon) disposeVfxObject(this.scene, m.beacon);
    }
    this.missiles.length = 0;
    for (let i = 0; i < this.animatedObjects.length; i++) {
      disposeVfxObject(this.scene, this.animatedObjects[i]);
    }
    this.animatedObjects.length = 0;
    for (let i = 0; i < this.debris.length; i++) {
      disposeVfxObject(this.scene, this.debris[i]?.mesh || this.debris[i]);
    }
    this.debris.length = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p?.sprite) {
        p.sprite.visible = false;
        this._freeParticles.push(p.sprite);
      }
    }
    this.particles.length = 0;
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (tr?.mesh) tr.mesh.visible = false;
      if (tr?.pooled) this._freeTracers.push(tr.pooled);
    }
    this.tracers.length = 0;
  }

  spawnParticle(opts) {
    return this._addParticle(opts);
  }

  _addParticle({ x, y, z, vx = 0, vy = 0, vz = 0, gravity = 0, drag = 0.98, size = 0.8, endSize = null, color = 0xffffff, map = null, opacity = 0.9, duration = 0.6, additive = true, minY = 0.08 }) {
    let sp = this._freeParticles.pop();
    if (!sp) {
      if (this.particles.length >= this.maxParticles) {
        const oldest = this.particles.shift();
        sp = oldest.sprite;
      } else {
        const mat = new THREE.SpriteMaterial({
          map: map || this.tex.softGlow,
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        });
        sp = new THREE.Sprite(mat);
        this.scene.add(sp);
      }
    }
    const targetMap = map || this.tex.softGlow;
    const targetBlend = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    const mat = sp.material;
    if (mat.map !== targetMap || mat.blending !== targetBlend) {
      mat.map = targetMap;
      mat.blending = targetBlend;
      mat.needsUpdate = true;
    }
    mat.color.setHex(color);
    mat.opacity = opacity;
    sp.position.set(x, y, z);
    sp.scale.set(size, size, size);
    sp.visible = true;
    this.particles.push({
      sprite: sp,
      vx, vy, vz,
      gravity,
      drag,
      minY,
      startSize: size,
      endSize: endSize !== null ? endSize : size * 0.35,
      baseOpacity: opacity,
      age: 0,
      duration,
    });
  }

  createBaronLightningOrb() {
    const grp = new THREE.Group();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tex.softGlow,
        color: 0xa855f7,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.set(2.1, 2.1, 2.1);
    grp.add(glow);

    const innerCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xf3e8ff })
    );
    const plasmaCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0xa855f7,
        emissive: 0x9333ea,
        emissiveIntensity: 1.2,
        roughness: 0.18,
        metalness: 0.2,
        transparent: true,
        opacity: 0.88,
      })
    );
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.045, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xd8b4fe, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring1.rotation.set(Math.PI * 0.35, 0.3, 0);
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.74, 0.04, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0x7e22ce, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring2.rotation.set(-Math.PI * 0.32, -0.5, 0.4);
    const boltSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tex.lightning,
        color: 0xe9d5ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    boltSprite.scale.set(1.45, 1.45, 1);

    grp.add(innerCore, plasmaCore, ring1, ring2, boltSprite);
    grp.userData.orbitRings = [ring1, ring2];
    grp.userData.element = 'electric';
    grp.userData.color = 0xa855f7;
    return grp;
  }

  createDragonFireball() {
    const grp = new THREE.Group();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tex.softGlow,
        color: 0xfb923c,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.set(2.2, 2.2, 2.2);
    grp.add(glow);

    const moltenCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3 })
    );
    const outerShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xdc2626,
        emissiveIntensity: 1.15,
        roughness: 0.25,
        transparent: true,
        opacity: 0.86,
      })
    );
    const flameSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tex.flame,
        color: 0xf97316,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    flameSprite.scale.set(1.55, 1.85, 1);
    const emberHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.04, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    emberHalo.rotation.x = Math.PI * 0.4;

    grp.add(moltenCore, outerShell, flameSprite, emberHalo);
    grp.userData.orbitRings = [emberHalo];
    grp.userData.element = 'fire';
    grp.userData.color = 0xf97316;
    return grp;
  }

  createThrownOrb(element, color, opts = {}) {
    const style = typeof opts === 'string' ? opts : (opts?.style || opts?.styleHint || null);
    return buildThrownOrbMesh(element, color, style);
  }

  createAnchorBeaconMesh(agentId, color) {
    return buildAnchorBeaconMesh(agentId, color);
  }

  createLandingReticle(x, z, radius, color) {
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 44),
      new THREE.MeshBasicMaterial({
        map: this.tex.runeRing,
        color,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.08, z);
    this.scene.add(mesh);
    return mesh;
  }

  emitThrowTrail(pos, element, color) {
    const map = element === 'fire' ? this.tex.flame : element === 'ice' ? this.tex.frost : element === 'poison' ? this.tex.smoke : this.tex.softGlow;
    this._addParticle({
      x: pos.x + (Math.random() - 0.5) * 0.18,
      y: pos.y + (Math.random() - 0.5) * 0.18,
      z: pos.z + (Math.random() - 0.5) * 0.18,
      vx: (Math.random() - 0.5) * 1.2,
      vy: element === 'fire' ? 1.5 : 0.4,
      vz: (Math.random() - 0.5) * 1.2,
      size: element === 'fire' ? 0.75 : 0.58,
      endSize: 0.12,
      color,
      map,
      opacity: 0.82,
      duration: 0.34,
      additive: element !== 'shadow',
    });
  }

  _makeAgentSmokeTexture(agentId, color) {
    return getSharedAgentSmokeTexture(agentId, color);
  }

  _makeAgentWallTexture(agentId, element, color) {
    return getSharedAgentWallTexture(agentId, element, color);
  }

  createElementalWall(element, width, height, color, agentId = null, opts = {}) {
    return createElementalWallMesh(element, width, height, color, agentId, opts);
  }

  createIsoArenaWallMesh(width, height, depth = 0.9, color = 0xa855f7, opts = {}) {
    return buildIsoArenaWallMesh(width, height, depth, color, opts);
  }

  updateWallState(wallEntry, dt = 0.016) {
    if (!wallEntry?.mesh) return;
    const hpRatio = wallEntry.maxHp > 0 ? Math.max(0, Math.min(1, wallEntry.hp / wallEntry.maxHp)) : 1.0;
    updateWallVisual(wallEntry.mesh, dt, hpRatio);
  }

  createChamberSlowField(radius = 5.5, color = 0xfacc15, opts = {}) {
    return buildChamberSlowFieldMesh(radius, color, opts);
  }

  createZoneTelegraph(style, radius, color, opts = {}) {
    return buildZoneTelegraphMesh(style, radius, color, opts);
  }

  createElementalZone(element, radius, color, pulseStyleOrOpts = {}, maybeOpts = {}) {
    const isStr = typeof pulseStyleOrOpts === 'string';
    const opts = isStr ? { ...(maybeOpts || {}), pulseStyle: pulseStyleOrOpts } : (pulseStyleOrOpts || {});
    const pStyle = opts.pulseStyle || null;
    return buildElementalZoneMesh(element, radius, color, pStyle, opts);
  }

  // ==================== DISTINCT 3D PET MODELS & WIND TRAILS / PULSE DETONATIONS ====================
  createPetMesh(petType, color = 0x38bdf8, opts = {}) {
    const grp = new THREE.Group();
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.75 });
    const glowMat = new THREE.MeshBasicMaterial({ color });

    if (petType === 'boombot') {
      const wheels = [];
      const dish = null;
      grp.userData.wheels = wheels;
      grp.userData.spinner = dish;
    } else if (petType === 'skye_wolf' || petType === 'fade_prowler') {
      const isWolf = petType === 'skye_wolf';
      const bodyMat = new THREE.MeshStandardMaterial({
        color: isWolf ? 0x15803d : 0x1e1b4b,
        emissive: isWolf ? 0x22c55e : 0x312e81,
        emissiveIntensity: 0.65,
        roughness: 0.35,
      });
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.55, 1.32), bodyMat);
      torso.position.y = 0.66;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.46, 0.58), bodyMat);
      head.position.set(0, 0.88, 0.72);
      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 6), bodyMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.82, 1.08);
      for (const sx of [-0.18, 0.18]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 4), bodyMat);
        ear.position.set(sx, 1.22, 0.66);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), new THREE.MeshBasicMaterial({ color: isWolf ? 0xfef08a : 0x38bdf8 }));
        eye.position.set(sx * 0.9, 0.94, 0.98);
        grp.add(ear, eye);
      }
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.58, 6), bodyMat);
      tail.rotation.x = -Math.PI * 0.35;
      tail.position.set(0, 0.78, -0.78);
      const legs = [];
      for (const [lx, lz] of [[-0.22, 0.42], [0.22, 0.42], [-0.22, -0.42], [0.22, -0.42]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.54, 8), bodyMat);
        leg.position.set(lx, 0.28, lz);
        grp.add(leg);
        legs.push(leg);
      }
      grp.add(torso, head, snout, tail);
      grp.userData.legs = legs;
      grp.userData.tail = tail;
    } else if (petType === 'skye_hawk') {
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x84cc16,
        emissiveIntensity: 0.75,
        roughness: 0.25,
      });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), bodyMat);
      body.scale.set(0.85, 0.78, 1.35);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 5), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0, 0.62);
      const wings = [];
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.42), bodyMat);
        wing.position.set(side * 0.56, 0.08, 0);
        grp.add(wing);
        wings.push(wing);
      }
      grp.add(body, beak);
      grp.userData.wings = wings;
    } else if (petType === 'gekko_dizzy') {
      const fb = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.75,
        roughness: 0.25,
      });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), bodyMat);
      body.scale.set(0.85, 0.78, 1.35);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 5), new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0, 0.62);
      const wings = [];
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.42), bodyMat);
        wing.position.set(side * 0.56, 0.08, 0);
        fb.add(wing);
        wings.push(wing);
      }
      fb.add(body, beak);
      grp.add(fb);
      grp.userData.fallback = fb;
      grp.userData.wings = wings;
      attachGekkoCreatureMesh(grp, 'gekko_dizzy', fb, false);
    } else if (petType === 'gekko_wingman') {
      const fb = new THREE.Group();
      const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.45, roughness: 0.35 });
      const bellyMat = new THREE.MeshStandardMaterial({ color: 0xa3e635, roughness: 0.45 });
      const torso = new THREE.Mesh(new THREE.SphereGeometry(0.48, 14, 12), yellowMat);
      torso.scale.set(1.0, 1.15, 0.95);
      torso.position.y = 0.68;
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 6), new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0x7e22ce, emissiveIntensity: 0.45 }));
      crest.position.set(0, 1.24, -0.05);
      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), bellyMat);
      belly.position.set(0, 0.62, 0.26);
      const legs = [];
      for (const sx of [-0.20, 0.20]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, 0.38, 8), yellowMat);
        leg.position.set(sx, 0.20, 0);
        fb.add(leg);
        legs.push(leg);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), darkMat);
        eye.position.set(sx * 0.85, 0.88, 0.38);
        fb.add(eye);
      }
      const wings = [];
      for (const sx of [-0.52, 0.52]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.24), yellowMat);
        w.position.set(sx, 0.72, 0);
        fb.add(w);
        wings.push(w);
      }
      fb.add(torso, crest, belly);
      grp.add(fb);
      grp.userData.fallback = fb;
      grp.userData.legs = legs;
      grp.userData.wings = wings;
      attachGekkoCreatureMesh(grp, 'gekko_wingman', fb, false);
    } else if (petType === 'gekko_thrash') {
      const fb = new THREE.Group();
      const sharkMat = new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0x7e22ce, emissiveIntensity: 0.65, roughness: 0.25 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.95, 8, 12), sharkMat);
      body.rotation.x = Math.PI / 2;
      body.position.y = 0.62;
      const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.58, 4), new THREE.MeshBasicMaterial({ color: 0xe879f9 }));
      dorsal.position.set(0, 1.05, 0);
      dorsal.rotation.x = -0.35;
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.52, 4), sharkMat);
      tail.rotation.x = -Math.PI / 2;
      tail.position.set(0, 0.62, -0.82);
      const jaws = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.20, 0.32), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
      jaws.position.set(0, 0.52, 0.72);
      fb.add(body, dorsal, tail, jaws);
      grp.add(fb);
      grp.userData.fallback = fb;
      grp.userData.tail = tail;
      attachGekkoCreatureMesh(grp, 'gekko_thrash', fb, false);
    } else if (petType === 'yoru_clone') {
      const cloneMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x3b82f6, emissiveIntensity: 0.85, transparent: true, opacity: 0.88, roughness: 0.28 });
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.20, 0.74, 12), cloneMat);
      torso.position.y = 1.25;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), cloneMat);
      head.position.y = 1.82;
      const legs = [];
      for (const sx of [-0.14, 0.14]) {
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.66, 6, 8), cloneMat);
        leg.position.set(sx, 0.45, 0);
        grp.add(leg);
        legs.push(leg);
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.46, 6, 8), cloneMat);
        arm.position.set(sx * 2.2, 1.26, 0);
        grp.add(arm);
      }
      grp.add(torso, head);
      grp.userData.legs = legs;
    } else if (petType === 'sova_drone' || petType === 'tejo_drone') {
      const isTejo = petType === 'tejo_drone';
      const hullMat = new THREE.MeshStandardMaterial({ color: isTejo ? 0xb45309 : 0x1e3a8a, metalness: 0.78, roughness: 0.28 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.86), hullMat);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), new THREE.MeshBasicMaterial({ color: isTejo ? 0xfacc15 : 0x38bdf8 }));
      lens.position.set(0, -0.10, 0.36);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.85, 1.7, 14, 1, true),
        new THREE.MeshBasicMaterial({ color: isTejo ? 0xfacc15 : 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
      );
      cone.position.y = -0.95;
      const rotors = [];
      for (const [rx, rz] of [[-0.52, -0.45], [0.52, -0.45], [-0.52, 0.45], [0.52, 0.45]]) {
        const r = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 12), glowMat);
        r.position.set(rx, 0.16, rz);
        grp.add(r);
        rotors.push(r);
      }
      grp.add(body, lens, cone);
      grp.userData.rotors = rotors;
    } else if (petType === 'kj_alarmbot') {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.55, roughness: 0.3 }));
      shell.position.y = 0.54;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), new THREE.MeshBasicMaterial({ color: 0xc084fc }));
      eye.position.set(0, 0.58, 0.34);
      const legs = [];
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.52, 6), darkMat);
        leg.position.set(Math.cos(a) * 0.32, 0.26, Math.sin(a) * 0.32);
        grp.add(leg);
        legs.push(leg);
      }
      grp.add(shell, eye);
      grp.userData.legs = legs;
    } else if (petType === 'koopa_shell') {
      const shellMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x15803d, emissiveIntensity: 0.35, roughness: 0.28, metalness: 0.15 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
      const bellyMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.45 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), shellMat);
      dome.scale.set(1.0, 0.85, 1.15);
      dome.position.y = 0.28;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.51, 0.085, 8, 18), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.scale.set(1.0, 1.14, 1.0);
      rim.position.y = 0.28;
      const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.38, 0.18, 14), bellyMat);
      belly.position.y = 0.16;
      const spinGrp = new THREE.Group();
      spinGrp.add(dome, rim, belly);
      grp.add(spinGrp);
      grp.userData.spinner = spinGrp;
    } else {
      // skye_seeker crystal bloom pod
      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), new THREE.MeshBasicMaterial({ color: 0xd9f99d }));
      const petals = [];
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.42), new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x16a34a, emissiveIntensity: 0.65 }));
        p.position.set(Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36);
        p.rotation.y = -a;
        grp.add(p);
        petals.push(p);
      }
      grp.add(pod);
      grp.userData.petals = petals;
    }

    if (opts.showCone && (petType === 'boombot' || petType === 'gekko_wingman' || petType === 'fade_prowler' || petType === 'skye_wolf')) {
      const coneR = opts.detectRange || 8.0;
      const coneCol = petType === 'boombot' ? 0xf97316 : petType === 'gekko_wingman' ? 0xfacc15 : petType === 'skye_wolf' ? 0x22c55e : 0x6366f1;
      const cone = new THREE.Mesh(
        new THREE.CircleGeometry(coneR, 28, -Math.PI * 5 / 6, (Math.PI * 2) / 3),
        new THREE.MeshBasicMaterial({
          color: coneCol,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(0, 0.09, 0);
      const arcPts = [];
      for (let k = 0; k <= 18; k++) {
        const a = -Math.PI * 5 / 6 + (k / 18) * ((Math.PI * 2) / 3);
        arcPts.push(new THREE.Vector3(Math.cos(a) * coneR, 0.11, -Math.sin(a) * coneR));
      }
      arcPts.unshift(new THREE.Vector3(0, 0.11, 0));
      arcPts.push(new THREE.Vector3(0, 0.11, 0));
      const arcLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(arcPts),
        new THREE.LineBasicMaterial({ color: petType === 'fade_prowler' ? 0xa5b4fc : 0xfef08a, transparent: true, opacity: 0.72 })
      );
      const coneGrp = new THREE.Group();
      coneGrp.add(cone, arcLine);
      grp.add(coneGrp);
      grp.userData.searchCone = coneGrp;
      grp.userData.searchConeFill = cone;
    }

    return grp;
  }

  spawnPulseDetonation(x, z, radius, element, color, isFinal = false, opts = {}) {
    const res = buildPulseDetonationVfx(x, z, radius, element, color, isFinal, opts);
    const mesh = res.mesh || res.group;
    if (mesh) {
      this.scene.add(mesh);
      this.effects.push({ mesh, age: 0, duration: res.duration ?? (isFinal ? 0.62 : 0.36), expand: res.expand ?? 0 });
    }
    const b = res.burstOpts || {};
    this.spawnImpactBurst(
      b.x ?? x,
      b.y ?? 0.15,
      b.z ?? z,
      b.radius ?? (radius * (isFinal ? 1.45 : 1.0)),
      b.element ?? element,
      b.color ?? color,
      b.duration ?? (isFinal ? 0.65 : 0.38),
      opts
    );
  }

  spawnDashWindTrail(pos, dirX, dirZ, color = 0xbae6fd, agentId = null, element = 'wind') {
    return spawnThemedDashStepVfx(this, pos, dirX, dirZ, agentId, element, color);
  }

  spawnThemedDash(start, end, agentId, element, color) {
    const eff = spawnThemedDashVfx(this, start, end, agentId, element, color);
    return this._tagSegmentEffect(eff, start, end, false, 0.6);
  }

  createElementalSmoke(element, radius, color, agentId = null, opts = {}) {
    return buildElementalSmokeMesh(element, radius, color, agentId, opts);
  }

  createDeployableMesh(kind, element, color, opts = {}) {
    return buildDeployableMesh(kind, element, color, opts);
  }

  spawnTrapTriggerBurst(x, z, agentId = 'chamber', radius = 5.5, color = 0xfacc15) {
    return spawnTrapTriggerBurst(this, x, z, agentId, radius, color);
  }

  spawnImpactBurst(x, y, z, radius, element, color, duration = 0.55, opts = {}) {
    const res = buildImpactBurstVfx(x, y, z, radius, element, color, duration, opts);
    const mesh = res.mesh || res.group;
    if (mesh) {
      this.scene.add(mesh);
      this.effects.push({ mesh, age: 0, duration: res.duration ?? duration, expand: res.expand ?? 0 });
    }
    if (Array.isArray(res.particles)) {
      for (const p of res.particles) {
        const texKey = p.texKey || res.texKey || 'softGlow';
        const { texKey: _drop, ...pOpts } = p;
        this._addParticle({
          ...pOpts,
          map: this.tex[texKey] || this.tex.softGlow,
        });
      }
    }
  }

  _tagSegmentEffect(eff, start, end, clipZ = false, defaultY = 1.0) {
    if (!eff?.mesh || !start || !end) return eff;
    const ud = eff.mesh.userData;
    ud.occludeStart = { x: start.x || 0, y: start.y ?? defaultY, z: start.z || 0 };
    ud.occludeEnd = { x: end.x || 0, y: end.y ?? defaultY, z: end.z || 0 };
    if (clipZ) {
      ud.clipZ = true;
      ud.baseScaleZ = eff.mesh.scale.z || 1;
    }
    return eff;
  }

  spawnElementalBeam(start, end, element, color, radius = 0.22, duration = 0.32) {
    const eff = spawnElementalBeamVfx(this, start, end, element, color, radius, duration);
    return this._tagSegmentEffect(eff, start, end, true, 1.0);
  }

  spawnMeleeSlash(pos, yaw, element, color, radius = 3.2) {
    const slash = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.8, radius * 0.52), Math.max(1.6, radius), 20, 1, -Math.PI * 0.42, Math.PI * 0.84),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    slash.rotation.x = -Math.PI / 2;
    slash.rotation.z = yaw - Math.PI * 0.5;
    slash.position.set(pos.x, pos.y + 1.15, pos.z);
    this.scene.add(slash);
    this.effects.push({ mesh: slash, age: 0, duration: 0.24, expand: 0.35 });

    this.spawnImpactBurst(pos.x + Math.sin(yaw) * (radius * 0.55), pos.y + 0.6, pos.z + Math.cos(yaw) * (radius * 0.55), radius * 0.55, element, color, 0.32);
  }

  spawnSkyMissile(targetX, targetZ, color, delay, radius, onImpact, opts = {}) {
    const skyVfx = buildSkyMissileVfx(targetX, targetZ, color, delay, radius, opts);
    if (skyVfx.beacon) this.scene.add(skyVfx.beacon);
    if (skyVfx.rocket) {
      skyVfx.rocket.visible = false;
      this.scene.add(skyVfx.rocket);
    }
    this.missiles.push({
      targetX, targetZ,
      color,
      delay,
      flightDur: skyVfx.flightDur ?? 0.34,
      elapsed: 0,
      rocket: skyVfx.rocket,
      beacon: skyVfx.beacon,
      skyVfx,
      radius,
      onImpact,
    });
  }

  spawnTejoArmageddonCorridor(ox, oz, ux, uz, range = 36, width = 7.0, waves = 6, color = 0xf97316) {
    const res = buildTejoArmageddonCorridorVfx(ox, oz, ux, uz, range, width, waves, color);
    if (res?.mesh) {
      this._tagSegmentEffect(res, { x: ox, y: 0.1, z: oz }, { x: ox + ux * range, y: 0.1, z: oz + uz * range }, false, 0.1);
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
  }

  spawnTejoDomeExplosion(x, z, radius = 5.0, duration = 1.15, color = 0xf97316) {
    const res = buildTejoDomeExplosionVfx(x, z, radius, duration, color);
    if (res?.mesh) {
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
    const count = 16;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const elev = 0.25 + Math.random() * 0.65;
      const spd = (2.5 + Math.random() * 4.5) * Math.max(0.75, radius / 5.0);
      this._addParticle({
        x: x + Math.cos(ang) * 0.35,
        y: 0.35 + Math.random() * 0.4,
        z: z + Math.sin(ang) * 0.35,
        vx: Math.cos(ang) * spd,
        vy: elev * spd * 1.4,
        vz: Math.sin(ang) * spd,
        gravity: 9.5,
        drag: 0.94,
        size: i % 2 === 0 ? 0.85 : 0.42,
        endSize: 0.08,
        color: i % 3 === 0 ? 0xfef08a : color,
        map: i % 2 === 0 ? this.tex.flame : this.tex.softGlow,
        opacity: 0.92,
        duration: Math.min(duration * 0.75, 0.45 + Math.random() * 0.25),
        additive: true,
      });
    }
  }

  spawnTurretFireballExplosion(x, y, z, color = 0xff6b1a, radius = 3.2) {
    // Blazing fiery detonation shockwave + roaring flame plumes + glowing embers + smoke
    this.spawnImpactBurst(x, y, z, radius, 'fire', color, 0.52);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 3.8;
      this._addParticle({
        x: x + Math.cos(ang) * 0.35,
        y: Math.max(0.3, y + 0.3),
        z: z + Math.sin(ang) * 0.35,
        vx: Math.cos(ang) * spd,
        vy: 3.2 + Math.random() * 4.5,
        vz: Math.sin(ang) * spd,
        gravity: -1.2,
        drag: 0.94,
        size: 1.45,
        endSize: 2.35,
        color: 0x332622,
        map: this.tex.smoke,
        opacity: 0.55,
        duration: 0.72,
        additive: false,
      });
    }
  }

  // Crisp, clearly visible ballistic bullet tracer (bright white-gold core + warm amber sheath, pooled geo+mesh for ZERO frame hitch!)
  spawnBulletTracer(start, end, isPellet = false) {
    const dir = end.clone().sub(start);
    const totalDist = dir.length();
    if (totalDist < 0.25) return;
    dir.divideScalar(totalDist);

    const segLen = Math.min(totalDist * 0.65, isPellet ? 2.1 : 3.8);
    const widthScale = isPellet ? 0.72 : 1.0;

    const pooled = this._freeTracers.pop() || this._makeTracerObj();
    const { mesh: grp, core, halo } = pooled;
    core.scale.set(widthScale, widthScale, segLen);
    halo.scale.set(widthScale, widthScale, segLen * 0.92);

    grp.position.copy(start).addScaledVector(dir, segLen * 0.5);
    grp.lookAt(end);
    grp.visible = true;

    this.tracers.push({
      pooled,
      mesh: grp,
      core,
      halo,
      start: start.clone(),
      dir,
      totalDist,
      segLen,
      traveled: 0,
      speed: isPellet ? 84 : 96,
    });
  }

  // Realistic bullet impact VFX: crisp stone dust + tiny ricochet sparks on walls/turrets,
  // clean kinetic flash/micro-sparks on units — ZERO fire/explosions!
  spawnBulletImpact(pos, hitKind = 'world', isHeadshot = false) {
    const { x, y, z } = pos;
    if (hitKind === 'world') {
      // Small subtle stone/concrete dust puff
      for (let i = 0; i < 3; i++) {
        this._addParticle({
          x: x + (Math.random() - 0.5) * 0.10,
          y: y + (Math.random() - 0.5) * 0.10,
          z: z + (Math.random() - 0.5) * 0.10,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 0.4 + Math.random() * 1.1,
          vz: (Math.random() - 0.5) * 1.4,
          gravity: 1.8,
          drag: 0.90,
          size: 0.16,
          endSize: 0.40,
          color: 0xb8c0cc,
          map: this.tex.smoke,
          opacity: 0.42,
          duration: 0.24,
          additive: false,
        });
      }
      // 3 crisp tiny metallic ricochet sparks
      for (let i = 0; i < 3; i++) {
        this._addParticle({
          x, y, z,
          vx: (Math.random() - 0.5) * 4.5,
          vy: 0.8 + Math.random() * 3.0,
          vz: (Math.random() - 0.5) * 4.5,
          gravity: 14,
          drag: 0.94,
          size: 0.08,
          endSize: 0.015,
          color: 0xfef3c7,
          map: this.tex.softGlow,
          opacity: 0.85,
          duration: 0.13,
          additive: true,
        });
      }
    } else {
      // Kinetic hit spark on champion / minion / monster (gold micro-burst on headshot, subtle pale spark on body — NO fire!)
      const sparkCol = isHeadshot ? 0xfacc15 : 0xf8fafc;
      const cnt = isHeadshot ? 6 : 3;
      for (let i = 0; i < cnt; i++) {
        this._addParticle({
          x: x + (Math.random() - 0.5) * 0.08,
          y: y + (Math.random() - 0.5) * 0.08,
          z: z + (Math.random() - 0.5) * 0.08,
          vx: (Math.random() - 0.5) * (isHeadshot ? 5.2 : 3.2),
          vy: (Math.random() - 0.2) * 3.2,
          vz: (Math.random() - 0.5) * (isHeadshot ? 5.2 : 3.2),
          gravity: 10,
          drag: 0.92,
          size: isHeadshot ? 0.14 : 0.09,
          endSize: 0.02,
          color: sparkCol,
          map: this.tex.softGlow,
          opacity: isHeadshot ? 0.92 : 0.72,
          duration: 0.12,
          additive: true,
        });
      }
    }
  }

  trackAnimatedGroup(grp) {
    this.animatedObjects.push(grp);
  }

  update(dt) {
    updateVfxSharedTime(dt);

    // 1. Update animated barriers/zones/smokes/traps/anchors
    for (let i = this.animatedObjects.length - 1; i >= 0; i--) {
      const grp = this.animatedObjects[i];
      if (!grp.parent) {
        this.animatedObjects.splice(i, 1);
        continue;
      }
      if (typeof grp.userData.animate === 'function') {
        grp.userData.animate(dt, VFX_SHARED_TIME.value);
      } else {
        if (grp.userData.scrollTex) {
          grp.userData.scrollTex.offset.y = (grp.userData.scrollTex.offset.y + dt * 0.6) % 1;
        }
        if (grp.userData.scrollTexX) {
          grp.userData.scrollTexX.offset.x = (grp.userData.scrollTexX.offset.x + dt * 0.14) % 1;
        }
        if (grp.userData.spinMesh) {
          grp.userData.spinMesh.rotation.y += dt * 0.28;
        }
        if (grp.userData.spinDisc) {
          grp.userData.spinDisc.rotation.z += dt * 0.55;
        }
        if (grp.userData.pulseRing) {
          const pCycle = (performance.now() * 0.0022) % 1;
          const sc = 1 + pCycle * 1.9;
          grp.userData.pulseRing.scale.set(sc, sc, 1);
          grp.userData.pulseRing.material.opacity = (1 - pCycle) * 0.72;
        }
        if (grp.userData.bubbles) {
          const t = performance.now() * 0.006;
          for (const bub of grp.userData.bubbles) {
            const cycle = (t + (bub.userData.phase || 0)) % (Math.PI * 2);
            bub.position.y = 0.14 + Math.abs(Math.sin(cycle)) * 0.55;
            const bSc = 0.75 + Math.sin(cycle) * 0.35;
            bub.scale.setScalar(bSc);
          }
        }
        if (grp.userData.animPanels) {
          const t = performance.now() * 0.008;
          for (let k = 0; k < grp.userData.animPanels.length; k++) {
            grp.userData.animPanels[k].scale.y = 0.9 + Math.sin(t + k * 1.3) * 0.16;
          }
        }
        if (grp.userData.nanobots) {
          const t = performance.now() * 0.009;
          for (const bot of grp.userData.nanobots) {
            const ang = bot.userData.ang + t * 0.45;
            const rad = bot.userData.rad + Math.sin(t * 1.4 + bot.userData.phase) * 0.35;
            bot.position.set(Math.cos(ang) * rad, 0.35 + Math.abs(Math.sin(t + bot.userData.phase)) * 0.65, Math.sin(ang) * rad);
            bot.rotation.y += dt * 8;
          }
        }
        if (grp.userData.geysers) {
          const t = performance.now() * 0.007;
          for (const gey of grp.userData.geysers) {
            const sy = 0.35 + Math.abs(Math.sin(t + gey.userData.phase)) * 1.1;
            gey.scale.set(1, sy, 1);
            gey.position.y = 1.8 * sy;
          }
        }
        if (grp.userData.accretionRings) {
          for (let k = 0; k < grp.userData.accretionRings.length; k++) {
            const ring = grp.userData.accretionRings[k];
            ring.rotation.z += dt * (2.6 + k * 1.1);
            const sc = 0.55 + ((performance.now() * 0.0018 + k * 0.33) % 1) * 0.55;
            ring.scale.setScalar(1.35 - sc * 0.65);
          }
        }
      }
      if (grp.userData.orbitRings) {
        for (let k = 0; k < grp.userData.orbitRings.length; k++) {
          grp.userData.orbitRings[k].rotation.z += dt * (k === 0 ? 7.5 : -6.2);
          grp.userData.orbitRings[k].rotation.x += dt * 2.4;
        }
      }
    }

    // 2. Update sky missiles (Tejo Guided Salvo & Armageddon & Brimstone Orbital)
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.elapsed += dt;
      if (m.skyVfx?.updateBeacon) m.skyVfx.updateBeacon(m.elapsed);
      const tFlight = m.elapsed - m.delay;
      if (tFlight >= 0 && tFlight < m.flightDur) {
        if (m.rocket) {
          m.rocket.visible = true;
          const p = tFlight / m.flightDur;
          if (m.skyVfx?.updateRocket) {
            m.skyVfx.updateRocket(p);
          } else {
            m.rocket.position.y = 38 * (1 - p);
          }
          this._addParticle({
            x: m.targetX + (Math.random() - 0.5) * 0.35,
            y: m.rocket.position.y + 1.2,
            z: m.targetZ + (Math.random() - 0.5) * 0.35,
            vy: 2.0,
            size: 1.4,
            endSize: 0.2,
            color: 0xf97316,
            map: this.tex.flame,
            opacity: 0.9,
            duration: 0.28,
          });
        }
      } else if (tFlight >= m.flightDur) {
        disposeObj(this.scene, m.rocket);
        disposeObj(this.scene, m.beacon);
        this.spawnImpactBurst(m.targetX, 0, m.targetZ, m.radius, 'fire', m.color, 0.72);
        if (m.onImpact) m.onImpact(m.targetX, m.targetZ);
        this.missiles.splice(i, 1);
      }
    }

    // 3. Update timed meshes/rings/beams
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.age += dt;
      if (e.age >= e.duration) {
        disposeObj(this.scene, e.mesh);
        this.effects.splice(i, 1);
        continue;
      }
      const alpha = Math.max(0, 1 - e.age / e.duration);
      if (e.onUpdate) e.onUpdate(e, dt, alpha);
      if (e.age < 0) continue;
      if (e.expand) {
        e.mesh.scale.setScalar(1 + (1 - alpha) * e.expand);
      }
      if (e.sweepZ) {
        e.mesh.scale.z = Math.max(0.02, 1 - alpha);
      }
      e.mesh.traverse((c) => {
        if (c.material) {
          const baseOp = c.userData.baseOp !== undefined ? c.userData.baseOp : 1;
          c.material.opacity = alpha * baseOp;
        }
      });
    }

    // 4. Update particles (recycled to pool -> ZERO GPU/GC churn on bullet impact!)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.duration) {
        p.sprite.visible = false;
        this._freeParticles.push(p.sprite);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.vx *= p.drag;
      p.vz *= p.drag;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y = Math.max(p.minY ?? 0.08, p.sprite.position.y + p.vy * dt);
      p.sprite.position.z += p.vz * dt;
      const frac = p.age / p.duration;
      const sc = p.startSize + (p.endSize - p.startSize) * frac;
      p.sprite.scale.set(sc, sc, sc);
      p.sprite.material.opacity = p.baseOpacity * (1 - frac);
    }

    // 5. Update fast-flying ballistic bullet tracers (shared pooled objects — zero scene mutation / GC!)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.traveled += tr.speed * dt;
      if (tr.traveled >= tr.totalDist) {
        tr.mesh.visible = false;
        if (tr.pooled) this._freeTracers.push(tr.pooled);
        this.tracers.splice(i, 1);
        continue;
      }
      const head = Math.min(tr.totalDist, tr.traveled + tr.segLen);
      const tail = Math.max(0, head - tr.segLen);
      const mid = (head + tail) * 0.5;
      const curLen = Math.max(0.25, head - tail);
      tr.mesh.position.copy(tr.start).addScaledVector(tr.dir, mid);
      if (tr.core) tr.core.scale.z = curLen;
      if (tr.halo) tr.halo.scale.z = curLen * 0.92;
    }
  }

  applyLocalVisibility(isVisibleFn, clipFractionFn = null) {
    if (typeof isVisibleFn !== 'function') return;
    for (let i = 0; i < this.effects.length; i++) {
      const e = this.effects[i];
      if (!e?.mesh) continue;
      if (e.mesh.userData?.isVisionOccluder === true) continue;
      if (e.age < 0) {
        e.mesh.visible = false;
        continue;
      }
      const ud = e.mesh.userData;
      if (ud?.occludeStart && ud?.occludeEnd) {
        const s = ud.occludeStart;
        const en = ud.occludeEnd;
        const visS = isVisibleFn(s.x, s.z, s.y ?? 0);
        const visE = isVisibleFn(en.x, en.z, en.y ?? 0);
        if (ud.clipZ && typeof clipFractionFn === 'function') {
          if (!visS) {
            e.mesh.visible = false;
          } else if (visE) {
            e.mesh.visible = true;
            e.mesh.scale.z = ud.baseScaleZ ?? 1;
          } else {
            const frac = clipFractionFn(s.x, s.z, en.x, en.z, s.y ?? 0);
            if (frac <= 0.01) {
              e.mesh.visible = false;
            } else {
              e.mesh.visible = true;
              e.mesh.scale.z = (ud.baseScaleZ ?? 1) * frac;
            }
          }
        } else {
          e.mesh.visible = visS && visE;
        }
      } else {
        const p = ud?.occludePos || e.mesh.position;
        e.mesh.visible = isVisibleFn(p.x, p.z, p.y ?? 0);
      }
    }
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p?.sprite) {
        p.sprite.visible = isVisibleFn(p.sprite.position.x, p.sprite.position.z, p.sprite.position.y ?? 0);
      }
    }
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (tr?.mesh) {
        tr.mesh.visible = isVisibleFn(tr.mesh.position.x, tr.mesh.position.z, tr.mesh.position.y ?? 0);
      }
    }
    for (let i = 0; i < this.missiles.length; i++) {
      const m = this.missiles[i];
      const vis = isVisibleFn(m.targetX, m.targetZ, 0);
      if (m.rocket) {
        m.rocket.visible = (m.elapsed >= m.delay && (m.elapsed - m.delay) < m.flightDur) && vis;
      }
      if (m.beacon) {
        m.beacon.visible = vis;
      }
    }
  }

  spawnBlackShockwave(x, z, radius = 22) {
    const res = buildBlackShockwaveVfx(x, z, radius);
    if (res?.mesh) {
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
  }

  spawnRedTripleClawSlash(pos, yaw, range = 6.2) {
    return spawnFreddyClawSlash(this, pos, yaw, range, false);
  }

  spawnWhiteTripleClawSlash(pos, yaw, range = 9.0) {
    return spawnFreddyClawSlash(this, pos, yaw, range, true);
  }

  spawnChamberDissolve(pos, color = 0xfacc15) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.25 + Math.random() * 0.55;
      this._addParticle({
        x: pos.x + Math.cos(a) * r,
        y: 0.3 + Math.random() * 1.45,
        z: pos.z + Math.sin(a) * r,
        vx: Math.cos(a) * 1.1,
        vy: 1.8 + Math.random() * 1.6,
        vz: Math.sin(a) * 1.1,
        size: 0.34,
        endSize: 0.04,
        color,
        map: this.tex.softGlow,
        opacity: 0.92,
        duration: 0.32,
        gravity: -0.6,
      });
    }
  }

  createTargetGlowOutline(height = 2.05, radius = 0.65, color = 0xff4655) {
    const grp = new THREE.Group();
    const hScale = height / 2.05;
    const rScale = radius / 0.65;

    const rimMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uRimColor: { value: new THREE.Color(0xffb454) },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vWorldY;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          vWorldY = (modelMatrix * vec4(position, 1.0)).y;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform vec3 uRimColor;
        uniform float uTime;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vWorldY;
        void main() {
          float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
          float rim = pow(1.0 - ndv, 1.9);
          float pulse = 0.76 + 0.24 * sin(uTime * 5.4);
          float scan = 0.85 + 0.15 * sin(vWorldY * 18.0 - uTime * 8.0);
          vec3 col = mix(uColor, uRimColor, clamp(rim * 0.85, 0.0, 1.0));
          float alpha = clamp((0.16 + rim * 0.92) * pulse * scan, 0.0, 0.95);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    });

    const silhouetteBody = new THREE.Group();
    silhouetteBody.scale.set(rScale, hScale, rScale);

    const addPart = (geo, x, y, z, rx = 0, rz = 0, order = 998) => {
      const m = new THREE.Mesh(geo, rimMat);
      m.position.set(x, y, z);
      m.rotation.set(rx, 0, rz);
      m.renderOrder = order;
      silhouetteBody.add(m);
    };

    // Sculpted tactical humanoid silhouette (head, shoulders, torso, arms, legs)
    addPart(new THREE.SphereGeometry(0.185, 14, 12), 0, 1.82, 0);
    addPart(new THREE.CapsuleGeometry(0.24, 0.46, 6, 12), 0, 1.24, 0);
    addPart(new THREE.CapsuleGeometry(0.085, 0.46, 4, 10), -0.31, 1.20, 0, 0, 0.14);
    addPart(new THREE.CapsuleGeometry(0.085, 0.46, 4, 10), 0.31, 1.20, 0, 0, -0.14);
    addPart(new THREE.CapsuleGeometry(0.105, 0.56, 4, 10), -0.14, 0.44, 0);
    addPart(new THREE.CapsuleGeometry(0.105, 0.56, 4, 10), 0.14, 0.44, 0);

    // Outer ground sonar pulse ring visible through walls
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff6b5b,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sonarRing = new THREE.Mesh(new THREE.RingGeometry(0.68 * rScale, 0.88 * rScale, 32), ringMat);
    sonarRing.rotation.x = -Math.PI / 2;
    sonarRing.position.y = 0.08;
    sonarRing.renderOrder = 997;

    const innerRingMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const baseRing = new THREE.Mesh(new THREE.RingGeometry(0.42 * rScale, 0.54 * rScale, 28), innerRingMat);
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.07;
    baseRing.renderOrder = 997;

    grp.add(silhouetteBody, sonarRing, baseRing);
    grp.userData.rimMat = rimMat;
    grp.userData.sonarRing = sonarRing;
    grp.userData.ringMat = ringMat;
    grp.userData.baseRing = baseRing;
    grp.visible = false;
    return grp;
  }

  updateTargetGlowOutline(glowGrp, time = 0) {
    if (!glowGrp || !glowGrp.visible) return;
    const ud = glowGrp.userData;
    if (ud?.rimMat?.uniforms?.uTime) {
      ud.rimMat.uniforms.uTime.value = time;
    }
    if (ud?.sonarRing && ud?.ringMat) {
      const p = (time * 1.35) % 1;
      const sc = 0.92 + p * 0.55;
      ud.sonarRing.scale.setScalar(sc);
      ud.ringMat.opacity = (1 - p) * 0.78;
    }
  }

  spawnIsoUltSweep(pos, yaw, width = 20.0, range = 32.0) {
    const pivot = new THREE.Group();
    pivot.position.set(pos.x, 0.14, pos.z);
    pivot.rotation.y = yaw || 0;

    // Translucent purple ground energy carpet spreading forward from Iso
    const carpet = new THREE.Mesh(
      new THREE.PlaneGeometry(width, range),
      new THREE.MeshBasicMaterial({
        color: 0x9333ea,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(0, 0, -range * 0.5);

    // Bright purple leading sweep bar & side borders
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.35, 0.7),
      new THREE.MeshBasicMaterial({
        color: 0xd8b4fe,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    bar.position.set(0, 0.18, -range);

    const sideL = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.25, range),
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sideL.position.set(-width * 0.5, 0.12, -range * 0.5);
    const sideR = sideL.clone();
    sideR.position.x = width * 0.5;
    sideR.userData.sharedGeometry = true;
    sideR.userData.sharedMaterial = true;

    pivot.add(carpet, bar, sideL, sideR);
    pivot.scale.z = 0.02;
    const ux = -Math.sin(yaw || 0);
    const uz = -Math.cos(yaw || 0);
    const sweepEff = { mesh: pivot, age: 0, duration: 1.0, sweepZ: true };
    this._tagSegmentEffect(sweepEff, { x: pos.x, y: 0.14, z: pos.z }, { x: pos.x + ux * range, y: 0.14, z: pos.z + uz * range }, false, 0.14);
    this.scene.add(pivot);
    this.effects.push(sweepEff);
  }

  spawnRazeUltExplosion(x, z, radius = 8.5) {
    const res = buildRazeUltExplosionVfx(x, z, radius);
    if (res?.mesh) {
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
    this.spawnImpactBurst(x, 0.6, z, radius * 0.85, 'fire', 0xf97316, 0.75, { style: 'raze_ult' });
  }

  createDeadlockBarrierMesh(width = 14, height = 5.0, color = 0x38bdf8, opts = {}) {
    return buildDeadlockBarrierMesh(width, height, color, opts);
  }

  // ==================== BESPOKE VALORANT ABILITY VFX HELPERS ====================
  createCloveButterflyAura() {
    const grp = new THREE.Group();
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.bezierCurveTo(0.45, 0.55, 1.05, 0.72, 0.95, 0.18);
    wingShape.bezierCurveTo(1.12, -0.25, 0.58, -0.58, 0, -0.15);
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, wingMat);
      wing.position.set(side * 0.22, 1.35, -0.25);
      wing.rotation.y = side * 0.42;
      if (side < 0) wing.scale.x = -1;
      grp.add(wing);
    }
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.045, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.25;
    grp.add(halo);
    grp.userData.spinMesh = halo;
    return grp;
  }

  createIsoShieldPrism() {
    const grp = new THREE.Group();
    const prism = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 1.55, 6, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.26, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    prism.position.y = 1.15;
    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.56, 0.56, 1.56, 6)),
      new THREE.LineBasicMaterial({ color: 0xd8b4fe, transparent: true, opacity: 0.88 })
    );
    wire.position.y = 1.15;
    grp.add(prism, wire);
    return grp;
  }

  createDeadlockCocoon(radius = 1.05) {
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.055, 6, 24), mat);
      ring.position.y = 0.35 + i * 0.42;
      ring.rotation.set(Math.PI / 2 + (i % 2 === 0 ? 0.22 : -0.22), 0, (i - 1.5) * 0.2);
      grp.add(ring);
    }
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.9, radius * 0.75, 1.9, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false })
    );
    shell.position.y = 1.0;
    grp.add(shell);
    return grp;
  }

  spawnCloveDecaySphere(x, z, radius = 5.5, duration = 4.0) {
    const res = buildCloveDecaySphereVfx(x, z, radius, duration);
    if (res?.mesh) {
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
  }

  createReynaLeerEyeMesh(color = 0xa855f7) {
    return createReynaLeerEyeMesh(color);
  }

  spawnBreachFaultLine(ox, oz, ux, uz, range = 26, width = 3.8, color = 0xea580c) {
    const items = buildBreachFaultLineVfx(ox, oz, ux, uz, range, width, color);
    for (const item of items) {
      if (item?.mesh) {
        this.scene.add(item.mesh);
        this.effects.push(item);
      }
    }
  }

  spawnBreachRollingThunder(ox, oz, ux, uz, range = 32, width = 24, color = 0xfacc15, opts = {}) {
    const items = buildBreachRollingThunderVfx(ox, oz, ux, uz, range, width, color, opts);
    for (const item of items) {
      if (item?.mesh) {
        this.scene.add(item.mesh);
        this.effects.push(item);
      }
    }
  }

  spawnHarborCascadeWave(ox, oz, ux, uz, width = 5.5, range = 22, duration = 1.2) {
    const res = buildHarborCascadeWaveVfx(ox, oz, ux, uz, width, range, duration);
    if (res?.mesh) {
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
  }

  spawnOmenParanoia(ox, oz, ux, uz, range = 10, radius = 2.5, duration = 0.55) {
    const eff = spawnOmenParanoiaVfx(this, ox, oz, ux, uz, range, radius, duration);
    return this._tagSegmentEffect(eff, { x: ox, y: 0.5, z: oz }, { x: ox + ux * range, y: 0.5, z: oz + uz * range }, false, 0.5);
  }

  spawnMiksBassquake(ox, oz, ux, uz, range = 24, width = 4.2, duration = 0.72) {
    const eff = spawnMiksBassquake(this, ox, oz, ux, uz, range, width, duration);
    return this._tagSegmentEffect(eff, { x: ox, y: 0.5, z: oz }, { x: ox + ux * range, y: 0.5, z: oz + uz * range }, false, 0.5);
  }

  spawnIsoUndercut(ox, oz, ux, uz, range = 20, width = 3.6, duration = 0.62) {
    const eff = spawnIsoUndercut(this, ox, oz, ux, uz, range, width, duration);
    return this._tagSegmentEffect(eff, { x: ox, y: 0.5, z: oz }, { x: ox + ux * range, y: 0.5, z: oz + uz * range }, false, 0.5);
  }

  spawnWaylayConvergentPaths(ox, oz, ux, uz, range = 24, width = 5.2, duration = 0.75) {
    const eff = spawnWaylayConvergentPaths(this, ox, oz, ux, uz, range, width, duration);
    return this._tagSegmentEffect(eff, { x: ox, y: 0.5, z: oz }, { x: ox + ux * range, y: 0.5, z: oz + uz * range }, false, 0.5);
  }

  spawnSovaFuryBeam(start, end, duration = 0.45) {
    const eff = spawnSovaFuryBeam(this, start, end, duration);
    return this._tagSegmentEffect(eff, start, end, true, 1.5);
  }

  spawnJettKnifeProj(start, end, duration = 0.16) {
    const eff = spawnJettKnifeProj(this, start, end, duration);
    return this._tagSegmentEffect(eff, start, end, true, 1.5);
  }

  spawnChamberShotBeam(start, end, isUlt = false, duration = 0.24) {
    const eff = spawnChamberShotBeam(this, start, end, isUlt, duration);
    return this._tagSegmentEffect(eff, start, end, true, 1.5);
  }

  spawnNeonRelayBolt(startOrX, endOrZ, radiusOrColor = 4.5, maybeColor = 0x22d3ee) {
    return spawnNeonRelayBolt(this, startOrX, endOrZ, radiusOrColor, maybeColor);
  }

  spawnDeadlockHookTether(start, end, duration = 0.45) {
    const eff = spawnDeadlockHookTetherVfx(this, start, end, duration);
    return this._tagSegmentEffect(eff, start, end, false, 1.0);
  }

  createNeonOverdriveLaserGroup() {
    return createNeonOverdriveLaserGroup();
  }

  updateNeonOverdriveLaserGroup(grp, startPos, endPos, dt, elapsed) {
    return updateNeonOverdriveLaserGroup(grp, startPos, endPos, dt, elapsed);
  }

  spawnKayoShockwavePulse(x, z, radius = 12) {
    const res = buildKayoShockwavePulseVfx(x, z, radius);
    if (res?.mesh) {
      this.scene.add(res.mesh);
      this.effects.push(res);
    }
  }

  spawnKayoSonarPulse(x, z, radius = 11, duration = 5.0, color = 0x3b82f6) {
    const items = buildKayoSonarPulseVfx(x, z, radius, duration, color);
    for (const item of items) {
      if (item?.mesh) {
        this.scene.add(item.mesh);
        this.effects.push(item);
      }
    }
  }

  spawnInkTethers(cx, cz, targets = [], color = 0x1e1b4b, duration = 2.0) {
    const created = spawnInkTethersVfx(this, { x: cx, y: 0.65, z: cz }, targets, duration, color);
    if (Array.isArray(created) && Array.isArray(targets)) {
      const validTargets = targets.map((t) => t?.pos || t).filter(Boolean);
      for (let i = 0; i < created.length && i < validTargets.length; i++) {
        this._tagSegmentEffect(created[i], { x: cx, y: 0.65, z: cz }, validTargets[i], false, 1.0);
      }
    }
    return created;
  }

  spawnAstraStarPlacement(x, z, color = 0xc084fc, duration = 0.42) {
    const grp = new THREE.Group();
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95 })
    );
    star.position.y = 0.65;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.45, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.1;
    grp.add(star, ring);
    grp.position.set(x, 0, z);
    this.scene.add(grp);
    this.effects.push({
      mesh: grp,
      age: 0,
      duration,
      onUpdate: (e, dt) => {
        star.rotation.y += dt * 10;
        const p = Math.min(1, e.age / e.duration);
        ring.scale.setScalar(Math.max(0.15, 1.2 - p));
      },
    });
  }

  spawnSkySmokeDrop(x, z, radius = 6.2, color = 0x38bdf8, duration = 0.36) {
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.85, 24, 14, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.48, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    beam.userData.baseOp = 0.48;
    beam.position.set(x, 12, z);
    this.scene.add(beam);
    this.effects.push({ mesh: beam, age: 0, duration, expand: 0 });
    const ret = this.createLandingReticle(x, z, radius * 0.7, color);
    this.effects.push({ mesh: ret, age: 0, duration, expand: 0 });
  }

  spawnYoruTeleportRift(fromX, fromZ, toX, toZ, color = 0x2563eb) {
    return spawnYoruTeleportRiftVfx(
      this,
      new THREE.Vector3(fromX, 0, fromZ),
      new THREE.Vector3(toX, 0, toZ),
      color,
      0.56
    );
  }

  spawnYoruFlashBurst(x, y, z, radius = 7.0, color = 0x38bdf8, duration = 0.6) {
    return spawnYoruFlashBurst(this, x, y, z, radius, color, duration);
  }

  spawnGekkoDizzyBolt(start, end, duration = 0.24) {
    const eff = spawnGekkoDizzyBolt(this, start, end, duration);
    return this._tagSegmentEffect(eff, start, end, false, 1.3);
  }

  spawnTurretPulseTracer(start, end, duration = 0.14) {
    const eff = spawnTurretPulseTracer(this, start, end, duration);
    return this._tagSegmentEffect(eff, start, end, true, 1.1);
  }

  spawnVetoInterceptorZap(start, end, duration = 0.22) {
    const eff = spawnVetoInterceptorZap(this, start, end, duration);
    return this._tagSegmentEffect(eff, start, end, true, 0.9);
  }

  spawnSteveFishingLine(start, end, isHooked = false, duration = 0.30) {
    const eff = spawnSteveFishingLine(this, start, end, isHooked, duration);
    return this._tagSegmentEffect(eff, start, end, false, 1.2);
  }

  spawnVetoEvolutionBurst(pos, duration = 0.85) {
    return spawnVetoEvolutionBurst(this, pos, duration);
  }

  spawnSageHealOrb(casterPos, targetPos, duration = 0.65) {
    const eff = spawnSageHealOrbVfx(this, casterPos, targetPos, duration);
    return this._tagSegmentEffect(eff, casterPos, targetPos, false, 1.0);
  }

  spawnSageResurrection(pos, duration = 1.1) {
    return spawnSageResurrectionVfx(this, pos, duration);
  }

  createBuffAuraMesh(agentId, element, color, opts = {}) {
    return createThemedBuffAuraMesh(agentId, element, color, opts);
  }

  spawnBuffAura(unitPos, agentId, element, color, duration = 0.75, opts = {}) {
    return spawnThemedBuffAura(this, unitPos, agentId, element, color, duration, opts);
  }

  createSkyeChannelAura(radius = 4.0) {
    const grp = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.5, radius - 0.18), radius, 40),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.08;

    const innerDisc = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 36),
      new THREE.MeshBasicMaterial({
        map: this.tex.runeRing,
        color: 0x22c55e,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    innerDisc.rotation.x = -Math.PI / 2;
    innerDisc.position.y = 0.06;

    const nodes = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshBasicMaterial({ color: 0x86efac, transparent: true, opacity: 0.92 })
      );
      orb.position.set(Math.cos(a) * (radius * 0.72), 0.75, Math.sin(a) * (radius * 0.72));
      orb.userData = { baseAng: a, rad: radius * 0.72, phase: i * 1.05 };
      nodes.push(orb);
      grp.add(orb);
    }

    grp.add(innerDisc, outerRing);
    grp.userData.innerDisc = innerDisc;
    grp.userData.nodes = nodes;
    return grp;
  }

  spawnSkyeHealTether(fromPos, toPos, duration = 0.28) {
    const eff = spawnSkyeHealTetherVfx(this, fromPos, toPos, duration);
    return this._tagSegmentEffect(eff, fromPos, toPos, false, 1.15);
  }

  spawnPhoenixRebirthTeleport(fromX, fromZ, toX, toZ) {
    // 1. Departure ash & flame implosion at death/expiry spot
    this.spawnImpactBurst(fromX, 0.45, fromZ, 3.0, 'fire', 0xf97316, 0.55);

    // 2. Fiery return flame trail connecting departure -> anchor
    const dist = Math.hypot(toX - fromX, toZ - fromZ);
    if (dist > 0.35) {
      const startVec = new THREE.Vector3(fromX, 1.15, fromZ);
      const endVec = new THREE.Vector3(toX, 1.15, toZ);
      this.spawnElementalBeam(startVec, endVec, 'fire', 0xf97316, 0.28, 0.52);
      this.spawnElementalBeam(startVec, endVec, 'fire', 0xfde047, 0.12, 0.42);
      const segs = Math.min(26, Math.max(6, Math.round(dist * 0.65)));
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        this._addParticle({
          x: fromX + (toX - fromX) * t + (Math.random() - 0.5) * 0.45,
          y: 0.75 + Math.sin(t * Math.PI) * 1.1 + (Math.random() - 0.5) * 0.35,
          z: fromZ + (toZ - fromZ) * t + (Math.random() - 0.5) * 0.45,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 1.6 + Math.random() * 2.2,
          vz: (Math.random() - 0.5) * 1.4,
          size: 0.95,
          endSize: 0.12,
          color: i % 2 === 0 ? 0xf97316 : 0xfde047,
          map: this.tex.flame,
          opacity: 0.94,
          duration: 0.45 + Math.random() * 0.2,
          gravity: -0.6,
        });
      }
    }

    // 3. Blazing Phoenix Rebirth burst + flame wings + rising fire column at the anchor
    this.spawnImpactBurst(toX, 0.4, toZ, 4.2, 'fire', 0xf97316, 0.78);
    this.spawnImpactBurst(toX, 0.6, toZ, 2.6, 'fire', 0xfef08a, 0.62);

    const rebirthGrp = new THREE.Group();
    rebirthGrp.position.set(toX, 0, toZ);

    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.55, 8.5, 20, 1, true), pillarMat);
    pillar.userData.baseOp = 0.68;
    pillar.position.y = 4.25;

    const innerPillarMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.72, 9.2, 16, 1, true), innerPillarMat);
    innerPillar.userData.baseOp = 0.85;
    innerPillar.position.y = 4.6;

    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.bezierCurveTo(0.8, 1.3, 2.2, 1.9, 2.8, 0.85);
    wingShape.bezierCurveTo(2.3, 0.15, 1.1, -0.35, 0, -0.2);
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const wings = [];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, wingMat);
      wing.userData.baseOp = 0.92;
      if (side > 0) {
        wing.userData.sharedGeometry = true;
        wing.userData.sharedMaterial = true;
      }
      wing.position.set(side * 0.28, 1.45, 0);
      wing.rotation.y = side * 0.35;
      if (side < 0) wing.scale.x = -1;
      rebirthGrp.add(wing);
      wings.push({ mesh: wing, side });
    }

    const groundRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 2.2, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    groundRing.userData.baseOp = 0.95;
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.y = 0.14;

    rebirthGrp.add(pillar, innerPillar, groundRing);
    this.scene.add(rebirthGrp);
    this.effects.push({
      mesh: rebirthGrp,
      age: 0,
      duration: 0.82,
      onUpdate: (e, dt) => {
        const p = Math.min(1, e.age / e.duration);
        pillar.scale.set(1 + p * 0.55, 1 + p * 0.25, 1 + p * 0.55);
        innerPillar.scale.set(1 + p * 0.3, 1 + p * 0.35, 1 + p * 0.3);
        groundRing.scale.setScalar(1 + p * 2.1);
        for (const w of wings) {
          w.mesh.scale.set(w.side * (1 + p * 0.75), 1 + p * 0.65, 1);
          w.mesh.position.y = 1.45 + p * 0.9;
        }
      },
    });

    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 2.0 + Math.random() * 4.5;
      this._addParticle({
        x: toX + Math.cos(ang) * 0.4,
        y: 0.4 + Math.random() * 0.8,
        z: toZ + Math.sin(ang) * 0.4,
        vx: Math.cos(ang) * spd,
        vy: 3.8 + Math.random() * 5.2,
        vz: Math.sin(ang) * spd,
        size: 1.35,
        endSize: 0.18,
        color: i % 3 === 0 ? 0xfde047 : 0xf97316,
        map: this.tex.flame,
        opacity: 0.95,
        duration: 0.62 + Math.random() * 0.28,
        gravity: -0.8,
      });
    }
  }

  spawnRiverStep(x, z, dirX = 0, dirZ = 0, intensity = 0.6) {
    const count = intensity >= 0.75 ? 5 : 3;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.45 + Math.random() * 0.75;
      this._addParticle({
        x: x + (Math.random() - 0.5) * 0.28,
        y: WATER_Y + 0.03,
        z: z + (Math.random() - 0.5) * 0.28,
        vx: Math.cos(ang) * spd - dirX * 0.32,
        vy: 0.9 + Math.random() * 0.6,
        vz: Math.sin(ang) * spd - dirZ * 0.32,
        gravity: 7.8,
        drag: 0.94,
        size: 0.04 + Math.random() * 0.03,
        endSize: 0.015,
        color: i % 2 === 0 ? 0xdff7fc : 0x9fe3ee,
        map: this.tex.softGlow,
        opacity: Math.min(0.40, 0.22 + intensity * 0.16),
        duration: 0.28 + Math.random() * 0.06,
        additive: false,
        minY: WATER_Y,
      });
    }

    const ringOp = Math.min(0.28, 0.16 + intensity * 0.11);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.24, 24),
      new THREE.MeshBasicMaterial({
        color: 0xbfeef7,
        transparent: true,
        opacity: ringOp,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    ring.userData.baseOp = ringOp;
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, WATER_Y + 0.025, z);
    this.scene.add(ring);
    this.effects.push({ mesh: ring, age: 0, duration: 0.50, expand: 1.8 });
  }
}
