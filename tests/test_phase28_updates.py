import base64
import concurrent.futures
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

import imageio_ffmpeg
import numpy as np

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(TESTS_DIR)
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from tests.test_browser_e2e import (
    CDPClient,
    EdgeBrowserSession,
    ServerProcess,
    find_edge_executable,
)


# Exact pre-edit duration baselines (seconds) from SPEC.md Section 2.4
BASELINE_ANNOUNCER_DURATIONS = {
    "ally_slain": 2.400,
    "assist": 1.872,
    "baron_slain": 2.688,
    "baron_spawn": 2.568,
    "defeat": 3.648,
    "double_kill": 1.872,
    "drake_slain": 2.856,
    "drake_soul": 2.592,
    "drake_spawn": 2.736,
    "first_blood": 2.184,
    "inhib_destroyed": 2.808,
    "kill_enemy": 2.424,
    "match_start": 2.712,
    "minions_spawn": 2.256,
    "pentakill": 1.968,
    "quadra_kill": 1.944,
    "shutdown": 1.968,
    "triple_kill": 1.944,
    "turret_destroyed": 2.544,
    "turret_warn": 3.144,
    "victory": 3.720,
    "you_slain": 2.256,
}
BASELINE_ANNOUNCER_MEAN = 2.459

BASELINE_CHAMPION_MEANS = {
    "astra": 1.336,
    "breach": 1.134,
    "brimstone": 1.498,
    "chamber": 1.378,
    "clove": 1.431,
    "deadlock": 1.512,
    "fade": 1.442,
    "freddy": 1.847,
    "gekko": 1.328,
    "harbor": 1.409,
    "iso": 1.248,
    "jett": 1.213,
    "kayo": 1.415,
    "killjoy": 1.325,
    "kirby": 1.625,
    "mario": 1.636,
    "miks": 1.269,
    "neon": 1.266,
    "omen": 1.830,
    "phoenix": 1.959,
    "raze": 1.122,
    "reyna": 1.378,
    "sage": 1.352,
    "skye": 1.168,
    "sova": 1.169,
    "steve": 1.469,
    "tejo": 1.301,
    "veto": 1.406,
    "viper": 1.376,
    "waylay": 1.579,
    "yoru": 1.394,
}
BASELINE_CHAMPION_TOTAL_COUNT = 404
BASELINE_CHAMPION_OVERALL_MEAN = 1.416
FAST_PHASE18_22_AGENTS = ("phoenix", "jett", "raze", "breach", "skye", "sova")
MEASURED_AGENTS = ("omen", "brimstone", "viper", "fade", "freddy", "harbor", "chamber", "deadlock")

# R2 expected target coordinates & unchanged baseline camps
R2_TARGET_CAMPS = {
    "blue_gromp": {"x": -88.5, "z": -22.5, "homeYaw": 0.87, "type": "gromp", "packCount": 0},
    "blue_wolves": {"x": -64.5, "z": 15.0, "homeYaw": -1.57, "type": "wolf", "packCount": 2},
    "blue_krugs": {"x": 22.0, "z": 80.5, "homeYaw": 0.25, "type": "krug", "packCount": 1},
    "red_gromp": {"x": 88.5, "z": 22.5, "homeYaw": -2.27, "type": "gromp", "packCount": 0},
    "red_wolves": {"x": 64.5, "z": -15.0, "homeYaw": 1.57, "type": "wolf", "packCount": 2},
    "red_krugs": {"x": -22.5, "z": -84.2, "homeYaw": -2.95, "type": "krug", "packCount": 1},
}

UNCHANGED_CAMPS = {
    "blue_blue": {"x": -66, "z": -8, "homeYaw": -2.65},
    "red_blue": {"x": 66, "z": 8, "homeYaw": 0.49},
    "blue_raptors": {"x": -7, "z": 33, "homeYaw": 0.04},
    "red_raptors": {"x": 6, "z": -34, "homeYaw": 2.85},
    "blue_red": {"x": 6, "z": 54, "homeYaw": -0.05},
    "red_red": {"x": -7, "z": -56, "homeYaw": 2.95},
    "drake": {"x": 43, "z": 53, "homeYaw": -2.36},
    "baron": {"x": -43, "z": -53, "homeYaw": 0.79},
}

PACK_OFFSETS = [[-0.95, -0.55], [0.95, -0.55], [0.0, -1.05]]


