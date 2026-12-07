import * as THREE from 'three';
import {
  VFX_SHARED_TIME,
  createAnimatedShaderMaterial,
  getSharedGeometry,
  getSharedSubdivPlane,
  getSharedTexture,
  getSharedVfxGeometries,
  getSharedVfxTextures,
  markSharedGeometry,
} from './vfx_shaders.js';

const _UP = new THREE.Vector3(0, 1, 0);
const _TMP_A = new THREE.Vector3();
const _TMP_B = new THREE.Vector3();
const _TMP_DELTA = new THREE.Vector3();
const _TMP_DIR = new THREE.Vector3();
const _TMP_RIGHT = new THREE.Vector3();

function _toVec3(p, fallbackY = 0) {
  if (!p) return new THREE.Vector3(0, fallbackY, 0);
  if (p.isVector3) return p.clone();
  return new THREE.Vector3(p.x || 0, p.y !== undefined ? p.y : fallbackY, p.z || 0);
}

function _getTex(vfxCtx, key) {
  if (vfxCtx && vfxCtx.tex && vfxCtx.tex[key]) return vfxCtx.tex[key];
  return getSharedTexture(key);
}

function _emitParticle(vfxCtx, opts) {
  if (!vfxCtx) return;
  const payload = { ...opts };
  if (!payload.map && payload.texKey) {
    payload.map = _getTex(vfxCtx, payload.texKey);
  }
  delete payload.texKey;
  if (typeof vfxCtx.spawnParticle === 'function') {
    vfxCtx.spawnParticle(payload);
  } else if (typeof vfxCtx._addParticle === 'function') {
    vfxCtx._addParticle(payload);
  }
}

function _pushEffect(vfxCtx, mesh, duration, opts = {}) {
  if (vfxCtx?.scene && typeof vfxCtx.scene.add === 'function') {
    vfxCtx.scene.add(mesh);
  }
  const entry = {
    mesh,
    age: opts.age ?? 0,
    duration: Math.max(0.05, duration || 0.35),
    expand: opts.expand ?? 0,
    sweepZ: !!opts.sweepZ,
    onUpdate: opts.onUpdate || null,
  };
  if (Array.isArray(vfxCtx?.effects)) {
    vfxCtx.effects.push(entry);
  }
  return entry;
}

function _makeSharedMesh(geo, mat, baseOp = null) {
  const m = new THREE.Mesh(geo, mat);
  markSharedGeometry(m);
  if (baseOp !== null) {
    m.userData.baseOp = baseOp;
  }
  return m;
}

function _makeSprite(tex, color, opacity = 0.9, additive = true) {
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.userData.baseOp = opacity;
  return sp;
}

function _getAbilityGeometries() {
  const base = getSharedVfxGeometries();
  return {
    ...base,
    beamCylUnit: getSharedGeometry('vfx_ab_beam_cyl', () => {
      const g = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
      g.translate(0, 0.5, 0);
      g.rotateX(Math.PI / 2);
      return g;
    }),
    beamPlaneUnit: getSharedGeometry('vfx_ab_beam_plane', () => {
      const g = new THREE.PlaneGeometry(1, 1, 16, 1);
      g.translate(0.5, 0, 0);
      g.rotateY(-Math.PI / 2);
      return g;
    }),
    beamConeUnit: getSharedGeometry('vfx_ab_beam_cone', () => {
      const g = new THREE.ConeGeometry(1, 1, 14, 1, true);
      g.rotateX(Math.PI / 2);
      return g;
    }),
    star5: getSharedGeometry('vfx_ab_star5', () => {
      const shape = new THREE.Shape();
      const outerR = 0.48;
      const innerR = 0.21;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? outerR : innerR;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      }
      shape.closePath();
      return new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 1 });
    }),
    butterflyWing: getSharedGeometry('vfx_ab_wing', () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.bezierCurveTo(0.45, 0.55, 1.05, 0.72, 0.95, 0.18);
      s.bezierCurveTo(1.12, -0.25, 0.58, -0.58, 0, -0.15);
      return new THREE.ShapeGeometry(s);
    }),
    phoenixWing: getSharedGeometry('vfx_ab_phoenix_wing', () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.bezierCurveTo(0.8, 1.3, 2.2, 1.9, 2.8, 0.85);
      s.bezierCurveTo(2.3, 0.15, 1.1, -0.35, 0, -0.2);
      return new THREE.ShapeGeometry(s);
    }),
    clawSlash: getSharedGeometry('vfx_ab_claw_slash', () => {
      const s = new THREE.Shape();
      const len = 3.2;
      s.moveTo(-len * 0.48, -0.04);
      s.lineTo(-len * 0.22, 0.12);
      s.lineTo(-len * 0.08, 0.08);
      s.lineTo(len * 0.12, 0.16);
      s.lineTo(len * 0.34, 0.10);
      s.lineTo(len * 0.52, 0.0);
      s.lineTo(len * 0.30, -0.09);
      s.lineTo(len * 0.06, -0.14);
      s.lineTo(-len * 0.18, -0.07);
      s.closePath();
      return new THREE.ShapeGeometry(s);
    }),
    diamondRing: getSharedGeometry('vfx_ab_diamond_ring', () => {
      return new THREE.RingGeometry(0.76, 1.0, 4);
    }),
    crescentArc: getSharedGeometry('vfx_ab_crescent', () => {
      return new THREE.RingGeometry(0.62, 1.0, 24, 1, -Math.PI * 0.42, Math.PI * 0.84);
    }),
    lotusPetal: getSharedGeometry('vfx_ab_lotus_petal', () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.quadraticCurveTo(0.28, 0.38, 0, 0.92);
      s.quadraticCurveTo(-0.28, 0.38, 0, 0);
      return new THREE.ShapeGeometry(s);
    }),
    kunaiBlade: getSharedGeometry('vfx_ab_kunai', () => {
      const g = new THREE.ConeGeometry(0.09, 0.58, 4);
      g.rotateX(Math.PI / 2);
      return g;
    }),
  };
}

const ELEMENT_PALETTES = {
  fire: { shader: 'beam_flow', colorA: 0xf97316, colorB: 0x991b1b, colorC: 0xfef08a, texKey: 'flame' },
  ordnance: { shader: 'beam_flow', colorA: 0xf59e0b, colorB: 0x78350f, colorC: 0xfef08a, texKey: 'flame' },
  ice: { shader: 'prism_light', colorA: 0x67e8f9, colorB: 0x0f766e, colorC: 0xecfeff, texKey: 'frost' },
  poison: { shader: 'beam_flow', colorA: 0x4ade80, colorB: 0x14532d, colorC: 0xd9f99d, texKey: 'smoke' },
  water: { shader: 'beam_flow', colorA: 0x22d3ee, colorB: 0x0e7490, colorC: 0xe0f2fe, texKey: 'softGlow' },
  shadow: { shader: 'shadow_wraith', colorA: 0x4f46e5, colorB: 0x09091a, colorC: 0xa855f7, texKey: 'smoke' },
  cosmic: { shader: 'prism_light', colorA: 0xc084fc, colorB: 0x1e1b4b, colorC: 0xfacc15, texKey: 'softGlow' },
  wind: { shader: 'beam_flow', colorA: 0xbae6fd, colorB: 0x0284c7, colorC: 0xffffff, texKey: 'softGlow' },
  nature: { shader: 'beam_flow', colorA: 0x4ade80, colorB: 0x15803d, colorC: 0xd9f99d, texKey: 'softGlow' },
  heal: { shader: 'beam_flow', colorA: 0x34d399, colorB: 0x065f46, colorC: 0xfef08a, texKey: 'softGlow' },
  light: { shader: 'prism_light', colorA: 0xfacc15, colorB: 0x312e81, colorC: 0x22d3ee, texKey: 'softGlow' },
  electric: { shader: 'beam_flow', colorA: 0x38bdf8, colorB: 0x1d4ed8, colorC: 0xfef08a, texKey: 'lightning' },
};

function _getPalette(element, overrideColor) {
  const p = ELEMENT_PALETTES[element] || ELEMENT_PALETTES.cosmic;
  return {
    shader: p.shader,
    colorA: overrideColor !== undefined ? overrideColor : p.colorA,
    colorB: p.colorB,
    colorC: p.colorC,
    texKey: p.texKey,
  };
}

// ==================== 1. ELEMENTAL BEAM (NON-ELECTRIC NEVER USES LIGHTNING!) ====================
export function spawnElementalBeamVfx(vfxCtx, start, end, element = 'cosmic', color = 0x38bdf8, radius = 0.22, duration = 0.32) {
  const sVec = _toVec3(start, 1.0);
  const eVec = _toVec3(end, 1.0);
  const diff = _TMP_DELTA.subVectors(eVec, sVec);
  const len = diff.length();
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const pal = _getPalette(element, color);
  const isElectric = element === 'electric';
  const grp = new THREE.Group();

  // Inner bright core cylinder (shared geometry)
  const coreMat = new THREE.MeshBasicMaterial({
    color: isElectric ? 0xfef9c3 : pal.colorC,
    transparent: true,
    opacity: 0.92,
    blending: element === 'shadow' ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = _makeSharedMesh(geos.beamCylUnit, coreMat, 0.92);
  core.scale.set(radius * 0.36, radius * 0.36, len);
  grp.add(core);

  // Shader-driven elemental energy sheath (ZERO lightning texture for non-electric!)
  const sheathMat = createAnimatedShaderMaterial(pal.shader, {
    colorA: pal.colorA,
    colorB: pal.colorB,
    colorC: pal.colorC,
    opacity: 0.78,
    additive: element !== 'shadow',
    depthWrite: false,
    width: len,
    height: radius * 2.2,
  });
  const ribbonV = _makeSharedMesh(geos.beamPlaneUnit, sheathMat, 0.78);
  ribbonV.scale.set(1, radius * 2.4, len);
  const ribbonH = _makeSharedMesh(geos.beamPlaneUnit, sheathMat, 0.78);
  ribbonH.scale.set(1, radius * 2.4, len);
  ribbonH.rotation.z = Math.PI / 2;
  grp.add(ribbonV, ribbonH);

  // Jagged lightning arcs ONLY when element === 'electric'
  let arcLine = null;
  if (isElectric) {
    const segs = Math.min(18, Math.max(6, Math.round(len * 0.7)));
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const jit = (i === 0 || i === segs) ? 0 : Math.max(0.12, radius * 0.9);
      pts.push(new THREE.Vector3(
        (Math.random() - 0.5) * jit,
        (Math.random() - 0.5) * jit,
        f * len
      ));
    }
    const arcMat = new THREE.LineBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.95,
    });
    arcLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), arcMat);
    arcLine.userData.baseOp = 0.95;
    grp.add(arcLine);
  }

  grp.position.copy(sVec);
  grp.lookAt(eVec);
  grp.userData.occludeStart = sVec.clone();
  grp.userData.occludeEnd = eVec.clone();
  grp.userData.clipZ = true;
  grp.userData.baseScaleZ = grp.scale.z;

  const eff = _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e, dt, alpha) => {
      if (e.age < 0) return;
      const w = 0.65 + 0.35 * alpha;
      ribbonV.scale.y = radius * 2.4 * w;
      ribbonH.scale.y = radius * 2.4 * w;
    },
  });

  // 3 subtle elemental motes along the beam path
  const pCount = Math.min(4, Math.max(2, Math.round(len / 8)));
  for (let i = 1; i <= pCount; i++) {
    const f = i / (pCount + 1);
    _emitParticle(vfxCtx, {
      x: sVec.x + diff.x * f,
      y: sVec.y + diff.y * f,
      z: sVec.z + diff.z * f,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0.6 + Math.random() * 1.2,
      vz: (Math.random() - 0.5) * 1.4,
      size: Math.max(0.28, radius * 1.6),
      endSize: 0.06,
      color: pal.colorA,
      texKey: isElectric ? 'lightning' : pal.texKey,
      opacity: 0.72,
      duration: duration * 0.85,
      additive: element !== 'shadow',
    });
  }
  return eff;
}

