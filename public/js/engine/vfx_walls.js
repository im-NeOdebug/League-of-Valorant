import * as THREE from 'three';
import {
  VFX_SHARED_TIME,
  createAnimatedShaderMaterial,
  getSharedGeometry,
  getSharedSubdivPlane,
  getSharedVfxGeometries,
  markSharedGeometry,
  setShaderExtra,
} from './vfx_shaders.js';

export const SUPPORTED_WALL_TYPES = Object.freeze([
  'sage',
  'phoenix',
  'viper',
  'harbor',
  'neon',
  'iso',
  'astra',
  'deadlock',
  'iso_arena',
]);

function _makeSharedMesh(geo, mat, baseOp = null) {
  const m = new THREE.Mesh(geo, mat);
  m.userData.sharedGeometry = true;
  if (baseOp !== null) {
    m.userData.baseOp = baseOp;
  }
  return m;
}

function _applyAlongZ(content, width, opts) {
  if (opts && opts.alongZ) {
    content.rotation.y = Math.PI / 2;
    content.position.z = -width * 0.5;
  }
}

function _buildSageWall(width = 13, height = 5.0, color = 0x2dd4bf, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();

  const count = Math.max(5, Math.min(9, Math.round(width / 1.75)));
  const segRad = Math.max(0.72, Math.min(1.12, (width / count) * 0.62));

  const crystalMat = createAnimatedShaderMaterial('sage_crystal', {
    standard: true,
    colorA: 0x67e8f9,
    colorB: 0x0d9488,
    colorC: 0xecfeff,
    opacity: 0.94,
    roughness: 0.14,
    metalness: 0.22,
    depthWrite: true,
    width,
    height,
    hpRatio: 1.0,
  });

  const coreMat = new THREE.MeshBasicMaterial({
    color: color || 0x5eead4,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const spireMat = createAnimatedShaderMaterial('sage_crystal', {
    standard: true,
    colorA: 0xa5f3fc,
    colorB: 0x14b8a6,
    colorC: 0xffffff,
    opacity: 0.88,
    roughness: 0.12,
    metalness: 0.25,
    depthWrite: true,
    width: segRad * 2,
    height: height * 0.4,
    hpRatio: 1.0,
  });

  const frostCores = [];
  const spires = [];
  const hpMaterials = [crystalMat, spireMat];

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const px = -width * 0.46 + t * width * 0.92;
    const hVar = height * (0.86 + ((i * 7) % 3) * 0.11);
    const zOff = (i % 2 === 0 ? 1 : -1) * 0.20;
    const yaw = (i * 0.55) % Math.PI;

    const seg = _makeSharedMesh(geos.unitHexPrism, crystalMat, 0.94);
    seg.scale.set(segRad, hVar, segRad);
    seg.position.set(px, hVar * 0.5, zOff);
    seg.rotation.y = yaw;
    content.add(seg);

    // Internal glowing frost-vein core
    const core = _makeSharedMesh(geos.unitHexPrism, coreMat, 0.58);
    core.scale.set(segRad * 0.46, hVar * 0.86, segRad * 0.46);
    core.position.set(px, hVar * 0.48, zOff);
    core.rotation.y = yaw + 0.26;
    content.add(core);
    frostCores.push(core);

    // Faceted bevel crown cap
    const cap = _makeSharedMesh(geos.unitHexBevel, spireMat, 0.88);
    cap.scale.set(segRad * 0.88, 0.65, segRad * 0.88);
    cap.position.set(px, hVar + 0.28, zOff);
    cap.rotation.y = yaw;
    content.add(cap);

    // Angled crystal spire cluster at joints
    if (i < count - 1) {
      const spire = _makeSharedMesh(geos.unitOctahedron, spireMat, 0.88);
      const spH = 0.85 + (i % 2) * 0.35;
      spire.scale.set(0.32, spH, 0.32);
      spire.position.set(px + (width / count) * 0.48, height * (0.42 + (i % 3) * 0.16), -zOff * 0.8);
      spire.rotation.set((i % 2 === 0 ? 1 : -1) * 0.34, i * 0.7, (i % 2 === 0 ? -1 : 1) * 0.28);
      content.add(spire);
      spires.push({ mesh: spire, baseY: spire.position.y, phase: i * 1.1 });
    }
  }

  // Drifting cold mist floor ribbons along both sides
  const mistMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0xa5f3fc,
    colorB: 0x0d9488,
    opacity: 0.62,
    additive: true,
    depthWrite: false,
    width,
    height: 3.4,
  });
  const floorMist = _makeSharedMesh(geos.unitPlane, mistMat, 0.62);
  floorMist.scale.set(width + 2.4, 3.8, 1);
  floorMist.rotation.x = -Math.PI / 2;
  floorMist.position.y = 0.06;
  content.add(floorMist);

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'sage';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.hpMaterials = hpMaterials;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const hp = Math.max(0, Math.min(1, grp.userData.hpRatio ?? 1.0));
    const fadeAlpha = grp.userData.fadeAlpha ?? 1.0;
    for (let i = 0; i < hpMaterials.length; i++) {
      setShaderExtra(hpMaterials[i], hp);
    }
    const pulse = 0.85 + 0.15 * Math.sin(t * 3.2);
    const dmgFlicker = hp < 0.45 ? 0.78 + 0.22 * Math.sin(t * 18.0) : 1.0;
    coreMat.opacity = 0.58 * (0.28 + 0.72 * hp) * pulse * dmgFlicker * fadeAlpha;
    for (let i = 0; i < spires.length; i++) {
      const s = spires[i];
      s.mesh.position.y = s.baseY + Math.sin(t * 2.1 + s.phase) * 0.06;
    }
  };
  return grp;
}

