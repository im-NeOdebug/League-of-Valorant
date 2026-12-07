import * as THREE from 'three';
import {
  VFX_SHARED_TIME,
  createAnimatedShaderMaterial,
  getSharedAgentSmokeTexture,
  getSharedGeometry,
  getSharedTexture,
  getSharedVfxGeometries,
  markSharedGeometry,
  setShaderExtra,
} from './vfx_shaders.js';

function _getZoneGeos() {
  const base = getSharedVfxGeometries();
  return {
    ...base,
    unitRingMid: getSharedGeometry('unitRingMid', () => new THREE.RingGeometry(0.68, 1.0, 44)),
    unitRingQuarter: getSharedGeometry('unitRingQuarter', () => new THREE.RingGeometry(0.955, 1.0, 48)),
    unitArc90: getSharedGeometry('unitArc90', () => new THREE.RingGeometry(0.82, 1.0, 24, 1, 0, Math.PI * 0.5)),
    unitArc140: getSharedGeometry('unitArc140', () => new THREE.RingGeometry(0.84, 1.0, 28, 1, 0, Math.PI * 0.78)),
    unitArc210: getSharedGeometry('unitArc210', () => new THREE.RingGeometry(0.84, 1.0, 32, 1, 0, Math.PI * 1.15)),
    unitTorusThin: getSharedGeometry('unitTorusThin', () => new THREE.TorusGeometry(1, 0.045, 8, 32)),
    unitTorusThick: getSharedGeometry('unitTorusThick', () => new THREE.TorusGeometry(1, 0.11, 8, 28)),
    unitIco: getSharedGeometry('unitIco', () => new THREE.IcosahedronGeometry(1, 0)),
    unitDodec: getSharedGeometry('unitDodec', () => new THREE.DodecahedronGeometry(1, 0)),
    unitCone5: getSharedGeometry('unitCone5', () => new THREE.ConeGeometry(1, 1, 5)),
    unitCone4: getSharedGeometry('unitCone4', () => new THREE.ConeGeometry(1, 1, 4)),
    unitConeOpen: getSharedGeometry('unitConeOpen', () => new THREE.ConeGeometry(1, 1, 16, 1, true)),
    unitDomeWire: getSharedGeometry('unitDomeWire', () => {
      const s = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const w = new THREE.WireframeGeometry(s);
      s.dispose();
      return w;
    }),
    unitSmokeDome: getSharedGeometry(
      'unitSmokeDome',
      () => new THREE.SphereGeometry(1, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.62)
    ),
    unitDome55: getSharedGeometry(
      'unitDome55',
      () => new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55)
    ),
    unitCapsule: getSharedGeometry('unitCapsule', () => new THREE.CapsuleGeometry(0.35, 0.6, 4, 8)),
  };
}

function _makeSharedMesh(geo, mat, baseOp = null) {
  const m = new THREE.Mesh(geo, mat);
  m.userData.sharedGeometry = true;
  if (baseOp !== null) {
    m.userData.baseOp = baseOp;
  }
  return m;
}

function _makeSharedLines(geo, mat, baseOp = null) {
  const l = new THREE.LineSegments(geo, mat);
  l.userData.sharedGeometry = true;
  if (baseOp !== null) {
    l.userData.baseOp = baseOp;
  }
  return l;
}

function _createPerimeterRing(radius, color, opacity = 0.92, y = 0.08) {
  const geos = _getZoneGeos();
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = _makeSharedMesh(geos.unitRingQuarter, mat, opacity);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = y;
  ring.scale.set(radius, radius, 1);
  return ring;
}

function _createInnerRuneAccent(radius, color, opacity = 0.42, y = 0.07) {
  const geos = _getZoneGeos();
  const mat = new THREE.MeshBasicMaterial({
    map: getSharedTexture('runeRing'),
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const disc = _makeSharedMesh(geos.unitDisc, mat, opacity);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = y;
  disc.scale.set(radius, radius, 1);
  return disc;
}

function _createGroundShaderDisc(radius, shaderKind, shaderParams = {}, y = 0.06, baseOp = 0.88) {
  const geos = _getZoneGeos();
  const mat = createAnimatedShaderMaterial(shaderKind, {
    opacity: baseOp,
    depthWrite: false,
    ...shaderParams,
  });
  const disc = _makeSharedMesh(geos.unitDisc, mat, baseOp);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = y;
  disc.scale.set(radius, radius, 1);
  return disc;
}

function _createPulseRing(radius, color = 0xffffff, baseOp = 0.65, y = 0.09) {
  const geos = _getZoneGeos();
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: baseOp,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pulse = _makeSharedMesh(geos.unitRing, mat, baseOp);
  pulse.rotation.x = -Math.PI / 2;
  pulse.position.y = y;
  const baseRad = Math.max(0.35, radius * 0.34);
  pulse.scale.set(baseRad, baseRad, 1);
  pulse.userData.baseScale = baseRad;
  return pulse;
}

function _createTexDisc(radius, texKey, color, opacity = 0.72, y = 0.065, additive = false) {
  const geos = _getZoneGeos();
  const mat = new THREE.MeshBasicMaterial({
    map: getSharedTexture(texKey),
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const m = _makeSharedMesh(geos.unitDisc, mat, opacity);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.scale.set(radius, radius, 1);
  return m;
}

export function resolveZoneStyle(element, color, pulseStyle = null, opts = {}) {
  const ps = pulseStyle || opts.pulseStyle || null;
  const agentId = opts.agentId || null;
  const fpProp = opts.fpProp || null;

  if (ps === 'brim_molly' || ps === 'phoenix_molly') return ps;
  if (ps === 'fire_pool') {
    if (agentId === 'phoenix' || fpProp === 'phoenix_flame' || opts.healSelf || color === 0xea580c) {
      return 'phoenix_molly';
    }
    return 'brim_molly';
  }
  if (ps === 'orbital_laser' || ps === 'brim_ult') return 'brim_ult';
  if (ps === 'breach_aftershock' || ps === 'breach_fault' || ps === 'breach_rolling') return ps;
  if (ps === 'harbor_reckon' || ps === 'harbor_ult') return 'harbor_ult';
  if (ps === 'harbor_cascade') return 'harbor_cascade';
  if (ps === 'gekko_mosh') return 'gekko_mosh';
  if (ps === 'viper_molly' || ps === 'viper_pit') return ps;
  if (ps === 'viper_acid') {
    if (opts.viperPit || opts.smokeEffect || agentId === 'viper_pit' || color === 0x16a34a) {
      return 'viper_pit';
    }
    return 'viper_molly';
  }
  if (ps === 'kayo_frag') return 'kayo_frag';
  if (ps === 'kj_nanoswarm' || ps === 'kj_swarm') return 'kj_swarm';
  if (ps === 'kj_lockdown') return 'kj_lockdown';
  if (ps === 'tejo_salvo' || ps === 'tejo_armageddon') return ps;
  if (ps === 'chamber_gold') return 'chamber_gold';
  if (ps === 'sage_slow') return 'sage_slow';
  if (ps === 'ice_slow') {
    if (agentId === 'chamber' || element === 'cosmic' || color === 0xfacc15 || color === 0xfef08a) {
      return 'chamber_gold';
    }
    return 'sage_slow';
  }
  if (ps === 'gravnet' || ps === 'deadlock_gravnet') return 'deadlock_gravnet';
  if (ps === 'astra_well') return 'astra_well';
  if (ps === 'shadow_seize' || ps === 'fade_seize') return 'fade_seize';
  if (ps === 'fade_nightfall') return 'fade_nightfall';
  if (ps === 'miks_grenade' || ps === 'miks_heal' || ps === 'miks_harmonize') return ps;
  if (ps === 'miks_pulse') {
    if (opts.isBuffZone || opts.slotKey === 'Q' || fpProp === 'miks_speaker' || color === 0x4ade80) {
      return 'miks_harmonize';
    }
    return 'miks_grenade';
  }
  if (ps === 'waylay_saturate') return 'waylay_saturate';
  if (ps === 'kirby_inhale') return 'kirby_inhale';
  if (ps === 'stim_beacon' || ps === 'brim_stim') return 'brim_stim';

  // Auto-detect zones configured without an explicit pulseStyle
  if (agentId === 'waylay' || fpProp === 'waylay_light' || (element === 'wind' && color === 0xfef08a)) {
    return 'waylay_saturate';
  }
  if (agentId === 'kirby' || fpProp === 'kirby_tomato' || color === 0xf9a8d4) {
    return 'kirby_inhale';
  }
  if (agentId === 'chamber' || (element === 'cosmic' && (color === 0xfacc15 || color === 0xfef08a))) {
    return 'chamber_gold';
  }
  if (element === 'ice') return 'sage_slow';
  if (element === 'poison') return 'viper_molly';
  if (element === 'fire') return 'brim_molly';
  if (element === 'ordnance') return 'tejo_salvo';
  if (element === 'water') return 'harbor_ult';
  if (element === 'shadow') return 'fade_seize';
  if (element === 'cosmic') return 'astra_well';
  return 'generic';
}

// ==================== INDIVIDUAL ZONE BUILDERS ====================

function _buildBrimMollyZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const ground = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef08a,
    colorB: 0x7f1d1d,
    colorC: 0xf97316,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.90);
  const magmaOverlay = _createTexDisc(radius * 0.96, 'magmaPool', color || 0xef4444, 0.65, 0.068, true);
  const border = _createPerimeterRing(radius, 0xf97316, 0.95, 0.085);
  const pulse = _createPulseRing(radius, 0xfde047, 0.72, 0.09);

  // Landed Incendiary canister at center
  const canisterMat = new THREE.MeshStandardMaterial({
    color: 0x78350f,
    metalness: 0.78,
    roughness: 0.3,
    emissive: 0xea580c,
    emissiveIntensity: 0.45,
  });
  const canister = _makeSharedMesh(geos.unitCylinder, canisterMat);
  canister.scale.set(0.22, 0.46, 0.22);
  canister.position.y = 0.20;
  canister.rotation.z = 0.55;
  const beaconCap = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshBasicMaterial({ color: 0xfacc15 })
  );
  beaconCap.scale.setScalar(0.11);
  beaconCap.position.set(-0.18, 0.34, 0);

  // Billowing heat-shimmer cone & perimeter flame tongues
  const shimmerMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef08a,
    colorB: 0xf97316,
    colorC: 0x991b1b,
    opacity: 0.34,
    additive: true,
    depthWrite: false,
    width: radius * 2,
    height: 2.2,
    vertexWave: false,
  });
  const shimmerCone = _makeSharedMesh(geos.unitCylinderOpen, shimmerMat, 0.34);
  shimmerCone.scale.set(radius * 0.92, 1.55, radius * 0.92);
  shimmerCone.position.y = 0.78;

  const flames = [];
  const flameMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef08a,
    colorB: 0xef4444,
    colorC: 0x991b1b,
    opacity: 0.86,
    additive: true,
    depthWrite: false,
    width: 2.4,
    height: 1.9,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const fl = _makeSharedMesh(geos.plane18x6, flameMat, 0.86);
    fl.scale.set(2.1, 1.8, 1);
    fl.position.set(Math.cos(a) * radius * 0.62, 0.82, Math.sin(a) * radius * 0.62);
    fl.rotation.y = -a + Math.PI / 2;
    grp.add(fl);
    flames.push(fl);
  }

  grp.add(ground, magmaOverlay, border, pulse, canister, beaconCap, shimmerCone);
  grp.userData.pulseRing = pulse;
  grp.userData.spinDisc = magmaOverlay;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    magmaOverlay.rotation.z = t * 0.25;
    const p = (t * 1.45) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.85);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.72;
    shimmerCone.rotation.y = t * 0.4;
    for (let i = 0; i < flames.length; i++) {
      flames[i].scale.y = 1.6 + Math.sin(t * 7.5 + i * 1.2) * 0.28;
    }
  };
  return grp;
}

function _buildBrimUltZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const scorch = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef9c3,
    colorB: 0x450a0a,
    colorC: 0xf97316,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.94);
  const magma = _createTexDisc(radius, 'magmaPool', color || 0xf97316, 0.78, 0.07, true);
  const border = _createPerimeterRing(radius, 0xfde047, 0.98, 0.09);
  const pulse = _createPulseRing(radius, 0xfef08a, 0.85, 0.095);

  // Multi-tier descending plasma-fire sky beam
  const outerMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef08a,
    colorB: 0xf97316,
    colorC: 0xdc2626,
    opacity: 0.56,
    additive: true,
    depthWrite: false,
    width: radius * 1.3,
    height: 36,
    vertexWave: false,
  });
  const outerCyl = _makeSharedMesh(geos.unitCylinderOpen, outerMat, 0.56);
  outerCyl.scale.set(radius * 0.58, 36, radius * 0.58);
  outerCyl.position.y = 18;

  const midCyl = _makeSharedMesh(
    geos.unitCylinderOpen,
    new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.45
  );
  midCyl.scale.set(radius * 0.34, 38, radius * 0.34);
  midCyl.position.y = 19;

  const coreCyl = _makeSharedMesh(
    geos.unitCylinderOpen,
    new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.88
  );
  coreCyl.scale.set(radius * 0.14, 40, radius * 0.14);
  coreCyl.position.y = 20;

  // Rotating orbital turbine rings descending along the beam
  const turbines = [];
  for (let i = 0; i < 4; i++) {
    const tRing = _makeSharedMesh(
      geos.unitTorusThin,
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xfef08a : 0xf97316,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.88
    );
    const radScale = radius * (0.42 + i * 0.14);
    tRing.scale.set(radScale, radScale, 1.4);
    tRing.rotation.x = Math.PI / 2;
    tRing.position.y = 2.0 + i * 6.5;
    tRing.userData.baseRad = radScale;
    grp.add(tRing);
    turbines.push(tRing);
  }

  grp.add(scorch, magma, border, pulse, outerCyl, midCyl, coreCyl);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    outerCyl.rotation.y = t * 1.4;
    midCyl.rotation.y = -t * 2.1;
    const pulseWave = 0.88 + 0.14 * Math.sin(t * 14.0);
    coreCyl.scale.set(radius * 0.14 * pulseWave, 40, radius * 0.14 * pulseWave);

    const p = (t * 2.1) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 2.1);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.85;

    for (let i = 0; i < turbines.length; i++) {
      const tr = turbines[i];
      const drop = ((t * 1.6 + i * 0.25) % 1);
      tr.position.y = 24.0 * (1 - drop) + 0.4;
      tr.rotation.z = t * (i % 2 === 0 ? 3.5 : -3.5);
      const rSc = tr.userData.baseRad * (0.85 + drop * 0.35);
      tr.scale.set(rSc, rSc, 1.4);
      tr.material.opacity = Math.sin(drop * Math.PI) * 0.92;
    }
  };
  return grp;
}

