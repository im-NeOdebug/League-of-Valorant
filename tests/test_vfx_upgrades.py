import base64
import glob
import hashlib
import json
import os
import re
import sys
import tempfile
import time
import unittest
import urllib.request

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(TESTS_DIR)
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import server as lov_server
from tests.test_browser_e2e import (
    EdgeBrowserSession,
    ReverseProxyServer,
    ServerProcess,
    find_edge_executable,
)

# Exact pre-edit baseline SHA256 hashes of public/js/config/agents*.js
BASELINE_AGENTS_SHA256 = {
    "public/js/config/agents.js": "b480b1d868eda86d2157130de8633ca9404b499ef1661ba16438c64ecb2702f6",
    "public/js/config/agents_crossover.js": "2c0591fb428295118a6c5dfd14f2429960e112846d27e0b31e6df1ab9a0d1665",
    "public/js/config/agents_marksman_mage_support.js": "cec0a033f9372c3bc45bc2b575b995f10f8d1154483ad6f3cb06157e868bbef3",
    "public/js/config/agents_tank_assassin.js": "6a8e666b4d8c9a204df07a1e17bcdf971fb37c8b9284356f84c48f33887eddc0",
}

VFX_ENGINE_FILES = [
    "public/js/engine/vfx_shaders.js",
    "public/js/engine/vfx_walls.js",
    "public/js/engine/vfx_zones.js",
    "public/js/engine/vfx_abilities.js",
    "public/js/engine/vfx.js",
    "public/js/engine/abilities.js",
    "public/js/engine/game.js",
]


def _read_repo_text(rel_path):
    abs_path = os.path.join(REPO_ROOT, rel_path.replace("/", os.sep))
    with open(abs_path, "r", encoding="utf-8") as f:
        return f.read()


def _parse_es_imports(src):
    return re.findall(r"""import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]""", src)


class TestVfxStaticAndContractChecks(unittest.TestCase):
    def test_agents_config_unchanged_sha256(self):
        found = sorted(
            p.replace("\\", "/")
            for p in glob.glob(os.path.join(REPO_ROOT, "public", "js", "config", "agents*.js"))
        )
        rel_found = [os.path.relpath(p, REPO_ROOT).replace("\\", "/") for p in found]
        self.assertEqual(set(rel_found), set(BASELINE_AGENTS_SHA256.keys()))
        for rel_path, expected_sha in BASELINE_AGENTS_SHA256.items():
            abs_path = os.path.join(REPO_ROOT, rel_path.replace("/", os.sep))
            with open(abs_path, "rb") as f:
                actual_sha = hashlib.sha256(f.read()).hexdigest()
            self.assertEqual(
                actual_sha,
                expected_sha,
                f"Gameplay config {rel_path} was modified (expected {expected_sha}, got {actual_sha})",
            )

    def test_acyclic_module_import_dag(self):
        allowed_deps = {
            "vfx_shaders.js": {"three"},
            "vfx_walls.js": {"three", "./vfx_shaders.js"},
            "vfx_zones.js": {"three", "./vfx_shaders.js"},
            "vfx_abilities.js": {"three", "./vfx_shaders.js"},
        }
        forbidden_for_vfx = {"./abilities.js", "./game.js"}
        forbidden_for_abilities = {"./game.js"}

        graph = {}
        for rel_path in VFX_ENGINE_FILES:
            fname = os.path.basename(rel_path)
            src = _read_repo_text(rel_path)
            imps = _parse_es_imports(src)
            graph[fname] = [os.path.basename(i) if i.startswith(".") else i for i in imps]

            if fname in allowed_deps:
                bad = [i for i in imps if i not in allowed_deps[fname]]
                self.assertEqual(bad, [], f"{fname} has disallowed imports: {bad}")
            elif fname == "vfx.js":
                bad = [i for i in imps if i in forbidden_for_vfx]
                self.assertEqual(bad, [], f"vfx.js must not import {bad}")
            elif fname == "abilities.js":
                bad = [i for i in imps if i in forbidden_for_abilities]
                self.assertEqual(bad, [], f"abilities.js must not import {bad}")

        # Cycle detection via DFS
        visiting = set()
        visited = set()

        def dfs(node):
            if node in visiting:
                self.fail(f"Cyclic ES module import detected involving {node}")
            if node in visited or node not in graph:
                return
            visiting.add(node)
            for dep in graph[node]:
                dfs(dep)
            visiting.remove(node)
            visited.add(node)

        for n in graph:
            dfs(n)

    def test_server_minification_strip_js_comments_and_compact(self):
        for rel_path in VFX_ENGINE_FILES:
            src = _read_repo_text(rel_path)
            self.assertGreater(len(src), 500, f"Unexpectedly small file: {rel_path}")
            minified = lov_server.strip_js_comments_and_compact(src)
            self.assertIsInstance(minified, str)
            self.assertGreater(len(minified), 300, f"Minified output too short for {rel_path}")
            self.assertIn("import", minified, f"Missing import after minification in {rel_path}")
            if rel_path.endswith(("vfx_shaders.js", "vfx_walls.js", "vfx_zones.js", "vfx_abilities.js", "vfx.js", "abilities.js", "game.js")):
                self.assertIn("export", minified, f"Missing export after minification in {rel_path}")

    def test_no_texture_clone_or_generic_lightning_anti_patterns(self):
        for rel_path in (
            "public/js/engine/vfx_walls.js",
            "public/js/engine/vfx_zones.js",
            "public/js/engine/vfx_abilities.js",
            "public/js/engine/vfx.js",
        ):
            src = _read_repo_text(rel_path)
            src_no_comments = re.sub(r"//[^\n]*|/\*[\s\S]*?\*/", "", src)
            self.assertNotRegex(
                src_no_comments,
                r"(CanvasTexture|DataTexture|getSharedAgentWallTexture|getSharedAgentSmokeTexture|getSharedTexture\([^)]*\)|this\.tex\.[a-zA-Z0-9_]+)\s*\.clone\s*\(",
                f"Per-cast texture.clone() found in {rel_path}",
            )

        # No radius >= 0.28 forced lightning override
        vfx_ab_src = _read_repo_text("public/js/engine/vfx_abilities.js")
        vfx_src = _read_repo_text("public/js/engine/vfx.js")
        self.assertNotIn("0.28", vfx_ab_src.split("spawnElementalBeamVfx", 1)[1][:1800])
        self.assertNotRegex(vfx_src, r"radius\s*>=\s*0\.28")

        # Shader & disposal contracts in vfx_shaders.js
        sh_src = _read_repo_text("public/js/engine/vfx_shaders.js")
        for token in (
            "VFX_SHARED_TIME",
            "vVfxUv",
            "customProgramCacheKey",
            "preserveSharedAssets",
            "sharedGeometry",
            "sharedMaterial",
            "warmupVfxShaders",
        ):
            self.assertIn(token, sh_src, f"vfx_shaders.js missing required contract token: {token}")

        # All 9 wall types supported in vfx_walls.js
        walls_src = _read_repo_text("public/js/engine/vfx_walls.js")
        for wt in ("sage", "phoenix", "viper", "harbor", "neon", "iso", "astra", "deadlock", "iso_arena"):
            self.assertIn(f"'{wt}'", walls_src, f"vfx_walls.js missing wall type {wt}")

        # Integration hooks in abilities.js and game.js
        ab_src = _read_repo_text("public/js/engine/abilities.js")
        game_src = _read_repo_text("public/js/engine/game.js")
        for tok in (
            "spawnMiksBassquake",
            "spawnOmenParanoia",
            "spawnYoruFlashBurst",
            "spawnVetoEvolutionBurst",
            "createIsoArenaWallMesh",
            "updateWallState",
            "clearAll",
        ):
            self.assertIn(tok, ab_src, f"abilities.js missing integration call: {tok}")
        for tok in (
            "spawnSteveFishingLine",
            "createNeonOverdriveLaserGroup",
            "warmup",
            "orientToVelocity",
        ):
            self.assertIn(tok, game_src, f"game.js missing integration call: {tok}")