function _buildPhoenixWall(width = 14, height = 4.5, color = 0xf97316, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(24, 8);

  const flameMatA = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef08a,
    colorB: color || 0xf97316,
    colorC: 0xb91c1c,
    opacity: 0.98,
    depthWrite: true,
    width,
    height,
    phase: 0.0,
    waveAmp: 1.0,
  });

  const flameMatB = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfde047,
    colorB: 0xea580c,
    colorC: 0x991b1b,
    opacity: 0.94,
    depthWrite: false,
    width,
    height,
    phase: 1.85,
    waveAmp: 1.15,
  });

  const innerGlowMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xffffff,
    colorB: 0xfacc15,
    colorC: 0xf97316,
    opacity: 0.55,
    additive: true,
    depthWrite: false,
    width,
    height: height * 0.88,
    phase: 0.9,
    waveAmp: 0.75,
  });

  const curtainA = _makeSharedMesh(planeGeo, flameMatA, 0.98);
  curtainA.scale.set(width, height * 1.12, 1);
  curtainA.position.set(0, height * 0.54, -0.18);

  const curtainB = _makeSharedMesh(planeGeo, flameMatB, 0.94);
  curtainB.scale.set(width, height * 1.06, 1);
  curtainB.position.set(0, height * 0.51, 0.18);

  const innerCore = _makeSharedMesh(planeGeo, innerGlowMat, 0.55);
  innerCore.scale.set(width * 0.98, height * 0.86, 1);
  innerCore.position.set(0, height * 0.42, 0);

  // Molten glowing ground fissure strip
  const fissureMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0xfef08a,
    colorB: 0xea580c,
    opacity: 0.86,
    additive: true,
    depthWrite: false,
    width,
    height: 1.6,
  });
  const baseFissure = _makeSharedMesh(geos.unitPlane, fissureMat, 0.86);
  baseFissure.scale.set(width + 1.0, 1.8, 1);
  baseFissure.rotation.x = -Math.PI / 2;
  baseFissure.position.y = 0.06;

  content.add(curtainA, curtainB, innerCore, baseFissure);

  // Lightweight pooled rising ember motes inside the curtain (zero GC per frame)
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const embers = [];
  const emberCount = Math.min(8, Math.max(4, Math.round(width / 2.8)));
  for (let i = 0; i < emberCount; i++) {
    const em = _makeSharedMesh(geos.unitOctahedron, emberMat, 0.88);
    em.scale.set(0.11, 0.19, 0.11);
    const bx = -width * 0.44 + (i / Math.max(1, emberCount - 1)) * width * 0.88;
    const bz = (i % 2 === 0 ? 1 : -1) * 0.24;
    em.position.set(bx, 0.4, bz);
    content.add(em);
    embers.push({ mesh: em, bx, bz, speed: 0.55 + (i % 3) * 0.22, phase: i * 0.37 });
  }

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'phoenix';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      const frac = (t * e.speed + e.phase) % 1.0;
      e.mesh.position.set(
        e.bx + Math.sin(t * 3.5 + e.phase * 6.0) * 0.26,
        0.18 + frac * height * 1.05,
        e.bz + Math.cos(t * 2.8 + e.phase * 4.0) * 0.12
      );
      const sc = (1.0 - frac * 0.55);
      e.mesh.scale.set(0.11 * sc, 0.19 * sc, 0.11 * sc);
      e.mesh.rotation.y = t * 4.0 + e.phase;
    }
  };
  return grp;
}