function _buildPhoenixMollyZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const ground = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef08a,
    colorB: 0x7c2d12,
    colorC: 0xfb923c,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.90);
  const vortex = _createTexDisc(radius, 'magmaPool', color || 0xea580c, 0.72, 0.07, true);
  const border = _createPerimeterRing(radius, 0xfde047, 0.94, 0.085);
  const pulse = _createPulseRing(radius, 0xfef08a, 0.75, 0.09);

  // Dynamic perimeter flame licks
  const flameMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef9c3,
    colorB: 0xf97316,
    colorC: 0xdc2626,
    opacity: 0.92,
    additive: true,
    depthWrite: false,
    width: 2.2,
    height: 2.1,
  });
  const tongues = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const fl = _makeSharedMesh(geos.plane18x6, flameMat, 0.92);
    fl.scale.set(2.0, 2.0, 1);
    fl.position.set(Math.cos(a) * radius * 0.74, 0.9, Math.sin(a) * radius * 0.74);
    fl.rotation.y = -a + Math.PI / 2;
    grp.add(fl);
    tongues.push(fl);
  }

  // Warm gold healing motes rising in spiral
  const motes = [];
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 8; i++) {
    const m = _makeSharedMesh(geos.unitOctahedron, moteMat, 0.88);
    m.scale.set(0.14, 0.24, 0.14);
    m.userData.ang = (i / 8) * Math.PI * 2;
    m.userData.phase = i * 0.4;
    grp.add(m);
    motes.push(m);
  }

  grp.add(ground, vortex, border, pulse);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    vortex.rotation.z = t * 1.1;
    const p = (t * 1.6) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.85);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.75;

    for (let i = 0; i < tongues.length; i++) {
      tongues[i].scale.y = 1.7 + Math.sin(t * 8.0 + i) * 0.35;
    }
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const cyc = (t * 0.95 + m.userData.phase) % 1;
      const a = m.userData.ang + t * 1.8;
      const r = radius * (0.25 + 0.45 * (1 - cyc * 0.5));
      m.position.set(Math.cos(a) * r, 0.25 + cyc * 2.4, Math.sin(a) * r);
      m.rotation.y = t * 4.0;
    }
  };
  return grp;
}

function _buildBreachAftershockZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const ground = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef08a,
    colorB: 0x431407,
    colorC: 0xf97316,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.90);
  const border = _createPerimeterRing(radius, color || 0xf97316, 0.96, 0.085);

  // Embedded seismic drill charge at center
  const drillMat = new THREE.MeshStandardMaterial({
    color: 0x431407,
    metalness: 0.8,
    roughness: 0.28,
    emissive: 0xea580c,
    emissiveIntensity: 0.65,
  });
  const drill = _makeSharedMesh(geos.unitCone4, drillMat);
  drill.scale.set(0.45, 1.1, 0.45);
  drill.rotation.x = Math.PI;
  drill.position.y = 0.55;

  // 3-beat radial pressure buildup rings
  const pressureRings = [];
  for (let i = 0; i < 3; i++) {
    const pr = _makeSharedMesh(
      geos.unitTorus,
      new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xfef08a : 0xf97316,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.88
    );
    pr.rotation.x = Math.PI / 2;
    pr.position.y = 0.16 + i * 0.18;
    pr.scale.set(radius * 0.4, radius * 0.4, 1.2);
    grp.add(pr);
    pressureRings.push(pr);
  }

  // Vertical magma-seismic blast column
  const blastMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef08a,
    colorB: 0xf97316,
    colorC: 0x9a3412,
    opacity: 0.78,
    additive: true,
    depthWrite: false,
    width: radius,
    height: 4.5,
  });
  const blastCol = _makeSharedMesh(geos.unitCylinderOpen, blastMat, 0.78);
  blastCol.scale.set(radius * 0.48, 3.8, radius * 0.48);
  blastCol.position.y = 1.9;

  grp.add(ground, border, drill, blastCol);
  grp.userData.pulseRing = pressureRings[0];
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    drill.rotation.y = t * 9.0;
    const beat = (t * 2.0) % 1;
    const erupt = Math.pow(beat, 0.4);
    blastCol.scale.set(radius * (0.28 + 0.34 * erupt), 1.8 + 2.8 * (1 - beat), radius * (0.28 + 0.34 * erupt));
    blastCol.position.y = blastCol.scale.y * 0.5;
    for (let i = 0; i < pressureRings.length; i++) {
      const p = (t * 2.0 + i * 0.33) % 1;
      const sc = radius * (0.25 + p * 0.75);
      pressureRings[i].scale.set(sc, sc, 1.3);
      pressureRings[i].material.opacity = (1 - p) * 0.9;
    }
  };
  return grp;
}

function _buildBreachFaultZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const ground = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfde047,
    colorB: 0x451a03,
    colorC: 0xea580c,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.90);
  const border = _createPerimeterRing(radius, color || 0xea580c, 0.94, 0.085);

  const spikeMat = new THREE.MeshStandardMaterial({
    color: 0x7c2d12,
    emissive: 0xf97316,
    emissiveIntensity: 0.75,
    roughness: 0.45,
    metalness: 0.2,
  });
  const spikes = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sp = _makeSharedMesh(geos.unitCone4, spikeMat);
    sp.scale.set(0.42, 1.2 + (i % 3) * 0.4, 0.42);
    sp.position.set(Math.cos(a) * radius * 0.65, 0.55, Math.sin(a) * radius * 0.65);
    sp.rotation.set(Math.sin(a) * 0.25, a, -Math.cos(a) * 0.25);
    sp.userData.baseH = sp.scale.y;
    grp.add(sp);
    spikes.push(sp);
  }
  grp.add(ground, border);
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    for (let i = 0; i < spikes.length; i++) {
      const pop = 0.75 + 0.32 * Math.sin(t * 7.0 + i * 0.9);
      spikes[i].scale.y = spikes[i].userData.baseH * pop;
      spikes[i].position.y = spikes[i].scale.y * 0.45;
    }
  };
  return grp;
}

function _buildBreachRollingZone(radius, color) {
  const grp = _buildBreachFaultZone(radius, color || 0xfacc15);
  const pulse = _createPulseRing(radius, 0xfef08a, 0.82, 0.10);
  grp.add(pulse);
  const baseAnim = grp.userData.animate;
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    baseAnim(dt, elapsed);
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const p = (t * 2.2) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 2.0);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.82;
  };
  return grp;
}

function _buildHarborUltZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  // Swirling abyssal whirlpool shader disc
  const whirlpool = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0x67e8f9,
    colorB: 0x083344,
    colorC: 0xfacc15,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.92);
  const border = _createPerimeterRing(radius, color || 0x38bdf8, 0.95, 0.085);

  // Golden artifact concentric glyph rings
  const goldMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glyphInner = _makeSharedMesh(geos.unitRingQuarter, goldMat, 0.85);
  glyphInner.rotation.x = -Math.PI / 2;
  glyphInner.position.y = 0.09;
  glyphInner.scale.set(radius * 0.52, radius * 0.52, 1);

  const glyphArcs = [];
  for (let i = 0; i < 2; i++) {
    const arc = _makeSharedMesh(geos.unitArc140, goldMat, 0.85);
    arc.rotation.x = -Math.PI / 2;
    arc.rotation.z = i * Math.PI;
    arc.position.y = 0.095;
    arc.scale.set(radius * 0.76, radius * 0.76, 1);
    grp.add(arc);
    glyphArcs.push(arc);
  }

  // Surging concentric tide ring
  const tidePulse = _createPulseRing(radius, 0xa5f3fc, 0.78, 0.10);

  // Animated foamy water geysers
  const geyserMat = createAnimatedShaderMaterial('harbor_tide', {
    colorA: 0x22d3ee,
    colorB: 0x0e7490,
    colorC: 0xecfeff,
    opacity: 0.68,
    additive: true,
    depthWrite: false,
    width: 3.0,
    height: 4.0,
    vertexWave: false,
  });
  const geysers = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const gey = _makeSharedMesh(geos.unitCylinderOpen, geyserMat, 0.68);
    gey.scale.set(0.72, 3.6, 0.72);
    gey.position.set(Math.cos(a) * radius * 0.58, 1.8, Math.sin(a) * radius * 0.58);
    gey.userData.phase = i * 1.05;
    grp.add(gey);
    geysers.push(gey);
  }

  grp.add(whirlpool, border, glyphInner, tidePulse);
  grp.userData.geysers = geysers;
  grp.userData.pulseRing = tidePulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    whirlpool.rotation.z = t * 0.55;
    glyphArcs[0].rotation.z = t * 1.25;
    glyphArcs[1].rotation.z = Math.PI + t * 1.25;

    const p = (t * 1.35) % 1;
    const sc = tidePulse.userData.baseScale * (1 + p * 1.9);
    tidePulse.scale.set(sc, sc, 1);
    tidePulse.material.opacity = (1 - p) * 0.78;

    for (let i = 0; i < geysers.length; i++) {
      const g = geysers[i];
      const sy = 0.35 + Math.abs(Math.sin(t * 4.2 + g.userData.phase)) * 1.1;
      g.scale.set(0.72 + 0.18 * sy, 3.4 * sy, 0.72 + 0.18 * sy);
      g.position.y = 1.7 * sy;
    }
  };
  return grp;
}

function _buildHarborCascadeZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  const sheen = _createGroundShaderDisc(radius, 'harbor_tide', {
    colorA: 0x38bdf8,
    colorB: 0x0f766e,
    colorC: 0xecfeff,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.85);
  const border = _createPerimeterRing(radius, color || 0x06b6d4, 0.92, 0.085);
  const crestMat = createAnimatedShaderMaterial('harbor_tide', {
    colorA: 0x22d3ee,
    colorB: 0x0e7490,
    colorC: 0xfef3c7,
    opacity: 0.90,
    depthWrite: false,
    width: radius * 1.8,
    height: 3.4,
  });
  const crest = _makeSharedMesh(geos.plane24x8, crestMat, 0.90);
  crest.scale.set(radius * 1.8, 3.2, 1);
  crest.position.y = 1.6;
  grp.add(sheen, border, crest);
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    crest.rotation.x = Math.sin(t * 3.0) * 0.08;
  };
  return grp;
}

function _buildGekkoMoshZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const gooDisc = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xd9f99d,
    colorB: 0x14532d,
    colorC: 0x84cc16,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.92);
  const acidOverlay = _createTexDisc(radius * 0.96, 'acidPool', color || 0x84cc16, 0.72, 0.068, false);
  const border = _createPerimeterRing(radius, 0xa3e635, 0.95, 0.085);

  // Expanding 2.8s finale warning ring
  const warnMat = new THREE.MeshBasicMaterial({
    color: 0xecfccb,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const warnRing = _makeSharedMesh(geos.unitRingQuarter, warnMat, 0.82);
  warnRing.rotation.x = -Math.PI / 2;
  warnRing.position.y = 0.095;
  warnRing.scale.set(radius * 0.15, radius * 0.15, 1);

  // Pulsing Mosh core blob at center
  const moshMat = new THREE.MeshStandardMaterial({
    color: 0x84cc16,
    emissive: 0x65a30d,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    transparent: true,
    opacity: 0.92,
  });
  const moshBlob = _makeSharedMesh(geos.unitSphere, moshMat, 0.92);
  moshBlob.scale.set(0.68, 0.56, 0.68);
  moshBlob.position.y = 0.34;

  // Popping gel domes across the pool
  const bMat = new THREE.MeshBasicMaterial({ color: 0xd9f99d, transparent: true, opacity: 0.78 });
  const bubbles = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = radius * (0.24 + ((i * 37) % 58) / 100);
    const sz = 0.26 + (i % 3) * 0.14;
    const bub = _makeSharedMesh(geos.unitSphere, bMat, 0.78);
    bub.scale.setScalar(sz);
    bub.position.set(Math.cos(a) * r, 0.16, Math.sin(a) * r);
    bub.userData.phase = i * 0.95;
    bub.userData.baseSize = sz;
    grp.add(bub);
    bubbles.push(bub);
  }

  grp.add(gooDisc, acidOverlay, border, warnRing, moshBlob);
  grp.userData.bubbles = bubbles;
  grp.userData.pulseRing = warnRing;
  grp.userData.spawnedAt = VFX_SHARED_TIME.value;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const age = Math.max(0, t - grp.userData.spawnedAt);
    const finaleProg = Math.min(1, age / 2.8);
    const wSc = radius * (0.12 + 0.88 * finaleProg);
    warnRing.scale.set(wSc, wSc, 1);
    warnMat.opacity = 0.45 + 0.5 * Math.sin(t * (6 + finaleProg * 14));

    const squash = 1 + 0.22 * Math.sin(t * (8 + finaleProg * 10));
    moshBlob.scale.set(0.68 * squash, 0.58 / squash, 0.68 * squash);
    moshBlob.position.y = 0.30 + Math.abs(Math.sin(t * 5.0)) * 0.25;

    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      const cyc = (t * 3.8 + b.userData.phase) % (Math.PI * 2);
      const lift = Math.abs(Math.sin(cyc));
      b.position.y = 0.12 + lift * 0.48;
      b.scale.setScalar(b.userData.baseSize * (0.72 + lift * 0.45));
    }
  };
  return grp;
}

function _buildViperMollyZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const pool = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xbef264,
    colorB: 0x052e16,
    colorC: 0x22c55e,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.92);
  const acid = _createTexDisc(radius * 0.96, 'acidPool', color || 0x22c55e, 0.72, 0.068, false);
  const border = _createPerimeterRing(radius, 0x4ade80, 0.94, 0.085);
  const pulse = _createPulseRing(radius, 0xd9f99d, 0.65, 0.09);

  // Shattered green glass vial at center
  const vialMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x16a34a,
    emissiveIntensity: 0.85,
    roughness: 0.15,
    transparent: true,
    opacity: 0.88,
  });
  const vial = _makeSharedMesh(geos.unitCylinder, vialMat, 0.88);
  vial.scale.set(0.18, 0.44, 0.18);
  vial.position.set(0, 0.16, 0);
  vial.rotation.set(0.3, 0.4, 1.25);

  // Popping acid blisters
  const bMat = new THREE.MeshBasicMaterial({ color: 0xbef264, transparent: true, opacity: 0.75 });
  const bubbles = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const r = radius * (0.22 + ((i * 29) % 60) / 100);
    const sz = 0.24 + (i % 3) * 0.12;
    const bub = _makeSharedMesh(geos.unitSphere, bMat, 0.75);
    bub.scale.setScalar(sz);
    bub.position.set(Math.cos(a) * r, 0.14, Math.sin(a) * r);
    bub.userData.phase = i * 1.15;
    bub.userData.baseSize = sz;
    grp.add(bub);
    bubbles.push(bub);
  }

  // Rising toxic fume wisps
  const fumeMat = createAnimatedShaderMaterial('viper_screen', {
    colorA: 0x86efac,
    colorB: 0x16a34a,
    colorC: 0x052e16,
    opacity: 0.56,
    depthWrite: false,
    width: radius * 1.5,
    height: 1.9,
  });
  const fumeWall = _makeSharedMesh(geos.unitCylinderOpen, fumeMat, 0.56);
  fumeWall.scale.set(radius * 0.84, 1.65, radius * 0.84);
  fumeWall.position.y = 0.82;

  grp.add(pool, acid, border, pulse, vial, fumeWall);
  grp.userData.bubbles = bubbles;
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    fumeWall.rotation.y = t * 0.45;
    const p = (t * 1.55) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.85);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.65;
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      const cyc = (t * 4.5 + b.userData.phase) % (Math.PI * 2);
      b.position.y = 0.12 + Math.abs(Math.sin(cyc)) * 0.42;
      b.scale.setScalar(b.userData.baseSize * (0.7 + Math.abs(Math.sin(cyc)) * 0.45));
    }
  };
  return grp;
}