// ==================== 2. MIKS X: BASSQUAKE (SEISMIC SOUNDWAVE WALL) ====================
export function spawnMiksBassquake(vfxCtx, ox, oz, ux, uz, range = 30, width = 7.5, duration = 0.72) {
  const geos = _getAbilityGeometries();
  const yaw = Math.atan2(ux, uz);
  const grp = new THREE.Group();
  grp.position.set(ox, 0.08, oz);
  grp.rotation.y = yaw;
  grp.userData.occludeStart = new THREE.Vector3(ox, 0.5, oz);
  grp.userData.occludeEnd = new THREE.Vector3(ox + ux * range, 0.5, oz + uz * range);

  // 1. Ground subwoofer equalizer distortion carpet along corridor
  const carpetMat = createAnimatedShaderMaterial('sonic_wave', {
    colorA: 0x06b6d4,
    colorB: 0x083344,
    colorC: 0x4ade80,
    opacity: 0.74,
    additive: true,
    depthWrite: false,
    width,
    height: range,
  });
  const carpet = _makeSharedMesh(getSharedSubdivPlane(24, 6), carpetMat, 0.74);
  carpet.rotation.x = -Math.PI / 2;
  carpet.scale.set(width, range, 1);
  carpet.position.set(0, 0.04, range * 0.5);
  grp.add(carpet);

  // 2. 4 concentric arched sonic wave crests advancing along corridor
  const waveMatA = createAnimatedShaderMaterial('sonic_wave', {
    colorA: 0x22d3ee,
    colorB: 0x0e7490,
    colorC: 0x4ade80,
    opacity: 0.90,
    additive: true,
    depthWrite: false,
    width,
    height: 3.2,
    waveAmp: 1.4,
  });
  const crestMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const crests = [];
  const waveCount = 4;
  for (let i = 0; i < waveCount; i++) {
    const wGrp = new THREE.Group();
    const wallH = 2.6 + (i % 2) * 0.65;
    const wavePlane = _makeSharedMesh(getSharedSubdivPlane(24, 6), waveMatA, 0.90);
    wavePlane.scale.set(width * (0.86 + i * 0.05), wallH, 1);
    wavePlane.position.y = wallH * 0.5;

    const arch = _makeSharedMesh(geos.crescentArc, crestMat, 0.88);
    arch.scale.set(width * 0.52, wallH * 0.55, 1);
    arch.rotation.z = Math.PI * 0.5;
    arch.position.y = wallH * 0.65;

    wGrp.add(wavePlane, arch);
    wGrp.position.set(0, 0, 0.5);
    grp.add(wGrp);
    crests.push({ mesh: wGrp, delay: i * 0.10 });
  }

  // 3. Side frequency-bar equalizer pillars (6 pairs = 12 shared unitBox meshes)
  const barMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const barMintMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const eqBars = [];
  const barPairs = 6;
  for (let i = 0; i < barPairs; i++) {
    const zPos = ((i + 0.5) / barPairs) * range;
    for (const side of [-1, 1]) {
      const b = _makeSharedMesh(geos.unitBox, i % 2 === 0 ? barMat : barMintMat, 0.85);
      b.scale.set(0.28, 1.4, 0.45);
      b.position.set(side * (width * 0.52), 0.7, zPos);
      grp.add(b);
      eqBars.push({ mesh: b, zNorm: (i + 0.5) / barPairs, phase: i * 0.9 + (side > 0 ? 0.5 : 0) });
    }
  }

  // 4. Ground bass shockwave rings along the corridor
  const shockRingMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockRings = [];
  for (let i = 0; i < 3; i++) {
    const sr = _makeSharedMesh(geos.unitRingThin, shockRingMat, 0.82);
    sr.rotation.x = -Math.PI / 2;
    sr.position.set(0, 0.06, (i + 1) * (range * 0.28));
    sr.scale.setScalar(0.5);
    grp.add(sr);
    shockRings.push({ mesh: sr, delay: i * 0.14 });
  }

  const eff = _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const t = VFX_SHARED_TIME.value;
      const p = Math.min(1, e.age / e.duration);
      for (let i = 0; i < crests.length; i++) {
        const c = crests[i];
        const cp = Math.max(0, Math.min(1, (e.age - c.delay) / Math.max(0.2, e.duration - c.delay * 0.6)));
        c.mesh.position.z = cp * range;
        c.mesh.scale.y = 0.75 + Math.sin(cp * Math.PI) * 0.45;
      }
      for (let i = 0; i < eqBars.length; i++) {
        const eb = eqBars[i];
        const waveHit = Math.exp(-Math.pow((p - eb.zNorm) * 4.5, 2));
        const h = 0.45 + waveHit * 2.4 + Math.abs(Math.sin(t * 18.0 + eb.phase)) * 0.95;
        eb.mesh.scale.y = h;
        eb.mesh.position.y = h * 0.5;
      }
      for (let i = 0; i < shockRings.length; i++) {
        const sr = shockRings[i];
        const sp = Math.max(0, Math.min(1, (e.age - sr.delay) / Math.max(0.2, e.duration - sr.delay)));
        sr.mesh.scale.setScalar(0.6 + sp * (width * 0.62));
      }
    },
  });

  for (let i = 0; i < 6; i++) {
    const f = (i + 0.5) / 6;
    _emitParticle(vfxCtx, {
      x: ox + ux * (range * f) + (Math.random() - 0.5) * (width * 0.5),
      y: 0.75 + Math.random() * 1.1,
      z: oz + uz * (range * f) + (Math.random() - 0.5) * (width * 0.5),
      vx: ux * 4.0,
      vy: 1.4,
      vz: uz * 4.0,
      size: 1.05,
      endSize: 0.18,
      color: i % 2 === 0 ? 0x06b6d4 : 0x4ade80,
      texKey: 'softGlow',
      opacity: 0.85,
      duration: 0.42,
    });
  }
  return eff;
}

// ==================== 3. OMEN Q: PARANOIA (HAUNTED SHADOW WRAITH) ====================
export function spawnOmenParanoiaVfx(vfxCtx, ox, oz, ux, uz, range = 10, radius = 2.5, duration = 0.55) {
  const geos = _getAbilityGeometries();
  const yaw = Math.atan2(ux, uz);
  const root = new THREE.Group();
  root.position.set(ox, 0, oz);
  root.rotation.y = yaw;
  root.userData.occludeStart = new THREE.Vector3(ox, 1.35, oz);
  root.userData.occludeEnd = new THREE.Vector3(ox + ux * range, 1.35, oz + uz * range);

  // 1. Trailing dark smoky tunnel ribbon along corridor (shadow_wraith shader, ZERO lightning!)
  const tunnelMat = createAnimatedShaderMaterial('shadow_wraith', {
    colorA: 0x4f46e5,
    colorB: 0x050510,
    colorC: 0x818cf8,
    opacity: 0.86,
    additive: false,
    depthWrite: false,
    width: range,
    height: radius * 1.9,
  });
  const tunnelV = _makeSharedMesh(geos.beamPlaneUnit, tunnelMat, 0.86);
  tunnelV.position.set(0, 1.35, 0);
  tunnelV.scale.set(1, radius * 1.6, range);
  const tunnelH = _makeSharedMesh(geos.beamPlaneUnit, tunnelMat, 0.86);
  tunnelH.position.set(0, 1.35, 0);
  tunnelH.rotation.z = Math.PI / 2;
  tunnelH.scale.set(1, radius * 1.9, range);
  root.add(tunnelV, tunnelH);

  // 2. Fast-moving Shadow Wraith Head
  const wraith = new THREE.Group();
  wraith.position.set(0, 1.35, 0);

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x09091a,
    emissive: 0x312e81,
    emissiveIntensity: 1.15,
    roughness: 0.28,
    transparent: true,
    opacity: 0.96,
  });
  const core = _makeSharedMesh(geos.unitSphere, coreMat, 0.96);
  core.scale.set(radius * 0.44, radius * 0.50, radius * 0.58);
  wraith.add(core);

  // Glowing haunted phantom eyes!
  const eyeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.98,
  });
  const eyeGlowMat = new THREE.MeshBasicMaterial({
    color: 0xa5b4fc,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const sx of [-1, 1]) {
    const eye = _makeSharedMesh(geos.unitOctahedron, eyeMat, 0.98);
    eye.scale.set(radius * 0.08, radius * 0.13, radius * 0.06);
    eye.position.set(sx * radius * 0.17, radius * 0.09, radius * 0.48);
    eye.rotation.z = sx * -0.32;
    const eyeFlare = _makeSharedMesh(geos.unitOctahedron, eyeGlowMat, 0.9);
    eyeFlare.scale.set(radius * 0.14, radius * 0.05, radius * 0.04);
    eyeFlare.position.copy(eye.position);
    eyeFlare.rotation.z = sx * -0.32;
    wraith.add(eye, eyeFlare);
  }

  // Swirling shadow vortex rings
  const ringMat1 = new THREE.MeshBasicMaterial({ color: 0x312e81, transparent: true, opacity: 0.88, depthWrite: false });
  const ringMat2 = new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false });
  const ring1 = _makeSharedMesh(geos.unitTorus, ringMat1, 0.88);
  ring1.scale.setScalar(radius * 0.68);
  const ring2 = _makeSharedMesh(geos.unitTorus, ringMat2, 0.78);
  ring2.scale.setScalar(radius * 0.88);
  ring2.rotation.y = Math.PI * 0.3;
  wraith.add(ring1, ring2);

  // Trailing dark shadow wraith cloak ribbons attached to wraith
  const cloakMat = createAnimatedShaderMaterial('shadow_wraith', {
    colorA: 0x6366f1,
    colorB: 0x050510,
    colorC: 0xc084fc,
    opacity: 0.88,
    additive: false,
    depthWrite: false,
    width: radius * 3.0,
    height: radius * 1.4,
  });
  const cloak = _makeSharedMesh(getSharedSubdivPlane(18, 6), cloakMat, 0.88);
  cloak.rotation.y = Math.PI / 2;
  cloak.scale.set(radius * 2.6, radius * 1.35, 1);
  cloak.position.set(0, 0, -radius * 1.25);
  wraith.add(cloak);

  root.add(wraith);

  const eff = _pushEffect(vfxCtx, root, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      const dist = range * p;
      wraith.position.z = dist;
      ring1.rotation.z += dt * 9.0;
      ring2.rotation.z -= dt * 11.0;
      ring2.rotation.x += dt * 4.5;
      tunnelV.scale.z = Math.max(0.5, dist);
      tunnelH.scale.z = Math.max(0.5, dist);
    },
  });

  // Drifting dark shadow smoke particles along corridor (additive: false, ZERO lightning!)
  for (let i = 0; i < 6; i++) {
    const f = (i + 0.5) / 6;
    _emitParticle(vfxCtx, {
      x: ox + ux * (range * f) + (Math.random() - 0.5) * radius,
      y: 1.0 + Math.random() * 0.8,
      z: oz + uz * (range * f) + (Math.random() - 0.5) * radius,
      vx: ux * 2.5 + (Math.random() - 0.5) * 1.2,
      vy: 0.4 + Math.random() * 0.8,
      vz: uz * 2.5 + (Math.random() - 0.5) * 1.2,
      size: Math.max(1.2, radius * 0.75),
      endSize: Math.max(1.8, radius * 1.15),
      color: i % 2 === 0 ? 0x1e1b4b : 0x312e81,
      texKey: 'smoke',
      opacity: 0.78,
      duration: duration * 1.05,
      additive: false,
    });
  }
  return eff;
}

// ==================== 4. ISO Q: UNDERCUT (HEXAGONAL PRISM WAVE) ====================
export function spawnIsoUndercut(vfxCtx, ox, oz, ux, uz, range = 26, width = 4.0, duration = 0.52) {
  const geos = _getAbilityGeometries();
  const yaw = Math.atan2(ux, uz);
  const root = new THREE.Group();
  root.position.set(ox, 0.08, oz);
  root.rotation.y = yaw;
  root.userData.occludeStart = new THREE.Vector3(ox, 0.5, oz);
  root.userData.occludeEnd = new THREE.Vector3(ox + ux * range, 0.5, oz + uz * range);

  // Floor radianite corridor carpet (iso_prism shader)
  const carpetMat = createAnimatedShaderMaterial('iso_prism', {
    colorA: 0xa855f7,
    colorB: 0x1e093b,
    colorC: 0x22d3ee,
    opacity: 0.80,
    additive: true,
    depthWrite: false,
    width,
    height: range,
  });
  const carpet = _makeSharedMesh(getSharedSubdivPlane(18, 6), carpetMat, 0.80);
  carpet.rotation.x = -Math.PI / 2;
  carpet.scale.set(width, range, 1);
  carpet.position.set(0, 0.04, range * 0.5);
  root.add(carpet);

  // Slicing forward purple-cyan hexagonal prism wave wall
  const waveGrp = new THREE.Group();
  const waveMat = createAnimatedShaderMaterial('iso_prism', {
    colorA: 0xc084fc,
    colorB: 0x312e81,
    colorC: 0x22d3ee,
    opacity: 0.92,
    additive: true,
    depthWrite: false,
    width,
    height: 2.4,
  });
  const waveWall = _makeSharedMesh(getSharedSubdivPlane(18, 6), waveMat, 0.92);
  waveWall.scale.set(width, 2.4, 1);
  waveWall.position.y = 1.25;

  const edgeMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const topBlade = _makeSharedMesh(geos.unitBox, edgeMat, 0.92);
  topBlade.scale.set(width * 1.04, 0.14, 0.26);
  topBlade.position.y = 2.45;
  waveGrp.add(waveWall, topBlade);
  root.add(waveGrp);

  // Floor radianite fracture shards along path
  const shardMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shards = [];
  for (let i = 0; i < 6; i++) {
    const sh = _makeSharedMesh(geos.unitOctahedron, shardMat, 0.88);
    const sx = ((i % 2 === 0 ? 1 : -1) * (0.25 + (i % 3) * 0.18)) * (width * 0.5);
    const sz = ((i + 0.6) / 6.5) * range;
    sh.position.set(sx, 0.35, sz);
    sh.scale.set(0.24, 0.52, 0.24);
    sh.rotation.set(0.3, i * 0.9, 0.25);
    root.add(sh);
    shards.push({ mesh: sh, threshold: (i + 0.6) / 6.5 });
  }

  return _pushEffect(vfxCtx, root, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      waveGrp.position.z = p * range;
      for (let i = 0; i < shards.length; i++) {
        const s = shards[i];
        s.mesh.visible = p >= s.threshold * 0.7;
        s.mesh.rotation.y += dt * 4.5;
      }
    },
  });
}

// ==================== 5. WAYLAY X: CONVERGENT PATHS (SPEED-OF-LIGHT CORRIDOR) ====================
export function spawnWaylayConvergentPaths(vfxCtx, ox, oz, ux, uz, range = 32, width = 20.0, duration = 0.68) {
  const geos = _getAbilityGeometries();
  const yaw = Math.atan2(ux, uz);
  const root = new THREE.Group();
  root.position.set(ox, 0.08, oz);
  root.rotation.y = yaw;
  root.userData.occludeStart = new THREE.Vector3(ox, 0.5, oz);
  root.userData.occludeEnd = new THREE.Vector3(ox + ux * range, 0.5, oz + uz * range);

  // Radiant golden-cyan prism light corridor carpet
  const prismMat = createAnimatedShaderMaterial('prism_light', {
    colorA: 0xfacc15,
    colorB: 0x1e1b4b,
    colorC: 0x22d3ee,
    opacity: 0.82,
    additive: true,
    depthWrite: false,
    width,
    height: range,
  });
  const carpet = _makeSharedMesh(getSharedSubdivPlane(24, 8), prismMat, 0.82);
  carpet.rotation.x = -Math.PI / 2;
  carpet.scale.set(width, range, 1);
  carpet.position.set(0, 0.04, range * 0.5);
  root.add(carpet);

  // 4 streaking refractive prism rays shooting along the corridor
  const rayMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0xfef08a,
    colorB: 0xf59e0b,
    colorC: 0x67e8f9,
    opacity: 0.85,
    additive: true,
    depthWrite: false,
    width: range,
    height: 1.2,
  });
  for (let i = 0; i < 4; i++) {
    const rx = (-0.36 + (i / 3) * 0.72) * width;
    const ray = _makeSharedMesh(geos.beamPlaneUnit, rayMat, 0.85);
    ray.position.set(rx, 0.55 + (i % 2) * 0.35, 0);
    ray.scale.set(1, 0.85, range);
    ray.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.25;
    root.add(ray);
  }

  // Sweeping golden-cyan hinder wave front
  const frontGrp = new THREE.Group();
  const frontBarMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const frontBar = _makeSharedMesh(geos.unitBox, frontBarMat, 0.94);
  frontBar.scale.set(width, 0.36, 0.65);
  frontBar.position.y = 0.24;

  const frontPrism = _makeSharedMesh(getSharedSubdivPlane(18, 4), prismMat, 0.90);
  frontPrism.scale.set(width, 2.2, 1);
  frontPrism.position.y = 1.15;
  frontGrp.add(frontBar, frontPrism);
  root.add(frontGrp);

  const eff = _pushEffect(vfxCtx, root, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      frontGrp.position.z = p * range;
    },
  });

  // Shimmering light-shard particles
  for (let i = 0; i < 8; i++) {
    const f = (i + 0.5) / 8;
    _emitParticle(vfxCtx, {
      x: ox + ux * (range * f) + (Math.random() - 0.5) * (width * 0.65),
      y: 0.65 + Math.random() * 1.4,
      z: oz + uz * (range * f) + (Math.random() - 0.5) * (width * 0.65),
      vx: ux * 5.0,
      vy: 1.1 + Math.random() * 1.4,
      vz: uz * 5.0,
      size: 0.9,
      endSize: 0.12,
      color: i % 2 === 0 ? 0xfacc15 : 0x22d3ee,
      texKey: 'softGlow',
      opacity: 0.90,
      duration: 0.45,
    });
  }
  return eff;
}