function _buildViperWall(width = 26, height = 5.0, color = 0x22c55e, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(28, 8);

  const vaporMatA = createAnimatedShaderMaterial('viper_screen', {
    colorA: 0xbef264,
    colorB: color || 0x22c55e,
    colorC: 0x064e3b,
    opacity: 0.97,
    depthWrite: true,
    width,
    height,
    phase: 0.0,
    waveAmp: 1.0,
  });

  const vaporMatB = createAnimatedShaderMaterial('viper_screen', {
    colorA: 0x86efac,
    colorB: 0x16a34a,
    colorC: 0x052e16,
    opacity: 0.92,
    depthWrite: false,
    width,
    height,
    phase: 2.15,
    waveAmp: 1.2,
  });

  const curtainA = _makeSharedMesh(planeGeo, vaporMatA, 0.97);
  curtainA.scale.set(width, height * 1.12, 1);
  curtainA.position.set(0, height * 0.54, -0.18);

  const curtainB = _makeSharedMesh(planeGeo, vaporMatB, 0.92);
  curtainB.scale.set(width, height * 1.06, 1);
  curtainB.position.set(0, height * 0.51, 0.18);
  content.add(curtainA, curtainB);

  // Armored green/slate gas emitter pods with glowing neon-lime nozzles
  const podArmorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.34 });
  const podTrimMat = new THREE.MeshStandardMaterial({ color: 0x14532d, metalness: 0.48, roughness: 0.4 });
  const nozzleMat = new THREE.MeshBasicMaterial({
    color: 0xa3e635,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const emitters = Math.max(4, Math.min(8, Math.round(width / 4.5)));
  for (let i = 0; i < emitters; i++) {
    const px = -width * 0.45 + (i / Math.max(1, emitters - 1)) * width * 0.90;
    const base = _makeSharedMesh(geos.unitCylinder, podArmorMat);
    base.scale.set(0.42, 0.32, 0.42);
    base.position.set(px, 0.16, 0);

    const collar = _makeSharedMesh(geos.unitCylinder, podTrimMat);
    collar.scale.set(0.28, 0.24, 0.28);
    collar.position.set(px, 0.38, 0);

    const nozzle = _makeSharedMesh(geos.unitCylinder, nozzleMat, 0.92);
    nozzle.scale.set(0.16, 0.18, 0.16);
    nozzle.position.set(px, 0.52, 0);

    content.add(base, collar, nozzle);
  }

  // Low-lying corrosive ground fog ribbon
  const fogMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0x86efac,
    colorB: 0x14532d,
    opacity: 0.74,
    additive: false,
    depthWrite: false,
    width,
    height: 2.8,
  });
  const fogRibbon = _makeSharedMesh(geos.unitPlane, fogMat, 0.74);
  fogRibbon.scale.set(width + 1.6, 2.8, 1);
  fogRibbon.rotation.x = -Math.PI / 2;
  fogRibbon.position.y = 0.06;
  content.add(fogRibbon);

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'viper';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const fadeAlpha = grp.userData.fadeAlpha ?? 1.0;
    nozzleMat.opacity = (0.72 + 0.24 * Math.sin(t * 5.2)) * fadeAlpha;
  };
  return grp;
}