function _buildViperPitZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const floor = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0x4ade80,
    colorB: 0x022c22,
    colorC: 0xa3e635,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.90);
  const border = _createPerimeterRing(radius, color || 0x16a34a, 0.96, 0.085);

  // Towering emerald-obsidian chemical fog domain wall
  const pitWallMat = createAnimatedShaderMaterial('viper_screen', {
    colorA: 0x86efac,
    colorB: 0x15803d,
    colorC: 0x052e16,
    opacity: 0.48,
    depthWrite: false,
    width: radius * 3.14,
    height: 5.5,
  });
  const pitWall = _makeSharedMesh(geos.unitCylinderOpen, pitWallMat, 0.48);
  pitWall.scale.set(radius * 0.96, 5.2, radius * 0.96);
  pitWall.position.y = 2.6;

  // Perimeter glowing toxin vents
  const podMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 });
  const nozzleMat = new THREE.MeshBasicMaterial({ color: 0xa3e635 });
  const vents = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const vx = Math.cos(a) * radius * 0.90;
    const vz = Math.sin(a) * radius * 0.90;
    const pod = _makeSharedMesh(geos.unitCylinder, podMat);
    pod.scale.set(0.45, 0.52, 0.45);
    pod.position.set(vx, 0.26, vz);
    const noz = _makeSharedMesh(geos.unitSphere, nozzleMat);
    noz.scale.setScalar(0.24);
    noz.position.set(vx, 0.56, vz);
    grp.add(pod, noz);
    vents.push(noz);
  }

  grp.add(floor, border, pitWall);
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    pitWall.rotation.y = t * 0.22;
    floor.rotation.z = -t * 0.15;
    for (let i = 0; i < vents.length; i++) {
      const s = 0.22 + 0.08 * Math.sin(t * 5.5 + i);
      vents[i].scale.setScalar(s);
    }
  };
  return grp;
}

function _buildKayoFragZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const ground = _createGroundShaderDisc(radius, 'iso_prism', {
    colorA: 0x38bdf8,
    colorB: 0x0f172a,
    colorC: 0xe0f2fe,
    opacity: 0.72,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.72);
  const border = _createPerimeterRing(radius, color || 0x38bdf8, 0.95, 0.085);

  // Spinning metallic hexagonal FRAG/ment disc with glowing cyan core
  const discGrp = new THREE.Group();
  const puck = _makeSharedMesh(
    geos.unitHexPrism,
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.88, roughness: 0.22 })
  );
  puck.scale.set(0.56, 0.20, 0.56);
  puck.position.y = 0.12;
  const core = _makeSharedMesh(
    geos.unitHexPrism,
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  core.scale.set(0.28, 0.24, 0.28);
  core.position.y = 0.14;
  discGrp.add(puck, core);

  // 4-beat digital cyber-pulse rings + kinetic blue-white shrapnel shards
  const pulse = _createPulseRing(radius, 0xe0f2fe, 0.86, 0.095);
  const shardMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shards = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const sh = _makeSharedMesh(geos.unitOctahedron, shardMat, 0.85);
    sh.scale.set(0.14, 0.36, 0.14);
    sh.position.set(Math.cos(a) * radius * 0.45, 0.35, Math.sin(a) * radius * 0.45);
    sh.userData.ang = a;
    grp.add(sh);
    shards.push(sh);
  }

  grp.add(ground, border, discGrp, pulse);
  grp.userData.spinMesh = discGrp;
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    discGrp.rotation.y = t * 4.2;
    const beat = (t * 1.333) % 1;
    const sc = pulse.userData.baseScale * (1 + beat * 2.1);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - beat) * 0.86;
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      const rad = radius * (0.2 + beat * 0.72);
      sh.position.set(Math.cos(sh.userData.ang) * rad, 0.2 + Math.sin(beat * Math.PI) * 0.8, Math.sin(sh.userData.ang) * rad);
      sh.rotation.y = t * 6.0 + i;
    }
  };
  return grp;
}

function _buildKjSwarmZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const hexFloor = _createGroundShaderDisc(radius, 'iso_prism', {
    colorA: 0xfacc15,
    colorB: 0x1e1b4b,
    colorC: 0xc084fc,
    opacity: 0.78,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.78);
  const border = _createPerimeterRing(radius, color || 0xfacc15, 0.96, 0.085);
  const pulse = _createPulseRing(radius, 0xc084fc, 0.72, 0.09);

  // Landed Nanoswarm grenade core
  const core = _makeSharedMesh(
    geos.unitCylinder,
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 0.9,
      metalness: 0.75,
      roughness: 0.25,
    })
  );
  core.scale.set(0.42, 0.28, 0.42);
  core.position.y = 0.14;

  // Dense orbiting swarm of glowing yellow/purple nanobots
  const nanobots = [];
  const matY = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const matP = new THREE.MeshBasicMaterial({ color: 0xc084fc });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = radius * (0.24 + (i % 4) * 0.17);
    const bot = _makeSharedMesh(geos.unitOctahedron, i % 3 === 0 ? matP : matY);
    bot.scale.setScalar(0.16);
    bot.position.set(Math.cos(a) * r, 0.45 + (i % 3) * 0.22, Math.sin(a) * r);
    bot.userData.ang = a;
    bot.userData.rad = r;
    bot.userData.phase = i * 0.7;
    grp.add(bot);
    nanobots.push(bot);
  }

  grp.add(hexFloor, border, pulse, core);
  grp.userData.nanobots = nanobots;
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const p = (t * 2.0) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.9);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.72;
    for (let i = 0; i < nanobots.length; i++) {
      const bot = nanobots[i];
      const ang = bot.userData.ang + t * 2.8;
      const rad = bot.userData.rad + Math.sin(t * 5.0 + bot.userData.phase) * 0.35;
      bot.position.set(Math.cos(ang) * rad, 0.35 + Math.abs(Math.sin(t * 4.5 + bot.userData.phase)) * 0.72, Math.sin(ang) * rad);
      bot.rotation.y = t * 8.0 + i;
      bot.rotation.x = t * 5.0;
    }
  };
  return grp;
}

function _buildKjLockdownZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  // Animated converging cyber-grid floor shader
  const floorGrid = _createGroundShaderDisc(radius, 'iso_prism', {
    colorA: 0xfacc15,
    colorB: 0x1e093b,
    colorC: 0xa855f7,
    opacity: 0.62,
    width: radius * 1.8,
    height: radius * 1.8,
    vertexWave: false,
  }, 0.06, 0.62);
  const border = _createPerimeterRing(radius, color || 0xfacc15, 0.96, 0.085);

  // Sweeping 4s countdown ring
  const countdownMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const countdownRing = _makeSharedMesh(geos.unitRingQuarter, countdownMat, 0.85);
  countdownRing.rotation.x = -Math.PI / 2;
  countdownRing.position.y = 0.095;
  countdownRing.scale.set(radius, radius, 1);

  const pulse = _createPulseRing(radius, 0xfef08a, 0.72, 0.10);

  // ==================== PRESERVED 42-NODE KILLJOY LOCKDOWN DEVICE ====================
  const matGunmetal = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.42, metalness: 0.78 });
  const matHazardYel = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.25, roughness: 0.34, metalness: 0.55 });
  const matPlasmaViolet = new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x9333ea, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.3 });
  const matGlowYellow = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.2, roughness: 0.25, metalness: 0.2 });

  const baseHub = _makeSharedMesh(
    getSharedGeometry('kj_baseHub', () => new THREE.CylinderGeometry(0.46, 0.54, 0.24, 6)),
    matGunmetal
  );
  baseHub.position.y = 0.22;
  grp.add(baseHub);
  const baseTrim = _makeSharedMesh(
    getSharedGeometry('kj_baseTrim', () => new THREE.CylinderGeometry(0.48, 0.48, 0.06, 6)),
    matHazardYel
  );
  baseTrim.position.y = 0.33;
  grp.add(baseTrim);

  const gUpperStrut = getSharedGeometry('kj_upperStrut', () => new THREE.BoxGeometry(0.14, 0.14, 0.56));
  const gKneeJoint = getSharedGeometry('kj_kneeJoint', () => new THREE.CylinderGeometry(0.09, 0.09, 0.18, 10));
  const gLowerLeg = getSharedGeometry('kj_lowerLeg', () => new THREE.BoxGeometry(0.12, 0.24, 0.32));
  const gFootPad = getSharedGeometry('kj_footPad', () => new THREE.BoxGeometry(0.26, 0.08, 0.34));
  const gFin = getSharedGeometry('kj_fin', () => new THREE.BoxGeometry(0.14, 1.24, 0.24));
  const gRibPlate = getSharedGeometry('kj_ribPlate', () => new THREE.BoxGeometry(0.16, 0.28, 0.27));
  const gProng = getSharedGeometry('kj_prong', () => new THREE.BoxGeometry(0.09, 0.34, 0.11));

  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2;
    const legGrp = new THREE.Group();
    legGrp.rotation.y = ang;

    const upperStrut = _makeSharedMesh(gUpperStrut, matGunmetal);
    upperStrut.position.set(0, 0.26, 0.55);
    upperStrut.rotation.x = 0.32;
    legGrp.add(upperStrut);

    const kneeJoint = _makeSharedMesh(gKneeJoint, matHazardYel);
    kneeJoint.rotation.z = Math.PI / 2;
    kneeJoint.position.set(0, 0.18, 0.8);
    legGrp.add(kneeJoint);

    const lowerLeg = _makeSharedMesh(gLowerLeg, matGunmetal);
    lowerLeg.position.set(0, 0.1, 0.94);
    lowerLeg.rotation.x = 0.65;
    legGrp.add(lowerLeg);

    const footPad = _makeSharedMesh(gFootPad, matGunmetal);
    footPad.position.set(0, 0.04, 1.06);
    legGrp.add(footPad);

    const fin = _makeSharedMesh(gFin, matHazardYel);
    fin.position.set(0, 1.15, 0.44);
    fin.rotation.x = -0.06;
    legGrp.add(fin);

    const ribPlate = _makeSharedMesh(gRibPlate, matGunmetal);
    ribPlate.position.set(0, 1.15, 0.45);
    legGrp.add(ribPlate);

    const prong = _makeSharedMesh(gProng, matHazardYel);
    prong.position.set(0, 2.05, 0.36);
    prong.rotation.x = -0.42;
    legGrp.add(prong);

    grp.add(legGrp);
  }

  const lowerCollar = _makeSharedMesh(
    getSharedGeometry('kj_lowerCollar', () => new THREE.CylinderGeometry(0.42, 0.5, 0.24, 12)),
    matGunmetal
  );
  lowerCollar.position.y = 0.48;
  grp.add(lowerCollar);

  const plasmaCore = _makeSharedMesh(
    getSharedGeometry('kj_plasmaCore', () => new THREE.CylinderGeometry(0.32, 0.32, 1.15, 16)),
    matPlasmaViolet
  );
  plasmaCore.position.y = 1.15;
  grp.add(plasmaCore);

  const bandLow = _makeSharedMesh(
    getSharedGeometry('kj_bandLow', () => new THREE.CylinderGeometry(0.41, 0.41, 0.11, 14)),
    matGunmetal
  );
  bandLow.position.y = 0.85;
  const bandHigh = _makeSharedMesh(
    getSharedGeometry('kj_bandHigh', () => new THREE.CylinderGeometry(0.39, 0.39, 0.11, 14)),
    matGunmetal
  );
  bandHigh.position.y = 1.45;
  grp.add(bandLow, bandHigh);

  const crownBase = _makeSharedMesh(
    getSharedGeometry('kj_crownBase', () => new THREE.CylinderGeometry(0.36, 0.44, 0.2, 12)),
    matGunmetal
  );
  crownBase.position.y = 1.82;
  const crownTop = _makeSharedMesh(
    getSharedGeometry('kj_crownTop', () => new THREE.CylinderGeometry(0.24, 0.34, 0.16, 12)),
    matGunmetal
  );
  crownTop.position.y = 1.96;
  const crownTrim = _makeSharedMesh(
    getSharedGeometry('kj_crownTrim', () => new THREE.TorusGeometry(0.38, 0.04, 8, 20)),
    matHazardYel
  );
  crownTrim.rotation.x = Math.PI / 2;
  crownTrim.position.y = 1.88;
  const apexOrb = _makeSharedMesh(
    getSharedGeometry('kj_apexOrb', () => new THREE.SphereGeometry(0.18, 14, 12)),
    matGlowYellow
  );
  apexOrb.position.y = 2.28;
  grp.add(crownBase, crownTop, crownTrim, apexOrb);

  const spinGroup = new THREE.Group();
  spinGroup.position.y = 1.65;
  const pylonRing = _makeSharedMesh(
    getSharedGeometry('kj_pylonRing', () => new THREE.TorusGeometry(0.92, 0.055, 8, 28)),
    matGlowYellow
  );
  pylonRing.rotation.x = Math.PI / 2;
  const innerRing = _makeSharedMesh(
    getSharedGeometry('kj_innerRing', () => new THREE.TorusGeometry(0.68, 0.04, 8, 24)),
    matPlasmaViolet
  );
  innerRing.rotation.x = Math.PI / 2 + 0.32;
  innerRing.rotation.z = 0.24;
  spinGroup.add(pylonRing, innerRing);
  grp.add(spinGroup);
  grp.userData.spinMesh = spinGroup;

  // Upgraded animated converging cyber-grid dome + wireframe
  const domeWireMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.42 });
  const domeWire = _makeSharedLines(geos.unitDomeWire, domeWireMat, 0.42);
  domeWire.scale.setScalar(radius);

  const domeShellMat = createAnimatedShaderMaterial('iso_prism', {
    colorA: 0xa855f7,
    colorB: 0x1e093b,
    colorC: 0xfacc15,
    opacity: 0.26,
    depthWrite: false,
    width: radius * 1.4,
    height: radius * 0.7,
    vertexWave: false,
  });
  const domeShell = _makeSharedMesh(geos.unitDome, domeShellMat, 0.26);
  domeShell.scale.setScalar(radius);

  grp.add(floorGrid, border, countdownRing, pulse, domeWire, domeShell);
  grp.userData.pulseRing = pulse;
  grp.userData.spawnedAt = VFX_SHARED_TIME.value;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const age = Math.max(0, t - grp.userData.spawnedAt);
    const prog = Math.min(1, age / 4.0);

    spinGroup.rotation.y = t * (1.8 + prog * 3.8);
    innerRing.rotation.z = 0.24 + t * 2.4;

    // Converging 4s countdown ring collapsing inward toward device
    const cw = Math.max(0.06, 1 - prog);
    countdownRing.scale.set(radius * cw, radius * cw, 1);
    countdownMat.opacity = 0.55 + prog * 0.42;

    const p = (t * (1.2 + prog * 1.4)) % 1;
    const pSc = pulse.userData.baseScale * (1 + p * 2.0);
    pulse.scale.set(pSc, pSc, 1);
    pulse.material.opacity = (1 - p) * 0.72;

    matPlasmaViolet.emissiveIntensity = 1.2 + prog * 1.4 + Math.sin(t * 10) * 0.3;
    domeWireMat.opacity = 0.32 + prog * 0.35;
  };
  return grp;
}