class TestVfxLiveBrowserVerification(unittest.TestCase):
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

        env_shot_dir = os.environ.get("LOV_VFX_SCREENSHOT_DIR", "").strip()
        if env_shot_dir:
            os.makedirs(env_shot_dir, exist_ok=True)
            cls.screenshot_dir = env_shot_dir
            cls._tmp_shot_dir = None
        else:
            cls._tmp_shot_dir = tempfile.TemporaryDirectory(prefix="lov_vfx_shots_")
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

    def test_01_five_v_five_bot_mode_clean(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-bot", "VfxBotTester")
        page.wait_for_js("window.__lovGame?.time > 0.2", timeout=30.0)
        state = page.eval_js(
            """(() => {
                const g = window.__lovGame;
                return {
                    mode: g.mode,
                    running: g.running,
                    champCount: (g.champions || []).length,
                    hasVfx: !!g.abilities?.vfx,
                    gameTime: g.time,
                };
            })()"""
        )
        self.assertEqual(state["mode"], "bot")
        self.assertTrue(state["running"])
        self.assertEqual(state["champCount"], 10)
        self.assertTrue(state["hasVfx"])
        self.assertGreater(state["gameTime"], 0.2)
        self._assert_clean_page(page, "bot_5v5")

    def test_02_all_31_champions_124_abilities_and_contracts(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "VfxCastAllTester")

        res = page.eval_js(
            """(async () => {
                const { AGENTS } = await import('/js/config/agents.js');
                const THREE = await import('three');
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;

                // Spawn practice dummy in mid lane
                const p = g.localPlayer;
                p.pos.set(0, 0, 8);
                p.yaw = 0; // looking toward -Z
                p.pitch = -0.05;
                g.entities.spawnPracticeDummy(0, -10);
                const dummy = g.champions.find(c => c.isDummy) || g.champions.find(c => c !== p);
                if (dummy) {
                    dummy.pos.set(0, 0, -10);
                    dummy.hp = 99999;
                    dummy.maxHp = 99999;
                }

                // 1. Test spawnElementalBeam non-electric never forces lightning texture
                const beamBefore = vfx.effects.length;
                const nonElectricBeam = vfx.spawnElementalBeam(
                    new THREE.Vector3(0, 1.2, 0),
                    new THREE.Vector3(0, 1.2, -12),
                    'fire',
                    0xf97316,
                    2.0,
                    0.3
                );
                let nonElectricUsesLightning = false;
                if (nonElectricBeam?.mesh) {
                    nonElectricBeam.mesh.traverse(o => {
                        if (o.material?.map === vfx.tex.lightning) nonElectricUsesLightning = true;
                    });
                }

                // 2. Test all 31 champions x 4 slots = 124 abilities
                const castResults = [];
                const failures = [];
                for (const ag of AGENTS) {
                    abSys.clearAll();
                    g.switchLocalChampion(ag.id);
                    const lp = g.localPlayer;
                    lp.pos.set(0, 0, 8);
                    lp.yaw = 0;
                    lp.pitch = -0.04;
                    lp.hp = lp.maxHp;
                    lp.mp = lp.maxMp;
                    lp.energy = lp.maxEnergy || 100;
                    if (dummy) {
                        dummy.alive = true;
                        dummy.hp = 99999;
                        dummy.pos.set(0, 0, -10);
                    }

                    for (const slot of ['C', 'Q', 'E', 'X']) {
                        lp.cooldowns[slot] = 0;
                        lp.mp = lp.maxMp;
                        lp.energy = lp.maxEnergy || 100;
                        lp.equippedAbility = null;
                        lp.skillRanks[slot] = 1;
                        try {
                            const ok1 = abSys.castAbility(lp, slot, false, {});
                            let ok2 = false;
                            if (lp.equippedAbility) {
                                if (lp.equippedAbility.isSovaBow) {
                                    ok2 = abSys.castAbility(lp, slot, false, { executeEquipped: true, charge01: 0.75 });
                                } else {
                                    ok2 = abSys.castAbility(lp, slot, false, { executeEquipped: true });
                                }
                            }
                            if (ag.id === 'raze' && slot === 'X') {
                                g.tryFireWeapon(lp);
                            } else if (ag.id === 'jett' && slot === 'X') {
                                g.fireJettKnives(lp, false);
                            } else if (ag.id === 'chamber' && (slot === 'Q' || slot === 'X')) {
                                g.tryFireWeapon(lp);
                            } else if (ag.id === 'neon' && slot === 'X') {
                                g.tryFireWeapon(lp);
                                g._updateNeonContinuousLaser?.(lp, 0.016);
                            } else if (ag.id === 'sova' && slot === 'X') {
                                g.fireSovaUltShot?.(lp);
                            } else if (ag.id === 'steve' && slot === 'C') {
                                vfx.spawnSteveFishingLine(new THREE.Vector3(0, 1.4, 8), new THREE.Vector3(0, 1.0, -4), true, 0.3);
                            }
                            // For recall_beacon / anchor_tp, trigger return/teleport too
                            if (ag.id === 'yoru' && slot === 'E') {
                                abSys.castAbility(lp, 'E', false, {});
                            } else if (ag.id === 'chamber' && slot === 'E') {
                                abSys.castAbility(lp, 'E', false, {});
                            } else if (ag.id === 'phoenix' && slot === 'X') {
                                abSys.castAbility(lp, 'X', false, {});
                            } else if (ag.id === 'veto' && slot === 'C') {
                                abSys.castAbility(lp, 'C', false, {});
                            } else if (ag.id === 'waylay' && slot === 'E') {
                                abSys.castAbility(lp, 'E', false, {});
                            }
                            if (ag.id === 'iso' && slot === 'X' && abSys.isoDuel) {
                                abSys.endIsoDuel('test');
                            }
                            castResults.push({ agent: ag.id, slot, ok: !!(ok1 || ok2) });
                        } catch (err) {
                            failures.push({ agent: ag.id, slot, err: String(err?.stack || err) });
                        }
                        abSys.update(0.016);
                        vfx.update(0.016);
                    }
                }

                // 3. Specific ability contract checks
                abSys.clearAll();
                // Raze X rocket orientToVelocity
                g.switchLocalChampion('raze');
                const lpR = g.localPlayer;
                lpR.cooldowns.X = 0; lpR.mp = lpR.maxMp; lpR.skillRanks.X = 1;
                abSys.castAbility(lpR, 'X', false, {});
                g.tryFireWeapon(lpR);
                const razeProj = abSys.projectiles.find(pr => pr.isRazeRocket);
                const razeOrient = !!razeProj?.orientToVelocity;

                // Viper X Pit smoke contract
                abSys.clearAll();
                g.switchLocalChampion('viper');
                const lpV = g.localPlayer;
                lpV.cooldowns.X = 0; lpV.mp = lpV.maxMp; lpV.skillRanks.X = 1;
                abSys.castAbility(lpV, 'X', false, {});
                if (lpV.equippedAbility) abSys.castAbility(lpV, 'X', false, { executeEquipped: true });
                const viperSmoke = abSys.smokes.find(s => s.slotKey === 'X');
                const viperSmokeOk = !!(viperSmoke && typeof viperSmoke.createdAt === 'number' && typeof viperSmoke.duration === 'number' && vfx.animatedObjects.includes(viperSmoke.mesh));

                // Killjoy X Lockdown 42-node device preserved
                abSys.clearAll();
                g.switchLocalChampion('killjoy');
                const lpK = g.localPlayer;
                lpK.cooldowns.X = 0; lpK.mp = lpK.maxMp; lpK.skillRanks.X = 1;
                abSys.castAbility(lpK, 'X', false, {});
                if (lpK.equippedAbility) abSys.castAbility(lpK, 'X', false, { executeEquipped: true });
                const kjZone = abSys.zones.find(z => z.pulseStyle === 'kj_lockdown');
                let kjMeshCount = 0;
                let kjNodeCount = 0;
                if (kjZone?.mesh) kjZone.mesh.traverse(o => {
                    if (o !== kjZone.mesh) kjNodeCount++;
                    if (o.isMesh) kjMeshCount++;
                });

                // Tejo E Guided Salvo: no giant permanent 34m static cylinder
                abSys.clearAll();
                g.switchLocalChampion('tejo');
                const lpT = g.localPlayer;
                lpT.cooldowns.E = 0; lpT.mp = lpT.maxMp; lpT.skillRanks.E = 1;
                abSys.castAbility(lpT, 'E', false, {});
                if (lpT.equippedAbility) abSys.castAbility(lpT, 'E', false, { executeEquipped: true });
                let tejoTallCyl = false;
                for (const z of abSys.zones) {
                    z.mesh?.traverse(o => {
                        if (o.isMesh && o.geometry?.type === 'CylinderGeometry' && (o.geometry.parameters?.height >= 25 || o.scale.y >= 25)) {
                            tejoTallCyl = true;
                        }
                    });
                }

                // Miks X & Omen Q non-lightning verification
                abSys.clearAll();
                const miksRes = vfx.spawnMiksBassquake(0, 8, 0, -1, 24, 4.2, 0.72);
                const omenRes = vfx.spawnOmenParanoia(0, 8, 0, -1, 18, 2.5, 0.55);
                let miksUsesLightning = false;
                let omenUsesLightning = false;
                miksRes?.mesh?.traverse(o => { if (o.material?.map === vfx.tex.lightning) miksUsesLightning = true; });
                omenRes?.mesh?.traverse(o => { if (o.material?.map === vfx.tex.lightning) omenUsesLightning = true; });

                // 8 smokes distinct shared textures (including Miks E)
                const smokeAgents = ['brimstone', 'clove', 'harbor', 'jett', 'omen', 'miks', 'astra', 'viper'];
                const smokeTexIds = smokeAgents.map(a => vfx._makeAgentSmokeTexture(a, 0x38bdf8).uuid);
                const smokeTexIds2 = smokeAgents.map(a => vfx._makeAgentSmokeTexture(a, 0x38bdf8).uuid);

                abSys.clearAll();
                return {
                    agentCount: AGENTS.length,
                    castCount: castResults.length,
                    failures,
                    nonElectricUsesLightning,
                    razeOrient,
                    viperSmokeOk,
                    kjMeshCount,
                    kjNodeCount,
                    tejoTallCyl,
                    miksUsesLightning,
                    omenUsesLightning,
                    smokeSharedOk: JSON.stringify(smokeTexIds) === JSON.stringify(smokeTexIds2),
                    uniqueSmokeTexCount: new Set(smokeTexIds).size,
                };
            })()""",
            await_promise=True,
        )

        self.assertEqual(res["agentCount"], 31)
        self.assertEqual(res["castCount"], 124)
        self.assertEqual(res["failures"], [], f"Ability cast failures: {res['failures']}")
        self.assertFalse(res["nonElectricUsesLightning"], "spawnElementalBeam('fire', r=2.0) must NOT use tex.lightning")
        self.assertTrue(res["razeOrient"], "Raze X rocket must have orientToVelocity=true")
        self.assertTrue(res["viperSmokeOk"], "Viper X Pit smoke missing createdAt/duration/trackAnimatedGroup")
        self.assertGreaterEqual(res["kjNodeCount"], 42, f"Killjoy X Lockdown must preserve 42-node device (got nodes={res['kjNodeCount']}, meshes={res['kjMeshCount']})")
        self.assertGreaterEqual(res["kjMeshCount"], 38)
        self.assertFalse(res["tejoTallCyl"], "Tejo E must not spawn a permanent 34m static cylinder")
        self.assertFalse(res["miksUsesLightning"], "Miks X Bassquake must NOT use tex.lightning")
        self.assertFalse(res["omenUsesLightning"], "Omen Q Paranoia must NOT use tex.lightning")
        self.assertTrue(res["smokeSharedOk"], "Smoke textures must be shared cached instances")
        self.assertEqual(res["uniqueSmokeTexCount"], 8, "All 8 smoke agents including Miks E must have distinct textures")
        self._assert_clean_page(page, "all_31_champions")

    def test_03_all_9_walls_motion_damage_and_visual_screenshots(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "VfxWallVisualTester")

        wall_report = page.eval_js(
            """(async () => {
                const { VFX_SHARED_TIME } = await import('/js/engine/vfx_shaders.js');
                const g = window.__lovGame;
                const vfx = g.abilities.vfx;
                const specs = [
                    { kind: 'sage', elem: 'ice', w: 13, h: 5.0, col: 0x2dd4bf, opts: {} },
                    { kind: 'phoenix', elem: 'fire', w: 14, h: 4.5, col: 0xf97316, opts: {} },
                    { kind: 'viper', elem: 'poison', w: 18, h: 4.5, col: 0x22c55e, opts: {} },
                    { kind: 'harbor', elem: 'water', w: 18, h: 4.8, col: 0x06b6d4, opts: {} },
                    { kind: 'neon', elem: 'electric', w: 20, h: 4.5, col: 0x38bdf8, opts: { alongZ: true } },
                    { kind: 'iso', elem: 'cosmic', w: 12, h: 4.5, col: 0xa855f7, opts: {} },
                    { kind: 'astra', elem: 'cosmic', w: 45, h: 10.0, col: 0x9333ea, opts: {} },
                    { kind: 'deadlock', elem: 'electric', w: 14, h: 5.0, col: 0x38bdf8, opts: {} },
                ];

                const results = [];
                for (const s of specs) {
                    const grp = s.kind === 'deadlock'
                        ? vfx.createDeadlockBarrierMesh(s.w, s.h, s.col, s.opts)
                        : vfx.createElementalWall(s.elem, s.w, s.h, s.col, s.kind, s.opts);
                    grp.position.set(0, 0, -8);
                    g.scene.add(grp);
                    vfx.trackAnimatedGroup(grp);

                    const content = grp.children[0];
                    const t0 = VFX_SHARED_TIME.value;
                    let meshCount = 0;
                    let sharedGeoCount = 0;
                    grp.traverse(o => {
                        if (o.isMesh) {
                            meshCount++;
                            if (o.userData?.sharedGeometry) sharedGeoCount++;
                        }
                    });
                    const snap0 = grp.children[0]?.children.map(c => ({
                        px: c.position.x, py: c.position.y, pz: c.position.z,
                        rx: c.rotation.x, ry: c.rotation.y, rz: c.rotation.z,
                        sx: c.scale.x, sy: c.scale.y, sz: c.scale.z,
                        op: c.material?.opacity ?? 1,
                    })) || [];

                    for (let k = 0; k < 30; k++) {
                        vfx.update(1 / 60);
                    }
                    const t1 = VFX_SHARED_TIME.value;
                    const snap1 = grp.children[0]?.children.map(c => ({
                        px: c.position.x, py: c.position.y, pz: c.position.z,
                        rx: c.rotation.x, ry: c.rotation.y, rz: c.rotation.z,
                        sx: c.scale.x, sy: c.scale.y, sz: c.scale.z,
                        op: c.material?.opacity ?? 1,
                    })) || [];

                    let transformChanged = false;
                    for (let i = 0; i < Math.min(snap0.length, snap1.length); i++) {
                        const a = snap0[i], b = snap1[i];
                        if (
                            Math.abs(a.px - b.px) > 1e-5 || Math.abs(a.py - b.py) > 1e-5 || Math.abs(a.pz - b.pz) > 1e-5 ||
                            Math.abs(a.rx - b.rx) > 1e-5 || Math.abs(a.ry - b.ry) > 1e-5 || Math.abs(a.rz - b.rz) > 1e-5 ||
                            Math.abs(a.sx - b.sx) > 1e-5 || Math.abs(a.sy - b.sy) > 1e-5 || Math.abs(a.sz - b.sz) > 1e-5 ||
                            Math.abs(a.op - b.op) > 1e-5
                        ) {
                            transformChanged = true;
                            break;
                        }
                    }

                    // Sage HP feedback test
                    let sageHpChanged = false;
                    if (s.kind === 'sage') {
                        const beforeExtra = grp.userData.hpMaterials?.[0]?.userData?._uExtra?.value?.x ?? null;
                        vfx.updateWallState({ mesh: grp, hp: 100, maxHp: 400 }, 0.016);
                        const afterExtra = grp.userData.hpMaterials?.[0]?.userData?._uExtra?.value?.x ?? null;
                        sageHpChanged = beforeExtra !== null && afterExtra !== null && Math.abs(beforeExtra - afterExtra) > 0.5;
                    }

                    const alongZOk = !s.opts.alongZ || (Math.abs((content?.rotation?.y || 0) - Math.PI / 2) < 0.01);

                    results.push({
                        kind: s.kind,
                        hasContentChild: !!content,
                        meshCount,
                        sharedGeoCount,
                        dtAdvanced: t1 - t0,
                        hasShaderTimeUniform: true,
                        transformChanged,
                        alongZOk,
                        sageHpChanged,
                    });
                    g.abilities._disposeObject(grp);
                }

                // Iso arena 3-barrier test
                const isoWall = vfx.createIsoArenaWallMesh(10, 6.2, 0.9, 0xa855f7);
                let hasOpaqueCore = false;
                let hasShell = false;
                isoWall.traverse(o => {
                    if (o.isMesh) {
                        if (o.material && o.material.transparent === false) hasOpaqueCore = true;
                        else hasShell = true;
                    }
                });
                g.abilities._disposeObject(isoWall);

                return { results, isoArenaOpaqueCore: hasOpaqueCore, isoArenaShell: hasShell };
            })()""",
            await_promise=True,
        )

        for r in wall_report["results"]:
            self.assertTrue(r["hasContentChild"], f"Wall {r['kind']} missing content wrapper")
            self.assertGreaterEqual(r["meshCount"], 2, f"Wall {r['kind']} lacks volumetric depth meshes")
            self.assertGreater(r["dtAdvanced"], 0.45, f"VFX_SHARED_TIME did not advance for {r['kind']}")
            self.assertTrue(r["alongZOk"], f"Neon C alongZ alignment broken")
            if r["kind"] == "sage":
                self.assertTrue(r["sageHpChanged"], "Sage C wall HP damage feedback did not update uExtra")
        self.assertTrue(wall_report["isoArenaOpaqueCore"], "Iso X arena wall must keep opaque sight-blocking core")
        self.assertTrue(wall_report["isoArenaShell"], "Iso X arena wall must have animated outer holographic shell")

        # Capture visual screenshots for inspection if LOV_VFX_SCREENSHOT_DIR is set (or temp dir)
        def snap_scene(fname, setup_js, cam_pos=(0, 3.8, 12.5), look_at=(0, 1.8, -4.0)):
            page.eval_js(
                f"""(() => {{
                    const g = window.__lovGame;
                    g.running = false;
                    g.abilities.clearAll();
                    if (g.localPlayer) {{
                        g.localPlayer.pos.set(0, 0, 8);
                        g.localPlayer.yaw = 0;
                        g.localPlayer.pitch = 0;
                        if (g.localPlayer.mesh) g.localPlayer.mesh.visible = false;
                    }}
                    if (g.fpWeapon) g.fpWeapon.visible = false;
                    {setup_js}
                    for (let i = 0; i < 18; i++) g.abilities.vfx.update(1 / 60);
                    g.camera.position.set({cam_pos[0]}, {cam_pos[1]}, {cam_pos[2]});
                    g.camera.lookAt({look_at[0]}, {look_at[1]}, {look_at[2]});
                    g.renderer.render(g.scene, g.camera);
                }})()"""
            )
            return self._save_screenshot(page, fname)

        # Representative Walls
        for kind, elem, w, h, col in [
            ("sage", "ice", 13, 5.0, "0x2dd4bf"),
            ("phoenix", "fire", 14, 4.5, "0xf97316"),
            ("viper", "poison", 18, 4.5, "0x22c55e"),
            ("harbor", "water", 18, 4.8, "0x06b6d4"),
            ("iso", "cosmic", 12, 4.5, "0xa855f7"),
            ("astra", "cosmic", 32, 8.5, "0x9333ea"),
        ]:
            snap_scene(
                f"wall_{kind}.png",
                f"""const wm = g.abilities.vfx.createElementalWall('{elem}', {w}, {h}, {col}, '{kind}', {{}});
                    wm.position.set(0, 0, -4); g.scene.add(wm); g.abilities.vfx.trackAnimatedGroup(wm);""",
                cam_pos=(6.5, 4.2, 8.5),
                look_at=(0, 2.2, -4.0),
            )
        snap_scene(
            "wall_neon_twin.png",
            """for (const sx of [-2.4, 2.4]) {
                const wm = g.abilities.vfx.createElementalWall('electric', 18, 4.5, 0x38bdf8, 'neon', { alongZ: true });
                wm.position.set(sx, 0, 5); g.scene.add(wm); g.abilities.vfx.trackAnimatedGroup(wm);
            }""",
            cam_pos=(0, 4.6, 10.5),
            look_at=(0, 1.8, -6.0),
        )
        snap_scene(
            "wall_deadlock.png",
            """const wm = g.abilities.vfx.createDeadlockBarrierMesh(14, 5.0, 0x38bdf8, {});
               wm.position.set(0, 0, -4); g.scene.add(wm); g.abilities.vfx.trackAnimatedGroup(wm);""",
            cam_pos=(5.0, 4.0, 8.0),
            look_at=(0, 2.0, -4.0),
        )

        # Representative Beams (Miks X, Omen Q, Waylay X, Neon X, Sova X)
        snap_scene(
            "beam_miks_x.png",
            "g.abilities.vfx.spawnMiksBassquake(0, 6, 0, -1, 24, 4.2, 1.5);",
            cam_pos=(6.5, 4.5, 9.0),
            look_at=(0, 1.5, -5.0),
        )
        snap_scene(
            "beam_omen_q.png",
            "g.abilities.vfx.spawnOmenParanoia(0, 6, 0, -1, 20, 2.5, 1.5);",
            cam_pos=(5.5, 3.8, 8.5),
            look_at=(0, 1.5, -4.0),
        )
        snap_scene(
            "beam_waylay_x.png",
            "g.abilities.vfx.spawnWaylayConvergentPaths(0, 6, 0, -1, 24, 5.2, 1.5);",
            cam_pos=(6.0, 4.2, 9.0),
            look_at=(0, 1.5, -5.0),
        )
        snap_scene(
            "beam_sova_x.png",
            "const THREE = window.__lovTHREE || null; g.abilities.vfx.spawnSovaFuryBeam({x:0,y:1.4,z:7},{x:0,y:1.4,z:-16},1.5);",
            cam_pos=(5.5, 3.8, 9.0),
            look_at=(0, 1.4, -4.0),
        )

        # Representative AoE Zones & Smokes
        snap_scene(
            "aoe_brimstone_x.png",
            """const zm = g.abilities.vfx.createElementalZone('fire', 7.5, 0xf97316, { pulseStyle: 'orbital_laser', agentId: 'brimstone', duration: 4.0 });
               zm.position.set(0, 0, -4); g.scene.add(zm); g.abilities.vfx.trackAnimatedGroup(zm);""",
            cam_pos=(0, 7.5, 11.0),
            look_at=(0, 2.5, -4.0),
        )
        snap_scene(
            "aoe_viper_x_pit.png",
            """const zm = g.abilities.vfx.createElementalZone('poison', 10.5, 0x16a34a, { pulseStyle: 'viper_acid', viperPit: true, agentId: 'viper', duration: 8.0 });
               zm.position.set(0, 0, -4); g.scene.add(zm); g.abilities.vfx.trackAnimatedGroup(zm);
               const sm = g.abilities.vfx.createElementalSmoke('poison', 10.5, 0x16a34a, 'viper');
               sm.position.set(0, 0, -4); g.scene.add(sm); g.abilities.vfx.trackAnimatedGroup(sm);""",
            cam_pos=(0, 8.5, 14.0),
            look_at=(0, 2.0, -4.0),
        )
        snap_scene(
            "aoe_killjoy_x.png",
            """const zm = g.abilities.vfx.createElementalZone('electric', 11.0, 0xa855f7, { pulseStyle: 'kj_lockdown', agentId: 'killjoy', duration: 4.0 });
               zm.position.set(0, 0, -4); g.scene.add(zm); g.abilities.vfx.trackAnimatedGroup(zm);""",
            cam_pos=(0, 8.5, 14.0),
            look_at=(0, 2.0, -4.0),
        )
        snap_scene(
            "aoe_fade_q_and_miks_ce.png",
            """const z1 = g.abilities.vfx.createElementalZone('shadow', 5.2, 0x4f46e5, { pulseStyle: 'shadow_seize', agentId: 'fade', duration: 4.0 });
               z1.position.set(-6, 0, -4); g.scene.add(z1); g.abilities.vfx.trackAnimatedGroup(z1);
               const z2 = g.abilities.vfx.createElementalZone('electric', 5.0, 0x06b6d4, { pulseStyle: 'miks_pulse', agentId: 'miks', slotKey: 'C', duration: 4.0 });
               z2.position.set(6, 0, -4); g.scene.add(z2); g.abilities.vfx.trackAnimatedGroup(z2);
               const sm = g.abilities.vfx.createElementalSmoke('electric', 4.5, 0x06b6d4, 'miks');
               sm.position.set(0, 0, -10); g.scene.add(sm); g.abilities.vfx.trackAnimatedGroup(sm);""",
            cam_pos=(0, 9.5, 12.0),
            look_at=(0, 1.0, -5.0),
        )

        # Representative Crossovers (Steve, Mario, Freddy, Kirby)
        snap_scene(
            "crossovers_all4.png",
            """g.abilities.vfx.spawnSteveFishingLine({x:-8,y:1.5,z:4}, {x:-8,y:0.6,z:-4}, true, 1.5);
               g.abilities.vfx.spawnBuffAura({x:-8,y:0,z:4}, 'steve', 'nature', 0x22d3ee, 1.5);
               g.abilities.vfx.spawnBuffAura({x:-3,y:0,z:-2}, 'mario', 'fire', 0xfef08a, 1.5);
               g.abilities.vfx.spawnRedTripleClawSlash({x:3,y:0,z:0}, 0, 6.2);
               g.abilities.vfx.spawnBlackShockwave(3, -3, 8);
               const kz = g.abilities.vfx.createElementalZone('cosmic', 4.5, 0xf9a8d4, { pulseStyle: 'kirby_inhale', agentId: 'kirby', duration: 4.0 });
               kz.position.set(8, 0, -3); g.scene.add(kz); g.abilities.vfx.trackAnimatedGroup(kz);""",
            cam_pos=(0, 7.5, 13.5),
            look_at=(0, 1.2, -2.0),
        )

        # Resume loop cleanly
        page.eval_js(
            """(() => {
                const g = window.__lovGame;
                g.abilities.clearAll();
                if (g.localPlayer?.mesh) g.localPlayer.mesh.visible = true;
                if (g.fpWeapon) g.fpWeapon.visible = true;
                g.running = true;
                g._lastFrame = performance.now();
                requestAnimationFrame((t) => g._loop(t));
            })()"""
        )
        self._assert_clean_page(page, "walls_and_visuals")

    def test_04_teamfight_performance_and_memory_cleanup(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "VfxPerfTester")

        perf = page.eval_js(
            """(async () => {
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;

                // Ensure running loop and warmup complete
                abSys.clearAll();
                g.renderer.render(g.scene, g.camera);

                async function measureRaf(n) {
                    const ds = [];
                    let prev = performance.now();
                    for (let i = 0; i < n; i++) {
                        await new Promise(r => requestAnimationFrame(t => {
                            ds.push(t - prev);
                            prev = t;
                            r();
                        }));
                    }
                    const s = [...ds].sort((a, b) => a - b);
                    return {
                        medianMs: s[Math.floor(s.length / 2)],
                        maxMs: s[s.length - 1],
                        samples: ds,
                    };
                }

                // Measure baseline frame pacing before teamfight VFX
                const basePerf = await measureRaf(8);
                const memBase = { ...g.renderer.info.memory };
                const progBase = g.renderer.info.programs ? g.renderer.info.programs.length : 0;

                function spawnHeavyTeamfight() {
                    const walls = [
                        ['ice', 13, 5, 0x2dd4bf, 'sage', { x: -10, z: -6 }],
                        ['fire', 14, 4.5, 0xf97316, 'phoenix', { x: 10, z: -6 }],
                        ['poison', 18, 4.5, 0x22c55e, 'viper', { x: 0, z: -12 }],
                        ['water', 18, 4.8, 0x06b6d4, 'harbor', { x: 0, z: 4 }],
                    ];
                    for (const [el, w, h, col, ag, pos] of walls) {
                        const m = vfx.createElementalWall(el, w, h, col, ag, {});
                        m.position.set(pos.x, 0, pos.z);
                        g.scene.add(m);
                        vfx.trackAnimatedGroup(m);
                        abSys.walls.push({ x: pos.x, z: pos.z, yaw: 0, width: w, halfDepth: 0.4, height: h, hp: 400, maxHp: 400, createdAt: g.time, until: g.time + 2.5, mesh: m });
                    }
                    const zones = [
                        ['fire', 7.5, 0xf97316, { pulseStyle: 'orbital_laser', agentId: 'brimstone', duration: 2.5 }, -4, -4],
                        ['poison', 9.0, 0x16a34a, { pulseStyle: 'viper_acid', viperPit: true, agentId: 'viper', duration: 2.5 }, 4, -4],
                        ['electric', 10.0, 0xa855f7, { pulseStyle: 'kj_lockdown', agentId: 'killjoy', duration: 2.5 }, 0, -6],
                        ['shadow', 5.2, 0x4f46e5, { pulseStyle: 'shadow_seize', agentId: 'fade', duration: 2.5 }, -6, 2],
                    ];
                    for (const [el, rad, col, opts, zx, zz] of zones) {
                        const zm = vfx.createElementalZone(el, rad, col, opts);
                        zm.position.set(zx, 0, zz);
                        g.scene.add(zm);
                        vfx.trackAnimatedGroup(zm);
                        abSys.zones.push({ x: zx, z: zz, radius: rad, until: g.time + 2.5, nextTick: g.time + 99, interval: 1, dmgPerTick: 0, mesh: zm });
                    }
                    const sm = vfx.createElementalSmoke('electric', 4.5, 0x06b6d4, 'miks');
                    sm.position.set(6, 0, 2);
                    g.scene.add(sm);
                    vfx.trackAnimatedGroup(sm);
                    abSys.smokes.push({ x: 6, z: 2, radius: 4.5, createdAt: g.time, duration: 2.5, until: g.time + 2.5, mesh: sm, dmgPerSec: 0, nextTick: g.time + 99 });

                    vfx.spawnMiksBassquake(0, 8, 0, -1, 24, 4.2, 1.2);
                    vfx.spawnOmenParanoia(-4, 8, 0, -1, 20, 2.5, 1.2);
                    vfx.spawnWaylayConvergentPaths(4, 8, 0, -1, 24, 5.2, 1.2);
                }

                // Cycle 1: measure frame pacing during 12 simultaneous heavy abilities
                spawnHeavyTeamfight();
                const tfPerf = await measureRaf(10);
                const memPeak = { ...g.renderer.info.memory };
                const progPeak = g.renderer.info.programs ? g.renderer.info.programs.length : 0;

                // Measure pure JS CPU simulation tick cost for 60 teamfight updates
                const tCpuStart = performance.now();
                for (let i = 0; i < 60; i++) {
                    vfx.update(1 / 60);
                }
                const cpuAvgMs = (performance.now() - tCpuStart) / 60.0;

                g.resetPracticeMap();
                g.renderer.render(g.scene, g.camera);
                const memAfterReset1 = { ...g.renderer.info.memory };
                const progAfterReset1 = g.renderer.info.programs ? g.renderer.info.programs.length : 0;
                const countsAfterReset1 = {
                    effects: vfx.effects.length,
                    animated: vfx.animatedObjects.length,
                    walls: abSys.walls.length,
                    zones: abSys.zones.length,
                    smokes: abSys.smokes.length,
                };

                // Cycle 2: repeat to confirm zero unbounded texture/geometry/shader-program leak
                spawnHeavyTeamfight();
                g.renderer.render(g.scene, g.camera);
                const progAfterCycle2 = g.renderer.info.programs ? g.renderer.info.programs.length : 0;
                g.resetPracticeMap();
                g.renderer.render(g.scene, g.camera);
                const memAfterReset2 = { ...g.renderer.info.memory };

                return {
                    memBase,
                    memPeak,
                    memAfterReset1,
                    memAfterReset2,
                    progBase,
                    progPeak,
                    progAfterReset1,
                    progAfterCycle2,
                    countsAfterReset1,
                    baseMedianMs: basePerf.medianMs,
                    medianMs: tfPerf.medianMs,
                    maxMs: tfPerf.maxMs,
                    cpuAvgMs,
                };
            })()""",
            await_promise=True,
            timeout=120.0,
        )

        self.assertEqual(
            perf["countsAfterReset1"],
            {"effects": 0, "animated": 0, "walls": 0, "zones": 0, "smokes": 0},
            f"resetPracticeMap() left stale VFX objects: {perf['countsAfterReset1']}",
        )
        # Texture count must NOT grow across cycles (zero per-cast CanvasTexture.clone leak)
        self.assertEqual(
            perf["memAfterReset2"]["textures"],
            perf["memAfterReset1"]["textures"],
            f"Texture leak detected between reset cycles: {perf}",
        )
        # Geometries must not leak across cycles
        self.assertLessEqual(
            perf["memAfterReset2"]["geometries"],
            perf["memAfterReset1"]["geometries"] + 2,
            f"Geometry leak detected between reset cycles: {perf}",
        )
        # Shader program count must remain stable across repeated cast cycles (zero per-cast shader recompile)
        self.assertEqual(
            perf["progAfterCycle2"],
            perf["progPeak"],
            f"Shader program recompile leak detected across cycles: {perf}",
        )
        # Teamfight VFX must not add runaway frame-time overhead vs baseline renderer frame time
        allowed_ms = max(120.0, perf["baseMedianMs"] * 1.35 + 40.0)
        self.assertLessEqual(
            perf["medianMs"],
            allowed_ms,
            f"Teamfight median frame delta {perf['medianMs']:.1f}ms exceeded budget {allowed_ms:.1f}ms (base={perf['baseMedianMs']:.1f}ms)",
        )
        # Pure JS VFX simulation update cost must stay tiny (< 5ms per frame)
        self.assertLess(
            perf["cpuAvgMs"],
            5.0,
            f"VFX JS update(1/60) avg {perf['cpuAvgMs']:.2f}ms too slow",
        )
        self._assert_clean_page(page, "perf_and_memory")
        print(
            f"\n[PERF_EVIDENCE] baseMedianMs={perf['baseMedianMs']:.2f} tfMedianMs={perf['medianMs']:.2f} "
            f"cpuAvgMs={perf['cpuAvgMs']:.3f} progBase={perf['progBase']} progPeak={perf['progPeak']} "
            f"progCycle2={perf['progAfterCycle2']} memAfterReset1={perf['memAfterReset1']} memAfterReset2={perf['memAfterReset2']}"
        )

    def test_05_adversarial_boundary_non_host_and_lightning_audit(self):
        # 1. Boundary, orientToVelocity, Iso X opaque dissolve, & non-Neon lightning audit
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "VfxBoundaryTester")
        res = page.eval_js(
            """(async () => {
                const THREE = await import('three');
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;
                g.running = false;

                // Neon C twin alongZ walls at cardinal & diagonal angles
                const neonErrs = [];
                for (const ang of [0, Math.PI / 4, Math.PI / 2, -3 * Math.PI / 4]) {
                    abSys.clearAll();
                    g.switchLocalChampion('neon');
                    const lp = g.localPlayer;
                    lp.pos.set(0, 0, 0); lp.yaw = ang; lp.cooldowns.C = 0; lp.skillRanks.C = 1;
                    abSys.castAbility(lp, 'C', false, {});
                    if (lp.equippedAbility) abSys.castAbility(lp, 'C', false, { executeEquipped: true });
                    const twin = abSys.walls.filter(w => w.owner === lp);
                    if (twin.length !== 2) neonErrs.push(`ang=${ang}: count=${twin.length}`);
                    for (const w of twin) {
                        w.mesh.updateMatrixWorld(true);
                        let sheetWorld = null;
                        w.mesh.traverse(o => {
                            if (!sheetWorld && o.isMesh && o.geometry?.type === 'PlaneGeometry') {
                                sheetWorld = new THREE.Vector3();
                                o.getWorldPosition(sheetWorld);
                            }
                        });
                        if (!sheetWorld || Math.hypot(w.x - sheetWorld.x, w.z - sheetWorld.z) > 0.25) {
                            neonErrs.push(`ang=${ang}: mismatch (${w.x},${w.z}) vs (${sheetWorld?.x},${sheetWorld?.z})`);
                        }
                    }
                }

                // orientToVelocity edge angles (vertical, horizontal, near-zero, exact-zero)
                const orientFails = [];
                for (const [name, style, vx, vy, vz] of [
                    ['oblique', 'raze_rocket', 20, 15, -20],
                    ['vertical', 'raze_rocket', 0, 30, 0],
                    ['horizontal', 'deadlock_hook', 25, 0, 0],
                    ['near_zero', 'raze_rocket', 1e-12, 0, -1e-12],
                    ['exact_zero', 'jett_kunai', 0, 0, 0],
                    ['sova_vert', 'sova_shock', 0, -25, 0],
                ]) {
                    abSys.clearAll();
                    const m = vfx.createThrownOrb('fire', 0xf97316, { style });
                    m.position.set(0, 2, 0);
                    g.scene.add(m);
                    abSys.projectiles.push({
                        owner: g.localPlayer, team: 'blue', slotKey: 'X',
                        x: 0, y: 2, z: 0, vx, vy, vz,
                        dist: 0, maxRange: 50, radius: 5, dmg: 0, dmgType: 'physical',
                        orientToVelocity: true, element: 'fire', color: 0xf97316, mesh: m,
                    });
                    for (let k = 0; k < 4; k++) abSys.update(0.016);
                    const q = m.quaternion;
                    if (![q.x, q.y, q.z, q.w].every(Number.isFinite)) orientFails.push(name);
                }

                // Iso X arena 3 barriers opaque core during rem < 1.4s dissolve
                abSys.clearAll();
                abSys._buildIsoArenaWalls(g.time);
                const isoBarriers = abSys.walls.filter(w => w.isIsoArenaWall);
                g.time = isoBarriers[0].until - 0.3;
                abSys.update(0.016);
                const isoOpaqueOk = isoBarriers.length === 3 && isoBarriers.every(b => {
                    let ok = false;
                    b.mesh.traverse(o => {
                        if (o.isMesh && o.material && o.material.transparent === false && o.material.opacity === 1) ok = true;
                    });
                    return ok;
                });

                // Non-Neon bespoke ability lightning audit
                const lightningHits = [];
                const check = (lbl, fn) => {
                    abSys.clearAll();
                    fn();
                    for (const ef of vfx.effects) {
                        ef.mesh?.traverse(o => {
                            if (o.material?.map === vfx.tex.lightning) lightningHits.push(`${lbl}:tex`);
                            if (o.isLine && o.material?.color?.getHex?.() === 0xe0f2fe) lightningHits.push(`${lbl}:arc`);
                        });
                    }
                    for (const pt of vfx.particles) {
                        if (pt.sprite?.material?.map === vfx.tex.lightning) lightningHits.push(`${lbl}:ptex`);
                    }
                };
                check('miks_x', () => vfx.spawnMiksBassquake(0, 8, 0, -1, 24, 4.2, 0.72));
                check('omen_q', () => vfx.spawnOmenParanoia(0, 8, 0, -1, 18, 2.5, 0.55));
                check('iso_q', () => vfx.spawnIsoUndercut(0, 8, 0, -1, 26, 4.0, 0.52));
                check('waylay_x', () => vfx.spawnWaylayConvergentPaths(0, 8, 0, -1, 32, 20.0, 0.68));
                check('sova_x', () => vfx.spawnSovaFuryBeam({x:0,y:1.5,z:8}, {x:0,y:1.5,z:-40}, 0.45));
                check('jett_x', () => vfx.spawnJettKnifeProj({x:0,y:1.5,z:8}, {x:0,y:1.5,z:-20}, 0.16));
                check('chamber_q', () => vfx.spawnChamberShotBeam({x:0,y:1.5,z:8}, {x:0,y:1.5,z:-40}, false, 0.24));
                check('chamber_x', () => vfx.spawnChamberShotBeam({x:0,y:1.5,z:8}, {x:0,y:1.5,z:-40}, true, 0.30));
                check('steve_c', () => vfx.spawnSteveFishingLine({x:0,y:1.5,z:8}, {x:0,y:1.0,z:-4}, true, 0.35));
                check('yoru_e', () => vfx.spawnYoruTeleportRift(0, 8, 0, -10, 0x2563eb));
                check('yoru_c', () => vfx.spawnYoruFlashBurst(0, 1.0, -4, 7.5, 0x38bdf8, 0.65));
                check('veto_x', () => vfx.spawnVetoEvolutionBurst({x:0,y:0,z:8}, 0.85));
                check('veto_e', () => vfx.spawnVetoInterceptorZap({x:0,y:0.9,z:0}, {x:2,y:1.2,z:-4}, 0.26));
                check('fade_q', () => vfx.spawnInkTethers(0, 0, [{pos:{x:2,y:0,z:-3}}], 2.0));
                check('skye_c', () => vfx.spawnSkyeHealTether({x:0,y:1,z:8}, {x:2,y:1,z:6}, 0.34));
                check('gekko_e', () => vfx.spawnGekkoDizzyBolt({x:0,y:2,z:4}, {x:0,y:1.3,z:-6}, 0.32));
                check('kj_e', () => vfx.spawnTurretPulseTracer({x:0,y:1.05,z:0}, {x:0,y:1.15,z:-8}, 0.14));
                check('deadlock_x', () => vfx.spawnDeadlockHookTether({x:0,y:1.2,z:8}, {x:0,y:1.0,z:-4}, 0.45));

                abSys.clearAll();
                return { neonErrs, orientFails, isoOpaqueOk, lightningHits };
            })()""",
            await_promise=True,
            timeout=90.0,
        )
        self.assertEqual(res["neonErrs"], [], f"Neon C alongZ alignment errors: {res['neonErrs']}")
        self.assertEqual(res["orientFails"], [], f"orientToVelocity NaN errors: {res['orientFails']}")
        self.assertTrue(res["isoOpaqueOk"], "Iso X arena barriers failed opaque core check during dissolve")
        self.assertEqual(res["lightningHits"], [], f"Non-Neon abilities used lightning: {res['lightningHits']}")
        self._assert_clean_page(page, "adversarial_boundary")

        # 2. Non-host compacted JS build execution probe via ReverseProxyServer
        parsed = urllib.request.urlparse(self.base_url)
        px = ReverseProxyServer(parsed.hostname or "127.0.0.1", parsed.port or 8080, "203.0.113.201", fake_host="play.vfxprobe.test")
        px.start()
        try:
            nh_page = self._open_tracked_page(1280, 720)
            nh_page.navigate(f"http://127.0.0.1:{px.port}/")
            nh_page.wait_for_js("document.getElementById('home-player-name') !== null")
            info = nh_page.eval_js("fetch('/api/info').then(r => r.json())", await_promise=True)
            self.assertFalse(info["isHost"])
            nh_ok = nh_page.eval_js(
                """(async () => {
                    const THREE = await import('three');
                    const sh = await import('/js/engine/vfx_shaders.js');
                    const wl = await import('/js/engine/vfx_walls.js');
                    const zn = await import('/js/engine/vfx_zones.js');
                    const abVfx = await import('/js/engine/vfx_abilities.js');
                    const { ElementalVFX } = await import('/js/engine/vfx.js');
                    const { AbilitySystem } = await import('/js/engine/abilities.js');
                    const { GameEngine } = await import('/js/engine/game.js');
                    if (!sh?.VFX_SHARED_TIME || !wl?.createElementalWallMesh || !zn?.buildElementalZoneMesh || !abVfx?.spawnMiksBassquake || !AbilitySystem || !GameEngine) {
                        return { ok: false, reason: 'missing module export' };
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = 256;
                    canvas.height = 256;
                    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
                    const scene = new THREE.Scene();
                    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
                    camera.position.set(0, 3, 10);
                    camera.lookAt(0, 1, 0);

                    const vfx = new ElementalVFX(scene);
                    vfx.warmup(renderer, scene, camera);

                    const wallSpecs = [
                        ['ice', 13, 5, 0x2dd4bf, 'sage'],
                        ['fire', 14, 4.5, 0xf97316, 'phoenix'],
                        ['poison', 18, 4.5, 0x22c55e, 'viper'],
                        ['electric', 20, 4.5, 0x38bdf8, 'neon'],
                        ['cosmic', 12, 4.5, 0xa855f7, 'iso'],
                        ['electric', 14, 5.0, 0x38bdf8, 'deadlock'],
                    ];
                    let wallChildren = 0;
                    for (const [el, w, h, col, ag] of wallSpecs) {
                        const wm = ag === 'deadlock'
                            ? vfx.createDeadlockBarrierMesh(w, h, col, {})
                            : vfx.createElementalWall(el, w, h, col, ag, ag === 'neon' ? { alongZ: true } : {});
                        scene.add(wm);
                        vfx.trackAnimatedGroup(wm);
                        wallChildren += wm.children.length;
                    }
                    const zm = vfx.createElementalZone('fire', 6.5, 0xf97316, { pulseStyle: 'orbital_laser', agentId: 'brimstone', duration: 2.0 });
                    scene.add(zm);
                    vfx.trackAnimatedGroup(zm);
                    const sm = vfx.createElementalSmoke('electric', 4.5, 0x06b6d4, 'miks');
                    scene.add(sm);
                    vfx.trackAnimatedGroup(sm);

                    vfx.spawnMiksBassquake(0, 6, 0, -1, 20, 4.2, 0.7);
                    vfx.spawnOmenParanoia(0, 6, 0, -1, 18, 2.5, 0.55);
                    vfx.update(0.016);
                    renderer.render(scene, camera);

                    vfx.clearAll();
                    renderer.dispose();
                    return {
                        ok: wallChildren >= 6 && vfx.effects.length === 0 && vfx.animatedObjects.length === 0,
                        wallChildren,
                    };
                })()""",
                await_promise=True,
                timeout=60.0,
            )
            self.assertTrue(nh_ok["ok"], f"Non-host compacted VFX check failed: {nh_ok}")
            self._assert_clean_page(nh_page, "non_host_compacted")
        finally:
            px.stop()

    def test_06_champion_switch_cancels_pending_iso_duel_and_hides_neon_laser(self):
        page = self._open_tracked_page(1280, 720)
        self._launch_mode(page, "#btn-mode-practice", "VfxSwitchRaceTester")
        res = page.eval_js(
            """(() => {
                const g = window.__lovGame;
                const abSys = g.abilities;
                g.running = false;
                abSys.clearAll();

                // A. Neon X laser active -> switchLocalChampion('jett') must immediately hide _neonLaserGroup
                g.switchLocalChampion('neon');
                let lp = g.localPlayer;
                lp.pos.set(0, 0, 8); lp.yaw = 0; lp.pitch = 0;
                lp.cooldowns.X = 0; lp.skillRanks.X = 1; lp.mp = 100; lp.energy = 100;
                abSys.castAbility(lp, 'X', false, {});
                g.mouseDownLeft = true;
                g._updateNeonContinuousLaser(lp, 0.016);
                const laserVisibleBefore = !!g._neonLaserGroup?.visible;
                g.switchLocalChampion('jett');
                const laserVisibleImmediatelyAfter = !!g._neonLaserGroup?.visible;
                g.mouseDownLeft = false;

                // B. Iso X cast -> switchLocalChampion('sage') before 1.0s delayedCast fires must NOT teleport Sage to Y=-60
                abSys.clearAll();
                g.entities.spawnPracticeDummy(0, -8);
                const dummy = g.champions.find(c => c.isDummy) || g.entities.dummies?.[0];
                if (dummy) { dummy.alive = true; dummy.hp = 99999; dummy.pos.set(0, 0, -8); }

                g.switchLocalChampion('iso');
                lp = g.localPlayer;
                lp.pos.set(0, 0, 8); lp.yaw = 0; lp.pitch = 0;
                lp.cooldowns.X = 0; lp.skillRanks.X = 1; lp.mp = lp.maxMp;
                abSys.castAbility(lp, 'X', false, {});
                if (lp.equippedAbility) abSys.castAbility(lp, 'X', false, { executeEquipped: true });
                g.switchLocalChampion('sage');
                for (let k = 0; k < 75; k++) {
                    g.time += 0.016;
                    abSys.update(0.016);
                }
                const isoDuelAfterSwitch = !!abSys.isoDuel;
                const sageYAfterDelay = g.localPlayer.pos.y;
                if (abSys.isoDuel) abSys.endIsoDuel('cleanup');
                abSys.clearAll();

                return {
                    laserVisibleBefore,
                    laserVisibleImmediatelyAfter,
                    isoDuelAfterSwitch,
                    sageYAfterDelay,
                    agentId: g.localPlayer.agent?.id,
                };
            })()"""
        )
        self.assertTrue(res["laserVisibleBefore"])
        self.assertFalse(
            res["laserVisibleImmediatelyAfter"],
            f"switchLocalChampion left _neonLaserGroup visible immediately after switch: {res}",
        )
        self.assertFalse(
            res["isoDuelAfterSwitch"],
            f"switchLocalChampion during Iso X 1.0s sweep delay still triggered Iso Duel on switched champion ({res['agentId']} at Y={res['sageYAfterDelay']})",
        )
        self.assertGreaterEqual(res["sageYAfterDelay"], -1.0)
        self._assert_clean_page(page, "switch_race_cleanup")


if __name__ == "__main__":
    unittest.main()