// ==================== 6. SOVA X: HUNTER'S FURY BEAM ====================
export function spawnSovaFuryBeam(vfxCtx, start, end, duration = 0.45) {
  const sVec = _toVec3(start, 1.5);
  const eVec = _toVec3(end, 1.5);
  const diff = _TMP_DELTA.subVectors(eVec, sVec);
  const len = diff.length();
  if (len < 0.1) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();

  // Bright piercing white-cyan core lance
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = _makeSharedMesh(geos.beamCylUnit, coreMat, 0.98);
  core.scale.set(0.24, 0.24, len);

  // Outer electric-blue ionization beam
  const outerMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0x38bdf8,
    colorB: 0x1d4ed8,
    colorC: 0xe0f2fe,
    opacity: 0.86,
    additive: true,
    depthWrite: false,
    width: len,
    height: 1.4,
  });
  const outerCyl = _makeSharedMesh(geos.beamCylUnit, outerMat, 0.86);
  outerCyl.scale.set(0.62, 0.62, len);
  grp.add(core, outerCyl);

  // Twin counter-rotating spiral energy ribbons
  const spiralMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0x60a5fa,
    colorB: 0x1e3a8a,
    colorC: 0xffffff,
    opacity: 0.82,
    additive: true,
    depthWrite: false,
    width: len,
    height: 1.1,
  });
  const spiralA = _makeSharedMesh(geos.beamPlaneUnit, spiralMat, 0.82);
  spiralA.scale.set(1, 1.35, len);
  const spiralB = _makeSharedMesh(geos.beamPlaneUnit, spiralMat, 0.82);
  spiralB.scale.set(1, 1.35, len);
  spiralB.rotation.z = Math.PI * 0.5;
  grp.add(spiralA, spiralB);

  // 5 supersonic shock cones spaced along the shot
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cones = [];
  const coneCount = Math.min(6, Math.max(4, Math.round(len / 12)));
  for (let i = 0; i < coneCount; i++) {
    const cone = _makeSharedMesh(geos.beamConeUnit, coneMat, 0.72);
    const zDist = ((i + 0.6) / (coneCount + 0.5)) * len;
    const sc = 0.85 + i * 0.14;
    cone.scale.set(sc, sc, 1.45);
    cone.position.z = zDist;
    grp.add(cone);
    cones.push(cone);
  }

  // Glowing arrow-tip flash at forward tip
  const tipFlash = _makeSprite(_getTex(vfxCtx, 'softGlow'), 0x38bdf8, 0.96, true);
  tipFlash.scale.set(2.4, 2.4, 1);
  tipFlash.position.z = Math.min(len, 1.5);
  grp.add(tipFlash);

  grp.position.copy(sVec);
  grp.lookAt(eVec);
  grp.userData.occludeStart = sVec.clone();
  grp.userData.occludeEnd = eVec.clone();
  grp.userData.clipZ = true;
  grp.userData.baseScaleZ = grp.scale.z;

  const eff = _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      spiralA.rotation.z += dt * 14.0;
      spiralB.rotation.z -= dt * 14.0;
      for (let i = 0; i < cones.length; i++) {
        cones[i].scale.x += dt * 1.4;
        cones[i].scale.y += dt * 1.4;
      }
    },
  });

  // Lingering azure ionization particles
  const pCnt = 6;
  for (let i = 0; i < pCnt; i++) {
    const f = (i + 0.5) / pCnt;
    _emitParticle(vfxCtx, {
      x: sVec.x + diff.x * f,
      y: sVec.y + diff.y * f,
      z: sVec.z + diff.z * f,
      vx: (Math.random() - 0.5) * 1.6,
      vy: 0.4 + Math.random() * 1.2,
      vz: (Math.random() - 0.5) * 1.6,
      size: 0.9,
      endSize: 0.12,
      color: i % 2 === 0 ? 0x38bdf8 : 0xe0f2fe,
      texKey: 'softGlow',
      opacity: 0.85,
      duration: duration * 1.1,
    });
  }
  return eff;
}

// ==================== 7. JETT X: BLADE STORM KUNAI PROJECTILE ====================
export function spawnJettKnifeProj(vfxCtx, start, end, duration = 0.16) {
  const sVec = _toVec3(start, 1.5);
  const eVec = _toVec3(end, 1.5);
  const diff = _TMP_DELTA.subVectors(eVec, sVec);
  const len = diff.length();
  if (len < 0.1) return null;

  const geos = _getAbilityGeometries();
  const root = new THREE.Group();
  root.position.copy(sVec);
  root.lookAt(eVec);
  root.userData.occludeStart = sVec.clone();
  root.userData.occludeEnd = eVec.clone();

  // Sharp translucent wind-slice ribbon along trajectory
  const ribbonMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0xe0f2fe,
    colorB: 0x0284c7,
    colorC: 0xffffff,
    opacity: 0.84,
    additive: true,
    depthWrite: false,
    width: len,
    height: 0.28,
  });
  const ribbon = _makeSharedMesh(geos.beamPlaneUnit, ribbonMat, 0.84);
  ribbon.scale.set(1, 0.34, len);
  const ribbonCross = _makeSharedMesh(geos.beamPlaneUnit, ribbonMat, 0.84);
  ribbonCross.scale.set(1, 0.24, len);
  ribbonCross.rotation.z = Math.PI * 0.5;
  root.add(ribbon, ribbonCross);

  // Flying silver-cyan kunai blade streaking from start to end
  const kunai = buildThrownOrbMesh('wind', 0x38bdf8, 'jett_kunai');
  kunai.scale.setScalar(1.05);
  root.add(kunai);

  const eff = _pushEffect(vfxCtx, root, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      kunai.position.z = p * len;
      kunai.rotation.z += 0.35;
    },
  });

  // Air-burst spark at impact point
  for (let i = 0; i < 3; i++) {
    _emitParticle(vfxCtx, {
      x: eVec.x + (Math.random() - 0.5) * 0.25,
      y: eVec.y + (Math.random() - 0.5) * 0.25,
      z: eVec.z + (Math.random() - 0.5) * 0.25,
      vx: (Math.random() - 0.5) * 4.0,
      vy: 0.8 + Math.random() * 2.4,
      vz: (Math.random() - 0.5) * 4.0,
      size: 0.42,
      endSize: 0.05,
      color: i === 0 ? 0xffffff : 0x38bdf8,
      texKey: 'softGlow',
      opacity: 0.9,
      duration: 0.22,
    });
  }
  return eff;
}

// ==================== 8. CHAMBER Q & X: HEADHUNTER & TOUR DE FORCE ====================
export function spawnChamberShotBeam(vfxCtx, start, end, isUlt = false, duration = 0.28) {
  const sVec = _toVec3(start, 1.5);
  const eVec = _toVec3(end, 1.5);
  const diff = _TMP_DELTA.subVectors(eVec, sVec);
  const len = diff.length();
  if (len < 0.1) return null;

  const geos = _getAbilityGeometries();
  const root = new THREE.Group();
  root.position.copy(sVec);
  root.lookAt(eVec);
  root.userData.occludeStart = sVec.clone();
  root.userData.occludeEnd = eVec.clone();
  root.userData.clipZ = true;
  root.userData.baseScaleZ = root.scale.z;

  // Precision gold-white rail core
  const rad = isUlt ? 0.09 : 0.05;
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = _makeSharedMesh(geos.beamCylUnit, coreMat, 0.98);
  core.scale.set(rad * 0.5, rad * 0.5, len);

  const railMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0xfacc15,
    colorB: 0xb45309,
    colorC: 0xfef9c3,
    opacity: 0.90,
    additive: true,
    depthWrite: false,
    width: len,
    height: rad * 5.0,
  });
  const railV = _makeSharedMesh(geos.beamPlaneUnit, railMat, 0.90);
  railV.scale.set(1, rad * 5.2, len);
  const railH = _makeSharedMesh(geos.beamPlaneUnit, railMat, 0.90);
  railH.scale.set(1, rad * 5.2, len);
  railH.rotation.z = Math.PI * 0.5;
  root.add(core, railV, railH);

  // Geometric diamond muzzle & impact rings
  const diaMat = new THREE.MeshBasicMaterial({
    color: isUlt ? 0xfef08a : 0xfacc15,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const muzzleDia = _makeSharedMesh(geos.diamondRing, diaMat, 0.94);
  muzzleDia.scale.setScalar(isUlt ? 0.55 : 0.34);
  muzzleDia.position.z = 0.25;
  root.add(muzzleDia);

  const impactDia = _makeSharedMesh(geos.diamondRing, diaMat, 0.94);
  impactDia.scale.setScalar(isUlt ? 0.95 : 0.48);
  impactDia.position.z = Math.max(0.3, len - 0.1);
  root.add(impactDia);

  // Golden shatter burst for Tour De Force (X)
  let impactDia2 = null;
  if (isUlt) {
    impactDia2 = _makeSharedMesh(geos.diamondRing, diaMat, 0.94);
    impactDia2.scale.setScalar(0.62);
    impactDia2.rotation.z = Math.PI * 0.25;
    impactDia2.position.z = Math.max(0.3, len - 0.12);
    root.add(impactDia2);
  }

  const eff = _pushEffect(vfxCtx, root, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      muzzleDia.scale.setScalar((isUlt ? 0.55 : 0.34) * (1 + p * 0.9));
      impactDia.scale.setScalar((isUlt ? 0.95 : 0.48) * (1 + p * 1.4));
      impactDia.rotation.z += dt * 3.2;
      if (impactDia2) {
        impactDia2.scale.setScalar(0.62 * (1 + p * 2.0));
        impactDia2.rotation.z -= dt * 4.5;
      }
    },
  });

  if (isUlt) {
    for (let i = 0; i < 6; i++) {
      _emitParticle(vfxCtx, {
        x: eVec.x + (Math.random() - 0.5) * 0.3,
        y: eVec.y + (Math.random() - 0.5) * 0.3,
        z: eVec.z + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * 5.5,
        vy: 1.2 + Math.random() * 3.5,
        vz: (Math.random() - 0.5) * 5.5,
        size: 0.55,
        endSize: 0.06,
        color: i % 2 === 0 ? 0xfacc15 : 0xfef9c3,
        texKey: 'softGlow',
        opacity: 0.95,
        duration: 0.34,
      });
    }
  }
  return eff;
}

// ==================== 9. NEON Q (RELAY BOLT) & X (OVERDRIVE LASER) ====================
export function spawnNeonRelayBolt(vfxCtx, startOrX, endOrZ, radiusOrColor = 4.5, maybeColor = 0x22d3ee) {
  const geos = _getAbilityGeometries();
  const isPosPair = typeof startOrX === 'object' && startOrX !== null;

  let tx = 0;
  let ty = 0.14;
  let tz = 0;
  let radius = 4.5;
  let color = 0x22d3ee;

  if (isPosPair) {
    const sVec = _toVec3(startOrX, 1.4);
    const eVec = _toVec3(endOrZ, 0.25);
    tx = eVec.x;
    ty = Math.max(0.14, eVec.y);
    tz = eVec.z;
    if (typeof radiusOrColor === 'number' && radiusOrColor <= 20) radius = radiusOrColor;
    else if (typeof radiusOrColor === 'number') color = radiusOrColor;
    if (typeof maybeColor === 'number' && maybeColor > 20) color = maybeColor;

    // Electric arc projectile beam from start -> end
    spawnElementalBeamVfx(vfxCtx, sVec, eVec, 'electric', color, 0.18, 0.28);
  } else {
    tx = startOrX || 0;
    tz = endOrZ || 0;
    radius = typeof radiusOrColor === 'number' ? radiusOrColor : 4.5;
    color = maybeColor || 0x22d3ee;
  }

  // Crackling cyan-blue electric arc orb + zigzag spark filaments + double staggered concussion rings
  const root = new THREE.Group();
  root.position.set(tx, ty, tz);

  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const orb = _makeSharedMesh(geos.unitSphere, orbMat, 0.96);
  orb.scale.setScalar(0.55);
  orb.position.y = 0.55;
  root.add(orb);

  // Zigzag spark filaments radiating from center
  const filMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.95,
  });
  for (let f = 0; f < 4; f++) {
    const a = (f / 4) * Math.PI * 2 + 0.35;
    const pts = [new THREE.Vector3(0, 0.55, 0)];
    for (let s = 1; s <= 4; s++) {
      const r = (s / 4) * radius * 0.72;
      const jit = s === 4 ? 0 : 0.45;
      pts.push(new THREE.Vector3(
        Math.cos(a) * r + (Math.random() - 0.5) * jit,
        0.55 + (Math.random() - 0.5) * 0.55,
        Math.sin(a) * r + (Math.random() - 0.5) * jit
      ));
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), filMat);
    line.userData.baseOp = 0.95;
    root.add(line);
  }

  // Double staggered concussion rings (matching Neon Relay Bolt two-beat shock)
  const ringMatA = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringMatB = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.90,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringA = _makeSharedMesh(geos.unitRing, ringMatA, 0.92);
  ringA.rotation.x = -Math.PI / 2;
  ringA.position.set(-0.85, 0.06, 0.55);
  ringA.scale.setScalar(radius * 0.35);

  const ringB = _makeSharedMesh(geos.unitRing, ringMatB, 0.90);
  ringB.rotation.x = -Math.PI / 2;
  ringB.position.set(0.85, 0.08, -0.55);
  ringB.scale.setScalar(radius * 0.28);

  root.add(ringA, ringB);

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.random() * 0.5;
    _emitParticle(vfxCtx, {
      x: tx + Math.cos(a) * 0.4,
      y: ty + 0.55,
      z: tz + Math.sin(a) * 0.4,
      vx: Math.cos(a) * 4.5,
      vy: 1.4 + Math.random() * 2.2,
      vz: Math.sin(a) * 4.5,
      size: 0.72,
      endSize: 0.12,
      color: i % 2 === 0 ? 0x22d3ee : 0xfef08a,
      texKey: 'lightning',
      opacity: 0.94,
      duration: 0.36,
    });
  }

  return _pushEffect(vfxCtx, root, 0.58, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p1 = Math.min(1, e.age / 0.38);
      const p2 = Math.max(0, Math.min(1, (e.age - 0.12) / 0.42));
      ringA.scale.setScalar(radius * (0.35 + p1 * 0.72));
      ringB.scale.setScalar(radius * (0.28 + p2 * 0.80));
      orb.scale.setScalar(0.55 * (1 + p1 * 0.75));
    },
  });
}