function _buildTejoSalvoZone(radius, color) {
  // IMPORTANT: NO awkward permanent 34m static cylinder on tejo_salvo!
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const crater = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef08a,
    colorB: 0x292524,
    colorC: 0xf97316,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.90);
  const border = _createPerimeterRing(radius, color || 0xf97316, 0.96, 0.085);
  const pulse = _createPulseRing(radius, 0xfacc15, 0.85, 0.095);

  // Ordnance lock-on radar reticle arcs
  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const arcs = [];
  for (let i = 0; i < 4; i++) {
    const arc = _makeSharedMesh(geos.unitArc90, reticleMat, 0.88);
    arc.rotation.x = -Math.PI / 2;
    arc.rotation.z = (i * Math.PI) / 2;
    arc.position.y = 0.09;
    arc.scale.set(radius * 0.65, radius * 0.65, 1);
    grp.add(arc);
    arcs.push(arc);
  }

  // Rising concussive ember cones (low-profile, grounded — not a 34m static pillar!)
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xfb923c,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const embers = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const em = _makeSharedMesh(geos.unitOctahedron, emberMat, 0.78);
    em.scale.set(0.18, 0.34, 0.18);
    em.userData.ang = a;
    em.userData.phase = i * 0.55;
    grp.add(em);
    embers.push(em);
  }

  grp.add(crater, border, pulse);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    for (let i = 0; i < arcs.length; i++) {
      arcs[i].rotation.z = (i * Math.PI) / 2 + t * 1.4;
    }
    const p = (t * 1.8) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.9);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.85;
    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      const cyc = (t * 1.4 + e.userData.phase) % 1;
      const r = radius * (0.2 + cyc * 0.55);
      e.position.set(Math.cos(e.userData.ang) * r, 0.25 + cyc * 2.2, Math.sin(e.userData.ang) * r);
      e.rotation.y = t * 5.0;
    }
  };
  return grp;
}

function _buildSageSlowZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const iceGround = _createGroundShaderDisc(radius, 'sage_crystal', {
    standard: false,
    colorA: 0xa5f3fc,
    colorB: 0x0d9488,
    colorC: 0xecfeff,
    opacity: 0.84,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.84);
  const iceTex = _createTexDisc(radius, 'iceFloor', color || 0x5eead4, 0.65, 0.068, false);
  const border = _createPerimeterRing(radius, 0x99f6e4, 0.94, 0.085);
  const pulse = _createPulseRing(radius, 0xecfeff, 0.58, 0.09);

  // Shimmering translucent ice shards erupting at perimeter
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0xa5f3fc,
    emissive: 0x0d9488,
    emissiveIntensity: 0.55,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    opacity: 0.86,
  });
  const shards = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const h = 1.1 + (i % 3) * 0.4;
    const spire = _makeSharedMesh(geos.unitCone5, shardMat, 0.86);
    spire.scale.set(0.32, h, 0.32);
    spire.position.set(Math.cos(a) * radius * 0.78, h * 0.42, Math.sin(a) * radius * 0.78);
    spire.rotation.z = Math.cos(a) * 0.3;
    spire.rotation.x = Math.sin(a) * 0.3;
    spire.userData.baseH = h;
    grp.add(spire);
    shards.push(spire);
  }

  // Drifting cold frost mist ring
  const mistMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0xecfeff,
    colorB: 0x2dd4bf,
    opacity: 0.42,
    depthWrite: false,
    width: radius * 2,
    height: 1.2,
  });
  const mistCyl = _makeSharedMesh(geos.unitCylinderOpen, mistMat, 0.42);
  mistCyl.scale.set(radius * 0.94, 1.0, radius * 0.94);
  mistCyl.position.y = 0.5;

  grp.add(iceGround, iceTex, border, pulse, mistCyl);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    mistCyl.rotation.y = t * 0.25;
    const p = (t * 0.95) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.85);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.58;
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      sh.scale.y = sh.userData.baseH * (0.92 + 0.1 * Math.sin(t * 3.0 + i));
    }
  };
  return grp;
}

function _buildDeadlockGravnetZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const netFloor = _createGroundShaderDisc(radius, 'deadlock_mesh', {
    colorA: 0x38bdf8,
    colorB: 0x0f172a,
    colorC: 0xe0f2fe,
    opacity: 0.76,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.76);
  const border = _createPerimeterRing(radius, color || 0x38bdf8, 0.95, 0.085);

  // Tensioned glowing cyan nanowire mesh dome
  const domeMat = createAnimatedShaderMaterial('deadlock_mesh', {
    colorA: 0x7dd3fc,
    colorB: 0x0c4a6e,
    colorC: 0xffffff,
    opacity: 0.42,
    depthWrite: false,
    width: radius * 2,
    height: radius,
    vertexWave: false,
  });
  const netDome = _makeSharedMesh(geos.unitDome, domeMat, 0.42);
  netDome.scale.set(radius, radius * 0.45, radius);

  // Pulsing anchor nodes around perimeter
  const nodeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.95,
    metalness: 0.75,
  });
  const nodes = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const n = _makeSharedMesh(geos.unitOctahedron, nodeMat);
    n.scale.set(0.24, 0.34, 0.24);
    n.position.set(Math.cos(a) * radius * 0.92, 0.26, Math.sin(a) * radius * 0.92);
    grp.add(n);
    nodes.push(n);
  }

  // Downward gravity compression ring
  const compRing = _makeSharedMesh(
    geos.unitTorusThin,
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.82
  );
  compRing.rotation.x = Math.PI / 2;
  compRing.scale.set(radius * 0.85, radius * 0.85, 1.2);
  compRing.position.y = 1.6;

  grp.add(netFloor, border, netDome, compRing);
  grp.userData.pulseRing = compRing;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const drop = (t * 1.45) % 1;
    compRing.position.y = 2.0 * (1 - drop) + 0.1;
    const rSc = radius * (0.95 - drop * 0.25);
    compRing.scale.set(rSc, rSc, 1.2);
    compRing.material.opacity = (1 - drop) * 0.85;
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].rotation.y = t * 3.5 + i;
    }
  };
  return grp;
}

function _buildAstraWellZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const nebulaDisc = _createGroundShaderDisc(radius, 'astra_divide', {
    colorA: 0xc084fc,
    colorB: 0x1e093b,
    colorC: 0xfacc15,
    opacity: 0.88,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.88);
  const border = _createPerimeterRing(radius, color || 0x9333ea, 0.95, 0.085);

  // Warped purple-gold event horizon singularity
  const singularity = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshStandardMaterial({
      color: 0x09051a,
      emissive: 0x7e22ce,
      emissiveIntensity: 1.25,
      roughness: 0.1,
    })
  );
  singularity.scale.setScalar(0.86);
  singularity.position.y = 1.05;

  const horizonHalo = _makeSharedMesh(
    geos.unitTorusThin,
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.92
  );
  horizonHalo.scale.set(1.25, 1.25, 1.4);
  horizonHalo.rotation.x = Math.PI / 2 - 0.25;
  horizonHalo.position.y = 1.05;

  // Inward-pulling starlight accretion rings
  const accretion = [];
  for (let i = 0; i < 4; i++) {
    const ring = _makeSharedMesh(
      geos.unitTorusThin,
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xfacc15 : 0xc084fc,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.82
    );
    ring.rotation.x = Math.PI / 2 + (i - 1.5) * 0.16;
    ring.position.y = 0.35 + i * 0.22;
    ring.scale.setScalar(radius * 0.85);
    grp.add(ring);
    accretion.push(ring);
  }

  grp.add(nebulaDisc, border, singularity, horizonHalo);
  grp.userData.accretionRings = accretion;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    nebulaDisc.rotation.z = -t * 0.6;
    horizonHalo.rotation.z = t * 2.5;
    singularity.scale.setScalar(0.82 + 0.14 * Math.sin(t * 7.5));
    for (let i = 0; i < accretion.length; i++) {
      const ring = accretion[i];
      const pull = (t * 1.15 + i * 0.25) % 1;
      const sc = radius * (0.96 - pull * 0.72);
      ring.scale.set(sc, sc, 1.2);
      ring.rotation.z = t * (2.5 + i * 0.9);
      ring.material.opacity = Math.sin(pull * Math.PI) * 0.85;
    }
  };
  return grp;
}

function _buildFadeSeizeZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const inkFloor = _createGroundShaderDisc(radius, 'shadow_wraith', {
    colorA: 0x312e81,
    colorB: 0x050510,
    colorC: 0x38bdf8,
    opacity: 0.90,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.90);
  const nmOverlay = _createTexDisc(radius * 0.96, 'nightmarePool', 0xffffff, 0.65, 0.068, false);
  const border = _createPerimeterRing(radius, 0x38bdf8, 0.92, 0.085);

  // Dark nightmare knot + glowing cyan-blue nightmare eye
  const knot = _makeSharedMesh(
    geos.unitIco,
    new THREE.MeshStandardMaterial({
      color: 0x09090b,
      emissive: 0x312e81,
      emissiveIntensity: 0.95,
      roughness: 0.25,
    })
  );
  knot.scale.setScalar(0.62);
  knot.position.y = 0.72;
  const eye = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  eye.scale.set(0.28, 0.28, 0.18);
  eye.position.y = 0.72;

  // Reaching shadow-claw silhouettes around rim
  const clawMat = new THREE.MeshBasicMaterial({
    color: color || 0x1e1b4b,
    transparent: true,
    opacity: 0.88,
  });
  const claws = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cl = _makeSharedMesh(geos.unitCone4, clawMat, 0.88);
    cl.scale.set(0.32, 1.35, 0.22);
    cl.position.set(Math.cos(a) * radius * 0.84, 0.58, Math.sin(a) * radius * 0.84);
    cl.rotation.y = -a + Math.PI / 2;
    cl.rotation.x = 0.45; // Leaning inward toward center
    grp.add(cl);
    claws.push(cl);
  }

  grp.add(inkFloor, nmOverlay, border, knot, eye);
  grp.userData.spinMesh = knot;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    knot.rotation.y = t * 2.2;
    knot.rotation.x = Math.sin(t * 2.0) * 0.25;
    eye.scale.setScalar(0.24 + 0.06 * Math.sin(t * 6.0));
    nmOverlay.rotation.z = -t * 0.5;
    for (let i = 0; i < claws.length; i++) {
      claws[i].rotation.x = 0.35 + 0.22 * Math.sin(t * 4.5 + i * 0.8);
    }
  };
  return grp;
}

function _buildFadeNightfallZone(radius, color) {
  const grp = _buildFadeSeizeZone(radius, color || 0xa855f7);
  const pulse = _createPulseRing(radius, 0xef4444, 0.82, 0.10);
  grp.add(pulse);
  const baseAnim = grp.userData.animate;
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    baseAnim(dt, elapsed);
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const p = (t * 1.9) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 2.0);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.82;
  };
  return grp;
}

function _buildMiksGrenadeZone(radius, color, isHarmonize = false) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const eqDisc = _createGroundShaderDisc(radius, 'sonic_wave', {
    colorA: isHarmonize ? 0x4ade80 : 0x22d3ee,
    colorB: 0x083344,
    colorC: 0xa7f3d0,
    opacity: 0.78,
    width: radius * 2,
    height: radius * 2,
    vertexWave: false,
  }, 0.06, 0.78);
  const border = _createPerimeterRing(radius, color || (isHarmonize ? 0x4ade80 : 0x22d3ee), 0.95, 0.085);
  const pulse = _createPulseRing(radius, isHarmonize ? 0x86efac : 0x67e8f9, 0.78, 0.095);

  // Central acoustic speaker / resonator core
  const spk = _makeSharedMesh(
    geos.unitHexPrism,
    new THREE.MeshStandardMaterial({
      color: isHarmonize ? 0x16a34a : 0x06b6d4,
      emissive: isHarmonize ? 0x4ade80 : 0x22d3ee,
      emissiveIntensity: 0.9,
      metalness: 0.72,
    })
  );
  spk.scale.set(0.58, 0.36, 0.58);
  spk.position.y = 0.20;

  // 3D radial sound-bar ring bouncing to the beat
  const barMat = new THREE.MeshBasicMaterial({
    color: isHarmonize ? 0x4ade80 : 0x22d3ee,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const bars = [];
  const barCount = 16;
  for (let i = 0; i < barCount; i++) {
    const a = (i / barCount) * Math.PI * 2;
    const bar = _makeSharedMesh(geos.unitBox, barMat, 0.88);
    const barR = radius * (isHarmonize ? 0.84 : 0.76);
    bar.scale.set(0.28, 0.75, 0.18);
    bar.position.set(Math.cos(a) * barR, 0.42, Math.sin(a) * barR);
    bar.rotation.y = -a;
    bar.userData.phase = i * 0.55;
    grp.add(bar);
    bars.push(bar);
  }

  // Tempo chevrons / waveform ring for Harmonize
  const waveRing = _makeSharedMesh(
    geos.unitTorusThin,
    new THREE.MeshBasicMaterial({
      color: isHarmonize ? 0x86efac : 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.78
  );
  waveRing.rotation.x = Math.PI / 2;
  waveRing.position.y = 0.45;
  waveRing.scale.set(radius * 0.55, radius * 0.55, 1.3);

  grp.add(eqDisc, border, pulse, spk, waveRing);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    eqDisc.rotation.z = t * 0.4;
    const beat = Math.abs(Math.sin(t * 7.2));
    waveRing.position.y = 0.32 + beat * 0.55;
    waveRing.scale.set(radius * (0.45 + beat * 0.35), radius * (0.45 + beat * 0.35), 1.3);

    const p = (t * 1.65) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.9);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.78;

    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const h = 0.35 + Math.abs(Math.sin(t * 8.5 + b.userData.phase)) * 1.15;
      b.scale.y = h;
      b.position.y = h * 0.5 + 0.08;
    }
  };
  return grp;
}

function _buildWaylaySaturateZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const prismDisc = _createGroundShaderDisc(radius, 'prism_light', {
    colorA: 0xfef08a,
    colorB: 0x312e81,
    colorC: 0x22d3ee,
    opacity: 0.84,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.84);
  const border = _createPerimeterRing(radius, color || 0xfef08a, 0.96, 0.085);
  const pulse = _createPulseRing(radius, 0x22d3ee, 0.78, 0.095);

  // Refractive golden-cyan crystal shard field
  const shardMat = new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shards = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sh = _makeSharedMesh(geos.unitOctahedron, shardMat, 0.88);
    sh.scale.set(0.24, 0.75 + (i % 3) * 0.25, 0.24);
    sh.position.set(Math.cos(a) * radius * 0.62, 0.68, Math.sin(a) * radius * 0.62);
    sh.userData.ang = a;
    grp.add(sh);
    shards.push(sh);
  }

  // Slow-time distortion ring
  const timeHalo = _makeSharedMesh(
    geos.unitTorusThin,
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.85
  );
  timeHalo.rotation.x = Math.PI / 2;
  timeHalo.position.y = 0.8;
  timeHalo.scale.set(radius * 0.42, radius * 0.42, 1.3);

  grp.add(prismDisc, border, pulse, timeHalo);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    prismDisc.rotation.z = t * 0.5;
    timeHalo.rotation.z = -t * 1.8;
    const p = (t * 1.4) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.9);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.78;
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      sh.rotation.y = t * 2.8 + i;
      sh.position.y = 0.65 + Math.sin(t * 4.0 + i) * 0.22;
    }
  };
  return grp;
}