function _buildHarborWall(width = 18, height = 5.0, color = 0x0ea5e9, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(32, 10);

  const waterMatA = createAnimatedShaderMaterial('harbor_tide', {
    colorA: 0x2dd4bf,
    colorB: color || 0x0f766e,
    colorC: 0xecfeff,
    opacity: 0.90,
    depthWrite: true,
    width,
    height,
    phase: 0.0,
    waveAmp: 1.0,
  });

  const waterMatB = createAnimatedShaderMaterial('harbor_tide', {
    colorA: 0x5eead4,
    colorB: 0x0e7490,
    colorC: 0xf0fdfa,
    opacity: 0.82,
    depthWrite: false,
    width,
    height,
    phase: 1.65,
    waveAmp: 1.18,
  });

  const curtainA = _makeSharedMesh(planeGeo, waterMatA, 0.90);
  curtainA.scale.set(width, height * 1.08, 1);
  curtainA.position.set(0, height * 0.52, -0.18);

  const curtainB = _makeSharedMesh(planeGeo, waterMatB, 0.82);
  curtainB.scale.set(width, height * 1.04, 1);
  curtainB.position.set(0, height * 0.50, 0.18);
  content.add(curtainA, curtainB);

  // Frothy white breaking-wave crest lip along top edge
  const crestMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0xffffff,
    colorB: 0x67e8f9,
    opacity: 0.86,
    additive: false,
    depthWrite: false,
    width,
    height: 1.1,
  });
  const topCrest = _makeSharedMesh(getSharedSubdivPlane(24, 2), crestMat, 0.86);
  topCrest.scale.set(width, 1.05, 1);
  topCrest.rotation.x = -Math.PI * 0.32;
  topCrest.position.set(0, height * 0.94, 0);
  content.add(topCrest);

  // Gold-brass ancient artifact anchor discs & misty base ribbon
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.82, roughness: 0.25 });
  const anchors = Math.max(3, Math.min(6, Math.round(width / 5.0)));
  for (let i = 0; i < anchors; i++) {
    const px = -width * 0.44 + (i / Math.max(1, anchors - 1)) * width * 0.88;
    const disc = _makeSharedMesh(geos.unitCylinder, brassMat);
    disc.scale.set(0.38, 0.24, 0.38);
    disc.position.set(px, 0.12, 0);
    content.add(disc);
  }

  const mistMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0xa5f3fc,
    colorB: 0x0d9488,
    opacity: 0.72,
    additive: false,
    depthWrite: false,
    width,
    height: 2.6,
  });
  const baseMist = _makeSharedMesh(geos.unitPlane, mistMat, 0.72);
  baseMist.scale.set(width + 1.4, 2.6, 1);
  baseMist.rotation.x = -Math.PI / 2;
  baseMist.position.y = 0.06;
  content.add(baseMist);

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'harbor';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    topCrest.position.y = height * 0.93 + Math.sin(t * 2.8) * 0.07;
  };
  return grp;
}

