import os
import sys
import unittest

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(TESTS_DIR)
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from tests.test_browser_e2e import (
    EdgeBrowserSession,
    ServerProcess,
    find_edge_executable,
)


class TestGate2Shard1Regressions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        edge = find_edge_executable()
        if not edge:
            raise unittest.SkipTest("Microsoft Edge (msedge.exe) not found")
        cls.srv = ServerProcess()
        cls.srv.start()
        cls.base_url = f"http://127.0.0.1:{cls.srv.port}"
        cls.edge = EdgeBrowserSession(edge)
        cls.edge.start()

    @classmethod
    def tearDownClass(cls):
        if hasattr(cls, "edge"):
            cls.edge.stop()
        if hasattr(cls, "srv"):
            cls.srv.stop()

    def setUp(self):
        self._contexts = []
        self._pages = []

    def tearDown(self):
        for p in self._pages:
            self.edge.close_page(p)
        for c in self._contexts:
            self.edge.dispose_context(c)

    def _launch_bot_match(self):
        ctx_id = self.edge.create_context()
        self._contexts.append(ctx_id)
        page = self.edge.open_page(ctx_id)
        self._pages.append(page)
        page.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 1280, "height": 720, "deviceScaleFactor": 1, "mobile": False},
        )
        page.navigate(f"{self.base_url}/")
        page.wait_for_js("document.getElementById('home-player-name') !== null")
        page.set_input_value("#home-player-name", "RegressionProbe")
        page.click("#btn-mode-bot")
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
        return page

    def test_veto_x_evolution_burst_no_reference_error(self):
        page = self._launch_bot_match()
        res = page.eval_js(
            """(async () => {
                const { AGENT_MAP } = await import('/js/config/agents.js');
                const va = await import('/js/engine/vfx_abilities.js');
                const g = window.__lovGame;
                const abSys = g.abilities;
                const vfx = abSys.vfx;
                g.running = false;
                abSys.clearAll();

                let directErr = null;
                try {
                    va.spawnVetoEvolutionBurst(vfx, { x: 0, y: 0, z: 0 }, 0.85);
                } catch (err) {
                    directErr = String(err);
                }

                const lp = g.localPlayer;
                lp.agent = AGENT_MAP.veto;
                lp.skillRanks = { C: 1, Q: 1, E: 1, X: 1 };
                lp.cooldowns = {};
                lp.mp = lp.maxMp;
                lp.alive = true;
                let castErr = null;
                try {
                    abSys.castAbility(lp, 'X', false, {});
                } catch (err) {
                    castErr = String(err);
                }
                return { directErr, castErr };
            })()""",
            await_promise=True,
        )
        self.assertIsNone(res["directErr"], f"spawnVetoEvolutionBurst threw: {res['directErr']}")
        self.assertIsNone(res["castErr"], f"Veto X castAbility threw: {res['castErr']}")

    def test_sova_bot_ult_begins_drawing_immediately_on_cast(self):
        page = self._launch_bot_match()
        res = page.eval_js(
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

                const castOk = abSys.castAbility(bot, 'X', false, {});
                const drawingRightAfter = !!bot.sovaUlt?.drawing;
                const nextShotDelay = (bot.sovaUlt?.nextShotAt || 0) - g.time;

                for (let i = 0; i < 55; i++) {
                    g.time += 0.02;
                    abSys.update(0.02);
                }
                const shotsAfter110 = bot.sovaUlt?.shots;
                return { castOk, drawingRightAfter, nextShotDelay, shotsAfter110 };
            })()""",
            await_promise=True,
        )
        self.assertTrue(res["castOk"])
        self.assertTrue(
            res["drawingRightAfter"],
            f"Sova bot X must start drawing shot 1 immediately on cast (nextShotDelay={res['nextShotDelay']})",
        )
        self.assertEqual(res["shotsAfter110"], 2, "Sova bot X shot 1 must finish drawing and fire within 1.10s")


if __name__ == "__main__":
    unittest.main()