export function spawnDeadlockHookTetherVfx(vfxCtx, start, end, duration = 0.45) {
  const sVec = _toVec3(start, 1.2);
  const eVec = _toVec3(end, 1.0);
  const len = sVec.distanceTo(eVec);
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.copy(sVec);
  grp.lookAt(eVec);
  grp.userData.occludeStart = sVec.clone();
  grp.userData.occludeEnd = eVec.clone();

  const wireMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0x38bdf8,
    colorB: 0x475569,
    colorC: 0xe0f2fe,
    opacity: 0.92,
    additive: true,
    depthWrite: false,
    width: len,
    height: 0.24,
  });
  const cord = _makeSharedMesh(geos.beamPlaneUnit, wireMat, 0.92);
  cord.scale.set(1, 0.22, len);
  const cordCross = _makeSharedMesh(geos.beamPlaneUnit, wireMat, 0.92);
  cordCross.scale.set(1, 0.22, len);
  cordCross.rotation.z = Math.PI * 0.5;
  grp.add(cord, cordCross);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const r = _makeSharedMesh(geos.unitRingThin, ringMat, 0.9);
    r.scale.setScalar(0.42);
    r.position.z = ((i + 1) / 4) * len;
    grp.add(r);
    rings.push(r);
  }

  grp.userData.occludePos = eVec.clone();

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      for (let i = 0; i < rings.length; i++) {
        rings[i].position.z = Math.max(0.1, ((i + 1) / 4) * len * (1 - p * 0.65));
      }
    },
  });
}

export function createNeonOverdriveLaserGroup() {
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();

  // Bright white-cyan core beam (scaled along local Y for drop-in compatibility with game.js orientation)
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xf0f9ff,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreMesh = _makeSharedMesh(geos.unitCylinderOpen, coreMat, 0.98);
  coreMesh.scale.set(0.024, 1, 0.024);

  // Outer electric plasma sheath
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerMesh = _makeSharedMesh(geos.unitCylinderOpen, outerMat, 0.62);
  outerMesh.scale.set(0.062, 1, 0.062);

  // Twin animated jittering electric arc strands (pre-allocated Float32Array, zero GC!)
  const segCount = 14;
  const makeStrand = (hex) => {
    const posArr = new Float32Array((segCount + 1) * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const mat = new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: 0.96 });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    return { line, posArr };
  };
  const strandA = makeStrand(0x38bdf8);
  const strandB = makeStrand(0xfef08a);

  // Fingertip spark burst & target electrocution burst
  const tipGlow = _makeSprite(getSharedTexture('softGlow'), 0x67e8f9, 0.95, true);
  tipGlow.scale.set(0.32, 0.32, 1);
  const hitGlow = _makeSprite(getSharedTexture('lightning'), 0xe0f2fe, 0.95, true);
  hitGlow.scale.set(0.65, 0.65, 1);

  const beamPivot = new THREE.Group();
  beamPivot.add(outerMesh, coreMesh, strandA.line, strandB.line);
  grp.add(beamPivot, tipGlow, hitGlow);
  grp.frustumCulled = false;

  grp.userData.beamPivot = beamPivot;
  grp.userData.coreMesh = coreMesh;
  grp.userData.outerMesh = outerMesh;
  grp.userData.strandA = strandA;
  grp.userData.strandB = strandB;
  grp.userData.segCount = segCount;
  grp.userData.tipGlow = tipGlow;
  grp.userData.hitGlow = hitGlow;
  return grp;
}

export function updateNeonOverdriveLaserGroup(grp, startPos, endPos, dt = 0.016, elapsed = null) {
  if (!grp || !startPos || !endPos) return;
  const ud = grp.userData || {};
  const sVec = _TMP_A.set(startPos.x || 0, startPos.y || 0, startPos.z || 0);
  const eVec = _TMP_B.set(endPos.x || 0, endPos.y || 0, endPos.z || 0);
  const delta = _TMP_DELTA.subVectors(eVec, sVec);
  const len = Math.max(0.1, delta.length());
  const dir = _TMP_DIR.copy(delta).divideScalar(len);
  const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;

  grp.visible = true;
  if (ud.beamPivot) {
    ud.beamPivot.position.copy(sVec).addScaledVector(dir, len * 0.5);
    ud.beamPivot.scale.set(1, len, 1);
    ud.beamPivot.quaternion.setFromUnitVectors(_UP, dir);
  } else {
    grp.position.copy(sVec).addScaledVector(dir, len * 0.5);
    grp.scale.set(1, len, 1);
    grp.quaternion.setFromUnitVectors(_UP, dir);
  }

  // Update jittering twin electric strands in local space (y in [-0.5, +0.5], scaled by len)
  const segs = ud.segCount || 14;
  const ampXZ = Math.min(0.14, 0.22 / Math.max(1, len * 0.15));
  const updateStrand = (strand, phaseOff) => {
    if (!strand?.posArr || !strand?.line?.geometry) return;
    const arr = strand.posArr;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const env = (i === 0 || i === segs) ? 0 : Math.sin(f * Math.PI);
      const jitterX = Math.sin(t * 48.0 + i * 2.7 + phaseOff) * ampXZ * env + (Math.random() - 0.5) * ampXZ * 0.45 * env;
      const jitterZ = Math.cos(t * 43.0 + i * 3.1 + phaseOff) * ampXZ * env + (Math.random() - 0.5) * ampXZ * 0.45 * env;
      arr[i * 3] = jitterX;
      arr[i * 3 + 1] = f - 0.5;
      arr[i * 3 + 2] = jitterZ;
    }
    strand.line.geometry.attributes.position.needsUpdate = true;
  };
  updateStrand(ud.strandA, 0);
  updateStrand(ud.strandB, 2.3);

  if (ud.tipGlow) {
    ud.tipGlow.position.copy(sVec);
    const ts = 0.26 + 0.10 * Math.abs(Math.sin(t * 32.0));
    ud.tipGlow.scale.set(ts, ts, 1);
  }
  if (ud.hitGlow) {
    ud.hitGlow.position.copy(eVec);
    const hs = 0.52 + 0.25 * Math.abs(Math.cos(t * 38.0));
    ud.hitGlow.scale.set(hs, hs, 1);
    ud.hitGlow.material.rotation = t * 18.0;
  }
}

// ==================== 10. FADE Q: UNDULATING INK TETHERS ====================
export function spawnInkTethersVfx(vfxCtx, center, targets = [], duration = 2.0, color = 0x1e1b4b) {
  if (!Array.isArray(targets) || !targets.length) return [];
  const cVec = _toVec3(center, 0.65);
  const geos = _getAbilityGeometries();
  const created = [];

  for (let i = 0; i < targets.length; i++) {
    const tgt = targets[i];
    const tPos = tgt?.pos ? tgt.pos : tgt;
    if (!tPos) continue;
    const endVec = _toVec3(tPos, 1.0);
    const dist = Math.max(0.2, cVec.distanceTo(endVec));

    const grp = new THREE.Group();
    const inkMat = createAnimatedShaderMaterial('shadow_wraith', {
      colorA: 0x38bdf8,
      colorB: color || 0x09091a,
      colorC: 0x6366f1,
      opacity: 0.90,
      additive: false,
      depthWrite: false,
      width: dist,
      height: 0.45,
      phase: i * 1.4,
      waveAmp: 1.8,
    });
    const ribA = _makeSharedMesh(geos.beamPlaneUnit, inkMat, 0.90);
    ribA.scale.set(1, 0.45, dist);
    const ribB = _makeSharedMesh(geos.beamPlaneUnit, inkMat, 0.90);
    ribB.scale.set(1, 0.40, dist);
    ribB.rotation.z = Math.PI * 0.5;
    grp.add(ribA, ribB);

    grp.position.copy(cVec);
    grp.lookAt(endVec);
    grp.userData.occludeStart = cVec.clone();
    grp.userData.occludeEnd = endVec.clone();

    const eff = _pushEffect(vfxCtx, grp, duration, {
      onUpdate: (e) => {
        if (e.age < 0) return;
        const curPos = tgt?.pos ? _TMP_B.set(tgt.pos.x, (tgt.pos.y || 0) + 1.0, tgt.pos.z) : endVec;
        const dNow = Math.max(0.2, cVec.distanceTo(curPos));
        ribA.scale.z = dNow;
        ribB.scale.z = dNow;
        grp.lookAt(curPos);
        grp.userData.occludeEnd.copy(curPos);
      },
    });
    created.push(eff);
  }
  return created;
}

// ==================== 11. SKYE C: FLOWING NATURE HEAL TETHER ====================
export function spawnSkyeHealTetherVfx(vfxCtx, src, dst, duration = 0.34) {
  const sVec = _toVec3(src, 1.15);
  const dVec = _toVec3(dst, 1.15);
  const diff = _TMP_DELTA.subVectors(dVec, sVec);
  const len = diff.length();
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.copy(sVec);
  grp.lookAt(dVec);
  grp.userData.occludeStart = sVec.clone();
  grp.userData.occludeEnd = dVec.clone();

  const healMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0x4ade80,
    colorB: 0x15803d,
    colorC: 0xd9f99d,
    opacity: 0.88,
    additive: true,
    depthWrite: false,
    width: len,
    height: 0.36,
  });
  const ribV = _makeSharedMesh(geos.beamPlaneUnit, healMat, 0.88);
  ribV.scale.set(1, 0.38, len);
  const ribH = _makeSharedMesh(geos.beamPlaneUnit, healMat, 0.88);
  ribH.scale.set(1, 0.38, len);
  ribH.rotation.z = Math.PI * 0.5;
  grp.add(ribV, ribH);

  // Floating emerald heal pulse traveling along the ribbon
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xd9f99d,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mote = _makeSharedMesh(geos.unitOctahedron, moteMat, 0.94);
  mote.scale.set(0.18, 0.18, 0.28);
  grp.add(mote);

  const eff = _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      mote.position.set(0, Math.sin(p * Math.PI) * 0.35, p * len);
      mote.rotation.z += 0.2;
    },
  });

  // Floating leaf/heal motes at destination
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
    _emitParticle(vfxCtx, {
      x: dVec.x + Math.cos(a) * 0.55,
      y: dVec.y - 0.3 + Math.random() * 0.4,
      z: dVec.z + Math.sin(a) * 0.55,
      vx: Math.cos(a) * 0.6,
      vy: 1.5 + Math.random() * 1.2,
      vz: Math.sin(a) * 0.6,
      size: 0.44,
      endSize: 0.08,
      color: i % 2 === 0 ? 0x4ade80 : 0xd9f99d,
      texKey: 'softGlow',
      opacity: 0.9,
      duration: 0.38,
    });
  }
  return eff;
}

// ==================== 12. GEKKO E: DIZZY PLASMA GLOBULES ====================
export function spawnGekkoDizzyBolt(vfxCtx, start, end, duration = 0.32) {
  const sVec = _toVec3(start, 2.0);
  const eVec = _toVec3(end, 1.3);
  const len = sVec.distanceTo(eVec);
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();

  const globMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.96,
  });
  const globs = [];
  for (let i = 0; i < 3; i++) {
    const g = _makeSharedMesh(geos.unitSphere, i === 0 ? innerMat : globMat, 0.95);
    const sc = 0.26 - i * 0.05;
    g.scale.setScalar(sc);
    grp.add(g);
    globs.push({ mesh: g, lag: i * 0.09 });
  }

  const arcH = Math.min(2.5, Math.max(0.6, len * 0.14));
  grp.userData.occludePos = eVec.clone();

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      for (let i = 0; i < globs.length; i++) {
        const gp = Math.max(0, Math.min(1, p - globs[i].lag));
        globs[i].mesh.position.set(
          sVec.x + (eVec.x - sVec.x) * gp,
          sVec.y + (eVec.y - sVec.y) * gp + Math.sin(gp * Math.PI) * arcH,
          sVec.z + (eVec.z - sVec.z) * gp
        );
      }
    },
  });
}