def _measure_mp3_metrics(ffmpeg_exe, path):
    sr = 24000
    frame_len = 240  # 10ms frames
    noise_thresh = 10.0 ** (-42.0 / 20.0)  # -42 dBFS
    proc = subprocess.run(
        [
            ffmpeg_exe,
            "-v",
            "error",
            "-i",
            path,
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            str(sr),
            "-",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(
            f"ffmpeg failed decoding {path} (rc={proc.returncode}): {proc.stderr.decode('utf-8', 'replace')}"
        )
    samples = np.frombuffer(proc.stdout, dtype=np.float32)
    if samples.size < int(sr * 0.1):
        raise AssertionError(f"Decoded audio too short ({samples.size} samples) for {path}")
    if not np.all(np.isfinite(samples)):
        raise AssertionError(f"Non-finite audio samples in {path}")
    max_abs = float(np.max(np.abs(samples)))
    if max_abs <= 0.01:
        raise AssertionError(f"Audio is near-silent (max_abs={max_abs:.5f}) for {path}")

    n_frames = samples.size // frame_len
    if n_frames == 0:
        raise AssertionError(f"No 10ms frames in {path}")
    framed = samples[: n_frames * frame_len].reshape(n_frames, frame_len)
    rms = np.sqrt(np.mean(framed * framed, axis=1))
    active = np.where(rms >= noise_thresh)[0]
    if active.size == 0:
        raise AssertionError(f"No active frames above -42 dBFS in {path}")

    first_act = int(active[0])
    last_act = int(active[-1])
    duration = samples.size / float(sr)
    lead_silence = first_act * 0.01
    trail_silence = max(0.0, duration - (last_act + 1) * 0.01)

    internal_gaps = []
    cur_run = 0
    for idx in range(first_act, last_act + 1):
        if rms[idx] < noise_thresh:
            cur_run += 1
        else:
            if cur_run > 0:
                internal_gaps.append(cur_run * 0.01)
                cur_run = 0
    max_gap = max(internal_gaps) if internal_gaps else 0.0

    return {
        "path": path,
        "duration": duration,
        "lead": lead_silence,
        "trail": trail_silence,
        "max_gap": max_gap,
        "gaps": internal_gaps,
        "max_abs": max_abs,
    }


class TestR3VoicePacingAndAudioAssets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        cls.audio_root = os.path.join(REPO_ROOT, "public", "assets", "audio")
        cls.ann_dir = os.path.join(cls.audio_root, "announcer")
        cls.champ_dir = os.path.join(cls.audio_root, "champions")
        cls.audio_js_path = os.path.join(REPO_ROOT, "public", "js", "engine", "audio.js")

    def test_announcer_mp3_pacing_and_silence_bounds(self):
        self.assertTrue(os.path.isdir(self.ann_dir), f"Missing announcer dir: {self.ann_dir}")
        files = sorted(f for f in os.listdir(self.ann_dir) if f.lower().endswith(".mp3"))
        keys = [os.path.splitext(f)[0] for f in files]
        self.assertEqual(set(keys), set(BASELINE_ANNOUNCER_DURATIONS.keys()))
        self.assertEqual(len(files), 22)

        paths = [os.path.join(self.ann_dir, f) for f in files]
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            metrics = list(pool.map(lambda p: _measure_mp3_metrics(self.ffmpeg, p), paths))

        durations = []
        for fname, m in zip(files, metrics):
            key = os.path.splitext(fname)[0]
            base_dur = BASELINE_ANNOUNCER_DURATIONS[key]
            durations.append(m["duration"])
            self.assertLessEqual(
                m["lead"],
                0.045,
                f"Announcer {fname} lead silence {m['lead']:.3f}s exceeds 0.045s",
            )
            self.assertLessEqual(
                m["trail"],
                0.075,
                f"Announcer {fname} trail silence {m['trail']:.3f}s exceeds 0.075s",
            )
            self.assertLessEqual(
                m["max_gap"],
                0.12,
                f"Announcer {fname} max internal gap {m['max_gap']:.3f}s exceeds 0.12s",
            )
            self.assertLess(
                m["duration"],
                base_dur * 0.90,
                f"Announcer {fname} duration {m['duration']:.3f}s not tightened vs baseline {base_dur:.3f}s",
            )

        mean_dur = float(np.mean(durations))
        self.assertLessEqual(
            mean_dur,
            BASELINE_ANNOUNCER_MEAN * 0.78,
            f"Announcer mean duration {mean_dur:.3f}s exceeds baseline*0.78 ({BASELINE_ANNOUNCER_MEAN * 0.78:.3f}s)",
        )

    def test_champion_mp3_pacing_and_silence_bounds(self):
        self.assertTrue(os.path.isdir(self.champ_dir), f"Missing champions audio dir: {self.champ_dir}")
        champ_names = sorted(
            d for d in os.listdir(self.champ_dir) if os.path.isdir(os.path.join(self.champ_dir, d))
        )
        self.assertEqual(set(champ_names), set(BASELINE_CHAMPION_MEANS.keys()))
        self.assertEqual(len(champ_names), 31)

        items = []
        for agent in champ_names:
            adir = os.path.join(self.champ_dir, agent)
            for fname in sorted(os.listdir(adir)):
                if fname.lower().endswith(".mp3"):
                    items.append((agent, fname, os.path.join(adir, fname)))

        self.assertEqual(len(items), BASELINE_CHAMPION_TOTAL_COUNT)

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda it: _measure_mp3_metrics(self.ffmpeg, it[2]), items))

        by_agent = {a: [] for a in champ_names}
        all_durations = []
        per_clip_max_gaps = []

        for (agent, fname, _), m in zip(items, results):
            by_agent[agent].append(m["duration"])
            all_durations.append(m["duration"])
            per_clip_max_gaps.append(m["max_gap"])
            self.assertLessEqual(
                m["lead"],
                0.045,
                f"Champion {agent}/{fname} lead silence {m['lead']:.3f}s exceeds 0.045s",
            )
            self.assertLessEqual(
                m["trail"],
                0.075,
                f"Champion {agent}/{fname} trail silence {m['trail']:.3f}s exceeds 0.075s",
            )
            self.assertGreaterEqual(
                m["duration"],
                0.22,
                f"Champion {agent}/{fname} duration {m['duration']:.3f}s suspiciously clipped",
            )

        p95_gap = float(np.percentile(per_clip_max_gaps, 95))
        self.assertLessEqual(
            p95_gap,
            0.15,
            f"Champion p95 max internal gap {p95_gap:.3f}s exceeds 0.15s",
        )

        overall_mean = float(np.mean(all_durations))
        self.assertLess(
            overall_mean,
            BASELINE_CHAMPION_OVERALL_MEAN,
            f"Champion overall mean {overall_mean:.3f}s is not shorter than baseline {BASELINE_CHAMPION_OVERALL_MEAN:.3f}s",
        )

        for agent in MEASURED_AGENTS:
            agent_mean = float(np.mean(by_agent[agent]))
            base_mean = BASELINE_CHAMPION_MEANS[agent]
            self.assertLess(
                agent_mean,
                base_mean * 0.96,
                f"Non-fast champion {agent} mean {agent_mean:.3f}s not tightened vs baseline {base_mean:.3f}s",
            )

    def test_audio_js_pacing_config_and_no_wiki_downloads(self):
        with open(self.audio_js_path, "r", encoding="utf-8") as f:
            src = f.read()

        # _playAnnouncerNow must play faster than 1.0 (spec: rate = 1.03) and scale durMs by rate
        ann_match = re.search(r"_playAnnouncerNow\s*\([^)]*\)\s*\{(?P<body>[\s\S]*?)\n  \}", src)
        self.assertIsNotNone(ann_match, "Could not locate _playAnnouncerNow in audio.js")
        ann_body = ann_match.group("body")
        rate_match = re.search(r"const\s+rate\s*=\s*([0-9.]+)", ann_body)
        if rate_match:
            ann_rate = float(rate_match.group(1))
        else:
            inline_rate = re.search(r"\brate\s*:\s*([0-9.]+)", ann_body)
            self.assertIsNotNone(inline_rate, "Could not find rate in _playAnnouncerNow")
            ann_rate = float(inline_rate.group(1))
        self.assertGreaterEqual(ann_rate, 1.02, f"Announcer rate {ann_rate} should be >= 1.02")
        self.assertLessEqual(ann_rate, 1.15, f"Announcer rate {ann_rate} too fast")
        self.assertRegex(
            ann_body,
            r"buf\.duration\s*/\s*rate",
            "_playAnnouncerNow must scale durMs by rate (buf.duration / rate)",
        )

        # AGENT_VOICE_FX must keep fast agents at rate: 1.0 and avoid over-accelerating any agent
        fx_match = re.search(r"const\s+AGENT_VOICE_FX\s*=\s*\{(?P<body>[\s\S]*?)\n\};", src)
        self.assertIsNotNone(fx_match, "Could not locate AGENT_VOICE_FX in audio.js")
        fx_body = fx_match.group("body")
        for agent in FAST_PHASE18_22_AGENTS:
            m = re.search(rf"\b{agent}\s*:\s*\{{[^}}]*rate\s*:\s*([0-9.]+)", fx_body)
            self.assertIsNotNone(m, f"Missing AGENT_VOICE_FX entry for {agent}")
            self.assertAlmostEqual(
                float(m.group(1)),
                1.0,
                places=2,
                msg=f"Fast agent {agent} should stay at runtime rate 1.0",
            )
        for m in re.finditer(r"(\w+)\s*:\s*\{[^}]*rate\s*:\s*([0-9.]+)", fx_body):
            self.assertLessEqual(
                float(m.group(2)),
                1.05,
                f"Agent {m.group(1)} runtime rate {m.group(2)} should not stack excessively",
            )

        # Repo cleanliness: no .playwright directory or wiki audio downloads inside repo
        self.assertFalse(
            os.path.exists(os.path.join(REPO_ROOT, ".playwright")),
            "Repository must not contain .playwright/ directory",
        )
        for root, _, fnames in os.walk(self.audio_root):
            for fn in fnames:
                lower = fn.lower()
                self.assertFalse(
                    lower.endswith((".ogg", ".webm", ".opus")) or "wiki" in lower,
                    f"Unexpected non-project/wiki audio file in repo: {os.path.join(root, fn)}",
                )


