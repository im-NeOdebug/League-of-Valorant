import base64
import os
import sys
import tempfile
import time
import unittest
import urllib.request

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(TESTS_DIR)
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from tests.test_browser_e2e import (
    EdgeBrowserSession,
    ServerProcess,
    find_edge_executable,
)


class TestGameplayUpdates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        edge = find_edge_executable()
        if not edge:
            raise unittest.SkipTest("Microsoft Edge (msedge.exe) not found")

        cls.srv = None
        env_url = os.environ.get("LOV_E2E_URL", "").strip().rstrip("/")
        if env_url:
            cls.base_url = env_url
        else:
            live_ok = False
            try:
                with urllib.request.urlopen("http://127.0.0.1:8080/healthz", timeout=1.5) as r:
                    live_ok = r.status == 200 and r.read() == b"ok"
            except Exception:
                live_ok = False
            if live_ok:
                cls.base_url = "http://127.0.0.1:8080"
            else:
                cls.srv = ServerProcess()
                cls.srv.start()
                cls.base_url = f"http://127.0.0.1:{cls.srv.port}"

        env_shot_dir = os.environ.get("LOV_GAMEPLAY_SCREENSHOT_DIR", "").strip()
        if env_shot_dir:
            os.makedirs(env_shot_dir, exist_ok=True)
            cls.screenshot_dir = env_shot_dir
            cls._tmp_shot_dir = None
        else:
            cls._tmp_shot_dir = tempfile.TemporaryDirectory(prefix="lov_gp_shots_")
            cls.screenshot_dir = cls._tmp_shot_dir.name

        cls.edge = EdgeBrowserSession(edge)
        cls.edge.start()

    @classmethod
    def tearDownClass(cls):
        if hasattr(cls, "edge"):
            cls.edge.stop()
        if cls.srv is not None:
            cls.srv.stop()
        if cls._tmp_shot_dir is not None:
            cls._tmp_shot_dir.cleanup()

    def setUp(self):
        self._contexts = []
        self._pages = []

    def tearDown(self):
        for p in self._pages:
            self.edge.close_page(p)
        for c in self._contexts:
            self.edge.dispose_context(c)

    def _open_tracked_page(self, width=1280, height=720):
        ctx_id = self.edge.create_context()
        self._contexts.append(ctx_id)
        page = self.edge.open_page(ctx_id)
        self._pages.append(page)
        page.call("Network.enable")
        page.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False},
        )
        return page

    def _assert_clean_page(self, page, label):
        self.assertEqual(page.console_errors, [], f"{label} console_errors: {page.console_errors}")
        self.assertEqual(page.page_errors, [], f"{label} page_errors: {page.page_errors}")
        failed_http = []
        req_urls = {}
        for ev in page.events:
            m = ev.get("method")
            p = ev.get("params", {})
            if m == "Network.requestWillBeSent":
                req_urls[p.get("requestId")] = p.get("request", {}).get("url", "")
            elif m == "Network.responseReceived":
                resp = p.get("response", {})
                status = resp.get("status", 200)
                url = resp.get("url", "")
                if status >= 400 and not url.endswith("/favicon.ico"):
                    failed_http.append((status, url))
            elif m == "Network.loadingFailed":
                rid = p.get("requestId")
                url = req_urls.get(rid, "")
                err_txt = p.get("errorText", "")
                if err_txt != "net::ERR_ABORTED" and not url.endswith("/favicon.ico"):
                    failed_http.append((err_txt, url))
        self.assertEqual(failed_http, [], f"{label} failed HTTP loads: {failed_http}")

    def _save_screenshot(self, page, filename):
        res = page.call("Page.captureScreenshot", {"format": "png"}, timeout=20.0)
        png_bytes = base64.b64decode(res["data"])
        out_path = os.path.join(self.screenshot_dir, filename)
        with open(out_path, "wb") as f:
            f.write(png_bytes)
        self.assertGreater(os.path.getsize(out_path), 1000, f"Empty screenshot: {out_path}")
        return out_path

    def _launch_mode(self, page, mode_btn_selector, tester_name):
        page.navigate(f"{self.base_url}/")
        page.wait_for_js("document.getElementById('home-player-name') !== null")
        page.set_input_value("#home-player-name", tester_name)
        page.click(mode_btn_selector)
        page.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        page.click("#btn-start-match")
        page.wait_for_js(
            "document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true",
            timeout=60.0,
        )
        page.wait_for_js(
            "document.getElementById('map-loading-pill')?.classList.contains('hidden') === true",
            timeout=60.0,
        )

    # ==================== R1: AoE Damage Circular Floor Effects ====================
    def test_01_r1_aoe_floor_effects_no_square_plane(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "R1AoeTester")

        res = page.eval_js(
            """(async () => {
                const zn = await import('/js/engine/vfx_zones.js');
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;
                g.running = false;
                abSys.clearAll();

                const zoneSpecs = [
                    { name: 'kj_lockdown', elem: 'electric', col: 0xa855f7, opts: { pulseStyle: 'kj_lockdown', agentId: 'killjoy' } },
                    { name: 'kj_swarm', elem: 'electric', col: 0xfacc15, opts: { pulseStyle: 'kj_swarm', agentId: 'killjoy' } },
                    { name: 'kayo_frag', elem: 'electric', col: 0x3b82f6, opts: { pulseStyle: 'kayo_frag', agentId: 'kayo' } },
                    { name: 'fade_seize', elem: 'shadow', col: 0x4f46e5, opts: { pulseStyle: 'fade_seize', agentId: 'fade' } },
                    { name: 'miks_grenade', elem: 'electric', col: 0x22d3ee, opts: { pulseStyle: 'miks_grenade', agentId: 'miks', slotKey: 'C' } },
                    { name: 'chamber_gold', elem: 'cosmic', col: 0xfacc15, opts: { pulseStyle: 'chamber_gold', agentId: 'chamber' } },
                    { name: 'astra_well', elem: 'cosmic', col: 0x9333ea, opts: { pulseStyle: 'astra_well', agentId: 'astra' } },
                    { name: 'waylay_saturate', elem: 'wind', col: 0xfef08a, opts: { pulseStyle: 'waylay_saturate', agentId: 'waylay' } },
                    { name: 'deadlock_gravnet', elem: 'electric', col: 0x38bdf8, opts: { pulseStyle: 'deadlock_gravnet', agentId: 'deadlock' } },
                    { name: 'sage_slow', elem: 'ice', col: 0x5eead4, opts: { pulseStyle: 'sage_slow', agentId: 'sage' } },
                    { name: 'brim_molly', elem: 'fire', col: 0xef4444, opts: { pulseStyle: 'brim_molly', agentId: 'brimstone' } },
                    { name: 'phoenix_molly', elem: 'fire', col: 0xea580c, opts: { pulseStyle: 'phoenix_molly', agentId: 'phoenix' } },
                    { name: 'viper_molly', elem: 'poison', col: 0x84cc16, opts: { pulseStyle: 'viper_molly', agentId: 'viper' } },
                    { name: 'gekko_mosh', elem: 'poison', col: 0x84cc16, opts: { pulseStyle: 'gekko_mosh', agentId: 'gekko' } },
                    { name: 'tejo_salvo', elem: 'ordnance', col: 0xf97316, opts: { pulseStyle: 'tejo_salvo', agentId: 'tejo' } },
                    { name: 'brim_ult', elem: 'fire', col: 0xf97316, opts: { pulseStyle: 'brim_ult', agentId: 'brimstone' } },
                    { name: 'harbor_ult', elem: 'water', col: 0x06b6d4, opts: { pulseStyle: 'harbor_ult', agentId: 'harbor' } },
                ];

                const inspectCircularObj = (label, root) => {
                    const planeHits = [];
                    let circleCount = 0;
                    let ringCount = 0;
                    root.traverse((o) => {
                        if (!o.isMesh || !o.geometry) return;
                        const gt = o.geometry.type;
                        // Check horizontal floor quads (rotated -PI/2 around X to lie on ground)
                        const isHorizontalFloor = Math.abs((o.rotation?.x || 0) + Math.PI / 2) < 0.15;
                        if (gt === 'PlaneGeometry' && isHorizontalFloor) {
                            planeHits.push(o.name || o.material?.name || gt);
                        } else if (gt === 'CircleGeometry') {
                            circleCount++;
                        } else if (gt === 'RingGeometry') {
                            ringCount++;
                        }
                    });
                    return { label, planeHits, circleCount, ringCount };
                };

                const reports = [];
                for (const sp of zoneSpecs) {
                    const zm = vfx.createElementalZone(sp.elem, 5.5, sp.col, sp.opts);
                    reports.push(inspectCircularObj(sp.name, zm));
                    abSys._disposeObject(zm);
                }

                // Chamber slow field direct builder
                const chSlow = vfx.createChamberSlowField(5.5, 0xfacc15);
                reports.push(inspectCircularObj('chamber_slow_direct', chSlow));
                abSys._disposeObject(chSlow);

                // trap_trigger variants
                for (const aid of ['chamber', 'veto', 'deadlock']) {
                    const tb = zn.buildTrapTriggerBurstVfx(aid, 0, 0, 5.5, 0xfacc15);
                    reports.push(inspectCircularObj(`trap_trigger_${aid}`, tb.mesh));
                    abSys._disposeObject(tb.mesh);
                }

                // Impact bursts (circular rune ring)
                for (const [lbl, el, st] of [
                    ['impact_fire', 'fire', null],
                    ['impact_ice', 'ice', null],
                    ['impact_raze_cluster', 'fire', 'raze_cluster'],
                ]) {
                    const ib = zn.buildImpactBurstVfx(0, 0, 0, 4.5, el, 0xf97316, 0.5, st ? { style: st } : {});
                    reports.push(inspectCircularObj(lbl, ib.mesh));
                    abSys._disposeObject(ib.mesh);
                }

                // vfx.createLandingReticle
                const ret = vfx.createLandingReticle(0, 0, 4.5, 0xf97316);
                reports.push(inspectCircularObj('landing_reticle', ret));
                const reticleGeoType = ret.geometry?.type || null;
                abSys._disposeObject(ret);

                // Rectangular corridor builders must still exist and build cleanly
                const fault = zn.buildBreachFaultLineVfx(0, 8, 0, -1, 24, 3.8, 0xea580c);
                const rolling = zn.buildBreachRollingThunderVfx(0, 8, 0, -1, 28, 20, 0xfacc15);
                const armageddon = zn.buildTejoArmageddonCorridorVfx(0, 8, 0, -1, 32, 7.0, 5, 0xef4444);
                const corridorOk = fault.length === 8 && rolling.length === 5 && !!armageddon.mesh;
                for (const e of fault) abSys._disposeObject(e.mesh);
                for (const e of rolling) abSys._disposeObject(e.mesh);
                abSys._disposeObject(armageddon.mesh);

                // Render representative circular zones in scene to confirm zero WebGL errors
                const sample = vfx.createElementalZone('electric', 5.5, 0xa855f7, { pulseStyle: 'kj_lockdown', agentId: 'killjoy' });
                sample.position.set(0, 0, -4);
                g.scene.add(sample);
                g.camera.position.set(0, 7.5, 8.0);
                g.camera.lookAt(0, 0, -4);
                g.renderer.render(g.scene, g.camera);
                abSys._disposeObject(sample);

                return { reports, reticleGeoType, corridorOk };
            })()""",
            await_promise=True,
        )

        self.assertEqual(res["reticleGeoType"], "CircleGeometry", f"createLandingReticle must use CircleGeometry, got {res['reticleGeoType']}")
        self.assertTrue(res["corridorOk"], "Rectangular corridor builders (Breach/Tejo X) must remain intact")
        for rep in res["reports"]:
            self.assertEqual(
                rep["planeHits"],
                [],
                f"Circular AoE builder '{rep['label']}' still contains PlaneGeometry square quad(s): {rep['planeHits']}",
            )
            self.assertGreaterEqual(
                rep["circleCount"],
                1,
                f"Circular AoE builder '{rep['label']}' expected at least 1 CircleGeometry floor disc, got {rep}",
            )
        self._assert_clean_page(page, "r1_aoe_floor")

    # ==================== R2: Reyna E Non-Ult vs Ult ====================
    def test_02_r2_reyna_e_non_ult_purple_stream_and_untargetable(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-bot", "R2ReynaTester")

        res = page.eval_js(
            """(async () => {
                const THREE = await import('three');
                const { AGENT_MAP } = await import('/js/config/agents.js');
                const { createChampionMesh, animateChampionMesh } = await import('/js/engine/models.js');
                const { recalcStats } = await import('/js/engine/stats.js');
                const g = window.__lovGame;
                const abSys = g.abilities;
                g.running = false;
                abSys.clearAll();

                // Pick a real blue champion and a real red champion from 5v5 bot match
                const blueChamp = g.champions.find(c => c.team === 'blue' && !c.isLocalPlayer);
                const redChamp = g.champions.find(c => c.team === 'red');
                const lp = g.localPlayer;

                // Convert blueChamp to Reyna for testing both local/team and non-local 3rd-person stream rendering
                const swapToAgent = (c, agentId) => {
                    const ag = AGENT_MAP[agentId];
                    c.agent = ag;
                    c.skillRanks = { C: 1, Q: 1, E: 1, X: 1 };
                    c.cooldowns = {};
                    c.abilityCharges = {};
                    g.scene.remove(c.mesh);
                    c.mesh = createChampionMesh(ag, c.team);
                    c.mesh.position.copy(c.pos);
                    g.scene.add(c.mesh);
                    recalcStats(c);
                    abSys.ensureCharges(c);
                    c.hp = c.maxHp;
                    c.mp = c.maxMp;
                };

                swapToAgent(blueChamp, 'reyna');
                swapToAgent(redChamp, 'sova');

                // Position lp (spectator on blue) & redChamp near blueChamp in mid lane
                lp.pos.set(0, 0, 14); lp.yaw = 0; lp.pitch = 0;
                blueChamp.pos.set(0, 0, 2); blueChamp.yaw = 0; blueChamp.alive = true;
                redChamp.pos.set(0, 0, -10); redChamp.yaw = Math.PI; redChamp.alive = true;
                blueChamp.reynaUltUntil = 0;
                blueChamp.skillStealthUntil = 0;
                blueChamp.invulnUntil = 0;
                blueChamp.reynaDismissUntil = 0;

                // Ensure a red turret (mid_1 on open mid lane), red minion, jungle camp, and homing seeker test targetability drop
                const redTurret = g.entities.turrets.find(t => t.id === 'r_mid_1' && t.alive)
                    || g.entities.turrets.find(t => t.team === 'red' && t.alive);
                if (redTurret) {
                    blueChamp.pos.set(redTurret.pos.x - 4, 0, redTurret.pos.z + 4);
                    redTurret.currentTarget = blueChamp;
                    redTurret.nextShot = 0;
                }
                g.entities.spawnWave();
                const redMinion = g.entities.minions.find(m => m.team === 'red' && m.alive);
                if (redMinion) {
                    redMinion.pos.set(blueChamp.pos.x + 3, 0, blueChamp.pos.z);
                    redMinion.aggroChamp = blueChamp;
                    redMinion.aggroChampUntil = g.time + 5;
                }
                const camp = g.entities.camps.find(c => c.type === 'red') || g.entities.camps[0];
                if (camp) {
                    camp.alive = true;
                    camp.hp = camp.maxHp;
                    camp.pos.set(camp.homeX, 0, camp.homeZ);
                    camp.aggroTarget = blueChamp;
                    camp.lastDamagedAt = g.time;
                    camp.resetting = false;
                }

                // Launch a homing Skye Seeker from redChamp toward blueChamp BEFORE Reyna casts E
                g._enemyTargetCacheFrame = -1;
                const targetsBefore = g.getEnemyTargets('red').includes(blueChamp);
                abSys.projectiles.push({
                    owner: redChamp, team: 'red', slotKey: 'X',
                    x: blueChamp.pos.x, y: 1.8, z: blueChamp.pos.z - 8,
                    vx: 0, vy: 0, vz: 10, dist: 0, maxRange: 60, speed: 18,
                    homingTarget: blueChamp, globalSeek: true, detectRange: 20,
                    isPet: true, petType: 'skye_seeker', flying: true,
                    hitSet: new Set(), radius: 4.5, dmg: 100, dmgType: 'magic',
                    element: 'nature', color: 0x84cc16,
                    mesh: new THREE.Group(),
                });
                const seekerProj = abSys.projectiles[abSys.projectiles.length - 1];
                g.scene.add(seekerProj.mesh);

                // 1. Cast NON-ULT Reyna E
                const castOk = abSys.castAbility(blueChamp, 'E', false, {});
                const nonUltInvulnUntil = blueChamp.invulnUntil || 0;
                const nonUltInvulnImmediate = !!blueChamp.invuln;
                const nonUltDismissUntil = blueChamp.reynaDismissUntil || 0;
                const nonUltStealthUntil = blueChamp.skillStealthUntil || 0;

                // Invalidate target cache and run 1 tick of abilities + entities + champions
                g._enemyTargetCacheFrame = -1;
                const targetsDuringNonUlt = g.getEnemyTargets('red').includes(blueChamp);
                const visibleToRedNonUlt = g.isUnitVisibleToTeam(blueChamp, 'red');

                // Put lp close to blueChamp on open mid lane so _updateChampions animates blueChamp cleanly
                lp.pos.set(blueChamp.pos.x - 5, 0, blueChamp.pos.z + 5);
                lp.yaw = -Math.PI / 4;
                g.time += 0.032;
                abSys.update(0.032);
                g.entities.update(0.032);
                g._updateChampions(0.032);

                const seekerDroppedLock = seekerProj.homingTarget === null;
                const turretDroppedLock = redTurret ? (redTurret.currentTarget !== blueChamp) : true;
                const minionDroppedLock = redMinion ? (redMinion.aggroChamp !== blueChamp) : true;
                const campDroppedLock = camp ? (camp.aggroTarget !== blueChamp) : true;

                // Inspect Reyna mesh visual state: body hidden, reynaStreamGrp visible
                const ud = blueChamp.mesh.userData;
                const nonUltMeshVisible = !!blueChamp.mesh.visible;
                const nonUltOccluded = !g.isPositionVisibleToLocalViewer(blueChamp.pos.x, blueChamp.pos.z, blueChamp.pos.y ?? 0);
                const nonUltBodyVisible = !!ud.body?.visible;
                const nonUltStreamExists = !!ud.reynaStreamGrp;
                const nonUltStreamVisible = !!ud.reynaStreamGrp?.visible;

                // Raycast from redChamp toward blueChamp must NOT hit untargetable Reyna
                const rayHit = g.raycastTargets(
                    'red',
                    new THREE.Vector3(blueChamp.pos.x, 1.4, blueChamp.pos.z - 6),
                    new THREE.Vector3(0, 0, 1),
                    15,
                    false
                );
                const rayHitReyna = rayHit?.target === blueChamp;

                // Expire non-ult Dismiss -> verify body returns and stream hides
                blueChamp.reynaDismissUntil = 0;
                blueChamp.invulnUntil = 0;
                g.time += 0.032;
                g._updateChampions(0.032);
                const postBodyVisible = !!ud.body?.visible;
                const postStreamVisible = !!ud.reynaStreamGrp?.visible;

                // 2. Cast ULT Reyna E (reynaUltUntil > now)
                blueChamp.cooldowns.E = 0;
                blueChamp.mp = blueChamp.maxMp;
                blueChamp.reynaUltUntil = g.time + 10.0;
                const castUltOk = abSys.castAbility(blueChamp, 'E', false, {});
                const ultStealthUntil = blueChamp.skillStealthUntil || 0;
                const ultInvulnUntil = blueChamp.invulnUntil || 0;
                const visibleToRedInUlt = g.isUnitVisibleToTeam(blueChamp, 'red');

                // Simulate enemy perspective on animateChampionMesh when in ult stealth (visible: false)
                animateChampionMesh(blueChamp.mesh, 0.016, {
                    alive: true,
                    moving: false,
                    agentId: 'reyna',
                    reynaStream: false,
                    visible: false,
                });
                const ultEnemyMeshVisible = !!blueChamp.mesh.visible;

                return {
                    now: g.time,
                    castOk,
                    targetsBefore,
                    targetsDuringNonUlt,
                    nonUltInvulnUntil,
                    nonUltInvulnImmediate,
                    nonUltDismissUntil,
                    nonUltStealthUntil,
                    visibleToRedNonUlt,
                    seekerDroppedLock,
                    turretDroppedLock,
                    minionDroppedLock,
                    campDroppedLock,
                    nonUltMeshVisible,
                    nonUltBodyVisible,
                    nonUltStreamExists,
                    nonUltStreamVisible,
                    rayHitReyna,
                    postBodyVisible,
                    postStreamVisible,
                    castUltOk,
                    ultStealthUntil,
                    ultInvulnUntil,
                    visibleToRedInUlt,
                    ultEnemyMeshVisible,
                };
            })()""",
            await_promise=True,
        )

        self.assertTrue(res["castOk"])
        self.assertTrue(res["targetsBefore"], "Reyna should be targetable before E")
        self.assertFalse(res["targetsDuringNonUlt"], "getEnemyTargets('red') must omit Reyna during E")
        self.assertGreater(res["nonUltInvulnUntil"], res["now"] - 0.1)
        self.assertTrue(res["nonUltInvulnImmediate"], "unit.invuln must be set true immediately on Reyna E")
        self.assertGreater(res["nonUltDismissUntil"], res["now"] - 0.1)
        self.assertLessEqual(res["nonUltStealthUntil"], res["now"], "Non-ult Reyna E must NOT set skillStealthUntil")
        self.assertTrue(res["visibleToRedNonUlt"], "Non-ult Reyna E must remain visible to enemies")
        self.assertTrue(res["seekerDroppedLock"], "Homing seeker must drop lock on Reyna during E")
        self.assertTrue(res["turretDroppedLock"], "Turret must drop lock on Reyna during E")
        self.assertTrue(res["minionDroppedLock"], "Minion must drop lock on Reyna during E")
        self.assertTrue(res["campDroppedLock"], "Jungle camp must drop lock on Reyna during E")
        self.assertTrue(res["nonUltMeshVisible"], "Non-ult Reyna mesh must remain visible")
        self.assertTrue(res["nonUltStreamExists"], "Reyna mesh must have reynaStreamGrp")
        self.assertFalse(res["nonUltBodyVisible"], "Non-ult Reyna E must hide champion body mesh")
        self.assertTrue(res["nonUltStreamVisible"], "Non-ult Reyna E must show purple light stream reynaStreamGrp")
        self.assertFalse(res["rayHitReyna"], "Hitscan raycast must not hit Reyna during E")
        self.assertTrue(res["postBodyVisible"], "Reyna body must reappear after E ends")
        self.assertFalse(res["postStreamVisible"], "reynaStreamGrp must hide after E ends")

        self.assertTrue(res["castUltOk"])
        self.assertGreater(res["ultStealthUntil"], res["now"])
        self.assertGreater(res["ultInvulnUntil"], res["now"])
        self.assertFalse(res["visibleToRedInUlt"], "Ult Reyna E must turn invisible to enemies")
        self.assertFalse(res["ultEnemyMeshVisible"])
        self._assert_clean_page(page, "r2_reyna_e")

    # ==================== R3: Sova X 1-Second Bow-Draw Delay ====================
    def test_03_r3_sova_x_bow_draw_delay_aim_rotation_and_bot_multishot(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "R3SovaTester")

        res = page.eval_js(
            """(() => {
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;
                g.running = false;
                abSys.clearAll();
                g.entities.clearDummies();

                // Spawn 2 dummies: dummyA at yaw=0 (0, -20), dummyB at rotated yaw (+0.6 rad)
                g.entities.spawnPracticeDummy(0, -20);
                const rotYaw = 0.6;
                const bx = -Math.sin(rotYaw) * 20;
                const bz = -Math.cos(rotYaw) * 20;
                g.entities.spawnPracticeDummy(bx, bz);
                const [dummyA, dummyB] = g.entities.dummies;
                dummyA.hp = 10000; dummyA.maxHp = 10000;
                dummyB.hp = 10000; dummyB.maxHp = 10000;

                g.switchLocalChampion('sova');
                const lp = g.localPlayer;
                lp.pos.set(0, 0, 0);
                lp.yaw = 0;
                lp.pitch = 0;
                lp.cooldowns.X = 0;
                lp.skillRanks.X = 1;
                lp.mp = lp.maxMp;

                // 1. Cast Sova X
                const castX = abSys.castAbility(lp, 'X', false, {});
                const initActive = !!lp.sovaUlt?.active;
                const initShots = lp.sovaUlt?.shots;
                const initDrawing = !!lp.sovaUlt?.drawing;
                const initCharge01 = lp.equippedAbility?.charge01 ?? -1;

                // Advance past nextShotAt (0.12s)
                for (let i = 0; i < 10; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                    g._updateChampions(0.02);
                }

                // 2. Initiate Shot 1
                const drawStartOk = abSys.fireSovaUltShot(lp);
                const drawingAfterStart = !!lp.sovaUlt?.drawing;

                // Try firing gun while Sova X is active -> must be blocked
                const ammoBeforeGun = lp.ammo;
                lp.nextShotAt = 0;
                g.tryFireWeapon(lp);
                const ammoAfterGun = lp.ammo;

                // Step to t + 0.30s: must NOT have fired yet
                for (let i = 0; i < 15; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                    g._updateChampions(0.02);
                }
                const shotsAt03 = lp.sovaUlt?.shots;
                const drawingAt03 = !!lp.sovaUlt?.drawing;

                // Rotate aim at t + 0.50s toward dummyB (+0.6 rad)
                for (let i = 0; i < 10; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                    g._updateChampions(0.02);
                }
                lp.yaw = rotYaw;

                // Step to t + 0.85s: verify charge01 did NOT race to 1.0 early (< 0.9) and still drawing
                for (let i = 0; i < 17; i++) { // +0.34s => 0.84s total
                    g.time += 0.02;
                    abSys.update(0.02);
                    g._updateChampions(0.02);
                }
                const shotsAt084 = lp.sovaUlt?.shots;
                const drawingAt084 = !!lp.sovaUlt?.drawing;
                const chargeAt084 = lp.equippedAbility?.charge01 ?? -1;
                const dummyAHpBeforeFire = dummyA.hp;
                const dummyBHpBeforeFire = dummyB.hp;

                // Advance past t + 1.02s -> beam must lock & fire along rotated yaw (hitting dummyB, NOT dummyA)
                const effectsBeforeFire = vfx.effects.length;
                for (let i = 0; i < 12; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                    g._updateChampions(0.02);
                }
                const shotsAfterShot1 = lp.sovaUlt?.shots;
                const drawingAfterShot1 = !!lp.sovaUlt?.drawing;
                const dummyAHpAfterShot1 = dummyA.hp;
                const dummyBHpAfterShot1 = dummyB.hp;
                const effectsAfterShot1 = vfx.effects.length;

                // 3. Fire Shot 2 (after nextShotAt gap ~0.2s)
                for (let i = 0; i < 12; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const shot2DrawOk = abSys.fireSovaUltShot(lp);
                for (let i = 0; i < 55; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const shotsAfterShot2 = lp.sovaUlt?.shots;

                // 4. Start Shot 3 right before sovaUlt.until expires -> must NOT cut off mid-draw!
                for (let i = 0; i < 12; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                lp.sovaUlt.until = g.time + 0.4; // expires during 1.0s draw!
                const shot3DrawOk = abSys.fireSovaUltShot(lp);
                for (let i = 0; i < 25; i++) { // +0.5s (past until, mid-draw)
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const activeMidDrawPastUntil = !!lp.sovaUlt?.active;
                const drawingMidDrawPastUntil = !!lp.sovaUlt?.drawing;
                for (let i = 0; i < 32; i++) { // complete 1.0s draw
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const activeAfterShot3 = !!lp.sovaUlt?.active;
                const shotsAfterShot3 = lp.sovaUlt?.shots;

                return {
                    castX, initActive, initShots, initDrawing, initCharge01,
                    drawStartOk, drawingAfterStart,
                    ammoBeforeGun, ammoAfterGun,
                    shotsAt03, drawingAt03,
                    shotsAt084, drawingAt084, chargeAt084,
                    dummyAHpBeforeFire, dummyBHpBeforeFire,
                    shotsAfterShot1, drawingAfterShot1,
                    dummyAHpAfterShot1, dummyBHpAfterShot1,
                    effectsBeforeFire, effectsAfterShot1,
                    shot2DrawOk, shotsAfterShot2,
                    shot3DrawOk, activeMidDrawPastUntil, drawingMidDrawPastUntil,
                    activeAfterShot3, shotsAfterShot3,
                };
            })()"""
        )

        self.assertTrue(res["castX"])
        self.assertTrue(res["initActive"])
        self.assertEqual(res["initShots"], 3)
        self.assertFalse(res["initDrawing"])
        self.assertLess(res["initCharge01"], 0.5, "Initial Sova X charge01 should start low (not 0.85)")
        self.assertTrue(res["drawStartOk"])
        self.assertTrue(res["drawingAfterStart"])
        self.assertEqual(res["ammoAfterGun"], res["ammoBeforeGun"], "Gun firing must be blocked while Sova X is active")
        self.assertEqual(res["shotsAt03"], 3, "Shot must NOT fire at t+0.3s")
        self.assertTrue(res["drawingAt03"])
        self.assertEqual(res["shotsAt084"], 3, "Shot must NOT fire before 1.0s completes")
        self.assertTrue(res["drawingAt084"])
        self.assertLess(res["chargeAt084"], 0.9, f"charge01 raced to {res['chargeAt084']} before 1.0s")
        self.assertEqual(res["dummyBHpBeforeFire"], 10000)
        self.assertEqual(res["shotsAfterShot1"], 2, "Shot 1 must fire after 1.0s draw completes")
        self.assertFalse(res["drawingAfterShot1"])
        self.assertEqual(res["dummyAHpAfterShot1"], res["dummyAHpBeforeFire"], "Beam must fire along updated yaw, not old yaw=0")
        self.assertLess(res["dummyBHpAfterShot1"], res["dummyBHpBeforeFire"], "Beam must hit target at updated rotated yaw")
        self.assertGreater(res["effectsAfterShot1"], res["effectsBeforeFire"])
        self.assertTrue(res["shot2DrawOk"])
        self.assertEqual(res["shotsAfterShot2"], 1)
        self.assertTrue(res["shot3DrawOk"])
        self.assertTrue(res["activeMidDrawPastUntil"], "Sova X must NOT expire mid-draw when until passes during 1.0s draw")
        self.assertTrue(res["drawingMidDrawPastUntil"])
        self.assertFalse(res["activeAfterShot3"], "Sova X must end after all 3 shots fire")
        self.assertEqual(res["shotsAfterShot3"], 0)
        self._assert_clean_page(page, "r3_sova_x_local")

        # Bot multi-shot draw verification in 5v5 bot mode
        bot_page = self._open_tracked_page(1280, 720)
        self._launch_mode(bot_page, "#btn-mode-bot", "R3SovaBotTester")
        bot_res = bot_page.eval_js(
            """(async () => {
                const { AGENT_MAP } = await import('/js/config/agents.js');
                const { createChampionMesh } = await import('/js/engine/models.js');
                const { recalcStats } = await import('/js/engine/stats.js');
                const g = window.__lovGame;
                const abSys = g.abilities;
                g.running = false;
                abSys.clearAll();

                const bot = g.champions.find(c => c.isBot && c.team === 'red');
                bot.agent = AGENT_MAP.sova;
                bot.skillRanks = { C: 1, Q: 1, E: 1, X: 1 };
                bot.cooldowns = {};
                g.scene.remove(bot.mesh);
                bot.mesh = createChampionMesh(AGENT_MAP.sova, bot.team);
                bot.mesh.position.copy(bot.pos);
                g.scene.add(bot.mesh);
                recalcStats(bot);
                bot.hp = bot.maxHp;
                bot.mp = bot.maxMp;
                bot.alive = true;

                const ok = abSys.castAbility(bot, 'X', false, {});
                const activeRightAfter = !!bot.sovaUlt?.active;
                // Advance past initial 0.12s settle so abilities.update begins 1.0s bow draw for shot 1
                for (let i = 0; i < 8; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const drawingAfterSettle = !!bot.sovaUlt?.drawing;
                const shotsAtStart = bot.sovaUlt?.shots;

                // Advance another 0.7s (total ~0.86s): shot 1 must still be drawing
                for (let i = 0; i < 35; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const shotsMidDraw = bot.sovaUlt?.shots;

                // Advance another 0.4s (total ~1.26s) -> shot 1 fires, bot auto-starts shot 2 draw
                for (let i = 0; i < 20; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const shotsAfter1s = bot.sovaUlt?.shots;
                const activeAfter1s = !!bot.sovaUlt?.active;

                // Advance another 3.2s -> shots 2 and 3 complete
                for (let i = 0; i < 160; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const activeAfterAll = !!bot.sovaUlt?.active;
                const shotsAfterAll = bot.sovaUlt?.shots;

                return {
                    ok, activeRightAfter, drawingAfterSettle, shotsAtStart,
                    shotsMidDraw, shotsAfter1s, activeAfter1s, activeAfterAll, shotsAfterAll,
                };
            })()""",
            await_promise=True,
        )
        self.assertTrue(bot_res["ok"])
        self.assertTrue(bot_res["activeRightAfter"], "Bot Sova X must stay active for 1.0s draw (not end immediately)")
        self.assertTrue(bot_res["drawingAfterSettle"], "Bot Sova X must begin drawing shot 1")
        self.assertEqual(bot_res["shotsAtStart"], 3)
        self.assertEqual(bot_res["shotsMidDraw"], 3, "Bot Sova X must NOT fire shot 1 before 1.0s draw completes")
        self.assertEqual(bot_res["shotsAfter1s"], 2, "Bot Sova X must fire shot 1 after 1.0s and continue")
        self.assertTrue(bot_res["activeAfter1s"])
        self.assertFalse(bot_res["activeAfterAll"], "Bot Sova X must complete all 3 shots")
        self.assertEqual(bot_res["shotsAfterAll"], 0)
        self._assert_clean_page(bot_page, "r3_sova_x_bot")

    # ==================== R4: Tejo C (Left-Click Anchor TP) & Q (Dome Explosion) ====================
    def test_04_r4_tejo_c_teleport_placement_and_q_dome_aoe(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "R4TejoTester")

        res = page.eval_js(
            """(async () => {
                const THREE = await import('three');
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;
                g.running = false;
                abSys.clearAll();
                g.entities.clearDummies();

                g.switchLocalChampion('tejo');
                const lp = g.localPlayer;
                lp.pos.set(0, 0, 10);
                lp.yaw = 0; // looking toward -Z
                lp.pitch = -0.25; // aiming at ground ahead (~6m away, NOT 2m fixed offset)
                lp.cooldowns.C = 0;
                lp.cooldowns.Q = 0;
                lp.skillRanks.C = 1;
                lp.skillRanks.Q = 1;
                lp.mp = lp.maxMp;

                // 1. Tejo C first press: equip only, 0 anchors placed
                const equipOk = abSys.castAbility(lp, 'C', false, {});
                const eqSlot = lp.equippedAbility?.slotKey || null;
                const eqKind = lp.equippedAbility?.ab?.kind || null;
                const anchorsAfterEquip = abSys.anchors.size;

                // Expected aimed ground point
                const expectedAim = abSys._aimGroundPoint(lp, lp.equippedAbility?.p?.range || 24);

                // Left-click (executeEquipped: true) places teleport anchor at aimed ground point
                const placeOk = abSys.castAbility(lp, 'C', false, { executeEquipped: true });
                const anc = abSys.anchors.get(`${lp.id}_C`);
                const anchorPlaced = !!anc;
                const anchorPos = anc ? { x: anc.x, z: anc.z } : null;
                const distFromExpected = anc ? Math.hypot(anc.x - expectedAim.x, anc.z - expectedAim.z) : 999;

                // Verify anchor mesh floor base rests near ground (world minY ~ 0, not floating at y=1.0)
                let meshMinWorldY = 999;
                if (anc?.mesh) {
                    anc.mesh.updateMatrixWorld(true);
                    const box = new THREE.Box3().setFromObject(anc.mesh);
                    meshMinWorldY = box.min.y;
                }

                // Recast C -> schedules teleport and moves Tejo to anchor
                const recastOk = abSys.castAbility(lp, 'C', false, {});
                const pendingCount = abSys.pendingTeleports.length;
                for (let i = 0; i < 30; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                    vfx.update(0.02);
                }
                const distAfterTp = anc ? Math.hypot(lp.pos.x - anchorPos.x, lp.pos.z - anchorPos.z) : 999;

                // 2. Tejo Q: dome-shaped AoE explosion without blocking vision or projectiles
                abSys.clearAll();
                lp.pos.set(0, 0, 10);
                lp.yaw = 0;
                lp.pitch = -0.18;
                lp.cooldowns.Q = 0;
                lp.mp = lp.maxMp;
                g.entities.spawnPracticeDummy(0, -4);
                const dummy = g.entities.dummies[0];
                const dHpBefore = dummy.hp;

                abSys.castAbility(lp, 'Q', false, {});
                const qExecOk = lp.equippedAbility
                    ? abSys.castAbility(lp, 'Q', false, { executeEquipped: true })
                    : true;
                const thrownAfterCast = abSys.thrownProjectiles.length;

                // Step until Q lands on dummy / aimed point
                let detEffectsBefore = 0;
                let detEffectsPeak = 0;
                let hadDomeGeometry = false;
                let hadSquarePlane = false;
                for (let i = 0; i < 60; i++) {
                    if (abSys.thrownProjectiles.length === 1 && detEffectsBefore === 0) {
                        detEffectsBefore = vfx.effects.length;
                    }
                    g.time += 0.02;
                    abSys.update(0.02);
                    vfx.update(0.02);
                    if (abSys.thrownProjectiles.length === 0 && vfx.effects.length > detEffectsPeak) {
                        detEffectsPeak = vfx.effects.length;
                        for (const ef of vfx.effects) {
                            ef.mesh?.traverse(o => {
                                if (!o.isMesh || !o.geometry) return;
                                if (o.geometry.type === 'SphereGeometry') hadDomeGeometry = true;
                                if (o.geometry.type === 'PlaneGeometry') hadSquarePlane = true;
                            });
                        }
                        break;
                    }
                }

                const dHpAfter = dummy.hp;
                const dConcuss = (dummy.concussUntil || 0) > g.time;
                const smokesCount = abSys.smokes.length;
                const wallsCount = abSys.walls.length;
                const visionBlocked = g._isSegmentOccludedByWallOrSmoke
                    ? g._isSegmentOccludedByWallOrSmoke(0, 10, 0, -10, false)
                    : g._isVisionLineBlocked(0, 10, 0, -10);
                const rayHitAfter = g.raycastTargets(
                    'blue',
                    new THREE.Vector3(0, 1.4, 10),
                    new THREE.Vector3(0, 0, -1),
                    20,
                    false
                );

                return {
                    equipOk, eqSlot, eqKind, anchorsAfterEquip,
                    placeOk, anchorPlaced, distFromExpected, meshMinWorldY,
                    recastOk, pendingCount, distAfterTp,
                    qExecOk, thrownAfterCast,
                    detEffectsPeak, hadDomeGeometry, hadSquarePlane,
                    dHpBefore, dHpAfter, dConcuss,
                    smokesCount, wallsCount, visionBlocked,
                    rayHitTargetIsDummy: rayHitAfter?.target === dummy,
                };
            })()""",
            await_promise=True,
        )

        self.assertTrue(res["equipOk"])
        self.assertEqual(res["eqSlot"], "C")
        self.assertEqual(res["eqKind"], "anchor_tp")
        self.assertEqual(res["anchorsAfterEquip"], 0, "Pressing Tejo C must equip first, not place anchor immediately")
        self.assertTrue(res["placeOk"])
        self.assertTrue(res["anchorPlaced"], "Left-click must place Tejo C teleport anchor")
        self.assertLess(res["distFromExpected"], 1.5, f"Tejo C anchor must be placed at aimed ground point (err={res['distFromExpected']})")
        self.assertGreaterEqual(res["meshMinWorldY"], -0.35, "Tejo C anchor mesh must sit on ground")
        self.assertLessEqual(res["meshMinWorldY"], 0.35, f"Tejo C anchor base floating too high: y={res['meshMinWorldY']}")
        self.assertTrue(res["recastOk"])
        self.assertGreaterEqual(res["pendingCount"], 1)
        self.assertLess(res["distAfterTp"], 1.0, "Recasting Tejo C must teleport Tejo to anchor")

        self.assertTrue(res["qExecOk"])
        self.assertGreaterEqual(res["thrownAfterCast"], 1)
        self.assertGreater(res["detEffectsPeak"], 0, "Tejo Q detonation must spawn dome VFX into effects")
        self.assertTrue(res["hadDomeGeometry"], "Tejo Q detonation VFX must include hemispherical dome SphereGeometry")
        self.assertFalse(res["hadSquarePlane"], "Tejo Q ground explosion must have NO square PlaneGeometry")
        self.assertLess(res["dHpAfter"], res["dHpBefore"], "Tejo Q must deal AoE damage")
        self.assertTrue(res["dConcuss"], "Tejo Q must apply concuss CC")
        self.assertEqual(res["smokesCount"], 0, "Tejo Q must NOT push into smokes")
        self.assertEqual(res["wallsCount"], 0, "Tejo Q must NOT push into walls")
        self.assertFalse(res["visionBlocked"], "Tejo Q dome must NOT block vision")
        self.assertTrue(res["rayHitTargetIsDummy"], "Tejo Q dome must NOT block projectiles/raycasts")
        self._assert_clean_page(page, "r4_tejo_c_q")

    # ==================== R5: Jett C Thrown Smoke (No Expanded Map) ====================
    def test_05_r5_jett_c_thrown_smoke_no_map_open(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "R5JettTester")

        res = page.eval_js(
            """(() => {
                const g = window.__lovGame;
                const abSys = g.abilities;
                g.running = false;
                abSys.clearAll();

                g.switchLocalChampion('jett');
                const lp = g.localPlayer;
                lp.pos.set(0, 0, 10);
                lp.yaw = 0;
                lp.pitch = -0.15;
                lp.cooldowns.C = 0;
                lp.skillRanks.C = 1;
                lp.mp = lp.maxMp;
                abSys.ensureCharges(lp);

                // Verify real KeyC keydown equips Jett C without opening expanded map
                g.running = true;
                window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c', bubbles: true }));
                const mapOpenAfterKeyC = !!g.hud.isExpandedMapOpen();
                const eqAfterKeyC = lp.equippedAbility?.slotKey || null;
                g.running = false;

                // Execute thrown smoke
                const execOk = abSys.castAbility(lp, 'C', false, { executeEquipped: true });
                const mapOpenAfterExec = !!g.hud.isExpandedMapOpen();
                const thrownCount = abSys.thrownProjectiles.length;

                for (let i = 0; i < 60; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                    if (abSys.smokes.length > 0) break;
                }

                const smokesCount = abSys.smokes.length;
                const smokeSlot = abSys.smokes[0]?.slotKey || null;
                const smokeRadius = abSys.smokes[0]?.radius || 0;

                return {
                    mapOpenAfterKeyC,
                    eqAfterKeyC,
                    execOk,
                    mapOpenAfterExec,
                    thrownCount,
                    smokesCount,
                    smokeSlot,
                    smokeRadius,
                };
            })()"""
        )

        self.assertFalse(res["mapOpenAfterKeyC"], "Pressing KeyC as Jett must NOT open expanded map")
        self.assertEqual(res["eqAfterKeyC"], "C", "Pressing KeyC as Jett must equip C")
        self.assertTrue(res["execOk"])
        self.assertFalse(res["mapOpenAfterExec"], "Executing Jett C must NOT open expanded map")
        self.assertGreaterEqual(res["thrownCount"], 1, "Jett C must launch parabolic thrownProjectile")
        self.assertEqual(res["smokesCount"], 1, "Jett C projectile must deploy Cloudburst smoke on landing")
        self.assertEqual(res["smokeSlot"], "C")
        self.assertAlmostEqual(res["smokeRadius"], 5.0, places=1)
        self._assert_clean_page(page, "r5_jett_c")

    # ==================== R6: Wall & Smoke Vision Occlusion + Viper X-Only Nearsight ====================
    def test_06_r6_wall_smoke_occlusion_and_viper_x_nearsight(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-bot", "R6VisionTester")

        res = page.eval_js(
            """(async () => {
                const THREE = await import('three');
                const { AGENT_MAP } = await import('/js/config/agents.js');
                const { createChampionMesh } = await import('/js/engine/models.js');
                const { recalcStats } = await import('/js/engine/stats.js');
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;
                g.running = false;
                abSys.clearAll();

                const lp = g.localPlayer;
                const ally = g.champions.find(c => c.team === lp.team && !c.isLocalPlayer);
                const enemy = g.champions.find(c => c.team !== lp.team);
                for (const c of g.champions) {
                    if (c === lp) continue;
                    c.isBot = false;
                    if (c !== ally && c !== enemy) {
                        c.alive = false;
                        if (c.mesh) c.mesh.visible = false;
                    }
                }

                const setupUnitAgent = (c, agentId) => {
                    const ag = AGENT_MAP[agentId];
                    c.agent = ag;
                    c.skillRanks = { C: 1, Q: 1, E: 1, X: 1 };
                    c.cooldowns = {};
                    c.abilityCharges = {};
                    if (!c.isLocalPlayer) {
                        g.scene.remove(c.mesh);
                        c.mesh = createChampionMesh(ag, c.team);
                        const gl = vfx.createTargetGlowOutline?.(2.05, 0.65, 0xff4655);
                        if (gl) c.mesh.add(gl);
                        c.glowOutline = gl || null;
                        c.mesh.position.copy(c.pos);
                        g.scene.add(c.mesh);
                    }
                    recalcStats(c);
                    abSys.ensureCharges(c);
                    c.hp = c.maxHp;
                    c.mp = c.maxMp;
                    c.energy = c.maxEnergy || 100;
                    c.alive = true;
                };

                // Helper to place all test subjects (ally, enemy, minion, camp, dummy, wards, auras, effects, telegraph, HUD)
                const spawnSubjectsAt = (tx, tz, ty = 0) => {
                    ally.pos.set(tx - 1.5, ty, tz);
                    ally.alive = true;
                    enemy.pos.set(tx + 1.5, ty, tz);
                    enemy.alive = true;
                    // Force revealedUntil so we verify occlusion overrides wallhack/reveal glow!
                    enemy.revealedUntil = g.time + 15;
                    enemy.glowingUntil = g.time + 15;

                    // Attach champion auras on enemy/ally to verify scene aura occlusion
                    for (const [key, ch] of [['_isoPrismMesh', enemy], ['_cloveWingsMesh', ally], ['_skyeChannelAura', ally]]) {
                        if (!ch[key]) {
                            const aura = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xa855f7 }));
                            g.scene.add(aura);
                            ch[key] = aura;
                        }
                        ch[key].position.set(ch.pos.x, ty + 1.0, ch.pos.z);
                        ch[key].visible = true;
                    }

                    // Minion (ally & enemy)
                    if (g.entities.minions.length === 0) g.entities.spawnWave();
                    const minion = g.entities.minions[0];
                    minion.alive = true;
                    minion.pos.set(tx, ty, tz);

                    // Camp
                    const camp = g.entities.camps[0];
                    camp.alive = true;
                    camp.hp = camp.maxHp;
                    camp.pos.set(tx + 1.8, ty, tz);

                    // Dummy
                    g.entities.clearDummies();
                    g.entities.spawnPracticeDummy(tx - 1.8, tz);
                    const dummy = g.entities.dummies[0];
                    dummy.pos.y = ty;

                    // Wards (ally & enemy)
                    for (const w of g.entities.wards) g.entities._cleanupWard(w);
                    g.entities.wards.length = 0;
                    const allyWard = g.entities.placeWard({ team: lp.team }, tx - 0.5, tz);
                    const enemyWard = g.entities.placeWard({ team: enemy.team }, tx + 0.5, tz);

                    // VFX effect, particle, tracer, projectile, delayedCast telegraph
                    vfx.spawnImpactBurst(tx, ty + 0.3, tz, 1.5, 'fire', 0xf97316, 5.0);
                    const ef = vfx.effects[vfx.effects.length - 1];
                    vfx._addParticle({ x: tx, y: ty + 1.0, z: tz, vx: 0, vy: 0, vz: 0, size: 0.8, endSize: 0.8, color: 0x38bdf8, map: vfx.tex.softGlow, opacity: 0.9, duration: 5.0 });
                    const pt = vfx.particles[vfx.particles.length - 1];
                    vfx.spawnBulletTracer(new THREE.Vector3(tx - 1, ty + 1, tz), new THREE.Vector3(tx + 1, ty + 1, tz), false);
                    const tr = vfx.tracers[vfx.tracers.length - 1];
                    const prMesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
                    prMesh.position.set(tx, ty + 1.2, tz);
                    g.scene.add(prMesh);
                    const proj = {
                        owner: enemy, team: enemy.team, slotKey: 'Q',
                        x: tx, y: ty + 1.2, z: tz, vx: 0, vy: 0, vz: 0,
                        dist: 0, maxRange: 30, radius: 1, dmg: 0, element: 'fire', color: 0xfacc15,
                        mesh: prMesh,
                    };
                    abSys.projectiles.push(proj);
                    const warnMesh = new THREE.Mesh(new THREE.CircleGeometry(2.0, 20), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
                    warnMesh.rotation.x = -Math.PI / 2;
                    warnMesh.position.set(tx, ty + 0.1, tz);
                    g.scene.add(warnMesh);
                    abSys.delayedCasts.push({ unit: enemy, executeAt: g.time + 5.0, warnMesh, onExecute: () => {} });

                    return { ally, enemy, minion, camp, dummy, allyWard, enemyWard, ef, pt, tr, proj, warnMesh };
                };

                const runVisibilityFrame = (dt = 0.016) => {
                    g.time += dt;
                    g._updateChampions(dt);
                    g.entities.update(dt);
                    abSys.applyLocalOcclusion((x, z, y = 0) => g.isPositionVisibleToLocalViewer(x, z, y));
                    vfx.applyLocalVisibility((x, z, y = 0) => g.isPositionVisibleToLocalViewer(x, z, y));
                    g.hud._updateWorldHealthBars();
                    // Render minimap to verify no dynamic leakage errors
                    const mc = document.getElementById('minimap-canvas');
                    if (mc) g.hud._drawMapToCanvas(mc);
                };

                const collectHiddenCheck = (lbl, subj, occluderMeshes) => {
                    const leaks = [];
                    if (subj.ally.mesh.visible) leaks.push('ally.mesh');
                    if (subj.enemy.mesh.visible) leaks.push('enemy.mesh');
                    if (subj.enemy.glowOutline?.visible) leaks.push('enemy.glowOutline');
                    if (subj.enemy._isoPrismMesh?.visible) leaks.push('_isoPrismMesh');
                    if (subj.ally._cloveWingsMesh?.visible) leaks.push('_cloveWingsMesh');
                    if (subj.ally._skyeChannelAura?.visible) leaks.push('_skyeChannelAura');
                    if (subj.minion.mesh.visible) leaks.push('minion.mesh');
                    if (subj.camp.mesh.visible) leaks.push('camp.mesh');
                    if (subj.dummy.mesh.visible) leaks.push('dummy.mesh');
                    if (subj.allyWard.mesh.visible) leaks.push('allyWard');
                    if (subj.enemyWard.mesh.visible) leaks.push('enemyWard');
                    if (subj.ef.mesh.visible) leaks.push('vfx.effect');
                    if (subj.pt.sprite.visible) leaks.push('vfx.particle');
                    if (!subj.tr || !subj.tr.mesh) leaks.push('vfx.tracer.missing');
                    else if (subj.tr.mesh.visible) leaks.push('vfx.tracer');
                    if (subj.proj.mesh.visible) leaks.push('ability.projectile');
                    if (subj.warnMesh.visible) leaks.push('delayedCast.warnMesh');
                    if (g.hud.worldBars.has(subj.camp.id)) leaks.push('worldBar.camp');
                    if (g.hud.worldBars.has(subj.dummy.id)) leaks.push('worldBar.dummy');

                    // Terrain and occluder meshes must STAY visible
                    const terrainOk = !!g.mapRefs?.skyDome?.visible !== false && (g.mapRefs?.grassMeshes || []).every(gm => gm.visible !== false);
                    const occOk = occluderMeshes.every(m => !!m && m.visible && !!m.userData?.isVisionOccluder);
                    return { lbl, leaks, terrainOk, occOk };
                };

                const wallReports = [];
                // Test all 5 vision-occluding walls: phoenix C, neon C, viper E, iso C, astra X
                for (const [wid, slot] of [['phoenix', 'C'], ['neon', 'C'], ['viper', 'E'], ['iso', 'C'], ['astra', 'X']]) {
                    abSys.clearAll();
                    setupUnitAgent(enemy, wid);
                    if (wid === 'neon') {
                        // Neon twin walls run along -Z from enemy pos (0, 0, 10) at x = ±1.6
                        enemy.pos.set(0, 0, 10); enemy.yaw = 0; enemy.pitch = 0;
                        abSys.castAbility(enemy, slot, false, {});
                        if (enemy.equippedAbility) abSys.castAbility(enemy, slot, false, { executeEquipped: true });
                        // Viewer at (0, 0, 0) between twin walls; subjects at (6, 0, 0) behind right wall x=+1.6
                        lp.pos.set(0, 0, 0); lp.yaw = -Math.PI / 2; lp.pitch = 0;
                        const subj = spawnSubjectsAt(6, 0, 0);
                        runVisibilityFrame(0.016);
                        wallReports.push(collectHiddenCheck(`wall_${wid}`, subj, abSys.walls.map(w => w.mesh)));
                    } else {
                        // Wall deployed at (0, 0, 0) perpendicular to Z; viewer at (0, 0, 12); subjects at (0, 0, -10)
                        enemy.pos.set(0, 0, 10); enemy.yaw = 0; enemy.pitch = -0.1;
                        abSys.castAbility(enemy, slot, false, {});
                        if (enemy.equippedAbility) abSys.castAbility(enemy, slot, false, { executeEquipped: true });
                        const wObj = abSys.walls[0];
                        if (wObj) {
                            wObj.x = 0; wObj.z = 0; wObj.yaw = 0;
                            if (wObj.mesh) { wObj.mesh.position.set(0, 0, 0); wObj.mesh.rotation.y = 0; }
                        }
                        lp.pos.set(0, 0, 12); lp.yaw = 0; lp.pitch = 0;
                        const subj = spawnSubjectsAt(0, -10, 0);
                        runVisibilityFrame(0.016);
                        wallReports.push(collectHiddenCheck(`wall_${wid}`, subj, abSys.walls.map(w => w.mesh)));
                    }
                }

                // Test all 9 smokes bidirectional occlusion + fog/nearsight checks
                const smokeConfigs = [
                    { name: 'omen_e', aid: 'omen', slot: 'E', isViperX: false },
                    { name: 'brimstone_e', aid: 'brimstone', slot: 'E', isViperX: false },
                    { name: 'jett_c', aid: 'jett', slot: 'C', isViperX: false },
                    { name: 'viper_q', aid: 'viper', slot: 'Q', isViperX: false },
                    { name: 'viper_x_enemy', aid: 'viper', slot: 'X', isViperX: true, isEnemyOwner: true },
                    { name: 'viper_x_ally', aid: 'viper', slot: 'X', isViperX: true, isEnemyOwner: false },
                    { name: 'astra_e', aid: 'astra', slot: 'E', isViperX: false },
                    { name: 'clove_e', aid: 'clove', slot: 'E', isViperX: false },
                    { name: 'harbor_q', aid: 'harbor', slot: 'Q', isViperX: false },
                    { name: 'miks_e', aid: 'miks', slot: 'E', isViperX: false },
                ];

                const smokeReports = [];
                for (const sc of smokeConfigs) {
                    abSys.clearAll();
                    const caster = sc.isEnemyOwner === false ? ally : enemy;
                    setupUnitAgent(caster, sc.aid);
                    caster.pos.set(0, 0, 8); caster.yaw = 0; caster.pitch = -0.15;
                    abSys.castAbility(caster, sc.slot, false, {});
                    if (caster.equippedAbility) {
                        abSys.castAbility(caster, sc.slot, false, { executeEquipped: true, fromMapTarget: true, targetPos: { x: 0, z: 0 } });
                    }
                    // Step until smoke is deployed
                    for (let i = 0; i < 65 && abSys.smokes.length === 0; i++) {
                        g.time += 0.02;
                        abSys.update(0.02);
                    }
                    const sm = abSys.smokes[0];
                    if (sm) {
                        sm.x = 0; sm.z = 0;
                        if (sm.mesh) sm.mesh.position.set(0, 0, 0);
                    }
                    const zPit = abSys.zones.find(z => z.viperPit);
                    if (zPit) {
                        zPit.x = 0; zPit.z = 0;
                        if (zPit.mesh) zPit.mesh.position.set(0, 0, 0);
                    }

                    const outDist = (sm?.radius || 6.5) + 6.0;
                    // Case A: Viewer OUTSIDE (0, 0, outDist), subjects INSIDE smoke (0, 0, 0)
                    lp.pos.set(0, 0, outDist); lp.yaw = 0; lp.pitch = 0;
                    const subjIn = spawnSubjectsAt(0, 0, 0);
                    runVisibilityFrame(0.016);
                    const outToIn = collectHiddenCheck(`${sc.name}_out_to_in`, subjIn, [sm?.mesh]);

                    // Case B: Viewer OUTSIDE (0, 0, outDist), subjects OUTSIDE opposite side (0, 0, -outDist)
                    const subjOpp = spawnSubjectsAt(0, -outDist, 0);
                    runVisibilityFrame(0.016);
                    const outToOut = collectHiddenCheck(`${sc.name}_out_to_out`, subjOpp, [sm?.mesh]);

                    // Case C: Viewer INSIDE smoke (0, 0, 0), subjects OUTSIDE (0, 0, -outDist)
                    lp.pos.set(0, 0, 0); lp.yaw = 0; lp.pitch = 0;
                    lp.nearsightUntil = 0;
                    if (g.scene.fog) g.scene.fog.density = g._baseFogDensity;
                    // Run 35 ticks inside smoke to verify fog density and nearsightUntil
                    for (let i = 0; i < 35; i++) {
                        g.time += 0.032;
                        abSys.update(0.032);
                        g._updateChampions(0.032);
                        g._updateCameraAndWeapon(0.032);
                    }
                    const subjOut = spawnSubjectsAt(0, -outDist, 0);
                    runVisibilityFrame(0.016);
                    const inToOut = collectHiddenCheck(`${sc.name}_in_to_out`, subjOut, [sm?.mesh]);
                    const fogInside = g.scene.fog ? g.scene.fog.density : -1;
                    const nearsightActive = (lp.nearsightUntil || 0) > g.time;
                    const fxNearsightOpacity = document.getElementById('fx-nearsight')?.style?.opacity || '';

                    // Case D: Both Viewer (0, 0, 0) and Ally/Enemy INSIDE same smoke (0.8, 0, -1.2) -> visible!
                    ally.pos.set(-1.0, 0, -1.0);
                    enemy.pos.set(1.0, 0, -1.0);
                    runVisibilityFrame(0.016);
                    const bothInsideVisible = !!ally.mesh.visible && !!enemy.mesh.visible;

                    smokeReports.push({
                        name: sc.name,
                        smokeFound: !!sm,
                        isViperX: sc.isViperX,
                        isEnemyOwner: sc.isEnemyOwner !== false,
                        outToIn,
                        outToOut,
                        inToOut,
                        bothInsideVisible,
                        fogInside,
                        baseFog: g._baseFogDensity,
                        nearsightActive,
                        fxNearsightOpacity,
                    });
                }

                // Iso Duel (Y = -60) vs Surface (Y = 0) isolation
                abSys.clearAll();
                lp.pos.set(0, 0, 12);
                const surfaceToUnderVis = g.isPositionVisibleToLocalViewer(0, 0, -60);
                // Put surface smoke/wall at (0, 0, 0) -> must NOT occlude Iso Duelists at Y = -60
                abSys.smokes.push({ x: 0, z: 0, radius: 6, createdAt: g.time, duration: 5, until: g.time + 5, mesh: new THREE.Group() });
                lp.pos.set(0, -60, 20);
                const underUnblockedBySurface = g.isPositionVisibleToLocalViewer(0, -20, -60);
                const underToSurfaceVis = g.isPositionVisibleToLocalViewer(0, 0, 0);
                // Put Iso Arena wall at (0, -60, 0) -> MUST occlude Iso Duelists
                abSys.walls.push({ x: 0, z: 0, width: 12, height: 6, halfDepth: 0.9, yaw: 0, baseY: -60, isIsoArenaWall: true, occludesVision: true, until: g.time + 5, mesh: new THREE.Group() });
                const underBlockedByIsoWall = !g.isPositionVisibleToLocalViewer(0, -20, -60);

                // Minimap non-leakage check: draw minimap with enemy/ally at occluded position vs unoccluded position (along open mid lane)
                abSys.clearAll();
                lp.pos.set(-6, 0, 6); lp.yaw = -Math.PI * 0.75;
                const mc = document.getElementById('minimap-canvas');
                const mctx = mc.getContext('2d');
                enemy.pos.set(6, 0, -6); enemy.alive = true; enemy.revealedUntil = 0; enemy.glowingUntil = 0;
                ally.pos.set(6, 0, -6); ally.alive = true;
                const mapHalf = 120;
                const pxX = Math.round(((6 + mapHalf) / (mapHalf * 2)) * mc.width);
                const pxY = Math.round(((-6 + mapHalf) / (mapHalf * 2)) * mc.height);
                // Put an Astra X wall at (0, 0) perpendicular to the mid-lane diagonal between (-6, 6) and (6, -6)
                abSys.walls.push({ x: 0, z: 0, width: 45, height: 10, halfDepth: 0.9, yaw: -Math.PI * 0.75, occludesVision: true, until: g.time + 10, mesh: new THREE.Group() });
                const occCheckAt40 = g.isPositionVisibleToLocalViewer(6, -6, 0);
                g.hud._drawMapToCanvas(mc);
                const pixWhenOccluded = Array.from(mctx.getImageData(pxX - 1, pxY - 1, 3, 3).data);
                abSys.walls.length = 0;
                const unoccCheckAt40 = g.isPositionVisibleToLocalViewer(6, -6, 0);
                g.hud._drawMapToCanvas(mc);
                const pixWhenVisible = Array.from(mctx.getImageData(pxX - 1, pxY - 1, 3, 3).data);
                const minimapPixelsDiffer = JSON.stringify(pixWhenOccluded) !== JSON.stringify(pixWhenVisible);

                // Permanent Gate 2 regression assertions (Veto X, occluded popups, beam/laser clipping, gekko_dizzy extraMeshes, frame-0 minionProjectiles)
                abSys.clearAll();
                g.entities.clearDummies();

                // (1) Veto X (spawnVetoEvolutionBurst) runs cleanly with zero ReferenceError
                setupUnitAgent(lp, 'veto');
                lp.pos.set(0, 0, 0); lp.yaw = 0; lp.cooldowns.X = 0; lp.mp = lp.maxMp;
                const vetoCastOk = abSys.castAbility(lp, 'X', false, {});
                vfx.spawnVetoEvolutionBurst({ x: 0, y: 0, z: -2 }, 0.85);
                const vetoEffectsOk = vfx.effects.length > 0;

                // Place a Phoenix wall at (0, 0, 0), viewer at (0, 0, 12), occluded target at (0, 0, -10)
                abSys.clearAll();
                lp.pos.set(0, 0, 12); lp.yaw = 0; lp.pitch = 0;
                setupUnitAgent(enemy, 'phoenix');
                enemy.pos.set(0, 0, 10); enemy.yaw = 0; enemy.pitch = -0.1;
                abSys.castAbility(enemy, 'C', false, {});
                const phxWall = abSys.walls[0];
                if (phxWall) {
                    phxWall.x = 0; phxWall.z = 0; phxWall.yaw = 0;
                    if (phxWall.mesh) { phxWall.mesh.position.set(0, 0, 0); phxWall.mesh.rotation.y = 0; }
                }

                // (2) Floating damage/gold popup suppressed when target is occluded, allowed when unoccluded
                const worldLayer = document.getElementById('world-ui-layer');
                if (worldLayer) worldLayer.innerHTML = '';
                enemy.pos.set(0, 0, -10);
                g.camera.position.set(0, 1.62, 12);
                g.camera.rotation.set(0, 0, 0);
                g.camera.updateMatrixWorld(true);
                g.hud.spawnDamagePopup(enemy.pos, 150, '#ef4444');
                g.hud.spawnDamagePopup(enemy.pos, '+20g', '#facc15');
                const popupsWhenOccluded = worldLayer ? worldLayer.querySelectorAll('.dmg-popup, .dmg-popup-row').length : -1;
                g.hud.spawnDamagePopup({ x: 0, y: 0, z: 6 }, 99, '#ef4444');
                const popupsWhenVisible = worldLayer ? worldLayer.querySelectorAll('.dmg-popup, .dmg-popup-row').length : -1;
                if (worldLayer) worldLayer.innerHTML = '';

                // (3) Long beam (spawnSovaFuryBeam) clips at wall and hides when wholly behind wall
                const isVisFn = (x, z, y = 0) => g.isPositionVisibleToLocalViewer(x, z, y);
                const clipFracFn = (sx, sz, ex, ez, sy = 0) => g._clipSegmentFractionToLocalVision(sx, sz, ex, ez, sy);
                vfx.spawnSovaFuryBeam({ x: 0, y: 1.4, z: 10 }, { x: 0, y: 1.4, z: -14 }, 1.5);
                const crossBeam = vfx.effects[vfx.effects.length - 1];
                const crossBaseScaleZ = crossBeam.mesh.userData?.baseScaleZ ?? crossBeam.mesh.scale.z;
                vfx.spawnSovaFuryBeam({ x: 0, y: 1.4, z: -4 }, { x: 0, y: 1.4, z: -14 }, 1.5);
                const behindBeam = vfx.effects[vfx.effects.length - 1];
                vfx.applyLocalVisibility(isVisFn, clipFracFn);
                const crossBeamVisible = !!crossBeam.mesh.visible;
                const crossBeamClipped = crossBeam.mesh.scale.z < crossBaseScaleZ * 0.55;
                const behindBeamVisible = !!behindBeam.mesh.visible;

                // Neon continuous laser clips at occluding wall (length <= ~12m instead of 34m) & hides when start occluded
                setupUnitAgent(lp, 'neon');
                lp.pos.set(0, 0, 12); lp.yaw = 0; lp.pitch = 0;
                lp.neonUltUntil = g.time + 10;
                g.mouseDownLeft = true;
                g._updateNeonContinuousLaser(lp, 0.016);
                const neonLaserVisAtWall = !!g._neonLaserGroup?.visible;
                const neonLaserLenAtWall = g._neonLaserGroup?.userData?.beamPivot
                    ? g._neonLaserGroup.userData.beamPivot.scale.y
                    : (g._neonLaserGroup?.scale?.y ?? 999);
                g.mouseDownLeft = false;
                lp.neonUltUntil = 0;
                if (g._neonLaserGroup) g._neonLaserGroup.visible = false;

                // (4) gekko_dizzy delayed orb + reticle (extraMeshes) occluded behind wall during 0.5s cast delay
                setupUnitAgent(enemy, 'gekko');
                enemy.pos.set(0, 0, -10); enemy.yaw = Math.PI; enemy.cooldowns.E = 0; enemy.mp = enemy.maxMp;
                abSys.castAbility(enemy, 'E', false, {});
                const dizzyDelayEntry = abSys.delayedCasts.find(dc => Array.isArray(dc.extraMeshes) && dc.extraMeshes.length >= 2);
                abSys.applyLocalOcclusion(isVisFn);
                const dizzyExtraMeshesHidden = !!dizzyDelayEntry && dizzyDelayEntry.extraMeshes.every(m => m.visible === false);

                // (5) Newly spawned entities.minionProjectiles behind wall have .mesh.visible === false immediately on frame 0
                g.entities.minionProjectiles.length = 0;
                g.entities.spawnWave();
                const casterMinion = g.entities.minions.find(m => m.alive && m.team === enemy.team && m.range > 4) || g.entities.minions[0];
                const victimMinion = g.entities.minions.find(m => m.alive && m.team !== casterMinion.team);
                casterMinion.pos.set(-1.5, 0, -10);
                casterMinion.range = 8;
                casterMinion.nextAttack = 0;
                victimMinion.pos.set(1.5, 0, -10);
                // Ensure both are alive and update once so _launchMinionProjectile fires on frame 0
                g.entities.update(0.016);
                const spawnedMinionProj = g.entities.minionProjectiles[g.entities.minionProjectiles.length - 1] || null;
                const minionProjFrame0Hidden = !!spawnedMinionProj && spawnedMinionProj.mesh.visible === false;

                return {
                    wallReports,
                    smokeReports,
                    surfaceToUnderVis,
                    underUnblockedBySurface,
                    underToSurfaceVis,
                    underBlockedByIsoWall,
                    occCheckAt40,
                    unoccCheckAt40,
                    minimapPixelsDiffer,
                    vetoCastOk,
                    vetoEffectsOk,
                    popupsWhenOccluded,
                    popupsWhenVisible,
                    crossBeamVisible,
                    crossBeamClipped,
                    behindBeamVisible,
                    neonLaserVisAtWall,
                    neonLaserLenAtWall,
                    dizzyExtraMeshesHidden,
                    minionProjFrame0Hidden,
                };
            })()""",
            await_promise=True,
            timeout=120.0,
        )

        # Verify all 5 walls
        self.assertEqual(len(res["wallReports"]), 5)
        for wr in res["wallReports"]:
            self.assertEqual(wr["leaks"], [], f"{wr['lbl']} leaked occluded objects: {wr['leaks']}")
            self.assertTrue(wr["terrainOk"], f"{wr['lbl']} hid map terrain!")
            self.assertTrue(wr["occOk"], f"{wr['lbl']} hid occluding wall mesh or lacked isVisionOccluder!")

        # Verify all 9 smoke types + Viper X nearsight
        self.assertEqual(len(res["smokeReports"]), 10)
        for sr in res["smokeReports"]:
            self.assertTrue(sr["smokeFound"], f"Smoke {sr['name']} failed to spawn")
            self.assertEqual(sr["outToIn"]["leaks"], [], f"{sr['name']} out->in leaked: {sr['outToIn']['leaks']}")
            self.assertEqual(sr["outToOut"]["leaks"], [], f"{sr['name']} out->out leaked: {sr['outToOut']['leaks']}")
            self.assertEqual(sr["inToOut"]["leaks"], [], f"{sr['name']} in->out leaked: {sr['inToOut']['leaks']}")
            self.assertTrue(sr["inToOut"]["terrainOk"], f"{sr['name']} hid terrain")
            self.assertTrue(sr["inToOut"]["occOk"], f"{sr['name']} hid smoke dome or lacked isVisionOccluder")
            self.assertTrue(sr["bothInsideVisible"], f"{sr['name']} hid units inside the same smoke")

            if sr["isViperX"] and sr["isEnemyOwner"]:
                self.assertTrue(sr["nearsightActive"], "Enemy Viper X must apply nearsightUntil inside")
                self.assertGreater(sr["fogInside"], 0.22, f"Enemy Viper X fog density must rise toward 0.28, got {sr['fogInside']}")
                self.assertEqual(sr["fxNearsightOpacity"], "1", "Enemy Viper X must activate #fx-nearsight")
            else:
                self.assertFalse(sr["nearsightActive"], f"{sr['name']} must NOT apply nearsightUntil")
                self.assertLessEqual(
                    sr["fogInside"],
                    sr["baseFog"] + 0.015,
                    f"{sr['name']} must preserve base fog density ({sr['baseFog']}), got {sr['fogInside']}",
                )
                self.assertEqual(sr["fxNearsightOpacity"], "0", f"{sr['name']} must NOT activate #fx-nearsight")

        # Verify Iso Duel Y=-60 isolation & minimap occlusion
        self.assertFalse(res["surfaceToUnderVis"], "Surface viewer must not see Iso Duel (Y=-60)")
        self.assertTrue(res["underUnblockedBySurface"], "Surface walls/smokes must not occlude Iso Duelists at Y=-60")
        self.assertFalse(res["underToSurfaceVis"], "Iso Duel viewer must not see surface (Y=0)")
        self.assertTrue(res["underBlockedByIsoWall"], "Iso Arena walls at Y=-60 must occlude Iso Duelists")
        self.assertFalse(res["occCheckAt40"])
        self.assertTrue(res["unoccCheckAt40"])
        self.assertTrue(res["minimapPixelsDiffer"], "Minimap must hide occluded ally/enemy dots behind walls")

        # Gate 2 permanent regression assertions
        self.assertTrue(res["vetoCastOk"], "Veto X cast must succeed without ReferenceError")
        self.assertTrue(res["vetoEffectsOk"], "spawnVetoEvolutionBurst must spawn effects cleanly")
        self.assertEqual(res["popupsWhenOccluded"], 0, "hud.spawnDamagePopup must not spawn DOM popups at occluded positions")
        self.assertGreaterEqual(res["popupsWhenVisible"], 1, "hud.spawnDamagePopup must spawn DOM popup at visible position")
        self.assertTrue(res["crossBeamVisible"], "Beam starting in viewer's visible side should remain visible up to the wall")
        self.assertTrue(res["crossBeamClipped"], "Beam crossing wall must clip scale.z so it does not poke behind the wall")
        self.assertFalse(res["behindBeamVisible"], "Beam wholly behind wall must have .visible === false")
        self.assertTrue(res["neonLaserVisAtWall"], "Neon laser starting on visible side should render up to wall")
        self.assertLessEqual(res["neonLaserLenAtWall"], 13.0, f"Neon laser must clip at wall (~11.5m), got {res['neonLaserLenAtWall']}")
        self.assertTrue(res["dizzyExtraMeshesHidden"], "gekko_dizzy delayed orb + reticle extraMeshes must be hidden behind wall")
        self.assertTrue(res["minionProjFrame0Hidden"], "Newly spawned minionProjectile behind wall must be hidden immediately on frame 0")

        self._assert_clean_page(page, "r6_wall_smoke_occlusion")


if __name__ == "__main__":
    unittest.main()