// ==================== 13. KILLJOY E TURRET & VETO E INTERCEPTOR ====================
export function spawnTurretPulseTracer(vfxCtx, start, end, duration = 0.14) {
  const sVec = _toVec3(start, 1.05);
  const eVec = _toVec3(end, 1.15);
  const len = sVec.distanceTo(eVec);
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.copy(sVec);
  grp.lookAt(eVec);

  const yelMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cyanMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = _makeSharedMesh(geos.beamCylUnit, yelMat, 0.95);
  core.scale.set(0.045, 0.045, len);
  const sheath = _makeSharedMesh(geos.beamCylUnit, cyanMat, 0.72);
  sheath.scale.set(0.095, 0.095, len);

  const muzzleHex = _makeSharedMesh(geos.unitRing, yelMat, 0.95);
  muzzleHex.scale.setScalar(0.22);
  muzzleHex.position.z = 0.12;
  grp.add(core, sheath, muzzleHex);

  return _pushEffect(vfxCtx, grp, duration, { expand: 0 });
}

export function spawnVetoInterceptorZap(vfxCtx, start, end, duration = 0.26) {
  const sVec = _toVec3(start, 0.9);
  const eVec = _toVec3(end, 0.9);
  const len = sVec.distanceTo(eVec);
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.copy(sVec);
  grp.lookAt(eVec);

  const voidMat = createAnimatedShaderMaterial('shadow_wraith', {
    colorA: 0x22d3ee,
    colorB: 0x4c1d95,
    colorC: 0xc084fc,
    opacity: 0.94,
    additive: true,
    depthWrite: false,
    width: len,
    height: 0.5,
    waveAmp: 1.5,
  });
  const tendrilA = _makeSharedMesh(geos.beamPlaneUnit, voidMat, 0.94);
  tendrilA.scale.set(1, 0.45, len);
  const tendrilB = _makeSharedMesh(geos.beamPlaneUnit, voidMat, 0.94);
  tendrilB.scale.set(1, 0.45, len);
  tendrilB.rotation.z = Math.PI * 0.5;

  const shatterMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shatterRing = _makeSharedMesh(geos.diamondRing, shatterMat, 0.92);
  shatterRing.scale.setScalar(0.75);
  shatterRing.position.z = len;
  grp.add(tendrilA, tendrilB, shatterRing);

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      shatterRing.scale.setScalar(0.75 + p * 1.4);
      shatterRing.rotation.z += dt * 7.5;
    },
  });
}

// ==================== 14. STEVE C: FISHING LINE & BOBBER (ZERO LIGHTNING!) ====================
export function spawnSteveFishingLine(vfxCtx, start, end, isHooked = false, duration = 0.35) {
  const sVec = _toVec3(start, 1.45);
  const eVec = _toVec3(end, 0.85);
  const len = sVec.distanceTo(eVec);
  if (len < 0.08) return null;

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();

  // Taut white-brown fishing line with gentle parabolic sag
  const segs = 12;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const sag = isHooked ? Math.sin(f * Math.PI) * 0.12 : Math.sin(f * Math.PI) * 0.38;
    pts.push(new THREE.Vector3(
      sVec.x + (eVec.x - sVec.x) * f,
      sVec.y + (eVec.y - sVec.y) * f - sag,
      sVec.z + (eVec.z - sVec.z) * f
    ));
  }
  const lineMat = new THREE.LineBasicMaterial({
    color: isHooked ? 0xfef3c7 : 0xe2e8f0,
    transparent: true,
    opacity: 0.94,
  });
  const cord = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
  cord.userData.baseOp = 0.94;
  grp.add(cord);

  // Iconic Minecraft red-and-white pixel bobber at end
  const bobber = new THREE.Group();
  bobber.position.copy(eVec);
  const redTop = _makeSharedMesh(geos.unitBox, new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.98 }), 0.98);
  redTop.scale.set(0.20, 0.12, 0.20);
  redTop.position.y = 0.06;
  const whiteBot = _makeSharedMesh(geos.unitBox, new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.98 }), 0.98);
  whiteBot.scale.set(0.20, 0.12, 0.20);
  whiteBot.position.y = -0.06;
  const hookPin = _makeSharedMesh(geos.unitBox, new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.95 }), 0.95);
  hookPin.scale.set(0.05, 0.10, 0.05);
  hookPin.position.y = 0.16;
  bobber.add(redTop, whiteBot, hookPin);
  grp.add(bobber);

  if (isHooked) {
    const ring = _makeSharedMesh(
      geos.unitRingThin,
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false }),
      0.88
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(eVec.x, Math.max(0.1, eVec.y), eVec.z);
    ring.scale.setScalar(0.65);
    grp.add(ring);
  }

  grp.userData.occludePos = eVec.clone();
  grp.userData.occludeStart = sVec.clone();
  grp.userData.occludeEnd = eVec.clone();

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      bobber.position.y = eVec.y + Math.sin(p * Math.PI * 3.0) * 0.14;
      bobber.rotation.y += 0.18;
    },
  });
}

// ==================== 15. YORU E: GATECRASH RIFT (COSMIC, ZERO LIGHTNING!) ====================
export function spawnYoruTeleportRiftVfx(vfxCtx, startPos, endPos, color = 0x2563eb, duration = 0.56) {
  const sVec = _toVec3(startPos, 0);
  const eVec = _toVec3(endPos, 0);
  const geos = _getAbilityGeometries();
  const portalYaw = Math.atan2(eVec.x - sVec.x, eVec.z - sVec.z);

  const spawnRiftPortal = (px, pz, isArrival) => {
    const grp = new THREE.Group();
    const core = _makeSharedMesh(
      geos.unitDisc,
      new THREE.MeshBasicMaterial({
        color: isArrival ? 0x1d4ed8 : 0x0f172a,
        transparent: true,
        opacity: 0.90,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      0.90
    );
    core.scale.set(0.55, 1.32, 1);
    core.position.y = 1.15;

    const rim = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({
        color: isArrival ? 0x38bdf8 : color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.95
    );
    rim.scale.set(0.66, 1.48, 1);
    rim.position.y = 1.15;

    const accent = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.88
    );
    accent.scale.set(0.84, 1.52, 1);
    accent.rotation.z = 0.45;
    accent.position.y = 1.15;

    const groundRing = _makeSharedMesh(
      geos.unitRing,
      new THREE.MeshBasicMaterial({
        color: isArrival ? 0x38bdf8 : color,
        transparent: true,
        opacity: 0.90,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.90
    );
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.y = 0.12;
    groundRing.scale.setScalar(1.35);

    grp.add(core, rim, accent, groundRing);
    grp.rotation.y = portalYaw;
    grp.position.set(px, 0, pz);

    _pushEffect(vfxCtx, grp, isArrival ? duration : duration * 0.85, {
      onUpdate: (e, dt) => {
        if (e.age < 0) return;
        const p = Math.min(1, e.age / e.duration);
        const sc = isArrival ? (1.25 - p * 0.4) : (1.0 - p * 0.55);
        core.scale.set(0.55 * sc, 1.32 * sc, 1);
        rim.rotation.z += dt * (isArrival ? -5.5 : 5.5);
        accent.rotation.z -= dt * 7.0;
        groundRing.scale.setScalar(1.35 * (1 + p * (isArrival ? 1.3 : 0.8)));
      },
    });
  };

  spawnRiftPortal(sVec.x, sVec.z, false);
  spawnRiftPortal(eVec.x, eVec.z, true);

  const dist = Math.hypot(eVec.x - sVec.x, eVec.z - sVec.z);
  if (dist > 0.25) {
    const beamStart = new THREE.Vector3(sVec.x, 1.15, sVec.z);
    const beamEnd = new THREE.Vector3(eVec.x, 1.15, eVec.z);
    spawnElementalBeamVfx(vfxCtx, beamStart, beamEnd, 'cosmic', color, 0.24, 0.40);
    spawnElementalBeamVfx(vfxCtx, beamStart, beamEnd, 'fire', 0xf97316, 0.10, 0.34);

    const segs = Math.min(14, Math.max(4, Math.round(dist * 0.45)));
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      _emitParticle(vfxCtx, {
        x: sVec.x + (eVec.x - sVec.x) * t + (Math.random() - 0.5) * 0.35,
        y: 1.05 + (Math.random() - 0.5) * 0.5,
        z: sVec.z + (eVec.z - sVec.z) * t + (Math.random() - 0.5) * 0.35,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 0.6 + Math.random() * 1.2,
        vz: (Math.random() - 0.5) * 1.4,
        size: 0.58,
        endSize: 0.08,
        color: i % 3 === 0 ? 0xf97316 : 0x38bdf8,
        texKey: 'softGlow',
        opacity: 0.90,
        duration: 0.38,
        gravity: 0.4,
      });
    }
  }
}

// ==================== 16. VETO X: EVOLUTION DNA/HELIX TRANSFORMATION BURST ====================
export function spawnVetoEvolutionBurst(vfxCtx, pos, duration = 0.85) {
  const pVec = _toVec3(pos, 0);
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.set(pVec.x, pVec.y, pVec.z);

  // Rising void-mutation vortex pillar
  const pillarMat = createAnimatedShaderMaterial('shadow_wraith', {
    colorA: 0xa855f7,
    colorB: 0x1e1b4b,
    colorC: 0x22d3ee,
    opacity: 0.72,
    additive: true,
    depthWrite: false,
    width: 3.0,
    height: 9.0,
  });
  const pillar = _makeSharedMesh(geos.unitCylinderOpen, pillarMat, 0.72);
  pillar.scale.set(1.4, 8.5, 1.4);
  pillar.position.y = 4.25;
  grp.add(pillar);

  // Twin intertwined DNA helix mutation strands (14 glowing nodes)
  const matVio = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false });
  const matCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false });
  const helixNodes = [];
  for (let i = 0; i < 14; i++) {
    const strand = i % 2;
    const node = _makeSharedMesh(geos.unitOctahedron, strand === 0 ? matVio : matCyan, 0.94);
    node.scale.setScalar(0.24);
    grp.add(node);
    helixNodes.push({ mesh: node, idx: Math.floor(i / 2), strand });
  }

  // Ground mutation shockwave ring
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ring = _makeSharedMesh(geos.unitRing, ringMat, 0.92);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.12;
  ring.scale.setScalar(1.4);
  grp.add(ring);

  grp.userData.occludePos = pVec.clone();

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      ring.scale.setScalar(1.4 + p * 4.2);
      pillar.scale.set(1.4 + p * 0.8, 8.5 * (0.4 + p * 0.8), 1.4 + p * 0.8);
      for (let i = 0; i < helixNodes.length; i++) {
        const hn = helixNodes[i];
        const y = (hn.idx / 7) * 5.2 + p * 3.2;
        const ang = hn.idx * 0.9 + p * 7.5 + hn.strand * Math.PI;
        const r = 1.15 * (1.0 - p * 0.25);
        hn.mesh.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
        hn.mesh.rotation.y = ang;
      }
    },
  });
}

// ==================== 17. SAGE E (HEALING ORB) & X (RESURRECTION) ====================
export function spawnSageHealOrbVfx(vfxCtx, casterPos, targetPos, duration = 0.65) {
  const cVec = _toVec3(casterPos, 1.2);
  const tVec = _toVec3(targetPos, 0.2);
  const geos = _getAbilityGeometries();

  // Flowing jade-emerald healing tether if healing an ally at distance
  if (cVec.distanceTo(tVec) > 1.2) {
    spawnSkyeHealTetherVfx(vfxCtx, cVec, _TMP_B.set(tVec.x, tVec.y + 1.0, tVec.z), duration * 0.65);
  }

  // Translucent 6-petal jade lotus bloom + rising healing orb at target
  const grp = new THREE.Group();
  grp.position.set(tVec.x, tVec.y, tVec.z);

  const petalMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const petals = [];
  for (let i = 0; i < 6; i++) {
    const pt = _makeSharedMesh(geos.lotusPetal, petalMat, 0.78);
    const a = (i / 6) * Math.PI * 2;
    pt.position.set(Math.cos(a) * 0.45, 0.14, Math.sin(a) * 0.45);
    pt.rotation.y = -a + Math.PI / 2;
    pt.rotation.x = Math.PI * 0.36;
    pt.scale.setScalar(1.1);
    grp.add(pt);
    petals.push(pt);
  }

  const orb = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshBasicMaterial({ color: 0xa7f3d0, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false }),
    0.94
  );
  orb.scale.setScalar(0.32);
  orb.position.y = 1.65;
  grp.add(orb);

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      grp.rotation.y += dt * 2.2;
      orb.position.y = 1.65 + p * 0.85;
      for (let i = 0; i < petals.length; i++) {
        petals[i].rotation.x = Math.PI * (0.38 - p * 0.16);
        petals[i].scale.setScalar(1.0 + p * 0.55);
      }
    },
  });
}

export function spawnSageResurrectionVfx(vfxCtx, pos, duration = 1.05) {
  const pVec = _toVec3(pos, 0);
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.set(pVec.x, pVec.y, pVec.z);

  // Rising translucent jade-gold resurrection spire
  const spireMat = createAnimatedShaderMaterial('prism_light', {
    colorA: 0x6ee7b7,
    colorB: 0x065f46,
    colorC: 0xfef08a,
    opacity: 0.78,
    additive: true,
    depthWrite: false,
    width: 4.0,
    height: 11.0,
  });
  const spire = _makeSharedMesh(geos.unitCylinderOpen, spireMat, 0.78);
  spire.scale.set(1.8, 10.5, 1.8);
  spire.position.y = 5.25;
  grp.add(spire);

  // 3 orbiting jade/gold rune rings
  const ringMatA = new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const ringMatB = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.88, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const r = _makeSharedMesh(geos.unitRingThin, i === 1 ? ringMatB : ringMatA, 0.90);
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.25 + i * 1.4;
    r.scale.setScalar(2.6 - i * 0.45);
    grp.add(r);
    rings.push(r);
  }

  const eff = _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      spire.scale.set(1.8 * (1 + p * 0.35), 10.5 * (0.35 + p * 0.85), 1.8 * (1 + p * 0.35));
      for (let i = 0; i < rings.length; i++) {
        rings[i].position.y = 0.25 + i * 1.4 + p * 2.2;
        rings[i].rotation.z += dt * (i % 2 === 0 ? 3.5 : -3.5);
        rings[i].scale.setScalar((2.6 - i * 0.45) * (1 + p * 0.65));
      }
    },
  });

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    _emitParticle(vfxCtx, {
      x: pVec.x + Math.cos(a) * 1.5,
      y: pVec.y + 0.3,
      z: pVec.z + Math.sin(a) * 1.5,
      vx: -Math.cos(a) * 0.5,
      vy: 3.5 + Math.random() * 2.5,
      vz: -Math.sin(a) * 0.5,
      size: 0.72,
      endSize: 0.12,
      color: i % 2 === 0 ? 0x6ee7b7 : 0xfacc15,
      texKey: 'softGlow',
      opacity: 0.92,
      duration: 0.75,
    });
  }
  return eff;
}