function _buildKirbyInhaleZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const floor = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xf9a8d4,
    colorB: 0x831843,
    colorC: 0xffffff,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.78);
  const border = _createPerimeterRing(radius, color || 0xf9a8d4, 0.94, 0.085);

  // Swirling pink-white vacuum wind funnel
  const funnelMat = createAnimatedShaderMaterial('mist_ribbon', {
    colorA: 0xffffff,
    colorB: 0xf472b6,
    opacity: 0.52,
    additive: true,
    depthWrite: false,
    width: radius * 2,
    height: 3.0,
  });
  const funnel = _makeSharedMesh(geos.unitConeOpen, funnelMat, 0.52);
  funnel.rotation.x = Math.PI;
  funnel.scale.set(radius * 0.72, 2.6, radius * 0.72);
  funnel.position.y = 1.4;

  // Spiraling suction rings pulling inward
  const suctionRings = [];
  for (let i = 0; i < 4; i++) {
    const sr = _makeSharedMesh(
      geos.unitTorusThin,
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xffffff : 0xf472b6,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.85
    );
    sr.rotation.x = Math.PI / 2;
    sr.position.y = 0.25 + i * 0.45;
    sr.scale.set(radius * 0.85, radius * 0.85, 1.2);
    grp.add(sr);
    suctionRings.push(sr);
  }

  grp.add(floor, border, funnel);
  grp.userData.pulseRing = suctionRings[0];
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    funnel.rotation.y = t * 5.2;
    floor.rotation.z = t * 1.4;
    for (let i = 0; i < suctionRings.length; i++) {
      const pull = (t * 1.8 + i * 0.25) % 1;
      const sc = radius * (0.95 - pull * 0.82);
      suctionRings[i].scale.set(sc, sc, 1.2);
      suctionRings[i].position.y = 1.4 - pull * 1.1;
      suctionRings[i].material.opacity = Math.sin(pull * Math.PI) * 0.88;
    }
  };
  return grp;
}

export function buildChamberSlowFieldMesh(radius = 5.5, color = 0xfacc15, opts = {}) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  // Bespoke luxury gold geometric diamond-lattice slow field
  const latticeMat = createAnimatedShaderMaterial('prism_light', {
    colorA: 0xfef08a,
    colorB: 0x451a03,
    colorC: color || 0xfacc15,
    opacity: 0.82,
    depthWrite: false,
    width: radius * 2,
    height: radius * 2,
  });
  const disc = _makeSharedMesh(geos.unitDisc, latticeMat, 0.82);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.06;
  disc.scale.set(radius, radius, 1);

  const goldTexDisc = _createTexDisc(radius * 0.96, 'goldGeo', color || 0xfacc15, 0.72, 0.068, true);
  const border = _createPerimeterRing(radius, color || 0xfacc15, 0.96, 0.085);
  const pulse = _createPulseRing(radius, 0xfef9c3, 0.68, 0.09);

  // Floating gold prism shards around field
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xd97706,
    emissiveIntensity: 0.72,
    metalness: 0.88,
    roughness: 0.16,
    transparent: true,
    opacity: 0.90,
  });
  const shards = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sh = _makeSharedMesh(geos.unitOctahedron, shardMat, 0.90);
    sh.scale.set(0.24, 0.68 + (i % 2) * 0.25, 0.24);
    sh.position.set(Math.cos(a) * radius * 0.76, 0.62, Math.sin(a) * radius * 0.76);
    sh.userData.ang = a;
    grp.add(sh);
    shards.push(sh);
  }

  grp.add(disc, goldTexDisc, border, pulse);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    goldTexDisc.rotation.z = t * 0.22;
    const p = (t * 1.15) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.85);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.68;
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      sh.rotation.y = t * 1.8 + i;
      sh.position.y = 0.58 + Math.sin(t * 3.2 + i) * 0.18;
    }
  };
  return grp;
}

function _buildBrimStimZone(radius, color) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const floor = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef08a,
    colorB: 0x78350f,
    colorC: 0xf59e0b,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.80);
  const border = _createPerimeterRing(radius, color || 0xfacc15, 0.95, 0.085);

  // Glowing tactical Stim Beacon device
  const beacon = _makeSharedMesh(
    geos.unitCylinder,
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 0.95,
      metalness: 0.6,
      roughness: 0.24,
    })
  );
  beacon.scale.set(0.32, 0.45, 0.32);
  beacon.position.y = 0.22;

  // Rotating gold-amber speed chevrons / arcs
  const windMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const arcs = [];
  for (let i = 0; i < 3; i++) {
    const arc = _makeSharedMesh(geos.unitArc210, windMat, 0.78);
    arc.rotation.x = -Math.PI / 2;
    arc.rotation.z = i * 1.4;
    arc.position.y = 0.16 + i * 0.22;
    const sc = radius * (0.38 + i * 0.20);
    arc.scale.set(sc, sc, 1);
    grp.add(arc);
    arcs.push(arc);
  }

  // Rising holographic speed rings
  const holoRing = _makeSharedMesh(
    geos.unitTorusThin,
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.78
  );
  holoRing.rotation.x = Math.PI / 2;
  holoRing.scale.set(radius * 0.55, radius * 0.55, 1.2);
  holoRing.position.y = 0.25;

  grp.add(floor, border, beacon, holoRing);
  grp.userData.spinSpeed = 4.2;
  grp.userData.pulseRing = holoRing;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    for (let i = 0; i < arcs.length; i++) {
      arcs[i].rotation.z = i * 1.4 + t * (3.6 + i * 0.8);
    }
    const rise = (t * 1.4) % 1;
    holoRing.position.y = 0.15 + rise * 1.6;
    const hSc = radius * (0.45 + rise * 0.45);
    holoRing.scale.set(hSc, hSc, 1.2);
    holoRing.material.opacity = (1 - rise) * 0.78;
  };
  return grp;
}

function _buildGenericZone(element, radius, color) {
  const grp = new THREE.Group();
  const floor = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: color || 0x38bdf8,
    colorB: 0x0f172a,
    colorC: 0xffffff,
    width: radius * 2,
    height: radius * 2,
  }, 0.06, 0.80);
  const border = _createPerimeterRing(radius, color || 0x38bdf8, 0.92, 0.085);
  const pulse = _createPulseRing(radius, 0xffffff, 0.65, 0.09);
  grp.add(floor, border, pulse);
  grp.userData.pulseRing = pulse;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const p = (t * 1.4) % 1;
    const sc = pulse.userData.baseScale * (1 + p * 1.85);
    pulse.scale.set(sc, sc, 1);
    pulse.material.opacity = (1 - p) * 0.65;
  };
  return grp;
}

export function buildElementalZoneMesh(element, radius, color, pulseStyle = null, opts = {}) {
  const mergedOpts = (pulseStyle && typeof pulseStyle === 'object') ? pulseStyle : opts;
  const rawStyle = typeof pulseStyle === 'string' ? pulseStyle : mergedOpts?.pulseStyle || null;
  const style = resolveZoneStyle(element, color, rawStyle, mergedOpts);

  let grp;
  switch (style) {
    case 'brim_molly':
      grp = _buildBrimMollyZone(radius, color);
      break;
    case 'brim_ult':
      grp = _buildBrimUltZone(radius, color);
      break;
    case 'phoenix_molly':
      grp = _buildPhoenixMollyZone(radius, color);
      break;
    case 'breach_aftershock':
      grp = _buildBreachAftershockZone(radius, color);
      break;
    case 'breach_fault':
      grp = _buildBreachFaultZone(radius, color);
      break;
    case 'breach_rolling':
      grp = _buildBreachRollingZone(radius, color);
      break;
    case 'harbor_ult':
      grp = _buildHarborUltZone(radius, color);
      break;
    case 'harbor_cascade':
      grp = _buildHarborCascadeZone(radius, color);
      break;
    case 'gekko_mosh':
      grp = _buildGekkoMoshZone(radius, color);
      break;
    case 'viper_molly':
      grp = _buildViperMollyZone(radius, color);
      break;
    case 'viper_pit':
      grp = _buildViperPitZone(radius, color);
      break;
    case 'kayo_frag':
      grp = _buildKayoFragZone(radius, color);
      break;
    case 'kj_swarm':
      grp = _buildKjSwarmZone(radius, color);
      break;
    case 'kj_lockdown':
      grp = _buildKjLockdownZone(radius, color);
      break;
    case 'tejo_salvo':
    case 'tejo_armageddon':
      grp = _buildTejoSalvoZone(radius, color);
      break;
    case 'sage_slow':
      grp = _buildSageSlowZone(radius, color);
      break;
    case 'deadlock_gravnet':
      grp = _buildDeadlockGravnetZone(radius, color);
      break;
    case 'astra_well':
      grp = _buildAstraWellZone(radius, color);
      break;
    case 'fade_seize':
      grp = _buildFadeSeizeZone(radius, color);
      break;
    case 'fade_nightfall':
      grp = _buildFadeNightfallZone(radius, color);
      break;
    case 'miks_grenade':
      grp = _buildMiksGrenadeZone(radius, color, false);
      break;
    case 'miks_heal':
    case 'miks_harmonize':
      grp = _buildMiksGrenadeZone(radius, color, true);
      break;
    case 'waylay_saturate':
      grp = _buildWaylaySaturateZone(radius, color);
      break;
    case 'kirby_inhale':
      grp = _buildKirbyInhaleZone(radius, color);
      break;
    case 'chamber_gold':
      grp = buildChamberSlowFieldMesh(radius, color, mergedOpts);
      break;
    case 'brim_stim':
      grp = _buildBrimStimZone(radius, color);
      break;
    default:
      grp = _buildGenericZone(element, radius, color);
      break;
  }

  grp.userData.zoneStyle = style;
  grp.userData.zoneRadius = radius;
  return grp;
}

export function buildElementalZone(element, radius, color, opts = {}) {
  return buildElementalZoneMesh(element, radius, color, opts.pulseStyle || null, opts);
}

// ==================== ZONE TELEGRAPHS (BRIMSTONE X / BREACH C) ====================

export function buildZoneTelegraphMesh(style, radius, color = 0xf97316, opts = {}) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  const isOrbital = style === 'orbital_laser' || style === 'brim_ult';
  const mainCol = isOrbital ? 0xf97316 : (color || 0xef4444);

  const floor = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: isOrbital ? 0xfef08a : mainCol,
    colorB: 0x1c0a06,
    colorC: mainCol,
    opacity: 0.42,
    width: radius * 2,
    height: radius * 2,
  }, 0.07, 0.42);
  const border = _createPerimeterRing(radius, mainCol, 0.94, 0.09);

  // Converging laser lock rings
  const lockRingA = _makeSharedMesh(
    geos.unitRingQuarter,
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.9
  );
  lockRingA.rotation.x = -Math.PI / 2;
  lockRingA.position.y = 0.10;
  lockRingA.scale.set(radius, radius, 1);

  const lockArcs = [];
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 4; i++) {
    const arc = _makeSharedMesh(geos.unitArc90, arcMat, 0.88);
    arc.rotation.x = -Math.PI / 2;
    arc.rotation.z = (i * Math.PI) / 2;
    arc.position.y = 0.11;
    arc.scale.set(radius * 0.65, radius * 0.65, 1);
    grp.add(arc);
    lockArcs.push(arc);
  }

  let laserBeam = null;
  if (isOrbital) {
    laserBeam = _makeSharedMesh(
      geos.unitCylinderOpen,
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.45
    );
    laserBeam.scale.set(0.22, 36, 0.22);
    laserBeam.position.y = 18;
    grp.add(laserBeam);
  }

  grp.add(floor, border, lockRingA);
  grp.userData.spawnedAt = VFX_SHARED_TIME.value;
  const dur = opts.duration || (isOrbital ? 1.0 : 0.6);
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    const prog = Math.min(1, Math.max(0, (t - grp.userData.spawnedAt) / dur));
    const conv = Math.max(0.1, 1 - prog);
    lockRingA.scale.set(radius * conv, radius * conv, 1);
    for (let i = 0; i < lockArcs.length; i++) {
      lockArcs[i].rotation.z = (i * Math.PI) / 2 + t * 3.2;
      const asc = radius * (0.25 + 0.55 * conv);
      lockArcs[i].scale.set(asc, asc, 1);
    }
    if (laserBeam) {
      const bSc = 0.12 + prog * 0.45;
      laserBeam.scale.set(bSc, 36, bSc);
    }
  };
  return grp;
}

// ==================== ALL 8 SMOKES (ZERO CanvasTexture.clone()) ====================

const SMOKE_PALETTES = {
  brimstone: { colorA: 0xd6a56e, colorB: 0x5c3317, colorC: 0xf59e0b, ring: 0xd97706, mode: 0.0, rough: 0.88 },
  clove: { colorA: 0xf472b6, colorB: 0x3b0764, colorC: 0xa5b4fc, ring: 0xf472b6, mode: 0.0, rough: 0.45 },
  harbor: { colorA: 0x22d3ee, colorB: 0x083344, colorC: 0xfef3c7, ring: 0xfacc15, mode: 1.0, rough: 0.18 },
  jett: { colorA: 0xf1f5f9, colorB: 0x64748b, colorC: 0xbae6fd, ring: 0xe2e8f0, mode: 0.0, rough: 0.45 },
  omen: { colorA: 0x312e81, colorB: 0x050510, colorC: 0x818cf8, ring: 0x4f46e5, mode: 0.0, rough: 0.52 },
  miks: { colorA: 0x22d3ee, colorB: 0x083344, colorC: 0x4ade80, ring: 0x4ade80, mode: 2.0, rough: 0.32 },
  astra: { colorA: 0x9333ea, colorB: 0x1e093b, colorC: 0xfde047, ring: 0xe879f9, mode: 3.0, rough: 0.35 },
  viper: { colorA: 0x84cc16, colorB: 0x052e16, colorC: 0xd9f99d, ring: 0xa3e635, mode: 0.0, rough: 0.45 },
};