function _buildNeonWall(width = 20, height = 4.5, color = 0x06b6d4, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(24, 8);

  const plasmaMatA = createAnimatedShaderMaterial('neon_lane', {
    colorA: 0x38bdf8,
    colorB: color || 0x0284c7,
    colorC: 0xfef08a,
    opacity: 0.97,
    depthWrite: true,
    width,
    height,
    phase: 0.0,
    waveAmp: 1.0,
  });

  const plasmaMatB = createAnimatedShaderMaterial('neon_lane', {
    colorA: 0x22d3ee,
    colorB: 0x1d4ed8,
    colorC: 0xfde047,
    opacity: 0.86,
    additive: true,
    depthWrite: false,
    width,
    height,
    phase: 1.4,
    waveAmp: 1.2,
  });

  const sheetA = _makeSharedMesh(planeGeo, plasmaMatA, 0.97);
  sheetA.scale.set(width, height * 1.04, 1);
  sheetA.position.set(0, height * 0.52, -0.10);

  const sheetB = _makeSharedMesh(planeGeo, plasmaMatB, 0.86);
  sheetB.scale.set(width, height * 1.0, 1);
  sheetB.position.set(0, height * 0.50, 0.10);
  content.add(sheetA, sheetB);

  // Crackling cyan/yellow floor rail conduit
  const railMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.90,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const conduit = _makeSharedMesh(geos.unitBox, railMat, 0.90);
  conduit.scale.set(width, 0.14, 0.24);
  conduit.position.y = 0.08;
  content.add(conduit);

  const floorGlowMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0x38bdf8,
    colorB: 0xfacc15,
    opacity: 0.76,
    additive: true,
    depthWrite: false,
    width,
    height: 1.5,
  });
  const floorGlow = _makeSharedMesh(geos.unitPlane, floorGlowMat, 0.76);
  floorGlow.scale.set(width + 0.8, 1.5, 1);
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.y = 0.05;
  content.add(floorGlow);

  // Sleek end emitter caps
  const capMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.25 });
  for (const sx of [-width * 0.5, width * 0.5]) {
    const cap = _makeSharedMesh(geos.unitCylinder, capMat);
    cap.scale.set(0.26, 0.42, 0.26);
    cap.position.set(sx, 0.21, 0);
    content.add(cap);
  }

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'neon';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const fadeAlpha = grp.userData.fadeAlpha ?? 1.0;
    railMat.opacity = (0.74 + 0.22 * Math.sin(t * 16.0)) * fadeAlpha;
  };
  return grp;
}

function _buildIsoWall(width = 10, height = 4.5, color = 0x8b5cf6, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(18, 6);

  // Dark-violet holographic core + interlocking hexagonal radianite prism grid shader
  const prismMatFront = createAnimatedShaderMaterial('iso_prism', {
    colorA: color || 0x8b5cf6,
    colorB: 0x1e0b3a,
    colorC: 0x22d3ee,
    opacity: 0.97,
    depthWrite: true,
    width,
    height,
    phase: 0.0,
  });

  const prismMatBack = createAnimatedShaderMaterial('iso_prism', {
    colorA: 0xa855f7,
    colorB: 0x0f172a,
    colorC: 0x38bdf8,
    opacity: 0.92,
    depthWrite: true,
    width,
    height,
    phase: 1.2,
  });

  const faceA = _makeSharedMesh(planeGeo, prismMatFront, 0.97);
  faceA.scale.set(width, height, 1);
  faceA.position.set(0, height * 0.52, 0.14);

  const faceB = _makeSharedMesh(planeGeo, prismMatBack, 0.92);
  faceB.scale.set(width, height, 1);
  faceB.position.set(0, height * 0.52, -0.14);
  content.add(faceA, faceB);

  // Chamfered emitter pylons & top/bottom energy rails
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, metalness: 0.78, roughness: 0.24 });
  const edgeGlowMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.90,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const topBar = _makeSharedMesh(geos.unitBox, edgeGlowMat, 0.90);
  topBar.scale.set(width + 0.2, 0.12, 0.34);
  topBar.position.y = height + 0.06;

  const botBar = _makeSharedMesh(geos.unitBox, frameMat);
  botBar.scale.set(width + 0.2, 0.18, 0.38);
  botBar.position.y = 0.12;
  content.add(topBar, botBar);

  const cornerDiamonds = [];
  for (const sx of [-width * 0.5, width * 0.5]) {
    const pylon = _makeSharedMesh(geos.unitBox, frameMat);
    pylon.scale.set(0.28, height, 0.36);
    pylon.position.set(sx, height * 0.52, 0);

    const diamond = _makeSharedMesh(geos.unitOctahedron, edgeGlowMat, 0.90);
    diamond.scale.set(0.26, 0.42, 0.26);
    diamond.position.set(sx, height + 0.38, 0);
    content.add(pylon, diamond);
    cornerDiamonds.push(diamond);
  }

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'iso';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    content.position.y = Math.sin(t * 3.2) * 0.10;
    for (let i = 0; i < cornerDiamonds.length; i++) {
      cornerDiamonds[i].rotation.y = t * 2.8 + i * Math.PI * 0.5;
    }
  };
  return grp;
}