// ==================== 18. BESPOKE THROWN PROJECTILES & ANCHOR BEACONS ====================
export function buildThrownOrbMesh(element = 'cosmic', color = 0x38bdf8, styleHint = null) {
  const hint = typeof styleHint === 'string'
    ? styleHint
    : (styleHint?.style || styleHint?.orbStyle || styleHint?.agentId || null);

  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  const texs = getSharedVfxTextures();

  const glow = _makeSprite(texs.softGlow, color, 0.88, true);
  glow.scale.set(1.2, 1.2, 1.2);
  grp.add(glow);

  if (hint === 'raze_rocket') {
    grp.userData.orientToVelocity = true;
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.28 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.6, metalness: 0.45, roughness: 0.25 });
    const finMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.55, roughness: 0.3 });

    const body = _makeSharedMesh(geos.unitCylinder, bodyMat);
    body.rotation.x = Math.PI / 2;
    body.scale.set(0.18, 0.88, 0.18);

    const nose = _makeSharedMesh(geos.unitCone, noseMat);
    nose.rotation.x = Math.PI / 2;
    nose.scale.set(0.20, 0.42, 0.20);
    nose.position.z = 0.62;

    for (let i = 0; i < 4; i++) {
      const fin = _makeSharedMesh(geos.unitBox, finMat);
      fin.scale.set(0.05, 0.26, 0.24);
      const a = (i / 4) * Math.PI * 2;
      fin.position.set(Math.cos(a) * 0.20, Math.sin(a) * 0.20, -0.34);
      fin.rotation.z = a;
      grp.add(fin);
    }

    const exhaust = _makeSharedMesh(
      geos.unitCone,
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.92
    );
    exhaust.rotation.x = -Math.PI / 2;
    exhaust.scale.set(0.16, 0.52, 0.16);
    exhaust.position.z = -0.68;

    const flameSp = _makeSprite(texs.flame, 0xf97316, 0.95, true);
    flameSp.position.z = -0.78;
    flameSp.scale.set(1.1, 1.1, 1);

    grp.add(body, nose, exhaust, flameSp);
    return grp;
  }

  if (hint === 'deadlock_hook') {
    grp.userData.orientToVelocity = true;
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.22 });
    const nanoMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false });

    const hub = _makeSharedMesh(geos.unitOctahedron, nanoMat, 0.94);
    hub.scale.set(0.22, 0.22, 0.34);
    grp.add(hub);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const prong = _makeSharedMesh(geos.unitBox, metalMat);
      prong.scale.set(0.08, 0.08, 0.48);
      prong.position.set(Math.cos(a) * 0.20, Math.sin(a) * 0.20, 0.22);
      prong.rotation.y = Math.cos(a) * -0.25;
      prong.rotation.x = Math.sin(a) * 0.25;
      grp.add(prong);
    }
    const ring = _makeSharedMesh(geos.unitTorus, nanoMat, 0.94);
    ring.scale.setScalar(0.32);
    ring.position.z = -0.15;
    grp.add(ring);
    grp.userData.orbitRings = [ring];
    return grp;
  }

  if (hint === 'jett_kunai') {
    grp.userData.orientToVelocity = true;
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x38bdf8, emissiveIntensity: 0.75, metalness: 0.88, roughness: 0.16 });
    const blade = _makeSharedMesh(geos.kunaiBlade, bladeMat);
    blade.position.z = 0.22;
    const pommel = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
    pommel.scale.setScalar(0.09);
    pommel.position.z = -0.22;
    grp.add(blade, pommel);
    return grp;
  }

  if (hint === 'sova_shock' || hint === 'sova_recon') {
    grp.userData.orientToVelocity = true;
    const isRecon = hint === 'sova_recon';
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.75, roughness: 0.25 });
    const tipMat = new THREE.MeshBasicMaterial({ color: isRecon ? 0xfacc15 : 0x38bdf8 });
    const shaft = _makeSharedMesh(geos.unitCylinder, shaftMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.scale.set(0.04, 0.85, 0.04);
    const tip = _makeSharedMesh(geos.unitCone, tipMat);
    tip.rotation.x = Math.PI / 2;
    tip.scale.set(0.11, 0.26, 0.11);
    tip.position.z = 0.52;
    const pulse = _makeSharedMesh(geos.unitTorus, tipMat);
    pulse.scale.setScalar(0.18);
    pulse.position.z = 0.36;
    grp.add(shaft, tip, pulse);
    return grp;
  }

  if (hint === 'kayo_knife') {
    grp.userData.orientToVelocity = true;
    const blade = _makeSharedMesh(
      geos.kunaiBlade,
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x22d3ee, emissiveIntensity: 0.9, metalness: 0.8, roughness: 0.2 })
    );
    blade.position.z = 0.22;
    const guard = _makeSharedMesh(
      geos.unitBox,
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 })
    );
    guard.scale.set(0.32, 0.06, 0.08);
    const hilt = _makeSharedMesh(
      geos.unitCylinder,
      new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0xa855f7, emissiveIntensity: 0.7 })
    );
    hilt.rotation.x = Math.PI / 2;
    hilt.scale.set(0.05, 0.24, 0.05);
    hilt.position.z = -0.18;
    const pulseRing = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    pulseRing.scale.setScalar(0.24);
    grp.add(blade, guard, hilt, pulseRing);
    return grp;
  }

  if (hint === 'mario_fireball') {
    const core = _makeSharedMesh(geos.unitSphere, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    core.scale.setScalar(0.26);
    const shell = _makeSharedMesh(
      geos.unitSphere,
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xdc2626, emissiveIntensity: 1.2, transparent: true, opacity: 0.86 }),
      0.86
    );
    shell.scale.setScalar(0.38);
    const halo = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.9
    );
    halo.scale.setScalar(0.46);
    const flameSp = _makeSprite(texs.flame, 0xf97316, 0.94, true);
    flameSp.scale.set(0.95, 1.1, 1);
    grp.add(core, shell, halo, flameSp);
    grp.userData.orbitRings = [halo];
    return grp;
  }

  if (hint === 'kirby_star') {
    const starMat = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 0.95, roughness: 0.18, metalness: 0.25 });
    const star = _makeSharedMesh(geos.star5, starMat);
    star.position.z = -0.07;
    const rim = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.85
    );
    rim.scale.setScalar(0.54);
    grp.add(star, rim);
    grp.userData.orbitRings = [rim];
    return grp;
  }

  if (hint === 'clove_orb') {
    const core = _makeSharedMesh(
      geos.unitSphere,
      new THREE.MeshStandardMaterial({ color: 0xc026d3, emissive: 0xf472b6, emissiveIntensity: 0.9, transparent: true, opacity: 0.9 }),
      0.9
    );
    core.scale.setScalar(0.28);
    const r1 = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xf472b6 }));
    r1.scale.setScalar(0.42);
    r1.rotation.x = Math.PI * 0.35;
    const r2 = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    r2.scale.setScalar(0.48);
    r2.rotation.y = Math.PI * 0.4;
    grp.add(core, r1, r2);
    grp.userData.orbitRings = [r1, r2];
    return grp;
  }

  if (hint === 'phoenix_fire' || hint === 'phoenix_curveball' || hint === 'brimstone_molly') {
    const isMolly = hint === 'brimstone_molly';
    const core = _makeSharedMesh(
      isMolly ? geos.unitCylinder : geos.unitSphere,
      new THREE.MeshStandardMaterial({ color: isMolly ? 0x991b1b : 0xf97316, emissive: 0xfacc15, emissiveIntensity: 0.95, metalness: isMolly ? 0.7 : 0.2 })
    );
    core.scale.set(isMolly ? 0.18 : 0.28, isMolly ? 0.42 : 0.28, isMolly ? 0.18 : 0.28);
    const tongue = _makeSprite(texs.flame, 0xf97316, 0.95, true);
    tongue.scale.set(1.05, 1.3, 1);
    grp.add(core, tongue);
    return grp;
  }

  if (hint === 'viper_vial' || hint === 'gekko_mosh') {
    const isMosh = hint === 'gekko_mosh';
    const body = _makeSharedMesh(
      isMosh ? geos.unitSphere : geos.unitCylinder,
      new THREE.MeshStandardMaterial({
        color: isMosh ? 0xa3e635 : 0x22c55e,
        emissive: 0x16a34a,
        emissiveIntensity: 0.85,
        roughness: 0.22,
      })
    );
    body.scale.set(isMosh ? 0.30 : 0.18, isMosh ? 0.26 : 0.42, isMosh ? 0.30 : 0.18);
    grp.add(body);
    if (!isMosh) {
      const cap = _makeSharedMesh(geos.unitCylinder, new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8 }));
      cap.scale.set(0.12, 0.12, 0.12);
      cap.position.y = 0.25;
      grp.add(cap);
    }
    return grp;
  }

  if (hint === 'raze_paint' || hint === 'tejo_sticky') {
    const isPaint = hint === 'raze_paint';
    const body = _makeSharedMesh(
      geos.unitCylinder,
      new THREE.MeshStandardMaterial({ color: isPaint ? 0xf97316 : 0xb45309, metalness: 0.82, roughness: 0.28 })
    );
    body.scale.set(0.20, 0.44, 0.20);
    const beacon = _makeSharedMesh(geos.unitSphere, new THREE.MeshBasicMaterial({ color: isPaint ? 0x22d3ee : 0xfacc15 }));
    beacon.scale.setScalar(0.12);
    beacon.position.y = 0.26;
    grp.add(body, beacon);
    return grp;
  }

  if (hint === 'jett_smoke') {
    const core = _makeSharedMesh(
      geos.unitSphere,
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: color || 0xbae6fd,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0.88,
        roughness: 0.3,
      }),
      0.88
    );
    core.scale.setScalar(0.30);
    const w1 = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.84,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.84
    );
    w1.scale.setScalar(0.46);
    w1.rotation.x = Math.PI * 0.32;
    const w2 = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.78
    );
    w2.scale.setScalar(0.54);
    w2.rotation.y = Math.PI * 0.42;
    const mistSp = _makeSprite(texs.smoke, color || 0xe2e8f0, 0.82, false);
    mistSp.scale.set(0.95, 0.95, 1);
    grp.add(core, w1, w2, mistSp);
    grp.userData.orbitRings = [w1, w2];
    return grp;
  }

  if (hint === 'fade_haunt' || hint === 'neon_bolt' || hint === 'waylay_light' || hint === 'astra_star') {
    const coreCol = hint === 'fade_haunt' ? 0x09091a : hint === 'neon_bolt' ? 0x38bdf8 : hint === 'waylay_light' ? 0xfef08a : 0xc084fc;
    const ringCol = hint === 'fade_haunt' ? 0x38bdf8 : hint === 'neon_bolt' ? 0xfef08a : hint === 'waylay_light' ? 0x22d3ee : 0xfacc15;
    const core = _makeSharedMesh(
      hint === 'waylay_light' || hint === 'astra_star' ? geos.unitOctahedron : geos.unitSphere,
      new THREE.MeshStandardMaterial({ color: coreCol, emissive: color, emissiveIntensity: 1.0, roughness: 0.2 })
    );
    core.scale.setScalar(0.28);
    const ring = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: ringCol, transparent: true, opacity: 0.9 }));
    ring.scale.setScalar(0.44);
    grp.add(core, ring);
    grp.userData.orbitRings = [ring];
    return grp;
  }

  // Element fallbacks (all using shared geometries!)
  if (element === 'fire') {
    const core = _makeSharedMesh(geos.unitSphere, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    core.scale.setScalar(0.26);
    const tongue = _makeSprite(texs.flame, 0xf97316, 0.95, true);
    tongue.scale.set(1.05, 1.3, 1);
    grp.add(core, tongue);
  } else if (element === 'ice') {
    const crystal = _makeSharedMesh(geos.unitOctahedron, new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x14b8a6, emissiveIntensity: 0.75, roughness: 0.15, metalness: 0.2 }));
    crystal.scale.setScalar(0.32);
    const ring = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xa5f3fc }));
    ring.scale.setScalar(0.42);
    grp.add(crystal, ring);
    grp.userData.orbitRings = [ring];
  } else if (element === 'poison') {
    const vial = _makeSharedMesh(geos.unitCylinder, new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x16a34a, emissiveIntensity: 0.7, roughness: 0.25 }));
    vial.scale.set(0.18, 0.45, 0.18);
    const cap = _makeSharedMesh(geos.unitCylinder, new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8 }));
    cap.scale.set(0.12, 0.12, 0.12);
    cap.position.y = 0.26;
    grp.add(vial, cap);
  } else if (element === 'ordnance') {
    const canister = _makeSharedMesh(geos.unitCylinder, new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.35, metalness: 0.85 }));
    canister.scale.set(0.18, 0.46, 0.18);
    const beacon = _makeSharedMesh(geos.unitSphere, new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
    beacon.scale.setScalar(0.11);
    beacon.position.y = 0.26;
    grp.add(canister, beacon);
  } else {
    const shard = _makeSharedMesh(geos.unitOctahedron, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.85, roughness: 0.22, metalness: 0.35 }));
    shard.scale.setScalar(0.28);
    const orbit = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
    orbit.scale.setScalar(0.42);
    orbit.rotation.x = Math.PI / 3;
    grp.add(shard, orbit);
    grp.userData.orbitRings = [orbit];
  }
  return grp;
}