export function buildElementalSmokeMesh(element, radius, color, agentId = null, opts = {}) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  const id = agentId || (element === 'poison' ? 'viper' : element === 'water' ? 'harbor' : element === 'shadow' ? 'omen' : element === 'wind' ? 'jett' : element === 'cosmic' ? 'astra' : null);
  const pal = SMOKE_PALETTES[id] || {
    colorA: color || 0x38bdf8,
    colorB: 0x0f172a,
    colorC: 0xffffff,
    ring: color || 0x38bdf8,
    mode: 0.0,
    rough: 0.48,
  };

  // Crisp ground perimeter ring + soft rune accent
  const groundBorder = _createPerimeterRing(radius, pal.ring, 0.78, 0.075);
  const runeDisc = _createInnerRuneAccent(radius, pal.ring, 0.42, 0.06);

  // Outer volumetric animated shader dome (NO CanvasTexture.clone!)
  const baseOp = 0.94;
  const domeMat = createAnimatedShaderMaterial('smoke_swirl', {
    colorA: pal.colorA,
    colorB: pal.colorB,
    colorC: pal.colorC,
    opacity: baseOp,
    depthWrite: true,
    side: THREE.DoubleSide,
    styleMode: pal.mode,
    width: radius * 2,
    height: radius,
  });
  const dome = _makeSharedMesh(geos.unitSmokeDome, domeMat, baseOp);
  dome.scale.setScalar(radius);
  dome.position.y = radius * 0.18;

  // Inner volumetric mist core using cached shared agent texture (never cloned!)
  const sharedTex = getSharedAgentSmokeTexture(id, color);
  const innerOp = id === 'omen' ? 0.65 : 0.45;
  const innerDome = _makeSharedMesh(
    geos.unitSmokeDome,
    new THREE.MeshBasicMaterial({
      map: sharedTex,
      color: 0xffffff,
      transparent: true,
      opacity: innerOp,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    innerOp
  );
  innerDome.scale.setScalar(radius * 0.88);
  innerDome.position.y = radius * 0.16;

  grp.add(runeDisc, groundBorder, dome, innerDome);
  grp.userData.spinMesh = dome;
  grp.userData.smokeAgentId = id || 'default';

  // Agent-specific 3D smoke accents (all preserve userData.baseOp for abilities.js fade!)
  const animExtras = [];
  if (id === 'miks') {
    // Bespoke Miks E (Waveform) pulsing cyan-teal acoustic waveform rings
    for (let i = 0; i < 2; i++) {
      const wRing = _makeSharedMesh(
        geos.unitTorusThin,
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0x4ade80 : 0x22d3ee,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
        0.82
      );
      wRing.rotation.x = Math.PI / 2 + (i === 0 ? 0.18 : -0.18);
      wRing.position.y = radius * (0.34 + i * 0.22);
      wRing.scale.set(radius * 1.02, radius * 1.02, 1.4);
      grp.add(wRing);
      animExtras.push(wRing);
    }
  } else if (id === 'astra' || id === 'viper' || id === 'harbor') {
    const rimCol = id === 'viper' ? 0xa3e635 : id === 'harbor' ? 0xfacc15 : 0xe879f9;
    const eq = _makeSharedMesh(
      geos.unitTorusThin,
      new THREE.MeshBasicMaterial({
        color: rimCol,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.75
    );
    eq.rotation.x = Math.PI / 2;
    eq.position.y = radius * 0.34;
    eq.scale.set(radius * 0.99, radius * 0.99, 1.8);
    grp.add(eq);
    animExtras.push(eq);
  } else if (id === 'clove') {
    const halo = _makeSharedMesh(
      geos.unitTorusThin,
      new THREE.MeshBasicMaterial({
        color: 0xf9a8d4,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.65
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = radius * 0.48;
    halo.scale.set(radius * 0.92, radius * 0.92, 1.3);
    grp.add(halo);
    animExtras.push(halo);
  } else if (id === 'omen') {
    const wraithRing = _makeSharedMesh(
      geos.unitTorusThin,
      new THREE.MeshBasicMaterial({
        color: 0x6366f1,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      }),
      0.58
    );
    wraithRing.rotation.x = Math.PI / 2 + 0.22;
    wraithRing.position.y = radius * 0.38;
    wraithRing.scale.set(radius * 0.96, radius * 0.96, 1.5);
    grp.add(wraithRing);
    animExtras.push(wraithRing);
  }

  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    dome.rotation.y = t * 0.28;
    innerDome.rotation.y = -t * 0.38;
    runeDisc.rotation.z = t * 0.3;
    for (let i = 0; i < animExtras.length; i++) {
      const ex = animExtras[i];
      ex.rotation.z = t * (i % 2 === 0 ? 1.4 : -1.2);
      if (id === 'miks') {
        const pulse = 1 + 0.06 * Math.sin(t * 7.5 + i * 1.5);
        ex.scale.set(radius * 1.02 * pulse, radius * 1.02 * pulse, 1.4);
      }
    }
  };
  return grp;
}

// ==================== DIRECTIONAL WAVES / DECAY / SHOCKWAVES ====================

export function buildBreachFaultLineVfx(ox, oz, ux, uz, range = 26, width = 3.8, color = 0xea580c) {
  const geos = _getZoneGeos();
  const count = 8;
  const yaw = Math.atan2(ux, uz);
  const segLen = (range / count) * 0.94;
  const entries = [];

  const spikeMat = new THREE.MeshStandardMaterial({
    color: 0x7c2d12,
    emissive: 0xf97316,
    emissiveIntensity: 0.85,
    roughness: 0.35,
  });

  for (let i = 0; i < count; i++) {
    const d = (i + 0.5) * (range / count);
    const px = ox + ux * d;
    const pz = oz + uz * d;

    const plateGrp = new THREE.Group();
    const disc = _makeSharedMesh(
      geos.unitPlane,
      createAnimatedShaderMaterial('zone_ground', {
        colorA: 0xfef08a,
        colorB: 0x431407,
        colorC: color || 0xea580c,
        opacity: 0.92,
        depthWrite: false,
        width,
        height: segLen,
      }),
      0.92
    );
    disc.rotation.x = -Math.PI / 2;
    disc.scale.set(width, segLen, 1);

    const spL = _makeSharedMesh(geos.unitCone4, spikeMat, 0.95);
    spL.scale.set(0.35, 1.35, 0.35);
    spL.position.set(-width * 0.28, 0.6, 0);
    spL.rotation.z = 0.22;

    const spR = _makeSharedMesh(geos.unitCone4, spikeMat, 0.95);
    spR.scale.set(0.35, 1.15, 0.35);
    spR.position.set(width * 0.28, 0.52, 0.15);
    spR.rotation.z = -0.22;

    plateGrp.add(disc, spL, spR);
    plateGrp.rotation.y = yaw;
    plateGrp.position.set(px, 0.12, pz);
    entries.push({ mesh: plateGrp, age: -i * 0.035, duration: 0.82, expand: 0.12 });
  }
  return entries;
}

export function buildBreachRollingThunderVfx(ox, oz, ux, uz, range = 32, width = 24, color = 0xfacc15, opts = {}) {
  const geos = _getZoneGeos();
  const waves = 5;
  const yaw = Math.atan2(ux, uz);
  const speed = 26;
  const totalDur = Math.max(0.85, range / speed);
  const isNightfall = opts.style === 'fade_nightfall';
  const entries = [];

  for (let i = 0; i < waves; i++) {
    const crest = new THREE.Group();
    const waveMat = createAnimatedShaderMaterial(isNightfall ? 'shadow_wraith' : 'phoenix_blaze', {
      colorA: isNightfall ? 0xa855f7 : (color || 0xfacc15),
      colorB: isNightfall ? 0x1e1b4b : 0x7c2d12,
      colorC: isNightfall ? (opts.secondaryColor ?? 0xef4444) : 0xfef08a,
      opacity: isNightfall ? 0.72 : 0.76,
      depthWrite: false,
      width,
      height: 1.8,
    });
    const waveWall = _makeSharedMesh(geos.plane18x6, waveMat, isNightfall ? 0.72 : 0.76);
    waveWall.scale.set(width, 1.75, 1);
    waveWall.position.y = 0.88;

    const trailTex = getSharedTexture(isNightfall ? 'nightmarePool' : 'magmaPool');
    const dustRing = _makeSharedMesh(
      geos.unitPlane,
      new THREE.MeshBasicMaterial({
        map: trailTex,
        color: isNightfall ? 0xffffff : (opts.poolColor ?? 0xf97316),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      0.85
    );
    dustRing.rotation.x = -Math.PI / 2;
    dustRing.scale.set(width, 3.4, 1);
    dustRing.position.y = 0.12;

    const airRing = _makeSharedMesh(
      geos.unitBox,
      new THREE.MeshBasicMaterial({
        color: isNightfall ? 0xef4444 : 0xfef08a,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.88
    );
    airRing.scale.set(width, 0.22, 0.35);
    airRing.position.y = 1.65;

    crest.add(waveWall, dustRing, airRing);
    crest.rotation.y = yaw;
    crest.position.set(ox, 0, oz);
    crest.visible = false;

    const delay = i * 0.14;
    entries.push({
      mesh: crest,
      age: -delay,
      duration: totalDur,
      onUpdate: (e) => {
        if (e.age < 0) return;
        e.mesh.visible = true;
        const dist = Math.min(range, e.age * speed);
        e.mesh.position.set(ox + ux * dist, 0, oz + uz * dist);
      },
    });
  }
  return entries;
}

export function buildHarborCascadeWaveVfx(ox, oz, ux, uz, width = 5.5, range = 22, duration = 1.2) {
  const geos = _getZoneGeos();
  const yaw = Math.atan2(ux, uz);
  const grp = new THREE.Group();

  // Animated water-crest shader curtain (NO texture clone!)
  const curtainMat = createAnimatedShaderMaterial('harbor_tide', {
    colorA: 0x22d3ee,
    colorB: 0x0e7490,
    colorC: 0xecfeff,
    opacity: 0.90,
    depthWrite: false,
    width,
    height: 3.6,
  });
  const curtain = _makeSharedMesh(geos.plane24x8, curtainMat, 0.90);
  curtain.scale.set(width, 3.6, 1);
  curtain.position.y = 1.8;

  const curl = _makeSharedMesh(
    geos.plane24x8,
    curtainMat,
    0.85
  );
  curl.scale.set(width, 1.4, 1);
  curl.position.set(0, 3.35, 0.45);
  curl.rotation.x = 0.72;

  const wetSheen = _makeSharedMesh(
    geos.unitPlane,
    new THREE.MeshBasicMaterial({
      map: getSharedTexture('caustic'),
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    0.55
  );
  wetSheen.rotation.x = -Math.PI / 2;
  wetSheen.scale.set(width, 4.2, 1);
  wetSheen.position.set(0, 0.08, -1.6);

  grp.add(curtain, curl, wetSheen);
  grp.position.set(ox, 0, oz);
  grp.rotation.y = yaw;

  return {
    mesh: grp,
    age: 0,
    duration,
    onUpdate: (e) => {
      const p = Math.min(1, Math.max(0, e.age / e.duration));
      e.mesh.position.set(ox + ux * (range * p), 0, oz + uz * (range * p));
    },
  };
}

export function buildCloveDecaySphereVfx(x, z, radius = 5.5, duration = 4.0) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const domeMat = createAnimatedShaderMaterial('smoke_swirl', {
    colorA: 0xf472b6,
    colorB: 0x701a75,
    colorC: 0x38bdf8,
    opacity: 0.40,
    additive: true,
    depthWrite: false,
    width: radius * 2,
    height: radius,
  });
  const sphere = _makeSharedMesh(geos.unitDome55, domeMat, 0.40);
  sphere.scale.setScalar(radius);

  const ring = _createPerimeterRing(radius, 0xe879f9, 0.85, 0.08);
  grp.add(sphere, ring);
  grp.position.set(x, 0.05, z);

  return {
    mesh: grp,
    age: 0,
    duration,
    expand: 0,
    onUpdate: (e, dt) => {
      sphere.rotation.y += dt * 0.9;
    },
  };
}

export function buildReynaLeerOrbVfx(x, z, color = 0xa855f7, radius = 1.0) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  const eyeCore = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshStandardMaterial({
      color: 0x3b0764,
      emissive: color || 0xa855f7,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    })
  );
  eyeCore.scale.set(0.68 * radius, 0.56 * radius, 0.52 * radius);

  const iris = _makeSharedMesh(
    geos.unitSphere,
    new THREE.MeshBasicMaterial({ color: 0xf43f5e })
  );
  iris.scale.set(0.32 * radius, 0.36 * radius, 0.16 * radius);
  iris.position.z = 0.46 * radius;

  const pupil = _makeSharedMesh(
    geos.unitBox,
    new THREE.MeshBasicMaterial({ color: 0x050508 })
  );
  pupil.scale.set(0.08 * radius, 0.28 * radius, 0.18 * radius);
  pupil.position.z = 0.54 * radius;

  const coronaRing = _makeSharedMesh(
    geos.unitTorusThin,
    new THREE.MeshBasicMaterial({
      color: 0xd946ef,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.88
  );
  coronaRing.scale.set(1.05 * radius, 1.05 * radius, 1.4);

  grp.add(eyeCore, iris, pupil, coronaRing);
  grp.position.set(x, 1.85, z);
  grp.userData.orbMesh = eyeCore;
  grp.userData.animate = (dt, elapsed) => {
    const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
    coronaRing.rotation.z = t * 3.5;
    const p = 1 + 0.14 * Math.sin(t * 7.5);
    pupil.scale.x = 0.08 * radius * p;
  };
  return grp;
}

export function buildKayoShockwavePulseVfx(x, z, radius = 15.0) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  grp.position.set(x, 0.15, z);

  const ring = _makeSharedMesh(
    geos.unitRing,
    new THREE.MeshBasicMaterial({
      color: 0x818cf8,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.92
  );
  ring.rotation.x = -Math.PI / 2;
  ring.scale.setScalar(radius * 0.18);

  const wallMat = createAnimatedShaderMaterial('iso_prism', {
    colorA: 0x38bdf8,
    colorB: 0x1e1b4b,
    colorC: 0xe0f2fe,
    opacity: 0.52,
    additive: true,
    depthWrite: false,
    width: radius,
    height: 2.8,
  });
  const wall = _makeSharedMesh(geos.unitCylinderOpen, wallMat, 0.52);
  wall.position.y = 1.3;
  wall.scale.set(radius * 0.18, 2.6, radius * 0.18);

  grp.add(ring, wall);
  return { mesh: grp, age: 0, duration: 0.85, expand: 4.8 };
}

export function buildKayoSonarPulseVfx(x, z, radius = 11, duration = 5.0, color = 0x3b82f6) {
  const geos = _getZoneGeos();
  const pulses = 4;
  const entries = [];
  for (let i = 0; i < pulses; i++) {
    const ring = _makeSharedMesh(
      geos.unitRingMid,
      new THREE.MeshBasicMaterial({
        color: color || 0x3b82f6,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.88
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.15, z);
    ring.visible = false;
    const delay = i * (duration / pulses);
    entries.push({
      mesh: ring,
      age: -delay,
      duration: 1.15,
      onUpdate: (e) => {
        if (e.age < 0) return;
        e.mesh.visible = true;
        const p = Math.min(1, e.age / e.duration);
        e.mesh.scale.setScalar(0.6 + p * radius);
      },
    });
  }
  return entries;
}

export function buildRazeUltExplosionVfx(x, z, radius = 8.5) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  grp.position.set(x, 0.15, z);

  const ring = _createPerimeterRing(radius, 0xf97316, 0.96, 0.05);
  const innerWave = _makeSharedMesh(
    geos.unitRingMid,
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.9
  );
  innerWave.rotation.x = -Math.PI / 2;
  innerWave.scale.setScalar(radius * 0.65);

  const fillDisc = _makeSharedMesh(
    geos.unitDisc,
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.46
  );
  fillDisc.rotation.x = -Math.PI / 2;
  fillDisc.scale.setScalar(radius);

  const dome = _makeSharedMesh(
    geos.unitDome,
    createAnimatedShaderMaterial('phoenix_blaze', {
      colorA: 0xfef08a,
      colorB: 0xf97316,
      colorC: 0xdc2626,
      opacity: 0.72,
      additive: true,
      depthWrite: false,
      width: radius * 2,
      height: radius,
    }),
    0.72
  );
  dome.scale.setScalar(radius * 0.62);

  grp.add(ring, innerWave, fillDisc, dome);
  return { mesh: grp, age: 0, duration: 0.78, expand: 0.28 };
}

export function buildBlackShockwaveVfx(x, z, radius = 22) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  grp.position.set(x, 0.16, z);

  const ring = _makeSharedMesh(
    geos.unitRing,
    new THREE.MeshBasicMaterial({
      color: 0x050508,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    0.95
  );
  ring.rotation.x = -Math.PI / 2;
  ring.scale.setScalar(radius * 0.18);

  const glitchRing = _makeSharedMesh(
    geos.unitRingQuarter,
    new THREE.MeshBasicMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    0.78
  );
  glitchRing.rotation.x = -Math.PI / 2;
  glitchRing.scale.setScalar(radius * 0.17);
  glitchRing.position.y = 0.04;

  const wallMat = createAnimatedShaderMaterial('shadow_wraith', {
    colorA: 0x18181b,
    colorB: 0x050508,
    colorC: 0x991b1b,
    opacity: 0.62,
    depthWrite: false,
    width: radius,
    height: 3.0,
  });
  const wall = _makeSharedMesh(geos.unitCylinderOpen, wallMat, 0.62);
  wall.position.y = 1.45;
  wall.scale.set(radius * 0.18, 2.9, radius * 0.18);

  grp.add(ring, glitchRing, wall);
  return { mesh: grp, age: 0, duration: 0.85, expand: 4.8 };
}

export function buildTejoDomeExplosionVfx(x, z, radius = 5.0, duration = 1.15, color = 0xf97316) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  const mainCol = color || 0xf97316;
  grp.position.set(x, 0.08, z);

  const blastDisc = _createGroundShaderDisc(radius, 'zone_ground', {
    colorA: 0xfef08a,
    colorB: 0x431407,
    colorC: mainCol,
    opacity: 0.88,
    width: radius * 2,
    height: radius * 2,
  }, 0.02, 0.88);

  const shockRing = _createPerimeterRing(radius, 0xfacc15, 0.95, 0.05);
  shockRing.scale.set(radius * 0.35, radius * 0.35, 1);

  const innerRing = _makeSharedMesh(
    geos.unitRingMid,
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.86
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.04;
  innerRing.scale.set(radius * 0.25, radius * 0.25, 1);

  const domeMat = createAnimatedShaderMaterial('phoenix_blaze', {
    colorA: 0xfef08a,
    colorB: mainCol,
    colorC: 0xb45309,
    opacity: 0.54,
    additive: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    width: radius * 2,
    height: radius,
    vertexWave: false,
  });
  const dome = _makeSharedMesh(geos.unitDome55, domeMat, 0.54);
  dome.scale.setScalar(radius * 0.28);

  const domeWireMat = new THREE.LineBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const domeWire = _makeSharedLines(geos.unitDomeWire, domeWireMat, 0.48);
  domeWire.scale.setScalar(radius * 0.30);

  grp.add(blastDisc, shockRing, innerRing, dome, domeWire);

  return {
    mesh: grp,
    age: 0,
    duration: Math.max(0.1, duration || 1.15),
    onUpdate: (e, dt, alpha) => {
      if (e.age < 0) return;
      const dur = Math.max(0.05, e.duration || duration || 1.15);
      const a = alpha !== undefined ? alpha : Math.max(0, 1 - e.age / dur);
      const p = Math.min(1, Math.max(0, 1 - a));
      const easeOut = 1 - Math.pow(1 - p, 3);
      const domeSc = radius * (0.28 + 0.72 * easeOut);
      dome.scale.setScalar(domeSc);
      domeWire.scale.setScalar(domeSc * 1.02);
      domeWire.rotation.y += (dt || 0.016) * 0.9;
      const ringSc = radius * (0.35 + 0.70 * easeOut);
      shockRing.scale.set(ringSc, ringSc, 1);
      const inSc = radius * (0.25 + 0.68 * Math.min(1, p * 1.4));
      innerRing.scale.set(inSc, inSc, 1);
      const discSc = radius * (0.65 + 0.35 * easeOut);
      blastDisc.scale.set(discSc, discSc, 1);

      blastDisc.material.opacity = a * (blastDisc.userData.baseOp ?? 0.88);
      shockRing.material.opacity = a * (shockRing.userData.baseOp ?? 0.95);
      innerRing.material.opacity = a * (innerRing.userData.baseOp ?? 0.86);
      domeMat.opacity = a * (dome.userData.baseOp ?? 0.54);
      domeWireMat.opacity = a * (domeWire.userData.baseOp ?? 0.48);
    },
  };
}

// ==================== IMPACT BURSTS & PULSE DETONATIONS ====================

const BURST_STYLE_PALETTES = {
  clove_decay: { ringCol: 0xe879f9, coreCol: 0xf472b6, partCol: 0xc026d3, count: 16, texKey: 'softGlow', add: true },
  breach_flash: { ringCol: 0xfde047, coreCol: 0xfef9c3, partCol: 0xf97316, count: 18, texKey: 'softGlow', add: true, star: true },
  kayo_flash: { ringCol: 0x38bdf8, coreCol: 0xe0f2fe, partCol: 0x7dd3fc, count: 16, texKey: 'softGlow', add: true, star: true },
  phoenix_flash: { ringCol: 0xfef08a, coreCol: 0xffffff, partCol: 0xfb923c, count: 18, texKey: 'flame', add: true, star: true },
  yoru_flash: { ringCol: 0x60a5fa, coreCol: 0xf97316, partCol: 0x38bdf8, count: 18, texKey: 'softGlow', add: true, star: true },
  yoru_fakeout: { ringCol: 0x38bdf8, coreCol: 0xf97316, partCol: 0x2563eb, count: 20, texKey: 'softGlow', add: true, star: true },
  reyna_leer: { ringCol: 0xa855f7, coreCol: 0xf43f5e, partCol: 0xc026d3, count: 16, texKey: 'softGlow', add: true },
  gekko_dizzy: { ringCol: 0x38bdf8, coreCol: 0xa3e635, partCol: 0x22d3ee, count: 16, texKey: 'caustic', add: true },
  fade_haunt: { ringCol: 0x38bdf8, coreCol: 0x312e81, partCol: 0x6366f1, count: 18, texKey: 'smoke', add: false },
  freddy_shockwave: { ringCol: 0x991b1b, coreCol: 0x050508, partCol: 0xdc2626, count: 18, texKey: 'smoke', add: false },
  raze_cluster: { ringCol: 0xfacc15, coreCol: 0xf97316, partCol: 0xec4899, count: 22, texKey: 'flame', add: true },
  raze_satchel: { ringCol: 0xfacc15, coreCol: 0xfef08a, partCol: 0xf97316, count: 18, texKey: 'flame', add: true },
  raze_ult: { ringCol: 0xf97316, coreCol: 0xfef08a, partCol: 0xef4444, count: 24, texKey: 'flame', add: true },
  mario_stomp: { ringCol: 0xef4444, coreCol: 0xfacc15, partCol: 0xf97316, count: 16, texKey: 'flame', add: true, star: true },
  mario_star: { ringCol: 0xfacc15, coreCol: 0x22d3ee, partCol: 0xf472b6, count: 18, texKey: 'softGlow', add: true, star: true },
  kirby_tomato: { ringCol: 0xf43f5e, coreCol: 0xfbcfe8, partCol: 0xf472b6, count: 16, texKey: 'softGlow', add: true },
  kirby_warpstar: { ringCol: 0xfacc15, coreCol: 0xf472b6, partCol: 0xfef08a, count: 20, texKey: 'softGlow', add: true, star: true },
  kayo_sonar: { ringCol: 0x38bdf8, coreCol: 0x3b82f6, partCol: 0x818cf8, count: 14, texKey: 'softGlow', add: true },
};
BURST_STYLE_PALETTES.breach_q = BURST_STYLE_PALETTES.breach_flash;
BURST_STYLE_PALETTES.kayo_q = BURST_STYLE_PALETTES.kayo_flash;
BURST_STYLE_PALETTES.phoenix_e = BURST_STYLE_PALETTES.phoenix_flash;
BURST_STYLE_PALETTES.reyna_c = BURST_STYLE_PALETTES.reyna_leer;

export function buildImpactBurstVfx(x, y, z, radius, element, color, duration = 0.55, opts = {}) {
  const geos = _getZoneGeos();
  const styleKey = opts.style || (opts.agentId && opts.slotKey ? `${opts.agentId}_${opts.slotKey}`.toLowerCase() : null);
  const pal = BURST_STYLE_PALETTES[styleKey] || null;

  const isFire = element === 'fire' || element === 'ordnance';
  const isIce = element === 'ice';
  const isPoison = element === 'poison';
  const isShadow = element === 'shadow';
  const isWater = element === 'water';
  const isHeal = element === 'heal';

  const ringCol = pal ? pal.ringCol : (color || (isFire ? 0xf97316 : isIce ? 0x5eead4 : isPoison ? 0x4ade80 : 0x38bdf8));
  const coreCol = pal ? pal.coreCol : (isFire ? 0xfef08a : isHeal ? 0x86efac : 0xffffff);
  const texKey = pal ? pal.texKey : (isFire ? 'flame' : isIce ? 'frost' : isPoison || isShadow ? 'smoke' : isWater ? 'caustic' : 'softGlow');
  const additive = pal ? pal.add : !isShadow;

  const grp = new THREE.Group();
  grp.position.set(x, Math.max(0.08, y + 0.08), z);

  // Expanding crisp perimeter shockwave ring
  const ring = _makeSharedMesh(
    geos.unitDisc,
    new THREE.MeshBasicMaterial({
      map: getSharedTexture('runeRing'),
      color: ringCol,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
    0.92
  );
  ring.rotation.x = -Math.PI / 2;
  const rSz = Math.max(0.9, radius * 0.95);
  ring.scale.set(rSz, rSz, 1);

  // Inner sharp geometric / shock ring
  const sharpRing = _makeSharedMesh(
    geos.unitRingQuarter,
    new THREE.MeshBasicMaterial({
      color: coreCol,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
    0.88
  );
  sharpRing.rotation.x = -Math.PI / 2;
  sharpRing.position.y = 0.03;
  sharpRing.scale.setScalar(Math.max(0.8, radius * 0.85));

  grp.add(ring, sharpRing);

  // Flash nova star spikes for flash / star abilities
  if (pal?.star) {
    const spikeMat = new THREE.MeshBasicMaterial({
      color: coreCol,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let k = 0; k < 3; k++) {
      const sp = _makeSharedMesh(geos.unitOctahedron, spikeMat, 0.94);
      sp.scale.set(0.22, Math.max(1.2, radius * 0.55), 0.22);
      sp.position.y = 0.65;
      sp.rotation.set(k === 1 ? Math.PI / 2 : 0, 0, k === 2 ? Math.PI / 2 : (k === 0 ? 0 : Math.PI / 4));
      grp.add(sp);
    }
  }

  // Paint cluster multicolored shards for Raze E
  if (styleKey === 'raze_cluster') {
    const paintCols = [0xf97316, 0xfacc15, 0x22d3ee, 0xec4899];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      const splat = _makeSharedMesh(
        geos.unitDisc,
        new THREE.MeshBasicMaterial({
          color: paintCols[i],
          transparent: true,
          opacity: 0.82,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
        0.82
      );
      splat.rotation.x = -Math.PI / 2;
      splat.position.set(Math.cos(a) * radius * 0.45, 0.04, Math.sin(a) * radius * 0.45);
      splat.scale.setScalar(radius * 0.34);
      grp.add(splat);
    }
  }

  // Particle specifications for ElementalVFX._addParticle
  const count = pal ? pal.count : Math.min(22, Math.max(10, Math.round(radius * 3)));
  const particles = [];
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const spd = (0.35 + Math.random() * 0.75) * Math.max(3.5, radius * 1.4);
    particles.push({
      x: x + Math.cos(ang) * 0.3,
      y: Math.max(0.35, y + 0.4),
      z: z + Math.sin(ang) * 0.3,
      vx: Math.cos(ang) * spd,
      vy: isFire ? 3.5 + Math.random() * 5.0 : 1.5 + Math.random() * 4.0,
      vz: Math.sin(ang) * spd,
      gravity: isFire ? 2.5 : 8.5,
      drag: 0.94,
      size: isFire ? 1.15 : 0.85,
      endSize: 0.15,
      color: styleKey === 'raze_cluster' ? [0xf97316, 0xfacc15, 0x22d3ee, 0xec4899][i % 4] : (pal ? pal.partCol : ringCol),
      texKey,
      opacity: 0.92,
      duration: duration * (0.75 + Math.random() * 0.45),
      additive,
    });
  }

  return {
    mesh: grp,
    group: grp,
    duration,
    expand: 0.55,
    particles,
    texKey,
    coreCol,
  };
}

export function buildPulseDetonationVfx(x, z, radius, element, color, isFinal = false, opts = {}) {
  const geos = _getZoneGeos();
  const style = opts.pulseStyle || null;
  const scale = isFinal ? 1.45 : 1.0;
  const grp = new THREE.Group();
  grp.position.set(x, 0.12, z);

  const isLockdown = style === 'kj_lockdown';
  const isMosh = style === 'gekko_mosh';
  const isAstra = style === 'astra_well';
  const mainCol = isLockdown ? 0xa855f7 : isMosh ? 0xa3e635 : (color || 0x38bdf8);
  const accentCol = isLockdown ? 0xfacc15 : isMosh ? 0xd9f99d : 0xffffff;

  const wave = _makeSharedMesh(
    geos.unitRingMid,
    new THREE.MeshBasicMaterial({
      color: mainCol,
      transparent: true,
      opacity: isFinal ? 0.96 : 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    isFinal ? 0.96 : 0.85
  );
  wave.rotation.x = -Math.PI / 2;
  wave.scale.setScalar(Math.max(0.5, radius * 0.35));

  const outerRing = _makeSharedMesh(
    geos.unitRingQuarter,
    new THREE.MeshBasicMaterial({
      color: accentCol,
      transparent: true,
      opacity: isFinal ? 0.92 : 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    isFinal ? 0.92 : 0.72
  );
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.04;
  outerRing.scale.setScalar(Math.max(0.8, radius * (isFinal ? 0.92 : 0.55)));

  const dome = _makeSharedMesh(
    geos.unitDome,
    new THREE.MeshBasicMaterial({
      color: mainCol,
      transparent: true,
      opacity: isFinal ? 0.58 : 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    isFinal ? 0.58 : 0.42
  );
  dome.scale.setScalar(Math.max(0.6, radius * 0.48 * scale));

  grp.add(wave, outerRing, dome);

  const duration = isFinal ? 0.65 : 0.38;
  const expand = isAstra ? -0.45 : radius * 0.42;

  return {
    mesh: grp,
    group: grp,
    duration,
    expand: Math.max(0.2, expand),
    burstOpts: { style: isMosh && isFinal ? 'gekko_dizzy' : style },
  };
}

// ==================== TEJO SKY MISSILES & ARMAGEDDON CORRIDOR ====================

export function buildSkyMissileVfx(targetX, targetZ, color = 0xf97316, delay = 0, radius = 5.5, opts = {}) {
  const geos = _getZoneGeos();

  // Animated ordnance lock-on radar reticle
  const beacon = new THREE.Group();
  beacon.position.set(targetX, 0.08, targetZ);

  const reticleDisc = _createTexDisc(radius, 'runeRing', color, 0.78, 0, true);
  const border = _createPerimeterRing(radius, 0xfacc15, 0.92, 0.015);
  const lockRing = _makeSharedMesh(
    geos.unitRingQuarter,
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.85
  );
  lockRing.rotation.x = -Math.PI / 2;
  lockRing.position.y = 0.025;
  lockRing.scale.setScalar(radius);

  const cross = _makeSharedMesh(
    geos.unitBox,
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.8 }),
    0.8
  );
  cross.scale.set(radius * 0.7, 0.04, 0.14);
  const cross2 = _makeSharedMesh(
    geos.unitBox,
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.8 }),
    0.8
  );
  cross2.scale.set(0.14, 0.04, radius * 0.7);
  beacon.add(reticleDisc, border, lockRing, cross, cross2);

  // Sculpted metallic ordnance missile
  const rocket = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.25 });
  const warheadMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.85, metalness: 0.4 });
  const finMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.65, roughness: 0.3 });

  const body = _makeSharedMesh(geos.unitCylinder, hullMat);
  body.scale.set(0.32, 1.85, 0.32);
  const nose = _makeSharedMesh(geos.unitCone, warheadMat);
  nose.rotation.x = Math.PI;
  nose.scale.set(0.34, 0.85, 0.34);
  nose.position.y = -1.32;

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const fin = _makeSharedMesh(geos.unitBox, finMat);
    fin.scale.set(0.06, 0.55, 0.36);
    fin.position.set(Math.cos(a) * 0.34, 0.72, Math.sin(a) * 0.34);
    fin.rotation.y = -a + Math.PI / 2;
    rocket.add(fin);
  }

  const exhaust = _makeSharedMesh(
    geos.unitConeOpen,
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    0.92
  );
  exhaust.scale.set(0.45, 1.8, 0.45);
  exhaust.position.y = 1.8;

  rocket.add(body, nose, exhaust);
  rocket.position.set(targetX, 38, targetZ);
  rocket.visible = false;

  const flightDur = opts.flightDur || 0.34;
  return {
    rocket,
    beacon,
    flightDur,
    updateBeacon: (elapsed) => {
      reticleDisc.rotation.z = elapsed * 2.2;
      const tot = Math.max(0.1, delay + flightDur);
      const p = Math.min(1, Math.max(0, elapsed / tot));
      const sc = Math.max(0.12, radius * (1 - p * 0.85));
      lockRing.scale.setScalar(sc);
    },
    updateRocket: (p) => {
      rocket.visible = true;
      rocket.position.y = 38 * (1 - p);
      rocket.rotation.y = p * 8.0;
    },
  };
}

export function buildTejoArmageddonCorridorVfx(ox, oz, ux, uz, range = 36, width = 7.0, waves = 7, color = 0xef4444) {
  const geos = _getZoneGeos();
  const grp = new THREE.Group();
  const yaw = Math.atan2(ux, uz);
  const cx = ox + ux * (range * 0.42);
  const cz = oz + uz * (range * 0.42);

  const corridorMat = createAnimatedShaderMaterial('zone_ground', {
    colorA: 0xfacc15,
    colorB: 0x450a0a,
    colorC: color || 0xef4444,
    opacity: 0.45,
    depthWrite: false,
    width,
    height: range,
  });
  const lane = _makeSharedMesh(geos.unitPlane, corridorMat, 0.45);
  lane.rotation.x = -Math.PI / 2;
  lane.scale.set(width, range, 1);

  const sweepBar = _makeSharedMesh(
    geos.unitBox,
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    0.85
  );
  sweepBar.scale.set(width, 0.14, 0.45);
  sweepBar.position.set(0, 0.12, -range * 0.5);

  grp.add(lane, sweepBar);
  grp.position.set(cx, 0.10, cz);
  grp.rotation.y = yaw;
  const dirLen = Math.hypot(ux, uz) || 1;
  const dx = ux / dirLen;
  const dz = uz / dirLen;
  grp.userData.occludeStart = new THREE.Vector3(cx - dx * (range * 0.5), 0.10, cz - dz * (range * 0.5));
  grp.userData.occludeEnd = new THREE.Vector3(cx + dx * (range * 0.5), 0.10, cz + dz * (range * 0.5));

  const duration = Math.max(1.2, waves * 0.24);
  return {
    mesh: grp,
    age: 0,
    duration,
    onUpdate: (e) => {
      const p = Math.min(1, Math.max(0, e.age / e.duration));
      sweepBar.position.z = -range * 0.5 + p * range;
    },
  };
}

// ==================== DEPLOYABLE TRAPS, INTERCEPTORS & TRIGGER BURSTS ====================

export function buildTrapVisualMesh(agentId, element, color, opts = {}) {
  const grp = new THREE.Group();
  const geos = _getZoneGeos();
  const rad = opts.radius || (agentId === 'veto' ? 4.8 : 6.0);

  if (agentId === 'chamber') {
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.22 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.55, metalness: 0.88, roughness: 0.18 });
    const body = _makeSharedMesh(geos.unitCylinder, darkMat);
    body.scale.set(0.38, 0.28, 0.38);
    body.position.y = 0.26;
    const holoDiamond = _makeSharedMesh(geos.unitOctahedron, goldMat);
    holoDiamond.scale.set(0.22, 0.32, 0.22);
    holoDiamond.position.y = 0.62;
    grp.add(body, holoDiamond);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = _makeSharedMesh(geos.unitBox, darkMat);
      leg.scale.set(0.10, 0.12, 0.58);
      leg.position.set(Math.cos(a) * 0.48, 0.16, Math.sin(a) * 0.48);
      leg.rotation.y = -a + Math.PI / 2;
      leg.rotation.x = 0.35;
      grp.add(leg);
    }
    const scanRing = _createPerimeterRing(rad, 0xfacc15, 0.62, 0.09);
    const sweepArc = _makeSharedMesh(
      geos.unitArc90,
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.65
    );
    sweepArc.rotation.x = -Math.PI / 2;
    sweepArc.position.y = 0.095;
    sweepArc.scale.setScalar(rad * 0.92);
    grp.add(scanRing, sweepArc);
    grp.userData.pulseRing = scanRing;
    grp.userData.spinMesh = holoDiamond;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      holoDiamond.rotation.y = t * 2.4;
      holoDiamond.position.y = 0.62 + Math.sin(t * 3.5) * 0.06;
      sweepArc.rotation.z = t * 1.8;
    };
  } else if (agentId === 'veto') {
    const pod = _makeSharedMesh(
      geos.unitOctahedron,
      new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: 0x7c3aed, emissiveIntensity: 0.95, roughness: 0.22 })
    );
    pod.scale.set(0.42, 0.48, 0.42);
    pod.position.y = 0.34;
    grp.add(pod);
    const tendrilMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.82 });
    const tendrils = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const td = _makeSharedMesh(geos.unitBox, tendrilMat, 0.82);
      td.scale.set(0.12, 0.08, 2.4);
      td.position.set(Math.cos(a) * 1.2, 0.08, Math.sin(a) * 1.2);
      td.rotation.y = -a + Math.PI / 2;
      grp.add(td);
      tendrils.push(td);
    }
    const webRing = _createPerimeterRing(rad, 0x22d3ee, 0.58, 0.08);
    grp.add(webRing);
    grp.userData.spinMesh = pod;
    grp.userData.pulseRing = webRing;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      pod.rotation.y = t * 1.8;
      for (let i = 0; i < tendrils.length; i++) {
        tendrils[i].scale.z = 2.1 + 0.45 * Math.sin(t * 4.2 + i);
      }
    };
  } else if (agentId === 'deadlock') {
    const disc = _makeSharedMesh(
      geos.unitCylinder,
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.82, roughness: 0.26 })
    );
    disc.scale.set(0.50, 0.22, 0.50);
    disc.position.y = 0.12;
    const core = _makeSharedMesh(
      geos.unitSphere,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    core.scale.setScalar(0.24);
    core.position.y = 0.26;
    const scanRing = _createPerimeterRing(rad, 0x38bdf8, 0.54, 0.085);
    const sonicArc = _makeSharedMesh(
      geos.unitArc140,
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.65
    );
    sonicArc.rotation.x = -Math.PI / 2;
    sonicArc.position.y = 0.095;
    sonicArc.scale.setScalar(rad * 0.85);
    grp.add(disc, core, scanRing, sonicArc);
    grp.userData.pulseRing = scanRing;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      sonicArc.rotation.z = t * 2.5;
      core.scale.setScalar(0.22 + 0.05 * Math.sin(t * 6.0));
    };
  } else {
    const pad = _makeSharedMesh(
      geos.unitCylinder,
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7 })
    );
    pad.scale.set(0.72, 0.24, 0.72);
    pad.position.y = 0.12;
    const core = _makeSharedMesh(geos.unitOctahedron, new THREE.MeshBasicMaterial({ color: color || 0x38bdf8 }));
    core.scale.setScalar(0.38);
    core.position.y = 0.42;
    const ring = _createPerimeterRing(rad, color || 0x38bdf8, 0.55, 0.08);
    grp.add(pad, core, ring);
    grp.userData.spinMesh = core;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      core.rotation.y = t * 2.5;
    };
  }
  return grp;
}