function _buildAstraWall(width = 45, height = 10.0, color = 0xa855f7, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(32, 10);

  const nebulaMatA = createAnimatedShaderMaterial('astra_divide', {
    colorA: color || 0x9333ea,
    colorB: 0x1e093b,
    colorC: 0xfacc15,
    opacity: 0.98,
    depthWrite: true,
    width,
    height,
    phase: 0.0,
  });

  const nebulaMatB = createAnimatedShaderMaterial('astra_divide', {
    colorA: 0xc084fc,
    colorB: 0x2e1065,
    colorC: 0xfde047,
    opacity: 0.90,
    depthWrite: false,
    width,
    height,
    phase: 2.3,
  });

  const curtainA = _makeSharedMesh(planeGeo, nebulaMatA, 0.98);
  curtainA.scale.set(width, height, 1);
  curtainA.position.set(0, height * 0.5, -0.22);

  const curtainB = _makeSharedMesh(planeGeo, nebulaMatB, 0.90);
  curtainB.scale.set(width, height, 1);
  curtainB.position.set(0, height * 0.5, 0.22);
  content.add(curtainA, curtainB);

  // Golden celestial horizon rim rails
  const goldMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const topTrim = _makeSharedMesh(geos.unitBox, goldMat, 0.88);
  topTrim.scale.set(width, 0.16, 0.36);
  topTrim.position.y = height;

  const botTrim = _makeSharedMesh(geos.unitBox, goldMat, 0.88);
  botTrim.scale.set(width, 0.18, 0.44);
  botTrim.position.y = 0.10;
  content.add(topTrim, botTrim);

  // Pulsing vertical star-anchors at left & right termini
  const starAnchors = [];
  const starRings = [];
  for (const sx of [-width * 0.5, width * 0.5]) {
    const pillar = _makeSharedMesh(geos.unitCylinder, goldMat, 0.88);
    pillar.scale.set(0.18, height, 0.18);
    pillar.position.set(sx, height * 0.5, 0);

    const star = _makeSharedMesh(geos.unitOctahedron, goldMat, 0.88);
    star.scale.set(0.65, 0.95, 0.65);
    star.position.set(sx, height * 0.52, 0);

    const ring = _makeSharedMesh(geos.unitTorus, goldMat, 0.88);
    ring.scale.setScalar(1.35);
    ring.position.set(sx, height * 0.52, 0);

    content.add(pillar, star, ring);
    starAnchors.push(star);
    starRings.push(ring);
  }

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'astra';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    for (let i = 0; i < starAnchors.length; i++) {
      starAnchors[i].rotation.y = t * 1.8 + i * Math.PI * 0.5;
      starRings[i].rotation.z = t * (i === 0 ? 1.4 : -1.4);
      starRings[i].rotation.x = Math.sin(t * 1.2 + i) * 0.45;
    }
  };
  return grp;
}