export function buildAnchorBeaconMesh(agentId = null, color = 0x38bdf8) {
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  const texs = getSharedVfxTextures();

  if (agentId === 'chamber') {
    // Floating gold Rendezvous card/turret pad
    const cardMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, emissive: 0xd97706, emissiveIntensity: 0.6, metalness: 0.88, roughness: 0.18 });
    const goldMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const card = _makeSharedMesh(geos.unitBox, cardMat);
    card.scale.set(0.55, 0.82, 0.08);
    const frame = _makeSharedMesh(geos.diamondRing, goldMat, 0.92);
    frame.scale.setScalar(0.75);
    const padRing = _makeSharedMesh(geos.unitRingThin, goldMat, 0.92);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.y = -0.82;
    padRing.scale.setScalar(1.05);
    grp.add(card, frame, padRing);
    grp.userData.spinMesh = card;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      card.position.y = Math.sin(t * 3.0) * 0.14;
      frame.rotation.z = t * 1.8;
    };
    return grp;
  }

  if (agentId === 'yoru') {
    // Pulsing blue-orange Gatecrash rift orb
    const core = _makeSharedMesh(
      geos.unitSphere,
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x38bdf8, emissiveIntensity: 1.1, roughness: 0.15 })
    );
    core.scale.setScalar(0.36);
    const ringBlue = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }), 0.92);
    ringBlue.scale.setScalar(0.62);
    const ringOrange = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }), 0.88);
    ringOrange.scale.setScalar(0.74);
    ringOrange.rotation.x = Math.PI * 0.4;
    const glow = _makeSprite(texs.softGlow, 0x38bdf8, 0.88, true);
    glow.scale.set(1.6, 1.6, 1);
    grp.add(core, ringBlue, ringOrange, glow);
    grp.userData.orbitRings = [ringBlue, ringOrange];
    return grp;
  }

  if (agentId === 'veto') {
    // Swirling dark-violet Crosscut void vortex
    const core = _makeSharedMesh(
      geos.unitOctahedron,
      new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: 0x8b5cf6, emissiveIntensity: 1.15, roughness: 0.2 })
    );
    core.scale.set(0.38, 0.65, 0.38);
    const rVio = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), 0.9);
    rVio.scale.setScalar(0.68);
    const rCyan = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 0.85);
    rCyan.scale.setScalar(0.84);
    rCyan.rotation.y = Math.PI * 0.35;
    grp.add(core, rVio, rCyan);
    grp.userData.orbitRings = [rVio, rCyan];
    return grp;
  }

  if (agentId === 'waylay') {
    // Hovering gold-silver Refract prism crystal
    const crystal = _makeSharedMesh(
      geos.unitOctahedron,
      new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfacc15, emissiveIntensity: 0.9, metalness: 0.75, roughness: 0.14 })
    );
    crystal.scale.set(0.36, 0.78, 0.36);
    const halo = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }), 0.88);
    halo.scale.setScalar(0.68);
    halo.rotation.x = Math.PI * 0.42;
    grp.add(crystal, halo);
    grp.userData.orbitRings = [halo];
    return grp;
  }

  if (agentId === 'phoenix') {
    // Blazing ember Run It Back flame spire
    const spire = _makeSharedMesh(
      geos.unitCone,
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.86
    );
    spire.scale.set(0.55, 1.55, 0.55);
    const ember = _makeSprite(texs.flame, 0xfde047, 0.96, true);
    ember.scale.set(1.5, 2.0, 1);
    const baseRing = _makeSharedMesh(geos.unitRing, new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0.9);
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = -0.85;
    baseRing.scale.setScalar(1.1);
    grp.add(spire, ember, baseRing);
    return grp;
  }

  if (agentId === 'tejo') {
    const amberCol = color || 0xf59e0b;
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x292524,
      metalness: 0.84,
      roughness: 0.24,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      emissive: amberCol,
      emissiveIntensity: 0.95,
      metalness: 0.72,
      roughness: 0.22,
    });
    const holoMat = new THREE.MeshBasicMaterial({
      color: amberCol,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const basePad = _makeSharedMesh(geos.unitCylinder, metalMat);
    basePad.scale.set(0.52, 0.08, 0.52);
    basePad.position.y = -0.88;

    const baseRing = _makeSharedMesh(geos.unitRingThin, holoMat, 0.92);
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = -0.88;
    baseRing.scale.setScalar(1.05);

    const pylon = _makeSharedMesh(geos.unitOctahedron, coreMat);
    pylon.scale.set(0.28, 0.52, 0.28);
    pylon.position.y = 0.05;

    const frame = _makeSharedMesh(
      geos.diamondRing,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.90,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.90
    );
    frame.scale.setScalar(0.62);

    const orbitRing = _makeSharedMesh(geos.unitTorus, holoMat, 0.92);
    orbitRing.scale.setScalar(0.52);
    orbitRing.rotation.x = Math.PI * 0.38;

    const glow = _makeSprite(texs.softGlow, amberCol, 0.85, true);
    glow.scale.set(1.3, 1.3, 1);

    grp.add(basePad, baseRing, pylon, frame, orbitRing, glow);
    grp.userData.spinMesh = pylon;
    grp.userData.orbitRings = [orbitRing];
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      pylon.position.y = 0.05 + Math.sin(t * 3.2) * 0.12;
      pylon.rotation.y = t * 1.8;
      frame.rotation.z = t * 1.6;
      orbitRing.rotation.z = -t * 2.4;
    };
    return grp;
  }

  return buildThrownOrbMesh('cosmic', color);
}