class TestPhase28BrowserAcceptanceAndVisuals(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        edge = find_edge_executable()
        if not edge:
            raise unittest.SkipTest("Microsoft Edge (msedge.exe) not found")

        cls.external_url = os.environ.get("LOV_E2E_URL", "").strip().rstrip("/")
        cls.srv = None
        if cls.external_url:
            cls.base_url = cls.external_url
        else:
            cls.srv = ServerProcess()
            cls.srv.start()
            cls.base_url = f"http://127.0.0.1:{cls.srv.port}"

        env_shot_dir = os.environ.get("LOV_SCREENSHOT_DIR", "").strip()
        if env_shot_dir:
            os.makedirs(env_shot_dir, exist_ok=True)
            cls.screenshot_dir = env_shot_dir
            cls._tmp_shot_dir = None
        else:
            cls._tmp_shot_dir = tempfile.TemporaryDirectory(prefix="lov_phase28_shots_")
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

    def test_healthz_and_optional_live_8080(self):
        with urllib.request.urlopen(f"{self.base_url}/healthz", timeout=3.0) as r:
            self.assertEqual(r.status, 200)
            self.assertEqual(r.read(), b"ok")

        if os.environ.get("LOV_CHECK_LIVE_8080") == "1":
            with urllib.request.urlopen("http://127.0.0.1:8080/healthz", timeout=3.0) as r:
                self.assertEqual(r.status, 200)
                self.assertEqual(r.read(), b"ok")

    def test_map_modules_camps_nav_clearance_and_is_point_in_river(self):
        page = self._open_tracked_page(640, 360)
        page.navigate(f"{self.base_url}/")
        page.wait_for_js("document.getElementById('home-player-name') !== null")

        report = page.eval_js(
            """(async () => {
                const mapMod = await import('/js/engine/map.js');
                const navMod = await import('/js/engine/map_nav.js');

                function minWallClearance(wx, wz) {
                    if (navMod.isWorldPointSolid(wx, wz)) return -1.0;
                    const half = navMod.NAV_HALF;
                    const cs = navMod.NAV_CELL_SIZE;
                    const n = navMod.NAV_GRID_SIZE;
                    let minDist = Infinity;
                    const cIx = Math.floor((wx + half) / cs);
                    const cIz = Math.floor((wz + half) / cs);
                    for (let iz = Math.max(0, cIz - 12); iz <= Math.min(n - 1, cIz + 12); iz++) {
                        const cz0 = -half + iz * cs;
                        const cz1 = cz0 + cs;
                        const clz = Math.max(cz0, Math.min(cz1, wz));
                        for (let ix = Math.max(0, cIx - 12); ix <= Math.min(n - 1, cIx + 12); ix++) {
                            if (!navMod.isNavCellSolid(ix, iz)) continue;
                            const cx0 = -half + ix * cs;
                            const cx1 = cx0 + cs;
                            const clx = Math.max(cx0, Math.min(cx1, wx));
                            const d = Math.hypot(wx - clx, wz - clz);
                            if (d < minDist) minDist = d;
                        }
                    }
                    return minDist;
                }

                const packOffsets = [[-0.95, -0.55], [0.95, -0.55], [0, -1.05]];
                const camps = mapMod.JUNGLE_CAMP_DEFS.map((c) => {
                    const packCount = c.type === 'raptor' ? 3 : c.type === 'wolf' ? 2 : c.type === 'krug' ? 1 : 0;
                    const yaw = c.homeYaw ?? 0;
                    const cosY = Math.cos(yaw);
                    const sinY = Math.sin(yaw);
                    const units = [{ role: 'alpha', x: c.x, z: c.z, solid: navMod.isWorldPointSolid(c.x, c.z), clearance: minWallClearance(c.x, c.z) }];
                    for (let i = 0; i < packCount; i++) {
                        const [lx, lz] = packOffsets[i];
                        const wx = c.x + lx * cosY + lz * sinY;
                        const wz = c.z - lx * sinY + lz * cosY;
                        units.push({
                            role: 'pack_' + i,
                            x: wx,
                            z: wz,
                            solid: navMod.isWorldPointSolid(wx, wz),
                            clearance: minWallClearance(wx, wz),
                        });
                    }
                    return { id: c.id, type: c.type, x: c.x, z: c.z, homeYaw: c.homeYaw, units };
                });

                const riverProbes = {
                    baron_channel_1: mapMod.isPointInRiver(-28, -28),
                    baron_channel_2: mapMod.isPointInRiver(-36, -36),
                    drake_channel_1: mapMod.isPointInRiver(28, 28),
                    drake_channel_2: mapMod.isPointInRiver(36, 36),
                    mid_bridge_center: mapMod.isPointInRiver(0, 0),
                    mid_bridge_baron_edge: mapMod.isPointInRiver(-5, -5),
                    mid_bridge_drake_edge: mapMod.isPointInRiver(5, 5),
                    dry_mid_blue: mapMod.isPointInRiver(-30, 30),
                    dry_mid_red: mapMod.isPointInRiver(30, -30),
                    dry_blue_wolves: mapMod.isPointInRiver(-64.5, 15.0),
                    dry_red_wolves: mapMod.isPointInRiver(64.5, -15.0),
                    dry_top_lane: mapMod.isPointInRiver(-52, -110),
                    dry_bot_lane: mapMod.isPointInRiver(52, 110),
                };

                return {
                    waterY: mapMod.WATER_Y,
                    hasIsPointInRiver: typeof mapMod.isPointInRiver === 'function',
                    camps,
                    riverProbes,
                };
            })()""",
            await_promise=True,
        )

        self.assertEqual(report["waterY"], -0.14)
        self.assertTrue(report["hasIsPointInRiver"])

        by_id = {c["id"]: c for c in report["camps"]}
        self.assertEqual(len(by_id), 14)

        for cid, exp in R2_TARGET_CAMPS.items():
            self.assertIn(cid, by_id)
            c = by_id[cid]
            self.assertAlmostEqual(c["x"], exp["x"], places=3, msg=f"{cid} x mismatch")
            self.assertAlmostEqual(c["z"], exp["z"], places=3, msg=f"{cid} z mismatch")
            self.assertAlmostEqual(c["homeYaw"], exp["homeYaw"], places=3, msg=f"{cid} homeYaw mismatch")
            self.assertEqual(len(c["units"]), 1 + exp["packCount"])
            for u in c["units"]:
                self.assertFalse(u["solid"], f"{cid} {u['role']} ({u['x']:.2f}, {u['z']:.2f}) is solid!")
                self.assertGreaterEqual(
                    u["clearance"],
                    1.4,
                    f"{cid} {u['role']} ({u['x']:.2f}, {u['z']:.2f}) clearance {u['clearance']:.2f}m < 1.4m",
                )

        for cid, exp in UNCHANGED_CAMPS.items():
            self.assertIn(cid, by_id)
            c = by_id[cid]
            self.assertAlmostEqual(c["x"], exp["x"], places=4, msg=f"Unchanged {cid} x drifted")
            self.assertAlmostEqual(c["z"], exp["z"], places=4, msg=f"Unchanged {cid} z drifted")
            self.assertAlmostEqual(c["homeYaw"], exp["homeYaw"], places=4, msg=f"Unchanged {cid} homeYaw drifted")

        probes = report["riverProbes"]
        for k in ("baron_channel_1", "baron_channel_2", "drake_channel_1", "drake_channel_2"):
            self.assertTrue(probes[k], f"isPointInRiver expected true for {k}")
        for k in (
            "mid_bridge_center",
            "mid_bridge_baron_edge",
            "mid_bridge_drake_edge",
            "dry_mid_blue",
            "dry_mid_red",
            "dry_blue_wolves",
            "dry_red_wolves",
            "dry_top_lane",
            "dry_bot_lane",
        ):
            self.assertFalse(probes[k], f"isPointInRiver expected false for {k}")

        self._assert_clean_page(page, "map_modules")

    def test_live_match_visuals_camps_river_wake_and_audio_e2e(self):
        page = self._open_tracked_page(1280, 720)
        page.navigate(f"{self.base_url}/")
        page.wait_for_js("document.getElementById('home-player-name') !== null")

        page.set_input_value("#home-player-name", "Phase28Tester")
        page.click("#btn-mode-practice")
        page.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        page.click("#btn-start-match")
        page.wait_for_js(
            "document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true",
            timeout=60.0,
        )

        # Wait for Summoner's Rift GLB and turret GLBs to attach cleanly
        page.wait_for_js(
            "document.getElementById('map-loading-pill')?.classList.contains('hidden') === true",
            timeout=60.0,
        )
        page.wait_for_js(
            "window.__lovGame?.entities?.turrets?.length === 22 && "
            "window.__lovGame.entities.turrets.every(t => t.mesh?.getObjectByName('Turret_0') !== undefined)",
            timeout=60.0,
        )

        # Advance match clock to spawn normal jungle camps and allow monster GLBs to attach
        page.eval_js(
            """(() => {
                const g = window.__lovGame;
                g.time = Math.max(g.time, 20.0);
                g.entities.update(0.016);
                if (g.localPlayer) g.localPlayer.hp = g.localPlayer.maxHp;
            })()"""
        )
        page.wait_for_js(
            "window.__lovGame.entities.camps.filter(c => c.type !== 'drake' && c.type !== 'baron').every(c => c.alive === true)",
            timeout=30.0,
        )
        time.sleep(2.0)

        # 1. Inspect live spawned camps via window.__lovGame
        live_camps = page.eval_js(
            """(() => {
                const g = window.__lovGame;
                return g.entities.camps.map(c => ({
                    id: c.id,
                    type: c.type,
                    alive: c.alive,
                    homeX: c.homeX,
                    homeZ: c.homeZ,
                    homeYaw: c.homeYaw,
                    posX: c.pos.x,
                    posZ: c.pos.z,
                    packCount: (c.packRoots || []).length,
                }));
            })()"""
        )
        live_by_id = {c["id"]: c for c in live_camps}
        for cid, exp in R2_TARGET_CAMPS.items():
            c = live_by_id[cid]
            self.assertTrue(c["alive"], f"Live camp {cid} did not spawn")
            self.assertAlmostEqual(c["homeX"], exp["x"], places=3)
            self.assertAlmostEqual(c["homeZ"], exp["z"], places=3)
            self.assertAlmostEqual(c["posX"], exp["x"], places=2)
            self.assertAlmostEqual(c["posZ"], exp["z"], places=2)
            self.assertEqual(c["packCount"], exp["packCount"])
        for cid, exp in UNCHANGED_CAMPS.items():
            c = live_by_id[cid]
            self.assertAlmostEqual(c["homeX"], exp["x"], places=3)
            self.assertAlmostEqual(c["homeZ"], exp["z"], places=3)

        # 2. River walk water wake + before/during A/B screenshot + Iso underground guard
        river_before_state = page.eval_js(
            """(() => {
                const g = window.__lovGame;
                const p = g.localPlayer;
                p.pos.set(-100.0, 0.0, 100.0);
                p.isMoving = false;
                const wakeVecs = g.mapRefs?.riverWakeUniform?.value || [];
                for (const v of wakeVecs) v.set(0, 0, -999, 0);
                g.running = false;
                if (g.fpWeapon) g.fpWeapon.visible = false;
                g.camera.position.set(27.0, 2.6, 27.0);
                g.camera.lookAt(21.5, -0.14, 21.5);
                g.renderer.render(g.scene, g.camera);
                return {
                    wakeCount: wakeVecs.filter(v => v.w > 0 && v.z > 0).length,
                    hasWakeUniform: !!g.mapRefs?.riverWakeUniform,
                };
            })()"""
        )
        self.assertTrue(river_before_state["hasWakeUniform"], "Missing mapRefs.riverWakeUniform")
        self._save_screenshot(page, "river_walk_before.png")
        page.eval_js(
            """(() => {
                const g = window.__lovGame;
                if (g.fpWeapon) g.fpWeapon.visible = true;
                g.running = true;
                g._lastFrame = performance.now();
                requestAnimationFrame((t) => g._loop(t));
            })()"""
        )

        river_during_state = page.eval_js(
            """(async () => {
                const mapMod = await import('/js/engine/map.js');
                const g = window.__lovGame;
                const p = g.localPlayer;
                const fwdKey = g.settings.keybinds.moveForward;
                g.keysDown.clear();
                p.pos.set(19.5, -0.22, 19.5);
                p.yaw = -Math.PI * 0.75; // face (+x, +z) along river channel
                p.pitch = -0.35;
                g.keysDown.add(fwdKey);
                for (let step = 0; step < 60; step++) {
                    await new Promise(r => requestAnimationFrame(r));
                    if (step >= 15 && Math.hypot(p.pos.x - 19.5, p.pos.z - 19.5) >= 4.5) break;
                }
                g.keysDown.delete(fwdKey);
                const inRiver = mapMod.isPointInRiver(p.pos.x, p.pos.z);
                const posX = p.pos.x;
                const posZ = p.pos.z;
                const wakeVecs = g.mapRefs?.riverWakeUniform?.value || [];
                const activeWakes = wakeVecs
                    .filter(v => v.w > 0 && v.z > 0 && (g.time - v.z) < 2.5)
                    .map(v => ({ x: v.x, z: v.y, t: v.z, intensity: v.w }));
                // Capture exact same A/B camera angle looking across the freshly walked wake trail
                g.running = false;
                if (g.fpWeapon) g.fpWeapon.visible = false;
                if (p.mesh) p.mesh.visible = true;
                g.camera.position.set(27.0, 2.6, 27.0);
                g.camera.lookAt(21.5, -0.14, 21.5);
                g.renderer.render(g.scene, g.camera);
                return {
                    inRiver,
                    posX,
                    posZ,
                    activeWakes,
                    gameTime: g.time,
                };
            })()""",
            await_promise=True,
        )
        self.assertTrue(river_during_state["inRiver"], f"Player not in river: {river_during_state}")
        self.assertGreater(
            len(river_during_state["activeWakes"]),
            0,
            f"Expected active uWakePoints while walking in river, got: {river_during_state}",
        )
        self._save_screenshot(page, "river_walk_during.png")
        page.eval_js(
            """(() => {
                const g = window.__lovGame;
                if (g.fpWeapon) g.fpWeapon.visible = true;
                g.running = true;
                g._lastFrame = performance.now();
                requestAnimationFrame((t) => g._loop(t));
            })()"""
        )

        # Iso underground arena guard: moving at (20..24, -60, 20..24) must NOT trigger surface river wakes
        iso_guard = page.eval_js(
            """(async () => {
                const mapMod = await import('/js/engine/map.js');
                const g = window.__lovGame;
                const p = g.localPlayer;
                const fwdKey = g.settings.keybinds.moveForward;
                const enemy = g.champions.find(c => c !== p && c.alive) || p;
                const wakeVecs = g.mapRefs?.riverWakeUniform?.value || [];
                for (const v of wakeVecs) v.set(0, 0, -999, 0);
                g.abilities.isoDuel = {
                    caster: p,
                    target: enemy,
                    until: g.time + 10.0,
                    barrierUntil: g.time - 1.0,
                    cOrig: { x: -100, z: 100 },
                    tOrig: { x: enemy.pos.x, z: enemy.pos.z },
                };
                p.pos.set(18.0, -60.0, 18.0);
                p.yaw = -Math.PI * 0.75;
                g.keysDown.add(fwdKey);
                for (let step = 0; step < 12; step++) {
                    await new Promise(r => requestAnimationFrame(r));
                }
                g.keysDown.delete(fwdKey);
                const posY = p.pos.y;
                const inRiverXZ = mapMod.isPointInRiver(p.pos.x, p.pos.z);
                const spawnedAtIso = wakeVecs.filter(v => v.w > 0 && v.z > 0).length;
                g.abilities.endIsoDuel('test');
                p.isMoving = false;
                p.pos.set(-100, 0, 100);
                return { posY, inRiverXZ, spawnedAtIso };
            })()""",
            await_promise=True,
        )
        self.assertLess(iso_guard["posY"], -50.0, f"Expected underground Y=-60, got {iso_guard}")
        self.assertTrue(iso_guard["inRiverXZ"], f"Expected (x,z) over river channel: {iso_guard}")
        self.assertEqual(
            iso_guard["spawnedAtIso"],
            0,
            f"Iso underground Y=-60 falsely triggered river wake: {iso_guard}",
        )

        # 3. Audio smoke check in live browser
        audio_smoke = page.eval_js(
            """(async () => {
                const g = window.__lovGame;
                const audioMod = await import('/js/engine/audio.js');
                const engine = g.audio || audioMod.soundEngine;
                if (!engine) return { ok: false, reason: 'missing audio engine' };
                engine.unlock();
                engine.playAnnouncer('first_blood', { priority: 2 });
                engine.playChampionVoice('jett', 'Q', { force: true });
                engine.playChampionVoice('omen', 'X', { force: true });
                await new Promise(r => setTimeout(r, 350));
                return {
                    ok: true,
                    hasGameAudioProp: !!g.audio,
                    ctxState: engine.ctx?.state || 'none',
                };
            })()""",
            await_promise=True,
        )
        self.assertTrue(audio_smoke["ok"], f"Audio smoke failed: {audio_smoke}")
        self.assertTrue(audio_smoke["hasGameAudioProp"], "window.__lovGame.audio should be exposed")

        # 4. Close-up verification screenshots (Turrets, Riverbanks, Mid Bridge, Ground, and 6 R2 Camps)
        def snap_view(fname, cam_x, cam_y, cam_z, look_x, look_y, look_z, player_x=None, player_z=None):
            px = cam_x if player_x is None else player_x
            pz = cam_z if player_z is None else player_z
            page.eval_js(
                f"""(() => {{
                    const g = window.__lovGame;
                    g.running = false;
                    if (g.localPlayer) {{
                        g.localPlayer.isMoving = false;
                        g.localPlayer.pos.set({px}, 0, {pz});
                        if (g.localPlayer.mesh) g.localPlayer.mesh.visible = false;
                    }}
                    g.entities.update(0.016);
                    g.camera.position.set({cam_x}, {cam_y}, {cam_z});
                    g.camera.lookAt({look_x}, {look_y}, {look_z});
                    g.renderer.render(g.scene, g.camera);
                }})()"""
            )
            return self._save_screenshot(page, fname)

        # Blue & Red Turret close-ups (stone & metal surface inspection)
        snap_view("turret_blue_closeup.png", -21.2, 3.2, 22.8, -26.85, 3.8, 17.3)
        snap_view("turret_red_closeup.png", 20.8, 3.2, -24.5, 26.4, 3.8, -19.0)

        # Riverbanks (Baron side & Drake side) + Mid-Lane Bridge + Lanes/Jungle ground
        snap_view("riverbank_baron.png", -25.0, 3.0, -34.0, -33.0, -0.2, -26.0)
        snap_view("riverbank_drake.png", 25.0, 3.0, 34.0, 33.0, -0.2, 26.0)
        snap_view("mid_lane_bridge.png", -12.0, 4.2, 12.0, 2.0, -0.1, -2.0)
        snap_view("ground_lane_and_jungle.png", -17.5, 2.2, 21.0, -10.5, 0.0, 28.0)

        # All 6 R2 jungle camps centered in alcoves
        snap_view("camp_blue_gromp.png", -81.0, 5.8, -16.0, -88.5, 1.0, -22.5, -83.0, -18.0)
        snap_view("camp_blue_wolves.png", -56.5, 6.0, 15.0, -64.5, 0.8, 15.0, -58.0, 15.0)
        snap_view("camp_blue_krugs.png", 18.5, 4.2, 87.5, 22.0, 0.8, 80.5, 19.5, 86.0)
        snap_view("camp_red_gromp.png", 81.0, 5.8, 16.0, 88.5, 1.0, 22.5, 83.0, 18.0)
        snap_view("camp_red_wolves.png", 56.5, 6.0, -15.0, 64.5, 0.8, -15.0, 58.0, -15.0)
        snap_view("camp_red_krugs.png", -19.0, 4.2, -91.0, -22.5, 0.8, -84.2, -20.0, -89.5)

        # Resume loop briefly and assert zero console/page/HTTP errors
        page.eval_js(
            """(() => {
                const g = window.__lovGame;
                if (g.localPlayer?.mesh) g.localPlayer.mesh.visible = true;
                g.running = true;
                g._lastFrame = performance.now();
                requestAnimationFrame((t) => g._loop(t));
            })()"""
        )
        time.sleep(0.25)
        self._assert_clean_page(page, "live_match_e2e")


if __name__ == "__main__":
    unittest.main()