export function buildDeadlockBarrierMesh(width = 14, height = 5.0, color = 0x38bdf8, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(24, 8);

  const matMetal = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.78, roughness: 0.28 });
  const matWire = new THREE.MeshBasicMaterial({
    color: color || 0x38bdf8,
    transparent: true,
    opacity: 0.80,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Tensioned translucent forcefield shader
  const panelMat = createAnimatedShaderMaterial('deadlock_mesh', {
    colorA: color || 0x38bdf8,
    colorB: 0x334155,
    colorC: 0xe0f2fe,
    opacity: 0.68,
    depthWrite: false,
    width,
    height,
  });
  const panel = _makeSharedMesh(planeGeo, panelMat, 0.68);
  panel.scale.set(width, height, 1);
  panel.position.y = height * 0.5;
  content.add(panel);

  // Central rotating nanowire projector disc + ground ring
  const hubGroup = new THREE.Group();
  hubGroup.position.set(0, 0.20, 0);
  const hubBase = _makeSharedMesh(geos.unitCylinder, matMetal);
  hubBase.scale.set(0.68, 0.34, 0.68);
  const hubRotor = _makeSharedMesh(geos.unitTorus, matWire, 0.80);
  hubRotor.rotation.x = Math.PI / 2;
  hubRotor.position.y = 0.14;
  hubRotor.scale.setScalar(0.85);
  const hubCore = _makeSharedMesh(geos.unitOctahedron, matWire, 0.80);
  hubCore.position.y = 0.22;
  hubCore.scale.set(0.28, 0.28, 0.28);
  hubGroup.add(hubBase, hubRotor, hubCore);
  content.add(hubGroup);

  // 3 armored pylons
  const caps = [];
  for (const sx of [-width * 0.5, 0, width * 0.5]) {
    const pylon = _makeSharedMesh(geos.unitCylinder, matMetal);
    pylon.scale.set(0.22, height, 0.22);
    pylon.position.set(sx, height * 0.5, 0);

    const cap = _makeSharedMesh(geos.unitSphere, matWire, 0.80);
    cap.scale.setScalar(0.26);
    cap.position.set(sx, height, 0);

    content.add(pylon, cap);
    caps.push(cap);
  }

  // Diagonal X-mesh nanowire cables + animated cyan energy pulses racing along cables
  const cableMat = createAnimatedShaderMaterial('beam_flow', {
    colorA: 0x38bdf8,
    colorB: 0x0284c7,
    colorC: 0xffffff,
    opacity: 0.88,
    additive: true,
    depthWrite: false,
    width: width * 0.5,
    height: 0.2,
  });
  const pulseBeadMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const diagLen = Math.hypot(width * 0.5, height);
  const diagAng = Math.atan2(height, width * 0.5);
  const cablePulses = [];

  for (const side of [-1, 1]) {
    for (const sgn of [-1, 1]) {
      const cx = side * width * 0.25;
      const cy = height * 0.5;
      const rotZ = sgn * diagAng;

      const beam = _makeSharedMesh(geos.unitBox, cableMat, 0.88);
      beam.scale.set(diagLen, 0.14, 0.14);
      beam.position.set(cx, cy, 0);
      beam.rotation.z = rotZ;
      content.add(beam);

      const bead = _makeSharedMesh(geos.unitSphere, pulseBeadMat, 0.95);
      bead.scale.set(0.32, 0.18, 0.18);
      bead.rotation.z = rotZ;
      content.add(bead);
      cablePulses.push({
        mesh: bead,
        cx,
        cy,
        dirX: Math.cos(rotZ),
        dirY: Math.sin(rotZ),
        halfLen: diagLen * 0.48,
        phase: (side + 1) * 0.25 + (sgn + 1) * 0.15,
      });
    }
  }

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'deadlock';
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    hubRotor.rotation.z = t * 2.6;
    hubCore.rotation.y = -t * 3.8;
    const capScale = 0.24 + 0.05 * Math.sin(t * 5.0);
    for (let i = 0; i < caps.length; i++) {
      caps[i].scale.setScalar(capScale);
    }
    for (let i = 0; i < cablePulses.length; i++) {
      const p = cablePulses[i];
      const u = ((t * 1.15 + p.phase) % 1.0) * 2.0 - 1.0;
      p.mesh.position.set(p.cx + p.dirX * (u * p.halfLen), p.cy + p.dirY * (u * p.halfLen), 0);
    }
  };
  return grp;
}

export const createDeadlockBarrierMesh = buildDeadlockBarrierMesh;