// ==================== 19. CHAMPION-THEMED DASHES, BLINKS & SLASHES ====================
export function spawnThemedDashStepVfx(vfxCtx, pos, dirX = 0, dirZ = -1, agentId = null, element = 'wind', color = 0xbae6fd) {
  const pVec = _toVec3(pos, 0);
  const yaw = Math.atan2(dirX, dirZ);
  const geos = _getAbilityGeometries();

  if (agentId === 'neon') {
    // High-voltage cyan-yellow lightning footsteps/streaks
    const boltCol = Math.random() < 0.35 ? 0xfacc15 : 0x22d3ee;
    const streak = _makeSharedMesh(
      geos.unitPlane,
      new THREE.MeshBasicMaterial({ color: boltCol, transparent: true, opacity: 0.86, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.86
    );
    streak.rotation.order = 'YXZ';
    streak.rotation.y = yaw;
    streak.rotation.x = Math.PI / 2;
    streak.scale.set(0.22, 2.5, 1);
    streak.position.set(pVec.x + (Math.random() - 0.5) * 0.75, pVec.y + 0.35 + Math.random() * 0.8, pVec.z + (Math.random() - 0.5) * 0.75);
    _pushEffect(vfxCtx, streak, 0.20, { expand: 0.25 });
    _emitParticle(vfxCtx, {
      x: pVec.x, y: pVec.y + 0.45, z: pVec.z,
      vx: -dirX * 3.0, vy: 1.0, vz: -dirZ * 3.0,
      size: 0.65, endSize: 0.1, color: boltCol, texKey: 'lightning', opacity: 0.9, duration: 0.22,
    });
    return;
  }

  if (agentId === 'waylay') {
    // Golden-prismatic light afterimages
    const shard = _makeSharedMesh(
      geos.unitPlane,
      new THREE.MeshBasicMaterial({ color: Math.random() < 0.5 ? 0xfacc15 : 0x22d3ee, transparent: true, opacity: 0.76, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.76
    );
    shard.rotation.y = yaw;
    shard.scale.set(0.9, 1.8, 1);
    shard.position.set(pVec.x - dirX * 0.4, pVec.y + 1.0, pVec.z - dirZ * 0.4);
    _pushEffect(vfxCtx, shard, 0.28, { expand: 0.2 });
    return;
  }

  if (agentId === 'kirby') {
    // Golden Warp Star comet + pink sparkles
    const star = _makeSharedMesh(
      geos.star5,
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.92
    );
    star.position.set(pVec.x - dirX * 0.5, pVec.y + 0.9, pVec.z - dirZ * 0.5);
    star.scale.setScalar(0.85);
    _pushEffect(vfxCtx, star, 0.28, { expand: 0.4 });
    _emitParticle(vfxCtx, {
      x: pVec.x + (Math.random() - 0.5) * 0.6, y: pVec.y + 0.85, z: pVec.z + (Math.random() - 0.5) * 0.6,
      vx: -dirX * 2.0, vy: 1.2, vz: -dirZ * 2.0,
      size: 0.72, endSize: 0.1, color: 0xf472b6, texKey: 'softGlow', opacity: 0.92, duration: 0.32,
    });
    return;
  }

  if (agentId === 'freddy') {
    // Dark animatronic glitch lunge
    const box = _makeSharedMesh(
      geos.unitBox,
      new THREE.MeshBasicMaterial({ color: Math.random() < 0.4 ? 0xdc2626 : 0x09090b, transparent: true, opacity: 0.82, depthWrite: false }),
      0.82
    );
    box.scale.set(0.45 + Math.random() * 0.4, 0.25 + Math.random() * 0.5, 0.45);
    box.position.set(pVec.x + (Math.random() - 0.5) * 0.9, pVec.y + 0.5 + Math.random() * 1.1, pVec.z + (Math.random() - 0.5) * 0.9);
    _pushEffect(vfxCtx, box, 0.22, { expand: 0.15 });
    return;
  }

  if (agentId === 'mario') {
    // Red-gold super jump arc trail
    _emitParticle(vfxCtx, {
      x: pVec.x, y: pVec.y + 0.5, z: pVec.z,
      vx: (Math.random() - 0.5) * 1.8, vy: 1.5, vz: (Math.random() - 0.5) * 1.8,
      size: 0.85, endSize: 0.15, color: Math.random() < 0.5 ? 0xef4444 : 0xfacc15, texKey: 'flame', opacity: 0.9, duration: 0.28,
    });
    return;
  }

  if (agentId === 'raze') {
    // Explosive orange satchel blast sparks
    _emitParticle(vfxCtx, {
      x: pVec.x, y: pVec.y + 0.4, z: pVec.z,
      vx: -dirX * 3.5 + (Math.random() - 0.5) * 2.2, vy: 2.0, vz: -dirZ * 3.5 + (Math.random() - 0.5) * 2.2,
      size: 1.1, endSize: 0.2, color: 0xf97316, texKey: 'flame', opacity: 0.92, duration: 0.30,
    });
    return;
  }

  // Jett wind blades & default sleek dash ribbon
  const streakCol = agentId === 'jett' ? 0xbae6fd : color;
  for (let i = 0; i < 2; i++) {
    const streak = _makeSharedMesh(
      geos.unitPlane,
      new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xffffff : streakCol,
        transparent: true,
        opacity: 0.74,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.74
    );
    streak.rotation.order = 'YXZ';
    streak.rotation.y = yaw;
    streak.rotation.x = Math.PI / 2;
    streak.scale.set(0.16, 2.2, 1);
    streak.position.set(
      pVec.x + (Math.random() - 0.5) * 0.95 - dirX * 0.65,
      pVec.y + 0.65 + Math.random() * 0.85,
      pVec.z + (Math.random() - 0.5) * 0.95 - dirZ * 0.65
    );
    _pushEffect(vfxCtx, streak, 0.24, { expand: 0.35 });
  }
  const ring = _makeSharedMesh(
    geos.unitRing,
    new THREE.MeshBasicMaterial({ color: streakCol, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    0.55
  );
  ring.rotation.y = yaw;
  ring.scale.setScalar(0.68);
  ring.position.set(pVec.x - dirX * 0.5, pVec.y + 1.0, pVec.z - dirZ * 0.5);
  _pushEffect(vfxCtx, ring, 0.26, { expand: 0.75 });
}

export function spawnThemedDashVfx(vfxCtx, start, end, agentId = null, element = 'wind', color = 0x38bdf8) {
  const sVec = _toVec3(start, 0.6);
  const eVec = _toVec3(end, 0.6);
  const diff = _TMP_DELTA.subVectors(eVec, sVec);
  const dist = diff.length();

  if (dist < 0.1) {
    spawnThemedDashStepVfx(vfxCtx, sVec, 0, -1, agentId, element, color);
    return null;
  }

  const ux = diff.x / dist;
  const uz = diff.z / dist;
  const steps = Math.min(8, Math.max(2, Math.round(dist / 3.0)));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    spawnThemedDashStepVfx(
      vfxCtx,
      { x: sVec.x + diff.x * f, y: sVec.y + diff.y * f, z: sVec.z + diff.z * f },
      ux,
      uz,
      agentId,
      element,
      color
    );
  }

  if (agentId === 'yoru') {
    spawnYoruTeleportRiftVfx(vfxCtx, sVec, eVec, color || 0x2563eb, 0.52);
  } else if (agentId === 'omen') {
    spawnOmenParanoiaVfx(vfxCtx, sVec.x, sVec.z, ux, uz, Math.min(12, dist), 1.4, 0.42);
  } else if (agentId === 'phoenix') {
    spawnElementalBeamVfx(vfxCtx, sVec, eVec, 'fire', 0xf97316, 0.26, 0.45);
  } else if (agentId === 'chamber') {
    spawnChamberShotBeam(vfxCtx, sVec, eVec, false, 0.30);
  } else if (agentId === 'veto') {
    spawnVetoInterceptorZap(vfxCtx, sVec, eVec, 0.36);
  } else {
    const beamElem = agentId === 'neon' ? 'electric' : agentId === 'waylay' ? 'light' : agentId === 'kirby' ? 'cosmic' : element;
    spawnElementalBeamVfx(vfxCtx, sVec, eVec, beamElem, color, 0.18, 0.32);
  }
  return true;
}

export function spawnFreddyClawSlash(vfxCtx, pos, yaw = 0, range = 6.2, isUlt = false) {
  const pVec = _toVec3(pos, 0);
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  const ux = -Math.sin(yaw);
  const uz = -Math.cos(yaw);
  grp.position.set(pVec.x + ux * 1.35, pVec.y + 1.25, pVec.z + uz * 1.35);
  grp.rotation.y = yaw;

  const cols = isUlt ? [0xdc2626, 0x09090b, 0xef4444] : [0x991b1b, 0xdc2626, 0xb91c1c];
  const scaleFactor = Math.max(0.85, (range * 0.65) / 3.2);
  for (let i = -1; i <= 1; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: cols[i + 1],
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const slash = _makeSharedMesh(geos.clawSlash, mat, 0.96);
    slash.scale.set(scaleFactor, scaleFactor, 1);
    slash.position.set(i * 0.42, i * 0.34, -range * 0.28);
    slash.rotation.y = Math.PI * 0.18;
    slash.rotation.z = 0.64;

    const drip = _makeSharedMesh(geos.unitPlane, mat, 0.96);
    drip.scale.set(0.11, 0.85 + (i + 1) * 0.22, 1);
    drip.position.set(i * 0.42 - 0.55, i * 0.34 - 0.55, -range * 0.28);
    grp.add(slash, drip);
  }

  return _pushEffect(vfxCtx, grp, 0.38, { expand: 0.55 });
}

export function spawnYoruFlashBurst(vfxCtx, x, y, z, radius = 7.5, color = 0x38bdf8, duration = 0.60) {
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.set(x, Math.max(0.35, y), z);

  const blueRing = _makeSharedMesh(
    geos.unitRing,
    new THREE.MeshBasicMaterial({ color: color || 0x38bdf8, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    0.92
  );
  blueRing.rotation.x = -Math.PI / 2;
  blueRing.scale.setScalar(radius * 0.32);

  const orangeRing = _makeSharedMesh(
    geos.unitTorus,
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
    0.88
  );
  orangeRing.scale.setScalar(radius * 0.25);
  orangeRing.rotation.x = Math.PI * 0.35;

  const flashCore = _makeSprite(_getTex(vfxCtx, 'softGlow'), 0x60a5fa, 0.95, true);
  flashCore.scale.set(radius * 0.9, radius * 0.9, 1);
  grp.add(blueRing, orangeRing, flashCore);

  return _pushEffect(vfxCtx, grp, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      blueRing.scale.setScalar(radius * (0.32 + p * 0.72));
      orangeRing.scale.setScalar(radius * (0.25 + p * 0.55));
      orangeRing.rotation.z += dt * 8.0;
    },
  });
}

export function spawnTrapTriggerBurst(vfxCtx, x, z, agentId = 'chamber', radius = 5.5, color = 0xfacc15) {
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  grp.position.set(x, 0.12, z);

  if (agentId === 'chamber') {
    const diaMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const d1 = _makeSharedMesh(geos.diamondRing, diaMat, 0.92);
    d1.rotation.x = -Math.PI / 2;
    d1.scale.setScalar(radius * 0.45);
    const d2 = _makeSharedMesh(geos.diamondRing, diaMat, 0.92);
    d2.rotation.x = -Math.PI / 2;
    d2.rotation.z = Math.PI * 0.25;
    d2.scale.setScalar(radius * 0.32);
    grp.add(d1, d2);
    return _pushEffect(vfxCtx, grp, 0.65, {
      onUpdate: (e, dt) => {
        if (e.age < 0) return;
        const p = Math.min(1, e.age / e.duration);
        d1.scale.setScalar(radius * (0.45 + p * 0.6));
        d2.scale.setScalar(radius * (0.32 + p * 0.72));
        d2.rotation.z += dt * 2.5;
      },
    });
  }

  if (agentId === 'veto') {
    const rootMat = new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const tendril = _makeSharedMesh(geos.unitBox, rootMat, 0.90);
      tendril.scale.set(0.16, 0.12, radius * 0.85);
      tendril.position.set(Math.cos(a) * radius * 0.42, 0.14, Math.sin(a) * radius * 0.42);
      tendril.rotation.y = -a + Math.PI / 2;
      grp.add(tendril);
    }
    const ring = _makeSharedMesh(geos.unitRing, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0.88);
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(radius * 0.5);
    grp.add(ring);
    return _pushEffect(vfxCtx, grp, 0.60, { expand: 0.7 });
  }

  // Deadlock Q Sonic Sensor trigger: twin cyan sonic-concuss rings
  const ringMat = new THREE.MeshBasicMaterial({ color: color || 0x38bdf8, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const r1 = _makeSharedMesh(geos.unitRingThin, ringMat, 0.92);
  r1.rotation.x = -Math.PI / 2;
  r1.scale.setScalar(radius * 0.35);
  const r2 = _makeSharedMesh(geos.unitRingThin, ringMat, 0.92);
  r2.rotation.x = -Math.PI / 2;
  r2.position.y = 0.55;
  r2.scale.setScalar(radius * 0.25);
  grp.add(r1, r2);
  return _pushEffect(vfxCtx, grp, 0.55, {
    onUpdate: (e) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      r1.scale.setScalar(radius * (0.35 + p * 0.72));
      r2.scale.setScalar(radius * (0.25 + p * 0.82));
    },
  });
}

export function createReynaLeerEyeMesh(color = 0xa855f7) {
  const geos = _getAbilityGeometries();
  const eyeMesh = new THREE.Group();
  const orb = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: color || 0xc084fc, emissiveIntensity: 1.4, roughness: 0.2 })
  );
  orb.scale.setScalar(0.42);
  const pupil = _makeSharedMesh(geos.unitSphere, new THREE.MeshBasicMaterial({ color: 0x09090b }));
  pupil.scale.set(0.18, 0.26, 0.14);
  pupil.position.z = 0.34;
  const ring = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
  ring.scale.setScalar(0.58);
  const corona = _makeSprite(getSharedTexture('softGlow'), 0xc084fc, 0.75, true);
  corona.scale.set(1.85, 1.85, 1);
  eyeMesh.add(orb, pupil, ring, corona);
  eyeMesh.userData.orbitRings = [ring];
  return eyeMesh;
}

// ==================== 20. CHAMPION BUFF & CAST AURAS ====================
export function createThemedBuffAuraMesh(agentId = null, element = 'cosmic', color = 0x38bdf8, opts = {}) {
  const geos = _getAbilityGeometries();
  const grp = new THREE.Group();
  const slotKey = opts.slotKey || 'X';

  if (agentId === 'clove') {
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const wing = _makeSharedMesh(geos.butterflyWing, wingMat, 0.82);
      wing.position.set(side * 0.22, 1.35, -0.25);
      wing.rotation.y = side * 0.42;
      if (side < 0) wing.scale.x = -1;
      grp.add(wing);
    }
    const halo = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.76, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.76
    );
    halo.scale.setScalar(0.85);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.25;
    grp.add(halo);
    grp.userData.spinMesh = halo;
    return grp;
  }

  if (agentId === 'iso') {
    const prismMat = createAnimatedShaderMaterial('iso_prism', {
      colorA: 0xa855f7,
      colorB: 0x1e0b3a,
      colorC: 0x22d3ee,
      opacity: 0.34,
      additive: true,
      depthWrite: false,
      width: 1.8,
      height: 1.6,
    });
    const prism = _makeSharedMesh(geos.unitHexPrism, prismMat, 0.34);
    prism.scale.set(0.62, 1.55, 0.62);
    prism.position.y = 1.15;
    const edgeRing = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({ color: 0xd8b4fe, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.88
    );
    edgeRing.scale.setScalar(0.66);
    edgeRing.rotation.x = Math.PI / 2;
    edgeRing.position.y = 1.15;
    grp.add(prism, edgeRing);
    grp.userData.spinMesh = grp;
    return grp;
  }

  if (agentId === 'reyna') {
    const isUlt = slotKey === 'X';
    const isDismiss = slotKey === 'E';
    const mainCol = isUlt ? 0xf43f5e : isDismiss ? 0x7e22ce : 0xd946ef;
    const ring = _makeSharedMesh(
      geos.unitRing,
      new THREE.MeshBasicMaterial({ color: mainCol, transparent: true, opacity: 0.86, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.86
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(1.15);
    const crown = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({ color: isUlt ? 0xc026d3 : 0xa855f7, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.82
    );
    crown.rotation.x = Math.PI / 2;
    crown.position.y = isUlt ? 1.85 : 1.05;
    crown.scale.setScalar(0.62);
    grp.add(ring, crown);
    grp.userData.orbitRings = [crown];
    return grp;
  }

  if (agentId === 'veto') {
    const shieldMat = createAnimatedShaderMaterial('shadow_wraith', {
      colorA: 0xa855f7,
      colorB: 0x1e1b4b,
      colorC: 0x22d3ee,
      opacity: 0.42,
      additive: true,
      depthWrite: false,
      width: 2.0,
      height: 2.0,
    });
    const shell = _makeSharedMesh(geos.unitHexPrism, shieldMat, 0.42);
    shell.scale.set(0.75, 1.8, 0.75);
    shell.position.y = 1.1;
    const r1 = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }), 0.88);
    r1.scale.setScalar(0.85);
    r1.position.y = 1.0;
    grp.add(shell, r1);
    grp.userData.orbitRings = [r1];
    return grp;
  }

  if (agentId === 'yoru') {
    const rBlue = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false }), 0.86);
    rBlue.scale.setScalar(0.78);
    rBlue.position.y = 1.1;
    const rOrg = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false }), 0.78);
    rOrg.scale.setScalar(0.92);
    rOrg.position.y = 1.1;
    rOrg.rotation.x = Math.PI * 0.38;
    grp.add(rBlue, rOrg);
    grp.userData.orbitRings = [rBlue, rOrg];
    return grp;
  }

  if (agentId === 'kayo') {
    const ring = _makeSharedMesh(geos.unitRing, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0.88);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(1.3);
    const pulse = _makeSharedMesh(geos.unitTorus, new THREE.MeshBasicMaterial({ color: 0x818cf8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 0.85);
    pulse.rotation.x = Math.PI / 2;
    pulse.position.y = 1.1;
    pulse.scale.setScalar(0.82);
    grp.add(ring, pulse);
    grp.userData.orbitRings = [pulse];
    return grp;
  }

  if (agentId === 'steve') {
    const isApple = slotKey === 'E';
    const isShield = slotKey === 'Q';
    const stCol = isApple ? 0xfacc15 : isShield ? 0x94a3b8 : 0x22d3ee;
    const ring = _makeSharedMesh(geos.diamondRing, new THREE.MeshBasicMaterial({ color: stCol, transparent: true, opacity: 0.90, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0.90);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(1.25);
    const cube = _makeSharedMesh(geos.unitBox, new THREE.MeshBasicMaterial({ color: stCol, transparent: true, opacity: 0.78, wireframe: true }), 0.78);
    cube.scale.setScalar(0.45);
    cube.position.y = 1.9;
    grp.add(ring, cube);
    grp.userData.spinMesh = cube;
    return grp;
  }

  if (agentId === 'mario') {
    // Cycling rainbow Super Star aura
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = _makeSharedMesh(geos.unitRing, ringMat, 0.92);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(1.35);
    const star = _makeSharedMesh(geos.star5, new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }), 0.92);
    star.position.y = 2.05;
    star.scale.setScalar(0.62);
    grp.add(ring, star);
    grp.userData.spinMesh = star;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      ringMat.color.setHSL((t * 1.4) % 1, 0.95, 0.6);
    };
    return grp;
  }

  if (agentId === 'kirby') {
    const isHeal = slotKey === 'C';
    const kCol = isHeal ? 0xf472b6 : 0xfacc15;
    const ring = _makeSharedMesh(geos.unitRing, new THREE.MeshBasicMaterial({ color: kCol, transparent: true, opacity: 0.90, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0.90);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(1.3);
    const star = _makeSharedMesh(isHeal ? geos.unitSphere : geos.star5, new THREE.MeshBasicMaterial({ color: isHeal ? 0xf43f5e : 0xfde047, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false }), 0.90);
    star.position.y = 1.75;
    star.scale.setScalar(isHeal ? 0.28 : 0.6);
    grp.add(ring, star);
    grp.userData.spinMesh = star;
    return grp;
  }

  if (agentId === 'freddy') {
    const fCol = slotKey === 'Q' ? 0xdc2626 : 0x18181b;
    const ring = _makeSharedMesh(geos.unitRing, new THREE.MeshBasicMaterial({ color: fCol, transparent: true, opacity: 0.90, side: THREE.DoubleSide, depthWrite: false }), 0.90);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(1.3);
    const glitch = _makeSharedMesh(geos.unitBox, new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.65, wireframe: true }), 0.65);
    glitch.scale.set(0.85, 1.75, 0.85);
    glitch.position.y = 1.05;
    grp.add(ring, glitch);
    grp.userData.spinMesh = glitch;
    return grp;
  }

  // Generic elemental aura fallback
  const ring = _makeSharedMesh(
    geos.unitRing,
    new THREE.MeshBasicMaterial({ color: color || 0x38bdf8, transparent: true, opacity: 0.86, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    0.86
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.14;
  ring.scale.setScalar(1.25);
  grp.add(ring);
  return grp;
}

export function spawnThemedBuffAura(vfxCtx, unitPos, agentId = null, element = 'cosmic', color = 0x38bdf8, duration = 0.85, opts = {}) {
  const pVec = _toVec3(unitPos, 0);
  const mesh = createThemedBuffAuraMesh(agentId, element, color, opts);
  mesh.position.set(pVec.x, pVec.y, pVec.z);

  const eff = _pushEffect(vfxCtx, mesh, duration, {
    onUpdate: (e, dt) => {
      if (e.age < 0) return;
      const p = Math.min(1, e.age / e.duration);
      mesh.rotation.y += dt * 2.6;
      if (typeof mesh.userData.animate === 'function') {
        mesh.userData.animate(dt, VFX_SHARED_TIME.value);
      }
      mesh.scale.setScalar(0.95 + p * 0.45);
    },
  });

  // Burst motes matching champion theme
  const moteCol = agentId === 'clove' ? 0xf472b6
    : agentId === 'reyna' ? 0xc026d3
    : agentId === 'veto' ? 0xa855f7
    : agentId === 'steve' ? (opts.slotKey === 'E' ? 0xfacc15 : 0x22d3ee)
    : agentId === 'mario' ? 0xfacc15
    : agentId === 'kirby' ? 0xf472b6
    : agentId === 'freddy' ? 0xdc2626
    : color;

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    _emitParticle(vfxCtx, {
      x: pVec.x + Math.cos(a) * 0.9,
      y: pVec.y + 0.4 + Math.random() * 0.6,
      z: pVec.z + Math.sin(a) * 0.9,
      vx: Math.cos(a) * 1.1,
      vy: 1.8 + Math.random() * 1.2,
      vz: Math.sin(a) * 1.1,
      size: 0.55,
      endSize: 0.08,
      color: i % 2 === 0 ? moteCol : (color || moteCol),
      texKey: element === 'fire' ? 'flame' : 'softGlow',
      opacity: 0.88,
      duration: Math.min(0.65, duration),
      additive: agentId !== 'freddy',
    });
  }

  return { mesh, effect: eff };
}