export function buildTrapTriggerBurstVfx(agentId, x, z, radius = 5.5, color = 0xfacc15) {
  const geos = _getZoneGeos();
  const grp = new THREE.Group();
  grp.position.set(x, 0.10, z);

  if (agentId === 'chamber') {
    const goldDisc = _createGroundShaderDisc(radius, 'prism_light', {
      colorA: 0xfef08a,
      colorB: 0x451a03,
      colorC: 0xfacc15,
      opacity: 0.85,
      width: radius * 2,
      height: radius * 2,
    }, 0.02, 0.85);
    const ring = _createPerimeterRing(radius, 0xfacc15, 0.96, 0.05);
    grp.add(goldDisc, ring);
    return { mesh: grp, age: 0, duration: 0.65, expand: 0.25 };
  }
  if (agentId === 'veto') {
    const rootDisc = _createGroundShaderDisc(radius, 'shadow_wraith', {
      colorA: 0x8b5cf6,
      colorB: 0x1e1b4b,
      colorC: 0x22d3ee,
      opacity: 0.88,
      width: radius * 2,
      height: radius * 2,
    }, 0.02, 0.88);
    const ring = _createPerimeterRing(radius, 0x7c3aed, 0.96, 0.05);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cl = _makeSharedMesh(geos.unitCone4, new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.9 }), 0.9);
      cl.scale.set(0.28, 1.4, 0.28);
      cl.position.set(Math.cos(a) * radius * 0.55, 0.55, Math.sin(a) * radius * 0.55);
      cl.rotation.set(Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35);
      grp.add(cl);
    }
    grp.add(rootDisc, ring);
    return { mesh: grp, age: 0, duration: 0.68, expand: 0.22 };
  }
  if (agentId === 'deadlock') {
    const sonicDisc = _createGroundShaderDisc(radius, 'sonic_wave', {
      colorA: 0x7dd3fc,
      colorB: 0x0c4a6e,
      colorC: 0xffffff,
      opacity: 0.86,
      width: radius * 2,
      height: radius * 2,
    }, 0.02, 0.86);
    const dome = _makeSharedMesh(
      geos.unitDome,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      0.42
    );
    dome.scale.setScalar(radius * 0.65);
    const ring = _createPerimeterRing(radius, 0x38bdf8, 0.96, 0.05);
    grp.add(sonicDisc, dome, ring);
    return { mesh: grp, age: 0, duration: 0.58, expand: 0.4 };
  }

  const ring = _createPerimeterRing(radius, color, 0.92, 0.05);
  grp.add(ring);
  return { mesh: grp, age: 0, duration: 0.55, expand: 0.35 };
}