export function buildIsoArenaWallMesh(width = 10.5, height = 6.2, depth = 0.9, color = 0xa855f7, opts = {}) {
  const grp = new THREE.Group();
  const content = new THREE.Group();
  grp.add(content);
  const geos = getSharedVfxGeometries();
  const planeGeo = getSharedSubdivPlane(18, 6);

  // 100% opaque sight-blocking core (NEVER transparent — guarantees zero vision leak before dissolve)
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0x240852,
    transparent: false,
  });
  const core = _makeSharedMesh(geos.unitBox, coreMat);
  core.scale.set(width, height, depth);
  core.position.y = height * 0.5;
  content.add(core);

  // Animated holographic Contingency hex-grid outer shells
  const shellMat = createAnimatedShaderMaterial('iso_arena_shell', {
    colorA: color || 0xa855f7,
    colorB: 0x1e093b,
    colorC: 0x22d3ee,
    opacity: 0.88,
    depthWrite: false,
    width,
    height,
  });

  for (const side of [-1, 1]) {
    const shell = _makeSharedMesh(planeGeo, shellMat, 0.88);
    shell.scale.set(width, height, 1);
    shell.position.set(0, height * 0.5, side * (depth * 0.5 + 0.05));
    content.add(shell);
  }

  // Glowing violet-cyan edge pylons & top cap rail
  const pylonMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const topRail = _makeSharedMesh(geos.unitBox, pylonMat, 0.85);
  topRail.scale.set(width + 0.16, 0.14, depth + 0.12);
  topRail.position.y = height + 0.04;
  content.add(topRail);

  const pylons = [];
  for (const sx of [-width * 0.5, width * 0.5]) {
    const p = _makeSharedMesh(geos.unitBox, pylonMat, 0.85);
    p.scale.set(0.22, height + 0.16, depth + 0.14);
    p.position.set(sx, height * 0.5, 0);
    content.add(p);
    pylons.push(p);
  }

  _applyAlongZ(content, width, opts);

  grp.userData.wallKind = 'iso_arena';
  grp.userData.isVisionOccluder = true;
  grp.userData.hpRatio = 1.0;
  grp.userData.fadeAlpha = 1.0;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const fadeAlpha = grp.userData.fadeAlpha ?? 1.0;
    pylonMat.opacity = (0.72 + 0.22 * Math.sin(t * 4.5)) * fadeAlpha;
  };
  return grp;
}

export function resolveWallKind(agentId = null, element = null) {
  if (agentId && SUPPORTED_WALL_TYPES.includes(agentId)) return agentId;
  if (element === 'ice') return 'sage';
  if (element === 'fire') return 'phoenix';
  if (element === 'poison') return 'viper';
  if (element === 'water') return 'harbor';
  if (element === 'electric') return 'neon';
  if (element === 'cosmic') return 'astra';
  return 'iso';
}

export function createWallMesh(agentIdOrElement, width = 14, height = 4.5, color = 0x38bdf8, opts = {}) {
  const kind = resolveWallKind(agentIdOrElement, opts.element || agentIdOrElement);
  switch (kind) {
    case 'sage':
      return _buildSageWall(width, height, color, opts);
    case 'phoenix':
      return _buildPhoenixWall(width, height, color, opts);
    case 'viper':
      return _buildViperWall(width, height, color, opts);
    case 'harbor':
      return _buildHarborWall(width, height, color, opts);
    case 'neon':
      return _buildNeonWall(width, height, color, opts);
    case 'iso':
      return _buildIsoWall(width, height, color, opts);
    case 'astra':
      return _buildAstraWall(width, height, color, opts);
    case 'deadlock':
      return buildDeadlockBarrierMesh(width, height, color, opts);
    case 'iso_arena':
      return buildIsoArenaWallMesh(width, height, opts.depth || 0.9, color, opts);
    default:
      return _buildIsoWall(width, height, color, opts);
  }
}

export function createElementalWallMesh(element, width = 14, height = 4.5, color = 0x38bdf8, agentId = null, opts = {}) {
  const kind = resolveWallKind(agentId, element);
  return createWallMesh(kind, width, height, color, { ...opts, element });
}

export function updateWallVisual(mesh, dt = 0, hpRatio = null) {
  if (!mesh) return;
  if (hpRatio !== null && Number.isFinite(hpRatio)) {
    mesh.userData.hpRatio = Math.max(0, Math.min(1, hpRatio));
  }
  if (typeof mesh.userData?.animate === 'function') {
    mesh.userData.animate(dt, VFX_SHARED_TIME.value);
  }
}
