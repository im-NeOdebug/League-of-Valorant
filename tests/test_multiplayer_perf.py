import asyncio
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import server as lov_server
from tests.test_server_requirements import ServerProcess, TestWsClient, find_free_port

EDGE_EXE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"


def _cdp_ws_connect(ws_url):
    rest = ws_url[5:]
    hostport, path = rest.split("/", 1)
    host, port = hostport.split(":")
    sock = socket.create_connection((host, int(port)), timeout=60)
    key = base64.b64encode(os.urandom(16)).decode()
    req = (
        f"GET /{path} HTTP/1.1\r\n"
        f"Host: {hostport}\r\n"
        f"Upgrade: websocket\r\n"
        f"Connection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\n"
        f"Sec-WebSocket-Version: 13\r\n\r\n"
    )
    sock.sendall(req.encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        buf += sock.recv(4096)
    return sock


def _cdp_ws_send(sock, text):
    data = text.encode("utf-8")
    mask = os.urandom(4)
    header = bytearray([0x81])
    n = len(data)
    if n < 126:
        header.append(0x80 | n)
    elif n < 65536:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", n))
    else:
        header.append(0x80 | 127)
        header.extend(struct.pack("!Q", n))
    header.extend(mask)
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    sock.sendall(bytes(header) + masked)


def _cdp_recv_exact(sock, n):
    out = bytearray()
    while len(out) < n:
        chunk = sock.recv(n - len(out))
        if not chunk:
            raise RuntimeError("EOF")
        out.extend(chunk)
    return bytes(out)


def _cdp_ws_recv(sock):
    b1, b2 = _cdp_recv_exact(sock, 2)
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", _cdp_recv_exact(sock, 2))[0]
    elif length == 127:
        length = struct.unpack("!Q", _cdp_recv_exact(sock, 8))[0]
    return json.loads(_cdp_recv_exact(sock, length).decode("utf-8"))


class _CDP:
    def __init__(self, ws_url):
        self.sock = _cdp_ws_connect(ws_url)
        self.id = 0
        self.events = []

    def call(self, method, params=None):
        self.id += 1
        cid = self.id
        _cdp_ws_send(self.sock, json.dumps({"id": cid, "method": method, "params": params or {}}))
        while True:
            msg = _cdp_ws_recv(self.sock)
            if msg.get("id") == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error {method}: {msg['error']}")
                return msg.get("result", {})
            self.events.append(msg)

    def eval_js(self, expr):
        res = self.call("Runtime.evaluate", {
            "expression": expr,
            "userGesture": True,
            "awaitPromise": True,
            "returnByValue": True,
        })
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")


class TestServerLowLatencyPipeline(unittest.TestCase):
    def test_vectorized_ws_unmasking_edge_lengths(self):
        async def _run():
            mask = b"\x37\xfa\x21\x3d"
            for length in (0, 1, 3, 4, 15, 125, 126, 4096, 70000):
                raw = bytes((i * 7 + 13) % 256 for i in range(length))
                masked = bytes(raw[i] ^ mask[i & 3] for i in range(length))
                frame = bytearray([0x82])
                if length < 126:
                    frame.append(0x80 | length)
                elif length < 65536:
                    frame.append(0x80 | 126)
                    frame.extend(struct.pack("!H", length))
                else:
                    frame.append(0x80 | 127)
                    frame.extend(struct.pack("!Q", length))
                frame.extend(mask)
                frame.extend(masked)

                reader = asyncio.StreamReader()
                reader.feed_data(bytes(frame))
                reader.feed_eof()
                fin, opcode, decoded = await lov_server.read_ws_frame(reader)
                self.assertTrue(fin)
                self.assertEqual(opcode, 0x2)
                self.assertEqual(decoded, raw, f"Mismatch at payload length={length}")

        asyncio.run(_run())

    def test_client_conn_coalesces_state_and_preserves_reliable_events(self):
        conn = lov_server.ClientConn("c1", None, None)
        f1 = lov_server.build_ws_frame(0x1, b'{"type":"player_state","senderId":"a","x":1}')
        f2 = lov_server.build_ws_frame(0x1, b'{"type":"ability_event","slot":"Q"}')
        f3 = lov_server.build_ws_frame(0x1, b'{"type":"player_state","senderId":"a","x":2}')
        f4 = lov_server.build_ws_frame(0x1, b'{"type":"damage_event","rawDmg":50}')
        f5 = lov_server.build_ws_frame(0x1, b'{"type":"player_state","senderId":"a","x":3}')

        conn.enqueue_frame(f1, coalesce_key="ps:a")
        conn.enqueue_frame(f2, coalesce_key=None)
        conn.enqueue_frame(f3, coalesce_key="ps:a")
        conn.enqueue_frame(f4, coalesce_key=None)
        conn.enqueue_frame(f5, coalesce_key="ps:a")

        self.assertEqual(len(conn._out_queue), 3)
        self.assertEqual(conn._out_queue[0][1], f5)  # updated in-place to latest snapshot
        self.assertEqual(conn._out_queue[1][1], f2)
        self.assertEqual(conn._out_queue[2][1], f4)

    def test_tcp_nodelay_enabled_in_server_source(self):
        with open(os.path.join(REPO_ROOT, "server.py"), "r", encoding="utf-8") as f:
            src = f.read()
        self.assertIn("TCP_NODELAY", src)

    def test_slow_peer_does_not_block_fast_room_broadcast(self):
        srv = ServerProcess()
        srv.start()
        host = peer_fast = peer_slow = None
        try:
            host = TestWsClient("127.0.0.1", srv.port, headers={"X-Forwarded-For": "10.0.0.1"})
            host.recv_json()  # welcome
            host.send_json({"type": "create_room", "name": "PerfHost", "agentId": "jett"})
            created = host.recv_json()
            room_id = created["room"]["roomId"]

            peer_fast = TestWsClient("127.0.0.1", srv.port, headers={"X-Forwarded-For": "10.0.0.2"})
            peer_fast.recv_json()  # welcome
            peer_fast.send_json({"type": "join_room", "roomId": room_id, "name": "FastPeer", "agentId": "phoenix"})
            peer_fast.recv_json()  # room_joined
            peer_fast.recv_json()  # room_state

            peer_slow = TestWsClient("127.0.0.1", srv.port, headers={"X-Forwarded-For": "10.0.0.3"})
            # Deliberately leave peer_slow unread to simulate stalled TCP reader
            peer_slow.send_json({"type": "join_room", "roomId": room_id, "name": "SlowPeer", "agentId": "sova"})
            host.send_json({"type": "start_match"})

            # Drain host & peer_fast up to match_started
            for cl in (host, peer_fast):
                deadline = time.monotonic() + 3.0
                while time.monotonic() < deadline:
                    m = cl.recv_json(timeout=1.5)
                    if m.get("type") == "match_started":
                        break

            t0 = time.monotonic()
            for i in range(25):
                host.send_json({"type": "player_state", "x": float(i), "y": 0.0, "z": 1.0, "yaw": 0.0, "pitch": 0.0, "hp": 500, "maxHp": 500, "alive": True})
            host.send_json({"type": "ability_event", "slot": "E", "yaw": 0.0, "pitch": 0.0})

            got_ability = False
            got_ps = 0
            deadline = time.monotonic() + 2.0
            while time.monotonic() < deadline and not got_ability:
                m = peer_fast.recv_json(timeout=1.5)
                if m.get("type") == "player_state":
                    got_ps += 1
                elif m.get("type") == "ability_event":
                    got_ability = True
            elapsed = time.monotonic() - t0
            self.assertTrue(got_ability, "Fast peer missed reliable ability_event")
            self.assertGreaterEqual(got_ps, 1)
            self.assertLess(elapsed, 0.8, f"Slow peer stalled fast broadcast ({elapsed:.3f}s)")
        finally:
            for cl in (host, peer_fast, peer_slow):
                if cl:
                    try:
                        cl.close()
                    except Exception:
                        pass
            srv.stop()


@unittest.skipUnless(os.path.exists(EDGE_EXE), "Microsoft Edge required for live browser perf test")
class TestClientLatencyAndInterpolationE2E(unittest.TestCase):
    def test_client_ping_delta_sync_interpolation_and_zero_graphics_loss(self):
        srv = ServerProcess()
        srv.start()
        port = find_free_port()
        tmpdir = tempfile.mkdtemp(prefix="lov_perf_cdp_")
        proc = subprocess.Popen(
            [
                EDGE_EXE,
                "--headless=new",
                f"--remote-debugging-port={port}",
                f"--user-data-dir={tmpdir}",
                "--no-first-run",
                "--no-default-browser-check",
                "--enable-webgl",
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--window-size=1280,800",
                f"http://127.0.0.1:{srv.port}/",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            target_ws = None
            for _ in range(40):
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2) as r:
                        tabs = json.loads(r.read().decode())
                    for t in tabs:
                        if t.get("type") == "page" and f"127.0.0.1:{srv.port}" in t.get("url", ""):
                            target_ws = t["webSocketDebuggerUrl"]
                            break
                    if target_ws:
                        break
                except Exception:
                    pass
                time.sleep(0.25)
            self.assertIsNotNone(target_ws, "Edge debug tab not found")

            cdp = _CDP(target_ws)
            cdp.call("Runtime.enable")
            cdp.call("Log.enable")
            time.sleep(2.0)

            res = cdp.eval_js(
                """
                (async () => {
                  // 1. Enter Practice Mode (fast single-champion boot under SwiftShader) to test network, delta sync, interpolation & graphics parity
                  const nameInp = document.getElementById('home-player-name');
                  nameInp.value = 'PerfTester';
                  nameInp.dispatchEvent(new Event('input', { bubbles: true }));
                  const pracBtn = document.getElementById('btn-mode-practice');
                  for (let w = 0; w < 30 && pracBtn.disabled; w++) await new Promise(r => setTimeout(r, 150));
                  const immediatePing = window.__lovNet?.pingMs || 0;
                  pracBtn.click();
                  await new Promise(r => setTimeout(r, 250));
                  document.getElementById('btn-start-match')?.click();
                  for (let i = 0; i < 120; i++) {
                    await new Promise(r => setTimeout(r, 250));
                    if (window.__lovGame?.running) break;
                  }
                  const g = window.__lovGame;
                  if (!g || !g.running) throw new Error('Game failed to start in time');
                  g.running = false; // Freeze RAF so we can inspect single frames deterministically

                  // Verify immediate initial ping resolved quickly
                  const pingOk = (g.network.pingMs || immediatePing) >= 1;

                  // 2. Verify delta player_state omission & coordinate rounding
                  const sentPayloads = [];
                  const origSend = g.network.send.bind(g.network);
                  g.network.send = (obj, opts) => {
                    sentPayloads.push({ obj, opts });
                    return origSend(obj, opts);
                  };
                  // Mock roomId briefly just to exercise loop sync block cleanly without sending bogus server messages
                  g.network.room = { roomId: 'PERFROOM', hostId: g.network.clientId };
                  g.localPlayer.pos.set(1.23456, 0, -4.56789);
                  g.localPlayer.items = ['doran_blade'];
                  g.lastNetSync = -99;
                  g.running = true;
                  g._lastRenderTs = 0;
                  g._lastFrame = performance.now();
                  g._loop(g._lastFrame + 20);
                  const p1 = sentPayloads.find(e => e.obj?.type === 'player_state');

                  // Small move 100ms later -> items MUST be omitted (unchanged), droppable MUST be true, coords rounded to 2 decimals
                  g.localPlayer.pos.x += 0.25;
                  g.time += 0.1;
                  g._lastRenderTs = 0;
                  g._loop(g._lastFrame + 20);
                  g.running = false;
                  const psList = sentPayloads.filter(e => e.obj?.type === 'player_state');
                  const p2 = psList[psList.length - 1];

                  // 3. Verify smooth remote champion interpolation (< 10m interpolates smoothly; > 10m Flash snaps)
                  const Vec3 = g.localPlayer.pos.constructor;
                  const GroupCtor = g.localPlayer.mesh.constructor;
                  const remotePeer = {
                    id: 'remote_peer_1',
                    agent: g.localPlayer.agent,
                    team: 'red',
                    slot: 5,
                    isChampion: true,
                    isBot: false,
                    isLocalPlayer: false,
                    alive: true,
                    hp: 500,
                    maxHp: 500,
                    shield: 0,
                    mp: 200,
                    level: 1,
                    velY: 0,
                    pos: new Vec3(10, 0, 10),
                    yaw: 0,
                    pitch: 0,
                    stats: { ...g.localPlayer.stats },
                    items: [],
                    buffs: [],
                    mesh: new GroupCtor(),
                    _hasNetPos: true,
                  };
                  g.champions.push(remotePeer);
                  g._champById = null;

                  g.network.emit('player_state', {
                    type: 'player_state', senderId: remotePeer.id,
                    x: 14, y: 0, z: 10, yaw: 1.0, pitch: 0,
                    hp: 500, maxHp: 500, shield: 0, mp: 200, level: 1, alive: true, moving: true,
                    kills: 0, deaths: 0, assists: 0, cs: 0,
                  });
                  const beforeStepX = remotePeer.pos.x;
                  g._updateChampions(0.016);
                  const afterOneFrameX = remotePeer.pos.x;

                  // Big Flash delta > 10m snaps immediately
                  g.network.emit('player_state', {
                    type: 'player_state', senderId: remotePeer.id,
                    x: 35, y: 0, z: 10, yaw: 1.0, pitch: 0,
                    hp: 500, maxHp: 500, shield: 0, mp: 200, level: 1, alive: true, moving: true,
                    kills: 0, deaths: 0, assists: 0, cs: 0,
                  });
                  const afterFlashX = remotePeer.pos.x;

                  // 4. Verify EntityManager smooth camp/minion interpolation
                  const camp = g.entities.camps[0];
                  camp.alive = true;
                  camp._hasNetPos = true;
                  const cx0 = camp.pos.x;
                  const cz0 = camp.pos.z;
                  g.isOnlineHost = false;
                  g.entities.applyEntitiesSync({
                    camps: [{ id: camp.id, hp: camp.hp, maxHp: camp.maxHp, alive: true, x: cx0 + 2.0, z: cz0 }],
                  });
                  const campBeforeStepX = camp.pos.x;
                  g.entities.update(0.016);
                  const campAfterOneStepX = camp.pos.x;

                  // 5. Verify NetworkClient droppable backpressure guard (when bufferedAmount > 32768)
                  g.network.send = origSend;
                  const fakeWs = { readyState: 1, bufferedAmount: 65536, sent: 0, send() { this.sent++; } };
                  const realWs = g.network.ws;
                  g.network.ws = fakeWs;
                  const droppedHighCongestion = !g.network.send({ type: 'player_state' }, { droppable: true });
                  const reliableStillSent = g.network.send({ type: 'ability_event' }, { droppable: false });
                  g.network.ws = realWs;
                  g.network.room = null;

                  // 6. Verify O(1) lookup & zero graphics degradation
                  const champLookupOk = g._getChampById(remotePeer.id) === remotePeer;
                  const graphicsUntouched = g.renderer.shadowMap.enabled === true && g.renderer.getPixelRatio() >= 1;

                  g.champions.pop();
                  g._champById = null;

                  return {
                    pingOk,
                    p1X: p1?.obj?.x,
                    p1HasItems: Array.isArray(p1?.obj?.items),
                    p2Count: psList.length,
                    p2OmittedItems: p2 ? !('items' in p2.obj) : false,
                    p2Droppable: Boolean(p2?.opts?.droppable),
                    beforeStepX,
                    afterOneFrameX,
                    afterFlashX,
                    campBeforeStepX,
                    campAfterOneStepX,
                    campTargetX: cx0 + 2.0,
                    droppedHighCongestion,
                    reliableStillSent,
                    champLookupOk,
                    graphicsUntouched,
                  };
                })()
                """
            )

            console_errors = []
            for ev in cdp.events:
                if ev.get("method") == "Runtime.exceptionThrown":
                    console_errors.append(ev.get("params", {}))
                elif ev.get("method") == "Log.entryAdded":
                    ent = ev.get("params", {}).get("entry", {})
                    if ent.get("level") == "error":
                        console_errors.append(ent)

            self.assertEqual(len(console_errors), 0, f"Console errors: {console_errors[:3]}")
            self.assertTrue(res["pingOk"])
            self.assertEqual(res["p1X"], 1.23)
            self.assertTrue(res["p1HasItems"])
            self.assertEqual(res["p2Count"], 2)
            self.assertTrue(res["p2OmittedItems"])
            self.assertTrue(res["p2Droppable"])
            self.assertEqual(res["beforeStepX"], 10)
            self.assertGreater(res["afterOneFrameX"], 10.5)
            self.assertLess(res["afterOneFrameX"], 14.0)
            self.assertEqual(res["afterFlashX"], 35)
            self.assertGreater(res["campAfterOneStepX"], res["campBeforeStepX"])
            self.assertLess(res["campAfterOneStepX"], res["campTargetX"])
            self.assertTrue(res["droppedHighCongestion"])
            self.assertTrue(res["reliableStillSent"])
            self.assertTrue(res["champLookupOk"])
            self.assertTrue(res["graphicsUntouched"])
        finally:
            try:
                proc.kill()
                proc.wait(timeout=10)
            except Exception:
                pass
            shutil.rmtree(tmpdir, ignore_errors=True)
            srv.stop()


if __name__ == "__main__":
    unittest.main()