export function buildDeployableMesh(kind, element, color, opts = {}) {
  if (kind === 'deploy_trap') {
    return buildTrapVisualMesh(opts.agentId || null, element, color, opts);
  }
  const grp = new THREE.Group();
  const geos = _getZoneGeos();

  if (kind === 'deploy_interceptor') {
    const barrierRadius = opts.radius || 8.5;
    const pod = _makeSharedMesh(
      geos.unitOctahedron,
      new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: color || 0x22d3ee, emissiveIntensity: 0.85, metalness: 0.7 })
    );
    pod.scale.setScalar(0.65);
    pod.position.y = 0.75;
    const dish = _makeSharedMesh(geos.unitTorusThin, new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    dish.rotation.x = Math.PI / 2;
    dish.position.y = 0.75;
    dish.scale.setScalar(0.95);

    const domeMat = createAnimatedShaderMaterial('iso_prism', {
      colorA: 0x22d3ee,
      colorB: 0x1e1b4b,
      colorC: 0xa855f7,
      opacity: 0.22,
      depthWrite: false,
      width: barrierRadius,
      height: barrierRadius * 0.5,
      vertexWave: false,
    });
    const dome = _makeSharedMesh(geos.unitDome, domeMat, 0.22);
    dome.scale.setScalar(barrierRadius);
    const domeWire = _makeSharedLines(
      geos.unitDomeWire,
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.32 }),
      0.32
    );
    domeWire.scale.setScalar(barrierRadius);
    const baseRing = _createPerimeterRing(barrierRadius, 0x22d3ee, 0.72, 0.08);
    grp.add(pod, dish, dome, domeWire, baseRing);
    grp.userData.spinMesh = pod;
    grp.userData.animate = (dt, elapsed) => {
      const t = Number.isFinite(elapsed) ? elapsed : VFX_SHARED_TIME.value;
      pod.rotation.y = t * 2.2;
      dish.rotation.z = -t * 1.5;
    };
    return grp;
  }

  // deploy_turret fallback
  const base = _makeSharedMesh(geos.unitCylinder, new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 }));
  base.scale.set(0.65, 0.55, 0.65);
  base.position.y = 0.28;
  const head = _makeSharedMesh(geos.unitBox, new THREE.MeshStandardMaterial({ color: color || 0xfde047, metalness: 0.6, roughness: 0.25 }));
  head.scale.set(0.72, 0.5, 0.9);
  head.position.y = 0.92;
  const lens = _makeSharedMesh(geos.unitSphere, new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
  lens.scale.setScalar(0.14);
  lens.position.set(0, 1.15, -0.3);
  grp.add(base, head, lens);
  return grp;
}

// Preserve shared geometry markers on export helpers
export function markZoneSharedGeometries(obj) {
  return markSharedGeometry(obj);
}
