import * as THREE from 'three';
import { attachGekkoCreatureMesh } from './models.js';
import { WATER_Y } from './map.js';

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

let _texCache = null;

function getVFXTextures() {
  if (_texCache) return _texCache;

  const makeTex = (size, drawFn, repeat = false) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    drawFn(ctx, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (repeat) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    return tex;
  };

  // 1. Soft radial glow sprite
  const softGlow = makeTex(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,245,220,0.85)');
    g.addColorStop(0.65, 'rgba(255,200,120,0.28)');
    g.addColorStop(1, 'rgba(255,160,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  // 2. Multi-tongue flame sprite
  const flame = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    for (let i = 0; i < 7; i++) {
      const cx = 64 + (i / 6) * 128;
      const h = 155 + (i % 3) * 32;
      const w = 36 + (i % 2) * 16;
      const g = ctx.createRadialGradient(cx, s - 45, 6, cx, s - h * 0.48, h * 0.6);
      g.addColorStop(0, 'rgba(255,255,220,0.98)');
      g.addColorStop(0.35, 'rgba(251,146,60,0.9)');
      g.addColorStop(0.75, 'rgba(220,38,38,0.5)');
      g.addColorStop(1, 'rgba(127,29,29,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx - w, s - 12);
      ctx.quadraticCurveTo(cx - w * 0.6, s - h * 0.65, cx + (i - 3) * 7, s - h);
      ctx.quadraticCurveTo(cx + w * 0.6, s - h * 0.65, cx + w, s - 12);
      ctx.closePath();
      ctx.fill();
    }
  });

  // 3. Sharp 6-point hexagonal crystal frost
  const frost = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    ctx.save();
    ctx.translate(s / 2, s / 2);
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 118);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.4, 'rgba(103,232,249,0.75)');
    g.addColorStop(1, 'rgba(20,184,166,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 116, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(236,254,255,0.95)';
    ctx.lineWidth = 6;
    for (let k = 0; k < 6; k++) {
      ctx.save();
      ctx.rotate((k * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -104);
      ctx.moveTo(0, -56);
      ctx.lineTo(-22, -78);
      ctx.moveTo(0, -56);
      ctx.lineTo(22, -78);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  });

  // 4. Painterly soft smoke puff
  const smoke = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const blobs = [
      [128, 128, 78], [92, 108, 56], [164, 114, 58], [108, 160, 56], [154, 154, 52],
    ];
    for (const [bx, by, r] of blobs) {
      const g = ctx.createRadialGradient(bx, by, 4, bx, by, r);
      g.addColorStop(0, 'rgba(255,255,255,0.72)');
      g.addColorStop(0.55, 'rgba(230,240,250,0.38)');
      g.addColorStop(1, 'rgba(200,220,240,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 5. Flowing turquoise water wave curtain
  const water = makeTex(256, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, s, 0, 0);
    grad.addColorStop(0, 'rgba(8, 145, 178, 0.92)');
    grad.addColorStop(0.55, 'rgba(34, 211, 238, 0.78)');
    grad.addColorStop(0.88, 'rgba(165, 243, 252, 0.85)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 24; i++) {
      const y = (i / 24) * s;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(236, 254, 255, 0.45)' : 'rgba(6, 182, 212, 0.55)';
      ctx.lineWidth = 3 + (i % 3) * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(80, y + 18, 176, y - 18, s, y);
      ctx.stroke();
    }
  }, true);

  // 6. Electric lightning streak
  const lightning = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 7;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(128, 10);
    const pts = [[104, 58], [148, 102], [110, 152], [146, 198], [124, 246]];
    for (const [px, py] of pts) ctx.lineTo(px, py);
    ctx.stroke();
  });

  // 7. Ornate rune/reticle ground ring
  const runeRing = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    ctx.save();
    ctx.translate(s / 2, s / 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 114, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, 96, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let k = 0; k < 8; k++) {
      ctx.save();
      ctx.rotate((k * Math.PI) / 4);
      ctx.beginPath();
      ctx.moveTo(0, -96);
      ctx.lineTo(0, -118);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  });

  // 8. Magma cracked ground pool
  const magmaPool = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(128, 128, 14, 128, 128, 124);
    g.addColorStop(0, 'rgba(254,240,138,0.96)');
    g.addColorStop(0.38, 'rgba(249,115,22,0.88)');
    g.addColorStop(0.76, 'rgba(153,27,27,0.72)');
    g.addColorStop(1, 'rgba(30,10,10,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,251,215,0.85)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a + 0.15) * 58, 128 + Math.sin(a + 0.15) * 58);
      ctx.lineTo(128 + Math.cos(a - 0.12) * 106, 128 + Math.sin(a - 0.12) * 106);
      ctx.stroke();
    }
  });

  // 8b. Nightmare purple + red cracked ground pool (Fade Nightfall)
  const nightmarePool = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(128, 128, 14, 128, 128, 124);
    g.addColorStop(0, 'rgba(248,113,113,0.96)');
    g.addColorStop(0.36, 'rgba(168,85,247,0.90)');
    g.addColorStop(0.74, 'rgba(185,28,28,0.78)');
    g.addColorStop(1, 'rgba(30,10,36,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,114,182,0.88)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a + 0.15) * 58, 128 + Math.sin(a + 0.15) * 58);
      ctx.lineTo(128 + Math.cos(a - 0.12) * 106, 128 + Math.sin(a - 0.12) * 106);
      ctx.stroke();
    }
  });

  // 9. Acid toxic bubbling pool
  const acidPool = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    g.addColorStop(0, 'rgba(217,249,157,0.95)');
    g.addColorStop(0.48, 'rgba(74,222,128,0.84)');
    g.addColorStop(0.82, 'rgba(21,128,61,0.62)');
    g.addColorStop(1, 'rgba(5,46,22,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 16; i++) {
      const a = i * 2.1;
      const r = 22 + ((i * 19) % 78);
      ctx.fillStyle = 'rgba(236,252,203,0.75)';
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 4 + (i % 5) * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 10. Frosted hexagonal ice ground sheet
  const iceFloor = makeTex(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
    g.addColorStop(0, 'rgba(224,242,254,0.92)');
    g.addColorStop(0.55, 'rgba(94,234,212,0.76)');
    g.addColorStop(0.86, 'rgba(13,148,136,0.45)');
    g.addColorStop(1, 'rgba(13,148,136,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,253,250,0.88)';
    ctx.lineWidth = 2.5;
    for (let ring = 38; ring <= 102; ring += 32) {
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k * Math.PI) / 3;
        const px = 128 + Math.cos(a) * ring;
        const py = 128 + Math.sin(a) * ring;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  });

  _texCache = { softGlow, flame, frost, smoke, water, lightning, runeRing, magmaPool, nightmarePool, acidPool, iceFloor };
  return _texCache;
}

function disposeObj(scene, obj) {
  if (!obj) return;
  scene.remove(obj);
  obj.traverse((c) => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) {
      if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
      else c.material.dispose();
    }
  });
}

export class ElementalVFX {
  constructor(scene) {
    this.scene = scene;
    this.tex = getVFXTextures();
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
    // Place 1 pooled tracer + 2 particle types (additive softGlow & normal smoke) directly in front of camera so nothing is frustum-culled!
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
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    if (tObj) tObj.mesh.visible = false;
    if (pGlow) pGlow.visible = false;
    if (pSmoke) pSmoke.visible = false;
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
    const grp = new THREE.Group();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.tex.softGlow, color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    glow.scale.set(1.25, 1.25, 1.25);
    grp.add(glow);

    if (opts.style === 'kayo_knife') {
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.68, 4),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x22d3ee, emissiveIntensity: 0.9, metalness: 0.8, roughness: 0.2 })
      );
      blade.rotation.x = Math.PI / 2;
      blade.position.z = 0.22;
      const guard = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.06, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 })
      );
      const hilt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 0.24, 8),
        new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0xa855f7, emissiveIntensity: 0.7 })
      );
      hilt.rotation.x = Math.PI / 2;
      hilt.position.z = -0.18;
      const pulseRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.025, 6, 16),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      grp.add(blade, guard, hilt, pulseRing);
      return grp;
    }

    if (opts.style === 'clove_orb') {
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 14, 12),
        new THREE.MeshStandardMaterial({ color: 0xc026d3, emissive: 0xf472b6, emissiveIntensity: 0.9, transparent: true, opacity: 0.9 })
      );
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 6, 20), new THREE.MeshBasicMaterial({ color: 0xf472b6 }));
      r1.rotation.x = Math.PI * 0.35;
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.03, 6, 20), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      r2.rotation.y = Math.PI * 0.4;
      grp.add(core, r1, r2);
      return grp;
    }

    if (element === 'fire') {
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      const tongue = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.tex.flame, color: 0xf97316, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      tongue.scale.set(1.05, 1.3, 1);
      grp.add(core, tongue);
    } else if (element === 'ice') {
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x14b8a6, emissiveIntensity: 0.75, roughness: 0.15, metalness: 0.2 })
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.04, 6, 18),
        new THREE.MeshBasicMaterial({ color: 0xa5f3fc })
      );
      grp.add(crystal, ring);
    } else if (element === 'poison') {
      const vial = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.22, 0.45, 10),
        new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x16a34a, emissiveIntensity: 0.7, roughness: 0.25 })
      );
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8 })
      );
      cap.position.y = 0.26;
      grp.add(vial, cap);
    } else if (element === 'ordnance') {
      const canister = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.46, 12),
        new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.35, metalness: 0.85 })
      );
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      beacon.position.y = 0.26;
      grp.add(canister, beacon);
    } else {
      const shard = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, roughness: 0.25, metalness: 0.4 })
      );
      const orbit = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.035, 6, 18),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
      );
      orbit.rotation.x = Math.PI / 3;
      grp.add(shard, orbit);
    }
    return grp;
  }

  createLandingReticle(x, z, radius, color) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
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
    this._agentTexCache = this._agentTexCache || new Map();
    const key = `smoke_${agentId || color}`;
    if (this._agentTexCache.has(key)) return this._agentTexCache.get(key);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const S = 256;

    if (agentId === 'astra') {
      // Deep translucent purple cosmic dome with swirling violet nebula ribbons (Image 9)
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#3b0764');
      g.addColorStop(0.5, '#6b21a8');
      g.addColorStop(1, '#581c87');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(216,180,254,0.45)' : 'rgba(168,85,247,0.55)';
        ctx.lineWidth = 14 + (i % 3) * 8;
        ctx.beginPath();
        ctx.moveTo(0, 32 + i * 36);
        ctx.bezierCurveTo(85, i * 38, 170, 68 + i * 34, S, 32 + i * 36);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(240,171,252,0.55)';
      ctx.fillRect(0, S * 0.52, S, 10);
    } else if (agentId === 'viper') {
      // Bright acid-green & toxic lime swirling smoke orb with glowing core (Image 9)
      const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 10, S * 0.5, S * 0.5, S * 0.62);
      g.addColorStop(0, '#d9f99d');
      g.addColorStop(0.38, '#84cc16');
      g.addColorStop(0.75, '#16a34a');
      g.addColorStop(1, '#14532d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.fillStyle = 'rgba(190,242,100,0.42)';
        ctx.beginPath();
        ctx.arc(S * 0.5 + Math.cos(a) * 56, S * 0.5 + Math.sin(a) * 44, 34, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (agentId === 'omen') {
      // Pitch-dark midnight indigo/navy hollow shadow sphere (Image 9)
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#09091a');
      g.addColorStop(0.45, '#17153b');
      g.addColorStop(1, '#0c0a24');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = 'rgba(79,70,229,0.22)';
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(0, 40 + i * 44);
        ctx.quadraticCurveTo(S * 0.5, 16 + i * 44, S, 40 + i * 44);
        ctx.stroke();
      }
    } else if (agentId === 'clove') {
      // Pastel lavender-blue & magenta-pink swirling striped cloud dome (Image 9)
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#a5b4fc');
      g.addColorStop(0.5, '#c084fc');
      g.addColorStop(1, '#f472b6');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      const bands = ['rgba(241,245,255,0.72)', 'rgba(139,92,246,0.58)', 'rgba(244,114,182,0.55)', 'rgba(30,27,75,0.45)'];
      for (let i = 0; i < 8; i++) {
        ctx.strokeStyle = bands[i % bands.length];
        ctx.lineWidth = 22;
        ctx.beginPath();
        ctx.moveTo(0, i * 32 + 12);
        ctx.bezierCurveTo(80, i * 32 - 14, 176, i * 32 + 34, S, i * 32 + 12);
        ctx.stroke();
      }
    } else if (agentId === 'jett') {
      // Crisp pale misty blue-white cloud sphere with wind wisps (Image 9)
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#cbd5e1');
      g.addColorStop(0.55, '#94b8cf');
      g.addColorStop(1, '#7ea5be');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 7; i++) {
        ctx.strokeStyle = 'rgba(241,245,249,0.52)';
        ctx.lineWidth = 10 + (i % 3) * 4;
        ctx.beginPath();
        ctx.moveTo(0, 24 + i * 34);
        ctx.quadraticCurveTo(S * 0.5, 8 + i * 34, S, 24 + i * 34);
        ctx.stroke();
      }
    } else if (agentId === 'harbor') {
      // Deep teal water sphere with swirling bright white/gold foam ribbons (Image 9)
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#134e4a');
      g.addColorStop(0.5, '#0f766e');
      g.addColorStop(1, '#083344');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 7; i++) {
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(254,243,199,0.75)' : 'rgba(250,204,21,0.68)';
        ctx.lineWidth = i % 2 === 0 ? 18 : 6;
        ctx.beginPath();
        ctx.moveTo(-20 + i * 42, 0);
        ctx.bezierCurveTo(i * 42 + 40, S * 0.35, i * 42 - 30, S * 0.7, i * 42 + 50, S);
        ctx.stroke();
      }
    } else if (agentId === 'brimstone') {
      // Thick opaque warm-brown/bronze swirling orbital dust smoke dome (Image 9)
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#d6a56e');
      g.addColorStop(0.45, '#925b2d');
      g.addColorStop(1, '#5c3317');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 9; i++) {
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(234,193,142,0.48)' : 'rgba(78,42,18,0.46)';
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(0, i * 28 + 10);
        ctx.bezierCurveTo(80, i * 28 - 10, 170, i * 28 + 22, S, i * 28 + 10);
        ctx.stroke();
      }
    } else {
      const hex = `#${new THREE.Color(color).getHexString()}`;
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.moveTo(0, i * 42 + 12);
        ctx.quadraticCurveTo(S * 0.5, i * 42 - 12, S, i * 42 + 12);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    this._agentTexCache.set(key, tex);
    return tex;
  }

  _makeAgentWallTexture(agentId, element, color) {
    this._agentTexCache = this._agentTexCache || new Map();
    const key = `wall_${agentId || element}`;
    if (this._agentTexCache.has(key)) return this._agentTexCache.get(key);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const S = 256;
    ctx.clearRect(0, 0, S, S);

    if (agentId === 'phoenix' || element === 'fire') {
      // Blazing crimson-orange flame wall with jagged fire tips & bright yellow ember base (Image 9)
      const g = ctx.createLinearGradient(0, S, 0, 0);
      g.addColorStop(0.0, 'rgba(254,240,138,0.98)');
      g.addColorStop(0.20, 'rgba(249,115,22,0.95)');
      g.addColorStop(0.62, 'rgba(220,38,38,0.88)');
      g.addColorStop(0.92, 'rgba(185,28,28,0.55)');
      g.addColorStop(1.0, 'rgba(127,29,29,0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, S);
      for (let x = 0; x <= S; x += 16) {
        const yTip = 18 + Math.abs(Math.sin(x * 0.085)) * 46;
        ctx.lineTo(x, yTip);
      }
      ctx.lineTo(S, S);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const cx = 18 + i * 32;
        ctx.fillStyle = 'rgba(254,215,170,0.45)';
        ctx.beginPath();
        ctx.ellipse(cx, S - 42, 12, 48, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (agentId === 'viper' || element === 'poison') {
      // Undulating emerald & neon-lime toxic gas curtain (Image 9)
      const g = ctx.createLinearGradient(0, S, 0, 0);
      g.addColorStop(0.0, 'rgba(134,239,172,0.96)');
      g.addColorStop(0.25, 'rgba(34,197,94,0.92)');
      g.addColorStop(0.75, 'rgba(21,128,61,0.84)');
      g.addColorStop(1.0, 'rgba(20,83,45,0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, S);
      for (let x = 0; x <= S; x += 16) {
        ctx.lineTo(x, 22 + Math.sin(x * 0.07) * 20 + Math.cos(x * 0.14) * 14);
      }
      ctx.lineTo(S, S);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = 'rgba(190,242,100,0.34)';
        ctx.beginPath();
        ctx.ellipse(22 + i * 36, S * 0.58, 16, 68, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (agentId === 'neon' || element === 'electric') {
      // Electric blue-cyan lightning curtain with bright yellow-white base sparks (Image 9)
      const g = ctx.createLinearGradient(0, S, 0, 0);
      g.addColorStop(0.0, 'rgba(254,249,195,0.98)');
      g.addColorStop(0.18, 'rgba(56,189,248,0.95)');
      g.addColorStop(0.65, 'rgba(2,132,199,0.90)');
      g.addColorStop(1.0, 'rgba(30,58,138,0.18)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 12, S, S - 12);
      ctx.strokeStyle = 'rgba(254,240,138,0.85)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        const bx = 22 + i * 42;
        ctx.beginPath();
        ctx.moveTo(bx, S);
        ctx.lineTo(bx + 10, S - 65);
        ctx.lineTo(bx - 8, S - 140);
        ctx.lineTo(bx + 6, 30);
        ctx.stroke();
      }
    } else if (agentId === 'harbor' || element === 'water') {
      // Deep teal tidal water wall with golden swirling foam curls & white foam crest (Image 9)
      const g = ctx.createLinearGradient(0, S, 0, 0);
      g.addColorStop(0.0, 'rgba(226,232,240,0.92)');
      g.addColorStop(0.12, 'rgba(13,148,136,0.92)');
      g.addColorStop(0.75, 'rgba(15,118,110,0.88)');
      g.addColorStop(0.92, 'rgba(224,242,254,0.95)');
      g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, S);
      for (let x = 0; x <= S; x += 16) {
        ctx.lineTo(x, 24 + Math.sin(x * 0.05) * 18);
      }
      ctx.lineTo(S, S);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = 'rgba(251,191,36,0.78)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(36 + i * 48, 110 + (i % 2) * 35, 22, 0, Math.PI * 1.65);
        ctx.stroke();
      }
    } else {
      const hex = `#${new THREE.Color(color).getHexString()}`;
      ctx.fillStyle = hex;
      ctx.fillRect(0, 10, S, S - 10);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this._agentTexCache.set(key, tex);
    return tex;
  }

  createElementalWall(element, width, height, color, agentId = null, opts = {}) {
    const grp = new THREE.Group();
    const content = new THREE.Group();
    grp.add(content);
    if (agentId === 'sage' || element === 'ice') {
      // Sculpted hexagonal translucent jade-ice crystal pillars with glowing frost veins (Sage Barrier Orb)
      const count = Math.max(5, Math.min(9, Math.round(width / 1.8)));
      const matIce = new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x0d9488,
        emissiveIntensity: 0.42,
        roughness: 0.12,
        metalness: 0.18,
        transparent: true,
        opacity: 0.96,
        depthWrite: true,
      });
      for (let i = 0; i < count; i++) {
        const px = -width * 0.46 + (i / (count - 1)) * width * 0.92;
        const hVar = height * (0.86 + ((i * 7) % 3) * 0.12);
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.02, hVar, 6), matIce);
        seg.position.set(px, hVar * 0.5, (i % 2 === 0 ? 1 : -1) * 0.18);
        seg.rotation.y = (i * 0.55) % Math.PI;
        seg.userData.baseOp = 0.96;
        content.add(seg);
      }
      const floorIce = new THREE.Mesh(
        new THREE.PlaneGeometry(width + 2.2, 3.6),
        new THREE.MeshBasicMaterial({ map: this.tex.iceFloor, color: 0xa5f3fc, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide })
      );
      floorIce.rotation.x = -Math.PI / 2;
      floorIce.position.y = 0.06;
      floorIce.userData.baseOp = 0.78;
      content.add(floorIce);
    } else if (agentId === 'phoenix' || agentId === 'viper' || agentId === 'neon' || agentId === 'harbor' || element === 'fire' || element === 'poison' || element === 'water' || element === 'electric') {
      // High-detail Valorant Energy/Flame/Toxic/Water Curtain matching Image 9!
      const wTex = this._makeAgentWallTexture(agentId, element, color).clone();
      wTex.needsUpdate = true;
      wTex.repeat.set(Math.max(2, Math.round(width / 4.5)), 1);
      const baseOp = 0.96;
      const wallMat = new THREE.MeshBasicMaterial({
        map: wTex,
        transparent: true,
        opacity: baseOp,
        side: THREE.DoubleSide,
        depthWrite: true,
      });
      const curtain = new THREE.Mesh(new THREE.PlaneGeometry(width, height * 1.12), wallMat);
      curtain.position.y = height * 0.55;
      curtain.userData.baseOp = baseOp;
      content.add(curtain);

      // Second slight offset depth layer for volumetric thickness
      const curtain2 = new THREE.Mesh(new THREE.PlaneGeometry(width, height * 1.05), wallMat);
      curtain2.position.set(0, height * 0.52, 0.28);
      curtain2.userData.baseOp = baseOp;
      content.add(curtain2);

      // Ground emitter pods / glowing base seam
      if (agentId === 'viper' || agentId === 'harbor') {
        const emitters = Math.max(3, Math.round(width / 5.5));
        for (let i = 0; i < emitters; i++) {
          const px = -width * 0.42 + (i / Math.max(1, emitters - 1)) * width * 0.84;
          const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.45, 8), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 }));
          pod.position.set(px, 0.22, 0);
          content.add(pod);
        }
      }
      const baseGlowCol = agentId === 'phoenix' ? 0xfacc15 : agentId === 'viper' ? 0x4ade80 : agentId === 'neon' ? 0x38bdf8 : 0x38bdf8;
      const baseStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(width + 0.8, 1.4),
        new THREE.MeshBasicMaterial({ map: this.tex.softGlow, color: baseGlowCol, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      baseStrip.rotation.x = -Math.PI / 2;
      baseStrip.position.y = 0.06;
      baseStrip.userData.baseOp = 0.78;
      content.add(baseStrip);
      grp.userData.scrollTexX = wTex;
    } else {
      // Cosmic / Steel Lattice Barrier (Astra Cosmic Divide, Deadlock)
      const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({ map: this._makeAgentSmokeTexture(agentId, color), transparent: true, opacity: 0.94, side: THREE.DoubleSide, depthWrite: true })
      );
      veil.position.y = height * 0.5;
      veil.userData.baseOp = 0.94;
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.18, 0.36), new THREE.MeshBasicMaterial({ color }));
      topRail.position.y = height;
      const botRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, 0.44), new THREE.MeshBasicMaterial({ color }));
      botRail.position.y = 0.12;
      content.add(veil, topRail, botRail);
    }
    if (opts.alongZ) {
      content.rotation.y = Math.PI / 2;
      content.position.z = -width * 0.5;
    }
    return grp;
  }

  createElementalZone(element, radius, color, opts = {}) {
    const grp = new THREE.Group();
    const decalMap =
      element === 'fire' || element === 'ordnance' ? this.tex.magmaPool
        : element === 'ice' ? this.tex.iceFloor
          : element === 'poison' ? this.tex.acidPool
            : this.tex.runeRing;

    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
      new THREE.MeshBasicMaterial({
        map: decalMap,
        color,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.06;
    grp.add(disc);
    grp.userData.spinDisc = disc;

    // Crisp outer boundary ring + pulsing inner danger telegraph ring for clear AoE readability
    const borderRing = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.2, radius * 0.94), radius, 44),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false })
    );
    borderRing.rotation.x = -Math.PI / 2;
    borderRing.position.y = 0.08;
    grp.add(borderRing);

    const pulseRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.25, radius * 0.34, 36),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.y = 0.09;
    grp.add(pulseRing);
    grp.userData.pulseRing = pulseRing;

    const pStyle = opts.pulseStyle;
    if (pStyle === 'kayo_frag') {
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.18, 12), new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.25 }));
      puck.position.y = 0.1;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.22, 10), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      core.position.y = 0.12;
      grp.add(puck, core);
    } else if (pStyle === 'gekko_mosh' || pStyle === 'viper_acid' || element === 'poison') {
      const bubbles = [];
      const bMat = new THREE.MeshBasicMaterial({ color: pStyle === 'gekko_mosh' ? 0xd9f99d : 0x84cc16, transparent: true, opacity: 0.72 });
      const bCount = pStyle === 'gekko_mosh' ? 10 : 6;
      for (let i = 0; i < bCount; i++) {
        const a = (i / bCount) * Math.PI * 2;
        const r = radius * (0.25 + ((i * 37) % 55) / 100);
        const bub = new THREE.Mesh(new THREE.SphereGeometry(0.28 + (i % 3) * 0.14, 8, 8), bMat);
        bub.position.set(Math.cos(a) * r, 0.22, Math.sin(a) * r);
        bub.userData.phase = i * 1.1;
        grp.add(bub);
        bubbles.push(bub);
      }
      grp.userData.bubbles = bubbles;
    } else if (pStyle === 'miks_pulse') {
      const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.35, 6), new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x22d3ee, emissiveIntensity: 0.8, metalness: 0.7 }));
      spk.position.y = 0.2;
      grp.add(spk);
    } else if (pStyle === 'kj_lockdown') {
      const matGunmetal = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.42, metalness: 0.78 });
      const matHazardYel = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.25, roughness: 0.34, metalness: 0.55 });
      const matPlasmaViolet = new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x9333ea, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.3 });
      const matGlowYellow = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.2, roughness: 0.25, metalness: 0.2 });

      // Tripod base & 3 splayed hydraulic legs
      const baseHub = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.24, 6), matGunmetal);
      baseHub.position.y = 0.22;
      grp.add(baseHub);
      const baseTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.06, 6), matHazardYel);
      baseTrim.position.y = 0.33;
      grp.add(baseTrim);

      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const legGrp = new THREE.Group();
        legGrp.rotation.y = ang;

        const upperStrut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.56), matGunmetal);
        upperStrut.position.set(0, 0.26, 0.55);
        upperStrut.rotation.x = 0.32;
        legGrp.add(upperStrut);

        const kneeJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.18, 10), matHazardYel);
        kneeJoint.rotation.z = Math.PI / 2;
        kneeJoint.position.set(0, 0.18, 0.8);
        legGrp.add(kneeJoint);

        const lowerLeg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.32), matGunmetal);
        lowerLeg.position.set(0, 0.1, 0.94);
        lowerLeg.rotation.x = 0.65;
        legGrp.add(lowerLeg);

        const footPad = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.34), matGunmetal);
        footPad.position.set(0, 0.04, 1.06);
        legGrp.add(footPad);

        // Armored pylon rib/fin along this leg azimuth
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.24, 0.24), matHazardYel);
        fin.position.set(0, 1.15, 0.44);
        fin.rotation.x = -0.06;
        legGrp.add(fin);

        const ribPlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.27), matGunmetal);
        ribPlate.position.set(0, 1.15, 0.45);
        legGrp.add(ribPlate);

        // Conductor prong on emitter crown
        const prong = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.11), matHazardYel);
        prong.position.set(0, 2.05, 0.36);
        prong.rotation.x = -0.42;
        legGrp.add(prong);

        grp.add(legGrp);
      }

      // Armored pylon body & glowing violet plasma energy core
      const lowerCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.24, 12), matGunmetal);
      lowerCollar.position.y = 0.48;
      grp.add(lowerCollar);

      const plasmaCore = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.15, 16), matPlasmaViolet);
      plasmaCore.position.y = 1.15;
      grp.add(plasmaCore);

      const bandLow = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.11, 14), matGunmetal);
      bandLow.position.y = 0.85;
      const bandHigh = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.11, 14), matGunmetal);
      bandHigh.position.y = 1.45;
      grp.add(bandLow, bandHigh);

      // Emitter crown & glowing apex orb
      const crownBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.2, 12), matGunmetal);
      crownBase.position.y = 1.82;
      const crownTop = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.16, 12), matGunmetal);
      crownTop.position.y = 1.96;
      const crownTrim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.04, 8, 20), matHazardYel);
      crownTrim.rotation.x = Math.PI / 2;
      crownTrim.position.y = 1.88;
      const apexOrb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), matGlowYellow);
      apexOrb.position.y = 2.28;
      grp.add(crownBase, crownTop, crownTrim, apexOrb);

      // Spinning energy rings group
      const spinGroup = new THREE.Group();
      spinGroup.position.y = 1.65;
      const pylonRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.92, 0.055, 8, 28),
        matGlowYellow
      );
      pylonRing.rotation.x = Math.PI / 2;
      const innerRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.68, 0.04, 8, 24),
        matPlasmaViolet
      );
      innerRing.rotation.x = Math.PI / 2 + 0.32;
      innerRing.rotation.z = 0.24;
      spinGroup.add(pylonRing, innerRing);
      grp.add(spinGroup);
      grp.userData.spinMesh = spinGroup;

      const domeGeo = new THREE.SphereGeometry(radius, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const domeWire = new THREE.LineSegments(
        new THREE.WireframeGeometry(domeGeo),
        new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.34 })
      );
      domeGeo.dispose();
      const domeShell = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })
      );
      grp.add(domeWire, domeShell);
    } else if (pStyle === 'kj_nanoswarm') {
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.52, 0.28, 12),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.85, metalness: 0.75 })
      );
      core.position.y = 0.15;
      grp.add(core);
      const nanobots = [];
      const nMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const r = radius * (0.28 + (i % 4) * 0.16);
        const bot = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), nMat);
        bot.position.set(Math.cos(a) * r, 0.45 + (i % 3) * 0.22, Math.sin(a) * r);
        bot.userData.ang = a;
        bot.userData.rad = r;
        bot.userData.phase = i * 0.7;
        grp.add(bot);
        nanobots.push(bot);
      }
      grp.userData.nanobots = nanobots;
    } else if (pStyle === 'breach_aftershock') {
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.55, 1.4, 10),
        new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      core.position.y = 0.7;
      const shockRing = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.65, 0.14, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.88 })
      );
      shockRing.rotation.x = Math.PI / 2;
      shockRing.position.y = 0.24;
      grp.add(core, shockRing);
    } else if (pStyle === 'harbor_reckon') {
      const innerRing = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.48, radius * 0.54, 40),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false })
      );
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.y = 0.09;
      grp.add(innerRing);
      const geysers = [];
      const gMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const gey = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 3.6, 10, 1, true), gMat);
        gey.position.set(Math.cos(a) * radius * 0.6, 1.8, Math.sin(a) * radius * 0.6);
        gey.userData.phase = i * 1.05;
        grp.add(gey);
        geysers.push(gey);
      }
      grp.userData.geysers = geysers;
    } else if (pStyle === 'astra_well') {
      const singularity = new THREE.Mesh(
        new THREE.SphereGeometry(0.82, 16, 14),
        new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: 0x7e22ce, emissiveIntensity: 1.1, roughness: 0.15 })
      );
      singularity.position.y = 0.95;
      grp.add(singularity);
      const accretion = [];
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radius * (0.28 + i * 0.22), 0.08, 8, 32),
          new THREE.MeshBasicMaterial({ color: i === 0 ? 0xfacc15 : 0xc084fc, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        ring.rotation.x = Math.PI / 2 + (i - 1) * 0.18;
        ring.position.y = 0.45 + i * 0.25;
        grp.add(ring);
        accretion.push(ring);
      }
      grp.userData.accretionRings = accretion;
    } else if (pStyle === 'shadow_seize') {
      const knot = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.55, 0),
        new THREE.MeshStandardMaterial({ color: 0x09090b, emissive: 0x312e81, emissiveIntensity: 0.9, roughness: 0.25 })
      );
      knot.position.y = 0.65;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      eye.position.y = 0.65;
      grp.add(knot, eye);
      grp.userData.spinMesh = knot;
    } else if (pStyle === 'gravnet') {
      const pts = [];
      const steps = 6;
      for (let i = -steps; i <= steps; i++) {
        const offset = (i / steps) * radius;
        const span = Math.sqrt(Math.max(0, radius * radius - offset * offset));
        if (span > 0.2) {
          pts.push(new THREE.Vector3(-span, 0.14, offset), new THREE.Vector3(span, 0.14, offset));
          pts.push(new THREE.Vector3(offset, 0.14, -span), new THREE.Vector3(offset, 0.14, span));
        }
      }
      const grid = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.85 })
      );
      grp.add(grid);
    } else if (pStyle === 'stim_beacon') {
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.36, 0.42, 12),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.9, metalness: 0.55, roughness: 0.25 })
      );
      beacon.position.y = 0.21;
      grp.add(beacon);
      const windMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      for (let i = 0; i < 3; i++) {
        const arc = new THREE.Mesh(new THREE.RingGeometry(radius * (0.36 + i * 0.2), radius * (0.44 + i * 0.2), 28, 1, i * 1.4, Math.PI * 1.15), windMat);
        arc.rotation.x = -Math.PI / 2;
        arc.position.y = 0.16 + i * 0.18;
        grp.add(arc);
      }
      grp.userData.spinSpeed = 4.2;
    } else if (element === 'fire' && !opts.pillar) {
      const flameMat = new THREE.MeshBasicMaterial({
        map: this.tex.flame,
        color: 0xfb923c,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.0), flameMat);
        fl.position.set(Math.cos(a) * radius * 0.52, 0.95, Math.sin(a) * radius * 0.52);
        fl.rotation.y = -a + Math.PI / 2;
        grp.add(fl);
      }
    } else if (element === 'ice') {
      const cMat = new THREE.MeshStandardMaterial({ color: 0xa5f3fc, emissive: 0x0d9488, emissiveIntensity: 0.45, roughness: 0.15, transparent: true, opacity: 0.84 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.3 + (i % 3) * 0.35, 5), cMat);
        spire.position.set(Math.cos(a) * radius * 0.72, 0.55, Math.sin(a) * radius * 0.72);
        spire.rotation.z = Math.cos(a) * 0.28;
        spire.rotation.x = Math.sin(a) * 0.28;
        grp.add(spire);
      }
    }

    if (opts.pillar) {
      const outer = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.52, radius * 0.68, 32, 24, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      outer.position.y = 16;
      const inner = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.18, radius * 0.24, 34, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.72, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      inner.position.y = 17;
      grp.add(outer, inner);
    }

    return grp;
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

  spawnPulseDetonation(x, z, radius, element, color, isFinal = false) {
    const scale = isFinal ? 1.45 : 1.0;
    const wave = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.25, radius * 0.16), Math.max(0.5, radius * 0.35), 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: isFinal ? 0.96 : 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(x, 0.12, z);
    this.scene.add(wave);
    this.effects.push({ mesh: wave, age: 0, duration: isFinal ? 0.62 : 0.36, expand: radius * 0.42 });

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.6, radius * 0.48 * scale), 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: isFinal ? 0.58 : 0.42, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    dome.position.set(x, 0.05, z);
    this.scene.add(dome);
    this.effects.push({ mesh: dome, age: 0, duration: isFinal ? 0.52 : 0.30, expand: 0.7 * scale });

    this.spawnImpactBurst(x, 0.15, z, radius * scale, element, color, isFinal ? 0.65 : 0.38);
  }

  spawnDashWindTrail(pos, dirX, dirZ, color = 0xbae6fd) {
    const yaw = Math.atan2(dirX, dirZ);
    // Elongated 3D wind ribbon streaks streaming behind the dashing champion
    for (let i = 0; i < 2; i++) {
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 2.2),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0xffffff : color,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      streak.rotation.order = 'YXZ';
      streak.rotation.y = yaw;
      streak.rotation.x = Math.PI / 2;
      streak.position.set(
        pos.x + (Math.random() - 0.5) * 0.95 - dirX * 0.65,
        pos.y + 0.65 + Math.random() * 0.85,
        pos.z + (Math.random() - 0.5) * 0.95 - dirZ * 0.65
      );
      this.scene.add(streak);
      this.effects.push({ mesh: streak, age: 0, duration: 0.24, expand: 0.35 });
    }

    // Air-slipstream ring perpendicular to velocity
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.78, 18),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring.rotation.y = yaw;
    ring.position.set(pos.x - dirX * 0.5, pos.y + 1.0, pos.z - dirZ * 0.5);
    this.scene.add(ring);
    this.effects.push({ mesh: ring, age: 0, duration: 0.26, expand: 0.75 });
  }

  createElementalSmoke(element, radius, color, agentId = null) {
    const grp = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
      new THREE.MeshBasicMaterial({ map: this.tex.runeRing, color, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.userData.baseOp = 0.48;
    grp.add(ring);

    const sTex = this._makeAgentSmokeTexture(agentId, color).clone();
    sTex.needsUpdate = true;
    const baseOp = 0.97;

    {
      // Solid opaque two-way blocking Valorant smoke dome
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
        new THREE.MeshStandardMaterial({
          map: sTex,
          roughness: agentId === 'harbor' ? 0.18 : agentId === 'brimstone' ? 0.88 : 0.45,
          metalness: agentId === 'astra' ? 0.25 : 0.06,
          emissive: new THREE.Color(
            agentId === 'viper' ? 0x3f6212 : agentId === 'astra' ? 0x4c1d95 : agentId === 'clove' ? 0x6b21a8 : agentId === 'harbor' ? 0x0f766e : 0x000000
          ),
          emissiveIntensity: agentId === 'viper' ? 0.55 : agentId === 'astra' || agentId === 'clove' ? 0.32 : 0.15,
          transparent: true,
          opacity: baseOp,
          side: THREE.DoubleSide,
          depthWrite: true,
        })
      );
      dome.position.y = radius * 0.18;
      dome.userData.baseOp = baseOp;
      grp.add(dome);
      grp.userData.spinMesh = dome;
      grp.userData.scrollTexX = sTex;

      // Signature outer rim glow ring for Astra & Viper Poison Cloud
      if (agentId === 'astra' || agentId === 'viper') {
        const eq = new THREE.Mesh(
          new THREE.TorusGeometry(radius * 0.99, 0.11, 8, 36),
          new THREE.MeshBasicMaterial({ color: agentId === 'viper' ? 0xa3e635 : 0xe879f9, transparent: true, opacity: 0.72 })
        );
        eq.rotation.x = Math.PI / 2;
        eq.position.y = radius * 0.34;
        eq.userData.baseOp = 0.72;
        grp.add(eq);
      }
    }
    return grp;
  }

  createDeployableMesh(kind, element, color, opts = {}) {
    const grp = new THREE.Group();
    const agentId = opts.agentId || null;
    if (kind === 'deploy_turret') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 }));
      base.position.y = 0.28;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.5, 0.9), new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.25 }));
      head.position.y = 0.92;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.65, 8), new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9 }));
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.92, -0.58);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
      lens.position.set(0, 1.15, -0.3);
      grp.add(base, head, barrel, lens);
    } else if (kind === 'deploy_interceptor') {
      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 1), new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: color, emissiveIntensity: 0.75, metalness: 0.7 }));
      pod.position.y = 0.75;
      const dish = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 24), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
      dish.rotation.x = Math.PI / 2;
      dish.position.y = 0.75;
      const barrierRadius = opts.radius || 8.5;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(barrierRadius, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false })
      );
      const wireGeo = new THREE.SphereGeometry(barrierRadius, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const domeWire = new THREE.LineSegments(
        new THREE.WireframeGeometry(wireGeo),
        new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.28 })
      );
      wireGeo.dispose();
      const baseRing = new THREE.Mesh(
        new THREE.RingGeometry(barrierRadius * 0.96, barrierRadius, 40),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false })
      );
      baseRing.rotation.x = -Math.PI / 2;
      baseRing.position.y = 0.08;
      grp.add(pod, dish, dome, domeWire, baseRing);
      grp.userData.spinMesh = pod;
    } else if (kind === 'deploy_trap' && agentId === 'chamber') {
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.22 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.45, metalness: 0.85, roughness: 0.2 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.28, 8), darkMat);
      body.position.y = 0.26;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), goldMat);
      cap.position.y = 0.40;
      grp.add(body, cap);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 0.58), darkMat);
        leg.position.set(Math.cos(a) * 0.48, 0.16, Math.sin(a) * 0.48);
        leg.rotation.y = -a + Math.PI / 2;
        leg.rotation.x = 0.35;
        grp.add(leg);
      }
      const laserRing = new THREE.Mesh(
        new THREE.RingGeometry(5.6, 5.9, 36),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
      );
      laserRing.rotation.x = -Math.PI / 2;
      laserRing.position.y = 0.09;
      grp.add(laserRing);
      grp.userData.pulseRing = laserRing;
    } else if (kind === 'deploy_trap' && agentId === 'veto') {
      const pod = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.46, 1),
        new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: 0x7c3aed, emissiveIntensity: 0.85, roughness: 0.25 })
      );
      pod.position.y = 0.32;
      grp.add(pod);
      const tendrilMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.78 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tendril = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 2.4), tendrilMat);
        tendril.position.set(Math.cos(a) * 1.2, 0.08, Math.sin(a) * 1.2);
        tendril.rotation.y = -a + Math.PI / 2;
        grp.add(tendril);
      }
      const webRing = new THREE.Mesh(
        new THREE.RingGeometry(4.4, 4.8, 32),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthWrite: false })
      );
      webRing.rotation.x = -Math.PI / 2;
      webRing.position.y = 0.08;
      grp.add(webRing);
      grp.userData.spinMesh = pod;
    } else if (kind === 'deploy_trap' && agentId === 'deadlock') {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.54, 0.20, 12),
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.28 })
      );
      disc.position.y = 0.12;
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      core.position.y = 0.24;
      const scanArc = new THREE.Mesh(
        new THREE.RingGeometry(5.6, 5.95, 36),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false })
      );
      scanArc.rotation.x = -Math.PI / 2;
      scanArc.position.y = 0.08;
      grp.add(disc, core, scanArc);
      grp.userData.pulseRing = scanArc;
    } else {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 0.24, 12), new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7 }));
      pad.position.y = 0.12;
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), new THREE.MeshBasicMaterial({ color }));
      core.position.y = 0.42;
      grp.add(pad, core);
    }
    return grp;
  }

  spawnImpactBurst(x, y, z, radius, element, color, duration = 0.55) {
    // 1. Expanding ground shockwave ring
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(1.8, radius * 1.9), Math.max(1.8, radius * 1.9)),
      new THREE.MeshBasicMaterial({ map: this.tex.runeRing, color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, Math.max(0.08, y + 0.08), z);
    this.scene.add(ring);
    this.effects.push({ mesh: ring, age: 0, duration, expand: 0.55 });

    // 2. Central additive flash core
    const flash = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.tex.softGlow, color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    flash.position.set(x, Math.max(0.6, y + 0.5), z);
    const fs = Math.max(1.6, radius * 0.9);
    flash.scale.set(fs, fs, fs);
    this.scene.add(flash);
    this.effects.push({ mesh: flash, age: 0, duration: duration * 0.65, expand: 0.9 });

    // 3. Elemental burst particles
    const count = Math.min(22, Math.max(10, Math.round(radius * 3)));
    const isFire = element === 'fire' || element === 'ordnance';
    const isIce = element === 'ice';
    const isPoison = element === 'poison';
    const map = isFire ? this.tex.flame : isIce ? this.tex.frost : isPoison ? this.tex.smoke : element === 'electric' ? this.tex.lightning : this.tex.softGlow;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (0.35 + Math.random() * 0.75) * Math.max(3.5, radius * 1.4);
      this._addParticle({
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
        color,
        map,
        opacity: 0.92,
        duration: duration * (0.75 + Math.random() * 0.45),
        additive: element !== 'shadow',
      });
    }
  }

  spawnElementalBeam(start, end, element, color, radius = 0.22, duration = 0.32) {
    const diff = new THREE.Vector3().subVectors(end, start);
    const len = diff.length();
    if (len < 0.1) return;

    const grp = new THREE.Group();
    const geoCore = new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, len, 8);
    geoCore.translate(0, len / 2, 0);
    geoCore.rotateX(Math.PI / 2);
    const core = new THREE.Mesh(
      geoCore,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );

    const geoOuter = new THREE.CylinderGeometry(radius, radius, len, 8);
    geoOuter.translate(0, len / 2, 0);
    geoOuter.rotateX(Math.PI / 2);
    const outer = new THREE.Mesh(
      geoOuter,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    grp.add(outer, core);

    // Jagged lightning envelope when electric or beam width is large
    if (element === 'electric' || radius >= 0.28) {
      const helix = new THREE.Mesh(
        geoOuter,
        new THREE.MeshBasicMaterial({ map: this.tex.lightning, color, transparent: true, opacity: 0.78, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      helix.scale.set(1.8, 1.8, 1);
      grp.add(helix);
    }

    grp.position.copy(start);
    grp.lookAt(end);
    this.scene.add(grp);
    this.effects.push({ mesh: grp, age: 0, duration, expand: 0 });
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

  spawnSkyMissile(targetX, targetZ, color, delay, radius, onImpact) {
    const beacon = this.createLandingReticle(targetX, targetZ, radius, color);
    const rocket = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.2, 8), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    body.rotation.x = Math.PI;
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.tex.flame, color: 0xf97316, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    glow.position.y = 1.4;
    glow.scale.set(1.8, 2.4, 1.8);
    rocket.add(body, glow);
    rocket.position.set(targetX, 38, targetZ);
    rocket.visible = false;
    this.scene.add(rocket);

    this.missiles.push({
      targetX, targetZ,
      color,
      delay,
      flightDur: 0.34,
      elapsed: 0,
      rocket,
      beacon,
      radius,
      onImpact,
    });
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
    // 1. Update animated barriers/zones
    for (let i = this.animatedObjects.length - 1; i >= 0; i--) {
      const grp = this.animatedObjects[i];
      if (!grp.parent) {
        this.animatedObjects.splice(i, 1);
        continue;
      }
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
      if (grp.userData.orbitRings) {
        for (let k = 0; k < grp.userData.orbitRings.length; k++) {
          grp.userData.orbitRings[k].rotation.z += dt * (k === 0 ? 7.5 : -6.2);
          grp.userData.orbitRings[k].rotation.x += dt * 2.4;
        }
      }
    }

    // 2. Update sky missiles (Tejo Guided Salvo & Armageddon)
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.elapsed += dt;
      const tFlight = m.elapsed - m.delay;
      if (tFlight >= 0 && tFlight < m.flightDur) {
        m.rocket.visible = true;
        const p = tFlight / m.flightDur;
        m.rocket.position.y = 38 * (1 - p);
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

  spawnBlackShockwave(x, z, radius = 22) {
    const grp = new THREE.Group();
    grp.position.set(x, 0.16, z);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.0, 48),
      new THREE.MeshBasicMaterial({ color: 0x050508, transparent: true, opacity: 0.94, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(radius * 0.18);
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1.0, 1.0, 2.8, 36, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x09090f, transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthWrite: false })
    );
    wall.position.y = 1.4;
    wall.scale.set(radius * 0.18, 1, radius * 0.18);
    grp.add(ring, wall);
    this.scene.add(grp);
    this.effects.push({ mesh: grp, age: 0, duration: 0.85, expand: 4.8 });
  }

  spawnRedTripleClawSlash(pos, yaw, range = 6.2) {
    return this.spawnWhiteTripleClawSlash(pos, yaw, range);
  }

  spawnWhiteTripleClawSlash(pos, yaw, range = 9.0) {
    const grp = new THREE.Group();
    const ux = -Math.sin(yaw);
    const uz = -Math.cos(yaw);
    grp.position.set(pos.x + ux * 1.35, pos.y + 1.25, pos.z + uz * 1.35);
    grp.rotation.y = yaw;

    // 3 jagged crimson-red claw slashes with dripping blood streaks
    const clawShape = new THREE.Shape();
    const len = Math.max(2.6, range * 0.65);
    clawShape.moveTo(-len * 0.48, -0.04);
    clawShape.lineTo(-len * 0.22, 0.12);
    clawShape.lineTo(-len * 0.08, 0.08);
    clawShape.lineTo(len * 0.12, 0.16);
    clawShape.lineTo(len * 0.34, 0.10);
    clawShape.lineTo(len * 0.52, 0.0);
    clawShape.lineTo(len * 0.30, -0.09);
    clawShape.lineTo(len * 0.06, -0.14);
    clawShape.lineTo(-len * 0.18, -0.07);
    clawShape.lineTo(-len * 0.48, -0.04);
    const slashGeo = new THREE.ShapeGeometry(clawShape);
    const slashCols = [0x991b1b, 0xdc2626, 0xb91c1c];

    for (let i = -1; i <= 1; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: slashCols[i + 1],
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const slash = new THREE.Mesh(slashGeo, mat);
      slash.position.set(i * 0.42, i * 0.34, -range * 0.28);
      slash.rotation.y = Math.PI * 0.18;
      slash.rotation.z = 0.64;
      grp.add(slash);

      // Vertical blood drip streaks hanging from the lower edge
      const drip = new THREE.Mesh(
        new THREE.PlaneGeometry(0.11, 0.85 + (i + 1) * 0.22),
        mat
      );
      drip.position.set(i * 0.42 - 0.55, i * 0.34 - 0.55, -range * 0.28);
      grp.add(drip);
    }

    this.scene.add(grp);
    this.effects.push({ mesh: grp, age: 0, duration: 0.38, expand: 0.55 });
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

  spawnKayoShockwavePulse(x, z, radius = 15.0) {
    const grp = new THREE.Group();
    grp.position.set(x, 0.15, z);

    // Sweeping outer ground ring expanding from 0.25 to full 15m radius
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1.0, 48),
      new THREE.MeshBasicMaterial({
        color: 0x818cf8,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(radius * 0.18);

    // Vertical translucent cyan-violet cyber pulse wall sweeping outward
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1.0, 1.0, 2.6, 36, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    wall.position.y = 1.2;
    wall.scale.set(radius * 0.18, 1, radius * 0.18);

    grp.add(ring, wall);
    this.scene.add(grp);
    this.effects.push({ mesh: grp, age: 0, duration: 0.85, expand: 4.8 });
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

    pivot.add(carpet, bar, sideL, sideR);
    pivot.scale.z = 0.02;
    this.scene.add(pivot);
    this.effects.push({ mesh: pivot, age: 0, duration: 1.0, sweepZ: true });
  }

  spawnRazeUltExplosion(x, z, radius = 8.5) {
    // 1. Expanding fiery dome + shockwave ring showing the full 8.5m blast radius
    const grp = new THREE.Group();
    grp.position.set(x, 0.15, z);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.85, radius, 48),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;

    const fillDisc = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 40),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    fillDisc.rotation.x = -Math.PI / 2;

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.55, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    grp.add(ring, fillDisc, dome);
    this.scene.add(grp);
    this.effects.push({ mesh: grp, age: 0, duration: 0.72, expand: 0.25 });

    // 2. Central fireball burst particles
    this.spawnImpactBurst(x, 0.6, z, radius * 0.85, 'fire', 0xf97316, 0.75);
  }

  createDeadlockBarrierMesh(width = 14, height = 5.0) {
    const grp = new THREE.Group();
    const content = new THREE.Group();
    grp.add(content);

    const matMetal = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.78, roughness: 0.28 });
    const matWire = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const matPanel = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Central projector disc + left/right pylons
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 0.35, 14), matMetal);
    hub.position.y = 0.18;
    content.add(hub);
    for (const sx of [-width * 0.5, 0, width * 0.5]) {
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, height, 10), matMetal);
      pylon.position.set(sx, height * 0.5, 0);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), matWire);
      cap.position.set(sx, height, 0);
      content.add(pylon, cap);
    }

    // Translucent nanowire shield + diagonal X-mesh beams
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), matPanel);
    panel.position.y = height * 0.5;
    content.add(panel);
    const diagLen = Math.hypot(width * 0.5, height);
    const diagAng = Math.atan2(height, width * 0.5);
    for (const side of [-1, 1]) {
      for (const sgn of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.14, 0.14), matWire);
        beam.position.set(side * width * 0.25, height * 0.5, 0);
        beam.rotation.z = sgn * diagAng;
        content.add(beam);
      }
    }
    return grp;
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
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshBasicMaterial({ color: 0xc026d3, transparent: true, opacity: 0.32, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sphere.userData.baseOp = 0.32;
    sphere.position.set(x, 0.05, z);
    this.scene.add(sphere);
    this.effects.push({ mesh: sphere, age: 0, duration, expand: 0 });
  }

  spawnBreachFaultLine(ox, oz, ux, uz, range = 26, width = 3.8, color = 0xea580c) {
    const count = 8;
    const yaw = Math.atan2(ux, uz);
    for (let i = 0; i < count; i++) {
      const d = (i + 0.5) * (range / count);
      const px = ox + ux * d;
      const pz = oz + uz * d;
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(width, (range / count) * 0.92),
        new THREE.MeshBasicMaterial({ map: this.tex.magmaPool, color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
      );
      plate.userData.baseOp = 0.9;
      plate.rotation.order = 'YXZ';
      plate.rotation.y = yaw;
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(px, 0.14, pz);
      this.scene.add(plate);
      this.effects.push({ mesh: plate, age: -i * 0.03, duration: 0.75, expand: 0.15 });
    }
  }

  spawnBreachRollingThunder(ox, oz, ux, uz, range = 32, width = 24, color = 0xfacc15, opts = {}) {
    const waves = 5;
    const yaw = Math.atan2(ux, uz);
    const speed = 26;
    const totalDur = Math.max(0.8, range / speed);
    const isNightfall = opts.style === 'fade_nightfall';
    const poolTex = isNightfall ? this.tex.nightmarePool : this.tex.magmaPool;
    const poolColor = isNightfall ? 0xffffff : (opts.poolColor ?? 0xf97316);
    for (let i = 0; i < waves; i++) {
      const crest = new THREE.Group();
      const waveBox = new THREE.Mesh(
        new THREE.BoxGeometry(width, 1.35, 1.6),
        new THREE.MeshBasicMaterial({
          color: isNightfall ? 0x7e22ce : color,
          transparent: true,
          opacity: isNightfall ? 0.56 : 0.62,
          depthWrite: false,
        })
      );
      waveBox.userData.baseOp = isNightfall ? 0.56 : 0.62;
      waveBox.position.y = 0.68;
      if (isNightfall) {
        const crimsonCore = new THREE.Mesh(
          new THREE.BoxGeometry(width * 0.98, 0.58, 0.85),
          new THREE.MeshBasicMaterial({
            color: opts.secondaryColor ?? 0xef4444,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
          })
        );
        crimsonCore.userData.baseOp = 0.72;
        crimsonCore.position.y = 0.36;
        crest.add(crimsonCore);
      }
      const dustRing = new THREE.Mesh(
        new THREE.PlaneGeometry(width, 2.8),
        new THREE.MeshBasicMaterial({ map: poolTex, color: poolColor, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
      );
      dustRing.userData.baseOp = 0.85;
      dustRing.rotation.x = -Math.PI / 2;
      dustRing.position.y = 0.12;
      crest.add(waveBox, dustRing);
      crest.rotation.y = yaw;
      const delay = i * 0.14;
      crest.position.set(ox, 0, oz);
      crest.visible = false;
      this.scene.add(crest);
      this.effects.push({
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
  }

  spawnHarborCascadeWave(ox, oz, ux, uz, width = 5.5, range = 22, duration = 1.2) {
    const yaw = Math.atan2(ux, uz);
    const grp = new THREE.Group();
    const wTex = this._makeAgentWallTexture('harbor', 'water', 0x06b6d4).clone();
    wTex.needsUpdate = true;
    const curtain = new THREE.Mesh(
      new THREE.PlaneGeometry(width, 3.6),
      new THREE.MeshBasicMaterial({ map: wTex, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false })
    );
    curtain.userData.baseOp = 0.88;
    curtain.position.y = 1.8;
    const foam = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.35, 0.55),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.92, depthWrite: false })
    );
    foam.userData.baseOp = 0.92;
    foam.position.y = 3.55;
    grp.add(curtain, foam);
    grp.position.set(ox, 0, oz);
    grp.rotation.y = yaw;
    this.scene.add(grp);
    this.effects.push({
      mesh: grp,
      age: 0,
      duration,
      onUpdate: (e) => {
        const p = Math.min(1, Math.max(0, e.age / e.duration));
        e.mesh.position.set(ox + ux * (range * p), 0, oz + uz * (range * p));
      },
    });
  }

  spawnOmenParanoia(ox, oz, ux, uz, range = 10, radius = 2.5, duration = 0.55) {
    const grp = new THREE.Group();
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.45, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x1e1b4b, emissive: 0x4f46e5, emissiveIntensity: 1.0, transparent: true, opacity: 0.92 })
    );
    orb.userData.baseOp = 0.92;
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.72, 0.14, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x312e81, transparent: true, opacity: 0.85 })
    );
    ring1.userData.baseOp = 0.85;
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.95, 0.10, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.7 })
    );
    ring2.userData.baseOp = 0.7;
    ring2.rotation.y = Math.PI * 0.25;
    grp.add(orb, ring1, ring2);
    grp.position.set(ox, 1.35, oz);
    grp.rotation.y = Math.atan2(ux, uz);
    this.scene.add(grp);
    this.effects.push({
      mesh: grp,
      age: 0,
      duration,
      onUpdate: (e, dt) => {
        const p = Math.min(1, Math.max(0, e.age / e.duration));
        e.mesh.position.set(ox + ux * (range * p), 1.35, oz + uz * (range * p));
        ring1.rotation.z += dt * 7;
        ring2.rotation.z -= dt * 9;
      },
    });
  }

  spawnNeonRelayBolt(x, z, radius = 4.5, color = 0x22d3ee) {
    for (const off of [-1.4, 1.4]) {
      const shock = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.35, radius * 0.78, 28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      shock.userData.baseOp = 0.9;
      shock.rotation.x = -Math.PI / 2;
      shock.position.set(x + off, 0.14, z - off * 0.7);
      this.scene.add(shock);
      this.effects.push({ mesh: shock, age: 0, duration: 0.55, expand: 0.55 });
    }
  }

  spawnKayoSonarPulse(x, z, radius = 11, duration = 5.0, color = 0x3b82f6) {
    const pulses = 4;
    for (let i = 0; i < pulses; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 0.75, 36),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.userData.baseOp = 0.85;
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.15, z);
      ring.visible = false;
      this.scene.add(ring);
      const delay = i * (duration / pulses);
      this.effects.push({
        mesh: ring,
        age: -delay,
        duration: 1.15,
        onUpdate: (e) => {
          if (e.age < 0) return;
          e.mesh.visible = true;
          const p = Math.min(1, e.age / e.duration);
          e.mesh.scale.setScalar(1 + p * (radius / 0.65));
        },
      });
    }
  }

  spawnInkTethers(cx, cz, targets = [], color = 0x1e1b4b, duration = 2.0) {
    for (const t of targets) {
      this.spawnElementalBeam(
        new THREE.Vector3(cx, 0.65, cz),
        new THREE.Vector3(t.pos.x, 1.0, t.pos.z),
        'shadow',
        color,
        0.12,
        duration
      );
    }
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
    const portalYaw = Math.atan2(toX - fromX, toZ - fromZ);
    const spawnRiftPortal = (x, z, isArrival) => {
      const grp = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: isArrival ? 0x1d4ed8 : 0x0f172a,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      coreMat.userData = {};
      const core = new THREE.Mesh(new THREE.CircleGeometry(0.85, 24), coreMat);
      core.userData.baseOp = 0.9;
      core.scale.set(0.62, 1.45, 1);
      core.position.y = 1.15;

      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.08, 8, 28),
        new THREE.MeshBasicMaterial({
          color: isArrival ? 0x38bdf8 : color,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      rim.userData.baseOp = 0.95;
      rim.scale.set(0.66, 1.48, 1);
      rim.position.y = 1.15;

      const rimCross = new THREE.Mesh(
        new THREE.TorusGeometry(0.92, 0.055, 8, 24),
        new THREE.MeshBasicMaterial({
          color: isArrival ? 0x60a5fa : color,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      rimCross.userData.baseOp = 0.78;
      rimCross.scale.set(0.62, 1.42, 1);
      rimCross.rotation.y = Math.PI / 2;
      rimCross.position.y = 1.15;

      const accent = new THREE.Mesh(
        new THREE.TorusGeometry(1.12, 0.045, 6, 20),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      accent.userData.baseOp = 0.88;
      accent.scale.set(0.75, 1.35, 1);
      accent.rotation.z = 0.45;
      accent.position.y = 1.15;

      const groundRing = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1.45, 32),
        new THREE.MeshBasicMaterial({
          color: isArrival ? 0x38bdf8 : color,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      groundRing.userData.baseOp = 0.9;
      groundRing.rotation.x = -Math.PI / 2;
      groundRing.position.y = 0.12;

      grp.add(core, rim, rimCross, accent, groundRing);
      grp.rotation.y = portalYaw;
      grp.position.set(x, 0, z);
      this.scene.add(grp);
      const dur = isArrival ? 0.56 : 0.48;
      this.effects.push({
        mesh: grp,
        age: 0,
        duration: dur,
        onUpdate: (e, dt) => {
          const p = Math.min(1, e.age / e.duration);
          const sc = isArrival ? (1.25 - p * 0.4) : (1.0 - p * 0.55);
          core.scale.set(0.62 * sc, 1.45 * sc, 1);
          rim.rotation.z += dt * (isArrival ? -5.5 : 5.5);
          rimCross.rotation.x += dt * (isArrival ? 5.0 : -5.0);
          accent.rotation.z -= dt * 7.0;
          groundRing.scale.setScalar(1 + p * (isArrival ? 1.4 : 0.9));
        },
      });
    };

    // 1. Departure burst & rift at old position
    spawnRiftPortal(fromX, fromZ, false);
    this.spawnImpactBurst(fromX, 0.35, fromZ, 2.8, 'cosmic', color, 0.48);

    // 2. Arrival burst & rift at new position
    spawnRiftPortal(toX, toZ, true);
    this.spawnImpactBurst(toX, 0.35, toZ, 3.4, 'cosmic', 0x38bdf8, 0.58);

    // 3. Tether / dimensional streak between departure & arrival
    const dist = Math.hypot(toX - fromX, toZ - fromZ);
    if (dist > 0.25) {
      const startVec = new THREE.Vector3(fromX, 1.15, fromZ);
      const endVec = new THREE.Vector3(toX, 1.15, toZ);
      this.spawnElementalBeam(startVec, endVec, 'electric', color, 0.22, 0.38);
      this.spawnElementalBeam(startVec, endVec, 'cosmic', 0x38bdf8, 0.10, 0.32);

      const segs = Math.min(20, Math.max(5, Math.round(dist * 0.6)));
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        this._addParticle({
          x: fromX + (toX - fromX) * t + (Math.random() - 0.5) * 0.35,
          y: 1.05 + (Math.random() - 0.5) * 0.55,
          z: fromZ + (toZ - fromZ) * t + (Math.random() - 0.5) * 0.35,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 0.6 + Math.random() * 1.2,
          vz: (Math.random() - 0.5) * 1.4,
          size: 0.65,
          endSize: 0.08,
          color: i % 3 === 0 ? 0xf97316 : 0x38bdf8,
          map: this.tex.lightning,
          opacity: 0.92,
          duration: 0.36 + Math.random() * 0.14,
          gravity: 0.4,
        });
      }
    }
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

  spawnSkyeHealTether(fromPos, toPos) {
    const start = new THREE.Vector3(fromPos.x, (fromPos.y || 0) + 1.15, fromPos.z);
    const end = new THREE.Vector3(toPos.x, (toPos.y || 0) + 1.15, toPos.z);
    this.spawnElementalBeam(start, end, 'nature', 0x4ade80, 0.11, 0.28);
    this.spawnImpactBurst(toPos.x, (toPos.y || 0) + 0.35, toPos.z, 1.35, 'heal', 0x86efac, 0.34);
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
