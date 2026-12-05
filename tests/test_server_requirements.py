import base64
import gzip
import hashlib
import http.client
import json
import os
import secrets
import socket
import struct
import subprocess
import sys
import time
import unittest
from urllib.parse import urlparse


REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_PATH = os.path.join(REPO_ROOT, "server.py")


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def ipv6_loopback_available():
    try:
        with socket.socket(socket.AF_INET6, socket.SOCK_STREAM) as s:
            s.bind(("::1", 0))
            return True
    except OSError:
        return False


class ServerProcess:
    def __init__(self, port=None, extra_env=None):
        self.port = port or find_free_port()
        self.extra_env = dict(extra_env or {})
        self.proc = None

    def start(self, timeout=30.0):
        env = os.environ.copy()
        env["PORT"] = str(self.port)
        env.pop("RENDER", None)
        env.update(self.extra_env)
        self.proc = subprocess.Popen(
            [sys.executable, SERVER_PATH],
            cwd=REPO_ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        deadline = time.monotonic() + timeout
        last_err = None
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                out, err = self.proc.communicate(timeout=2)
                raise RuntimeError(
                    f"server.py exited early ({self.proc.returncode}): "
                    f"stdout={out!r} stderr={err!r}"
                )
            try:
                status, _, body = raw_http_request(
                    "127.0.0.1", self.port, "GET", "/healthz", timeout=2.5
                )
                if status == 200 and body == b"ok":
                    return
            except Exception as e:
                last_err = e
            time.sleep(0.1)
        out = b""
        err = b""
        try:
            self.proc.terminate()
            out, err = self.proc.communicate(timeout=3)
        except Exception:
            pass
        raise RuntimeError(
            f"server.py did not become ready on port {self.port}: {last_err!r} "
            f"(stdout={out!r}, stderr={err!r})"
        )

    def stop(self):
        if not self.proc:
            return
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=3)
        for pipe in (self.proc.stdout, self.proc.stderr):
            try:
                if pipe:
                    pipe.close()
            except Exception:
                pass
        self.proc = None


def raw_http_request(
    host,
    port,
    method,
    path,
    headers=None,
    timeout=5.0,
    family=socket.AF_INET,
    auto_gunzip=True,
):
    hdrs = dict(headers or {})
    if not any(k.lower() == "host" for k in hdrs):
        hdrs["Host"] = f"{host}:{port}" if ":" not in host else f"[{host}]:{port}"
    if not any(k.lower() == "connection" for k in hdrs):
        hdrs["Connection"] = "close"

    req_lines = [f"{method} {path} HTTP/1.1"]
    for k, v in hdrs.items():
        req_lines.append(f"{k}: {v}")
    raw_req = ("\r\n".join(req_lines) + "\r\n\r\n").encode("latin-1")

    sock = socket.socket(family, socket.SOCK_STREAM)
    sock.settimeout(timeout)
    try:
        sock.connect((host, port))
        sock.sendall(raw_req)
        chunks = []
        while True:
            try:
                data = sock.recv(65536)
            except socket.timeout:
                break
            if not data:
                break
            chunks.append(data)
    finally:
        sock.close()

    raw = b"".join(chunks)
    sep = raw.find(b"\r\n\r\n")
    if sep < 0:
        raise AssertionError(f"Malformed HTTP response: {raw[:200]!r}")
    head_bytes = raw[:sep].decode("iso-8859-1", errors="replace")
    body = raw[sep + 4 :]

    lines = head_bytes.split("\r\n")
    status_parts = lines[0].split(" ", 2)
    status = int(status_parts[1])
    resp_headers = {}
    set_cookies = []
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            kl = k.strip().lower()
            vv = v.strip()
            if kl == "set-cookie":
                set_cookies.append(vv)
            resp_headers[kl] = vv
    if set_cookies:
        resp_headers["set-cookie-list"] = set_cookies

    if auto_gunzip and resp_headers.get("content-encoding", "").lower() == "gzip" and body:
        body = gzip.decompress(body)
    return status, resp_headers, body


def extract_cookie_value(resp_headers, name="lov_play_token"):
    for sc in resp_headers.get("set-cookie-list", []):
        first = sc.split(";", 1)[0].strip()
        if "=" in first:
            ck, cv = first.split("=", 1)
            if ck.strip() == name:
                return cv.strip()
    return None


class TestWsClient:
    """Minimal stdlib RFC 6455 WebSocket client for black-box protocol tests."""

    def __init__(self, host, port, headers=None, path="/ws", timeout=5.0, family=socket.AF_INET):
        self.host = host
        self.port = port
        self.timeout = timeout
        self.sock = socket.socket(family, socket.SOCK_STREAM)
        self.sock.settimeout(timeout)
        self.sock.connect((host, port))
        self._buf = bytearray()
        self.closed = False
        self.close_code = None
        self.close_reason = None
        self.client_id = None
        self.welcome = None

        ws_key = base64.b64encode(secrets.token_bytes(16)).decode("ascii")
        req_headers = {
            "Host": f"{host}:{port}",
            "Upgrade": "websocket",
            "Connection": "Upgrade",
            "Sec-WebSocket-Key": ws_key,
            "Sec-WebSocket-Version": "13",
        }
        if headers:
            req_headers.update(headers)
        lines = [f"GET {path} HTTP/1.1"]
        for k, v in req_headers.items():
            lines.append(f"{k}: {v}")
        self.sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1"))

        while b"\r\n\r\n" not in self._buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("EOF during WS handshake")
            self._buf.extend(chunk)

        sep = self._buf.index(b"\r\n\r\n")
        head = bytes(self._buf[:sep]).decode("iso-8859-1")
        del self._buf[: sep + 4]
        status_line = head.split("\r\n", 1)[0]
        if "101" not in status_line:
            raise ConnectionError(f"WS handshake failed: {head}")

        expected_accept = base64.b64encode(
            hashlib.sha1((ws_key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        if expected_accept not in head:
            raise ConnectionError(f"Invalid Sec-WebSocket-Accept in: {head}")

    def _read_exact(self, n):
        while len(self._buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("WebSocket closed")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def _send_frame(self, opcode, payload: bytes):
        mask = secrets.token_bytes(4)
        length = len(payload)
        hdr = bytearray([0x80 | (opcode & 0x0F)])
        if length < 126:
            hdr.append(0x80 | length)
        elif length < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack("!H", length))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack("!Q", length))
        hdr.extend(mask)
        masked = bytearray(payload)
        for i in range(length):
            masked[i] ^= mask[i & 3]
        self.sock.sendall(bytes(hdr) + bytes(masked))

    def send_json(self, obj):
        self._send_frame(0x1, json.dumps(obj).encode("utf-8"))

    def recv_raw_frame(self, timeout=None):
        old_t = self.sock.gettimeout()
        if timeout is not None:
            self.sock.settimeout(timeout)
        try:
            frag = bytearray()
            while True:
                b1, b2 = self._read_exact(2)
                fin = (b1 & 0x80) != 0
                opcode = b1 & 0x0F
                masked = (b2 & 0x80) != 0
                length = b2 & 0x7F
                if length == 126:
                    length = struct.unpack("!H", self._read_exact(2))[0]
                elif length == 127:
                    length = struct.unpack("!Q", self._read_exact(8))[0]
                mask = self._read_exact(4) if masked else None
                data = bytearray(self._read_exact(length))
                if mask:
                    for i in range(length):
                        data[i] ^= mask[i & 3]
                payload = bytes(data)
                if opcode == 0x9:  # ping -> pong
                    try:
                        self._send_frame(0xA, payload)
                    except Exception:
                        pass
                    continue
                if opcode == 0xA:  # pong
                    continue
                if opcode == 0x8:  # close
                    self.closed = True
                    if len(payload) >= 2:
                        self.close_code = struct.unpack("!H", payload[:2])[0]
                        self.close_reason = payload[2:].decode("utf-8", errors="replace")
                    return 0x8, payload
                if opcode in (0x1, 0x0):
                    frag.extend(payload)
                    if fin:
                        return 0x1, bytes(frag)
        finally:
            self.sock.settimeout(old_t)

    def recv_json(self, timeout=3.0):
        op, data = self.recv_raw_frame(timeout=timeout)
        if op == 0x8:
            return None
        return json.loads(data.decode("utf-8"))

    def recv_until(self, predicate, timeout=4.0):
        deadline = time.monotonic() + timeout
        seen = []
        while time.monotonic() < deadline:
            rem = max(0.05, deadline - time.monotonic())
            try:
                msg = self.recv_json(timeout=rem)
            except (socket.timeout, TimeoutError):
                break
            except (EOFError, ConnectionResetError, OSError):
                break
            if msg is None:
                break
            seen.append(msg)
            if predicate(msg):
                return msg, seen
        raise AssertionError(f"Condition not met within {timeout}s; received: {seen}")

    def collect_messages(self, duration=0.4):
        deadline = time.monotonic() + duration
        msgs = []
        while time.monotonic() < deadline:
            rem = max(0.02, deadline - time.monotonic())
            try:
                msg = self.recv_json(timeout=rem)
                if msg is None:
                    break
                msgs.append(msg)
            except (socket.timeout, TimeoutError):
                break
            except (EOFError, ConnectionResetError, OSError):
                break
        return msgs

    def wait_for_close(self, timeout=3.0):
        deadline = time.monotonic() + timeout
        msgs = []
        while time.monotonic() < deadline:
            rem = max(0.05, deadline - time.monotonic())
            try:
                op, data = self.recv_raw_frame(timeout=rem)
            except (EOFError, ConnectionResetError, OSError):
                self.closed = True
                return msgs
            except (socket.timeout, TimeoutError):
                break
            if op == 0x8:
                return msgs
            if op == 0x1:
                msgs.append(json.loads(data.decode("utf-8")))
        raise AssertionError(f"Expected WS close within {timeout}s; messages={msgs}")

    def close(self):
        if not self.closed:
            try:
                self._send_frame(0x8, struct.pack("!H", 1000))
            except Exception:
                pass
        self.closed = True
        try:
            self.sock.close()
        except Exception:
            pass

    def abort(self):
        self.closed = True
        try:
            self.sock.close()
        except Exception:
            pass


def connect_ws(port, ip=None, host_header=None, extra_headers=None):
    hdrs = {}
    if ip:
        hdrs["X-Forwarded-For"] = ip
    if host_header:
        hdrs["Host"] = host_header
    if extra_headers:
        hdrs.update(extra_headers)
    ws = TestWsClient("127.0.0.1", port, headers=hdrs)
    welcome, _ = ws.recv_until(lambda m: m.get("type") == "welcome", timeout=3.0)
    ws.welcome = welcome
    ws.client_id = welcome["clientId"]
    return ws


class TestR1RoomIsolationAndMapSync(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ServerProcess()
        cls.srv.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.stop()

    def setUp(self):
        self._clients = []

    def tearDown(self):
        for c in self._clients:
            c.abort()

    def _ws(self, ip):
        c = connect_ws(self.srv.port, ip=ip, host_header="play.example.test")
        self._clients.append(c)
        return c

    def test_concurrent_rooms_isolated_and_shared_map_seed(self):
        c1 = self._ws("203.0.113.11")
        c2 = self._ws("203.0.113.12")
        c3 = self._ws("203.0.113.13")
        c4 = self._ws("203.0.113.14")

        # Room A: c1 creates, c2 joins
        c1.send_json({"type": "create_room", "name": "R1Alpha1", "mapId": "summoners_rift", "agentId": "jett"})
        m1, _ = c1.recv_until(lambda m: m.get("type") == "room_created")
        room_a = m1["room"]
        room_a_id = room_a["roomId"]
        self.assertEqual(room_a["mapId"], "summoners_rift")
        self.assertIsInstance(room_a["seed"], int)

        c2.send_json({"type": "join_room", "roomId": room_a_id, "name": "R1Alpha2", "agentId": "sova"})
        m2, _ = c2.recv_until(lambda m: m.get("type") == "room_joined")
        room_a_joined = m2["room"]
        self.assertEqual(room_a_joined["roomId"], room_a_id)
        self.assertEqual(room_a_joined["mapId"], room_a["mapId"])
        self.assertEqual(room_a_joined["seed"], room_a["seed"])

        # Privacy: Room.to_state() must never leak player IP addresses
        for p in room_a_joined["players"]:
            self.assertNotIn("ip", p)

        # Room B: c3 creates, c4 joins
        c3.send_json({"type": "create_room", "name": "R1Beta1", "mapId": "summoners_rift", "agentId": "phoenix"})
        m3, _ = c3.recv_until(lambda m: m.get("type") == "room_created")
        room_b = m3["room"]
        room_b_id = room_b["roomId"]
        self.assertNotEqual(room_a_id, room_b_id)

        c4.send_json({"type": "join_room", "roomId": room_b_id, "name": "R1Beta2", "agentId": "sage"})
        m4, _ = c4.recv_until(lambda m: m.get("type") == "room_joined")
        self.assertEqual(m4["room"]["mapId"], room_b["mapId"])
        self.assertEqual(m4["room"]["seed"], room_b["seed"])

        # Drain room_state broadcasts before starting matches
        for c in (c1, c2, c3, c4):
            c.collect_messages(0.15)

        # Start Room A match -> only Room A clients receive match_started
        c1.send_json({"type": "start_match"})
        ms1, _ = c1.recv_until(lambda m: m.get("type") == "match_started")
        ms2, _ = c2.recv_until(lambda m: m.get("type") == "match_started")
        self.assertEqual(ms1["roomId"], room_a_id)
        self.assertEqual(ms2["roomId"], room_a_id)
        self.assertEqual(ms1["mapId"], "summoners_rift")
        self.assertEqual(ms2["mapId"], ms1["mapId"])
        self.assertEqual(ms1["seed"], ms2["seed"])
        self.assertEqual(ms1["matchId"], ms2["matchId"])
        self.assertEqual(len(ms1["roster"]), 10)

        # Room B clients must not receive Room A's match_started
        b_msgs_after_a = c3.collect_messages(0.2) + c4.collect_messages(0.2)
        self.assertFalse(
            any(m.get("type") == "match_started" and m.get("roomId") == room_a_id for m in b_msgs_after_a),
            f"Room A match_started leaked to Room B: {b_msgs_after_a}",
        )

        # Start Room B match -> only Room B clients receive Room B match_started
        c3.send_json({"type": "start_match"})
        ms3, _ = c3.recv_until(lambda m: m.get("type") == "match_started")
        ms4, _ = c4.recv_until(lambda m: m.get("type") == "match_started")
        self.assertEqual(ms3["roomId"], room_b_id)
        self.assertEqual(ms4["roomId"], room_b_id)
        self.assertEqual(ms3["seed"], ms4["seed"])
        self.assertNotEqual(ms3["matchId"], ms1["matchId"])

        # Relay events in Room A and verify Room B receives zero of them
        relayed_types = [
            ("player_state", {"x": 10, "y": 0, "z": -5}),
            ("shoot_event", {"gunId": "spectre"}),
            ("chat_msg", {"text": "only-room-a", "channel": "all"}),
            ("ping_event", {"pingType": "danger", "x": 1, "z": 2}),
        ]
        for etype, extra in relayed_types:
            payload = {"type": etype, **extra}
            c1.send_json(payload)
            got, _ = c2.recv_until(lambda m, t=etype: m.get("type") == t)
            self.assertEqual(got["roomId"], room_a_id)
            self.assertEqual(got["senderId"], c1.client_id)

        leaked_to_b = c3.collect_messages(0.25) + c4.collect_messages(0.25)
        self.assertFalse(
            any(m.get("type") in {t for t, _ in relayed_types} for m in leaked_to_b),
            f"Room A events leaked to Room B: {leaked_to_b}",
        )

        # Relay event in Room B and verify Room A receives zero
        c3.send_json({"type": "chat_msg", "text": "only-room-b", "channel": "team"})
        got_b, _ = c4.recv_until(lambda m: m.get("type") == "chat_msg")
        self.assertEqual(got_b["roomId"], room_b_id)
        self.assertEqual(got_b["senderId"], c3.client_id)

        leaked_to_a = c1.collect_messages(0.25) + c2.collect_messages(0.25)
        self.assertFalse(
            any(m.get("type") == "chat_msg" and m.get("text") == "only-room-b" for m in leaked_to_a),
            f"Room B chat leaked to Room A: {leaked_to_a}",
        )

        # Clean up match state
        c1.send_json({"type": "end_match_session", "matchEnded": True})
        c2.send_json({"type": "end_match_session", "matchEnded": True})
        c3.send_json({"type": "end_match_session", "matchEnded": True})
        c4.send_json({"type": "end_match_session", "matchEnded": True})

    def test_dynamic_host_migration_on_mid_match_disconnect(self):
        c1 = self._ws("203.0.113.15")
        c2 = self._ws("203.0.113.16")

        c1.send_json({"type": "create_room", "name": "HostMigrator"})
        created, _ = c1.recv_until(lambda m: m.get("type") == "room_created")
        room_id = created["room"]["roomId"]
        self.assertEqual(created["room"]["hostId"], c1.client_id)

        c2.send_json({"type": "join_room", "roomId": room_id, "name": "PeerMigrated"})
        c2.recv_until(lambda m: m.get("type") == "room_joined")
        c1.collect_messages(0.1)
        c2.collect_messages(0.1)

        c1.send_json({"type": "start_match"})
        c1.recv_until(lambda m: m.get("type") == "match_started")
        c2.recv_until(lambda m: m.get("type") == "match_started")

        # Host disconnects abruptly mid-match
        c1.abort()

        rs, _ = c2.recv_until(
            lambda m: m.get("type") == "room_state" and m.get("room", {}).get("hostId") == c2.client_id,
            timeout=3.0,
        )
        self.assertTrue(rs["room"]["inMatch"])
        self.assertEqual(rs["room"]["roomId"], room_id)
        p1_list = [p for p in rs["room"]["players"] if p["clientId"] == c1.client_id]
        self.assertEqual(len(p1_list), 1)
        self.assertFalse(p1_list[0].get("connected", True))

        c2.send_json({"type": "end_match_session", "matchEnded": True})


class TestR2SourceAndCommandProtection(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ServerProcess()
        cls.srv.start()
        cls.render_srv = ServerProcess(extra_env={"RENDER": "1"})
        cls.render_srv.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.stop()
        cls.render_srv.stop()

    def test_host_loopback_full_access(self):
        for host_hdr in (f"127.0.0.1:{self.srv.port}", f"localhost:{self.srv.port}"):
            status, _, body = raw_http_request(
                "127.0.0.1", self.srv.port, "GET", "/", headers={"Host": host_hdr}
            )
            self.assertEqual(status, 200)
            self.assertIn(b"SCREEN 1: TACTICAL LAUNCHER", body)
            self.assertIn(b'<section id="screen-home"', body)

            status, _, body = raw_http_request(
                "127.0.0.1", self.srv.port, "GET", "/index.html", headers={"Host": host_hdr}
            )
            self.assertEqual(status, 200)
            self.assertIn(b'<section id="screen-home"', body)

            status, _, body = raw_http_request(
                "127.0.0.1", self.srv.port, "GET", "/preview_jett.html", headers={"Host": host_hdr}
            )
            self.assertEqual(status, 200)

            status, _, js_body = raw_http_request(
                "127.0.0.1", self.srv.port, "GET", "/js/main.js", headers={"Host": host_hdr}
            )
            self.assertEqual(status, 200)
            self.assertIn(b"// Remove any stale saved player name", js_body)

            status, _, info_body = raw_http_request(
                "127.0.0.1", self.srv.port, "GET", "/api/info", headers={"Host": host_hdr}
            )
            self.assertEqual(status, 200)
            info = json.loads(info_body.decode("utf-8"))
            self.assertTrue(info["isHost"])
            self.assertEqual(info["clientIp"], "127.0.0.1")

        if ipv6_loopback_available():
            status, _, info_body = raw_http_request(
                "::1",
                self.srv.port,
                "GET",
                "/api/info",
                headers={"Host": f"[::1]:{self.srv.port}"},
                family=socket.AF_INET6,
            )
            self.assertEqual(status, 200)
            info = json.loads(info_body.decode("utf-8"))
            self.assertTrue(info["isHost"])
            self.assertEqual(info["clientIp"], "127.0.0.1")

    def test_non_host_blocked_methods_and_command_and_source_paths(self):
        non_host_hdrs = {
            "Host": "league-of-valorant.onrender.com",
            "X-Forwarded-For": "203.0.113.50",
        }

        # Write methods must return 405
        for method in ("POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
            for path in ("/", "/api/info", "/server.py"):
                status, _, _ = raw_http_request(
                    "127.0.0.1", self.srv.port, method, path, headers=non_host_hdrs
                )
                self.assertEqual(status, 405, f"{method} {path} expected 405, got {status}")

        # Healthz & /api/info
        status, _, body = raw_http_request(
            "127.0.0.1", self.srv.port, "GET", "/healthz", headers=non_host_hdrs
        )
        self.assertEqual(status, 200)
        self.assertEqual(body, b"ok")

        status, _, body = raw_http_request(
            "127.0.0.1", self.srv.port, "GET", "/api/info", headers=non_host_hdrs
        )
        self.assertEqual(status, 200)
        info = json.loads(body.decode("utf-8"))
        self.assertFalse(info["isHost"])
        self.assertEqual(info["lanIps"], [])
        self.assertEqual(info["clientIp"], "203.0.113.50")

        # Sensitive/raw files blocked with 403
        blocked_paths = [
            "/server.py",
            "/start_game.bat",
            "/start_public.bat",
            "/start_auto_sync.bat",
            "/auto_sync_git.ps1",
            "/Dockerfile",
            "/render.yaml",
            "/README.md",
            "/MODLOG.md",
            "/.gitignore",
            "/../server.py",
            "/%2e%2e/server.py",
            "/index.html",
            "/preview_jett.html",
            "/public/index.html",
        ]
        for bp in blocked_paths:
            for m in ("GET", "HEAD"):
                status, _, _ = raw_http_request(
                    "127.0.0.1", self.srv.port, m, bp, headers=non_host_hdrs
                )
                self.assertEqual(status, 403, f"{m} {bp} expected 403, got {status}")

        # Assets load normally for non-host
        status, _, png = raw_http_request(
            "127.0.0.1", self.srv.port, "GET", "/assets/weapons/spectre.png", headers=non_host_hdrs
        )
        self.assertEqual(status, 200)
        self.assertTrue(png.startswith(b"\x89PNG"))

    def test_non_host_windows_path_variants_blocked_403(self):
        non_host_hdrs = {
            "Host": "league-of-valorant.onrender.com",
            "X-Forwarded-For": "203.0.113.55",
        }
        bypass_paths = [
            "/index.html/",
            "/preview_jett.html/",
            "/index.html.",
            "/index.html%20",
            "/index.html::$DATA",
            "/INDEX~1.HTM",
            "/PREVIE~1.HTM",
            "/public/index.html",
        ]
        for bp in bypass_paths:
            for m in ("GET", "HEAD"):
                status, _, _ = raw_http_request(
                    "127.0.0.1", self.srv.port, m, bp, headers=non_host_hdrs
                )
                self.assertEqual(status, 403, f"{m} {bp} expected 403, got {status}")

    def test_non_host_bootstrap_html_cookie_and_direct_js_css_gate(self):
        client_ip = "203.0.113.60"
        base_hdrs = {
            "Host": "league-of-valorant.onrender.com",
            "X-Forwarded-For": client_ip,
        }

        # Direct JS/CSS/vendor without cookie or Sec-Fetch-Dest must return 403 (GET and HEAD)
        for path in ("/js/main.js", "/js/engine/game.js", "/css/styles.css", "/vendor/three.module.min.js"):
            for m in ("GET", "HEAD"):
                st, hdrs, _ = raw_http_request(
                    "127.0.0.1", self.srv.port, m, path, headers=base_hdrs
                )
                self.assertEqual(st, 403, f"Unauthenticated {m} {path} returned {st}")
                self.assertNotIn("x-raw-length", hdrs)

            # Referer-only curl spoof must still be 403
            st_ref, _, _ = raw_http_request(
                "127.0.0.1",
                self.srv.port,
                "GET",
                path,
                headers={**base_hdrs, "Referer": "https://league-of-valorant.onrender.com/"},
            )
            self.assertEqual(st_ref, 403)

        # GET / returns protected bootstrap shell + lov_play_token cookie + no-store + no ETag
        st_root, hdrs_root, html_root = raw_http_request(
            "127.0.0.1", self.srv.port, "GET", "/", headers=base_hdrs
        )
        self.assertEqual(st_root, 200)
        self.assertIn("no-store", hdrs_root.get("cache-control", "").lower())
        self.assertNotIn("etag", hdrs_root)
        self.assertIn("noindex", hdrs_root.get("x-robots-tag", "").lower())
        self.assertNotIn(b"SCREEN 1: TACTICAL LAUNCHER", html_root)
        self.assertNotIn(b'<section id="screen-home"', html_root)
        self.assertIn(b'<script type="module" src="./js/main.js"></script>', html_root)

        token = extract_cookie_value(hdrs_root, "lov_play_token")
        self.assertIsNotNone(token)
        cookie_hdrs = hdrs_root.get("set-cookie", "").lower()
        self.assertIn("httponly", cookie_hdrs)
        self.assertIn("samesite=strict", cookie_hdrs)

        # With valid cookie, missing Sec-Fetch-Dest or Sec-Fetch-Dest: document or navigate -> 403
        for bad_fetch in (
            {},
            {"Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate"},
            {"Sec-Fetch-Dest": "script", "Sec-Fetch-Mode": "navigate"},
            {"Sec-Fetch-Dest": "empty", "Sec-Fetch-Mode": "cors"},
        ):
            st_bad, _, _ = raw_http_request(
                "127.0.0.1",
                self.srv.port,
                "GET",
                "/js/main.js",
                headers={**base_hdrs, "Cookie": f"lov_play_token={token}", **bad_fetch},
            )
            self.assertEqual(st_bad, 403, f"Expected 403 for fetch metadata {bad_fetch}, got {st_bad}")

        # Cookie bound to IP 203.0.113.60 must be rejected if presented from IP 203.0.113.61
        st_wrong_ip, _, _ = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/js/main.js",
            headers={
                "Host": "league-of-valorant.onrender.com",
                "X-Forwarded-For": "203.0.113.61",
                "Cookie": f"lov_play_token={token}",
                "Sec-Fetch-Dest": "script",
                "Sec-Fetch-Mode": "cors",
            },
        )
        self.assertEqual(st_wrong_ip, 403)

        # Valid cookie + Sec-Fetch-Dest: script -> 200 with stripped JS and no-store
        st_js, hdrs_js, body_js = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/js/main.js",
            headers={
                **base_hdrs,
                "Cookie": f"lov_play_token={token}",
                "Sec-Fetch-Dest": "script",
                "Sec-Fetch-Mode": "cors",
            },
        )
        self.assertEqual(st_js, 200)
        self.assertIn("no-store", hdrs_js.get("cache-control", "").lower())
        self.assertNotIn("etag", hdrs_js)
        self.assertNotIn(b"// Remove any stale saved player name", body_js)
        self.assertIn(b"STALE_DEFAULT_NAMES", body_js)

        # Valid cookie + Sec-Fetch-Dest: style -> 200 with stripped CSS
        st_css, hdrs_css, body_css = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/css/styles.css",
            headers={
                **base_hdrs,
                "Cookie": f"lov_play_token={token}",
                "Sec-Fetch-Dest": "style",
                "Sec-Fetch-Mode": "no-cors",
            },
        )
        self.assertEqual(st_css, 200)
        self.assertIn("no-store", hdrs_css.get("cache-control", "").lower())
        self.assertNotIn(b"/*", body_css)

    def test_gzip_cache_isolation_between_host_and_non_host(self):
        # 1. Host warms gzip cache on /js/main.js
        st_h, hdrs_h, body_h = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/js/main.js",
            headers={"Host": f"127.0.0.1:{self.srv.port}", "Accept-Encoding": "gzip"},
        )
        self.assertEqual(st_h, 200)
        self.assertIn(b"// Remove any stale saved player name", body_h)

        # 2. Non-host requests /js/main.js with Accept-Encoding: gzip -> must NOT receive host's raw JS
        nh_hdrs = {"Host": "league-of-valorant.onrender.com", "X-Forwarded-For": "203.0.113.70"}
        _, r_hdrs, _ = raw_http_request("127.0.0.1", self.srv.port, "GET", "/", headers=nh_hdrs)
        tok = extract_cookie_value(r_hdrs)
        st_nh, _, body_nh = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/js/main.js",
            headers={
                **nh_hdrs,
                "Cookie": f"lov_play_token={tok}",
                "Sec-Fetch-Dest": "script",
                "Sec-Fetch-Mode": "cors",
                "Accept-Encoding": "gzip",
            },
        )
        self.assertEqual(st_nh, 200)
        self.assertNotIn(b"// Remove any stale saved player name", body_nh)

        # 3. Also test reverse direction on /js/ui/lobby_ui.js (non-host first, then host)
        st_nh2, _, body_nh2 = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/js/ui/lobby_ui.js",
            headers={
                **nh_hdrs,
                "Cookie": f"lov_play_token={tok}",
                "Sec-Fetch-Dest": "script",
                "Sec-Fetch-Mode": "cors",
                "Accept-Encoding": "gzip",
            },
        )
        self.assertEqual(st_nh2, 200)
        self.assertNotIn(b"// Network lobby listeners", body_nh2)

        st_h2, _, body_h2 = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/js/ui/lobby_ui.js",
            headers={"Host": f"127.0.0.1:{self.srv.port}", "Accept-Encoding": "gzip"},
        )
        self.assertEqual(st_h2, 200)
        self.assertIn(b"// Network lobby listeners", body_h2)

    def test_spoofing_and_proxy_header_security_and_render_env(self):
        # Mismatched Host header from loopback cannot get isHost=True
        st, _, body = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/api/info",
            headers={"Host": "192.168.1.50:8080"},
        )
        self.assertEqual(st, 200)
        self.assertFalse(json.loads(body.decode("utf-8"))["isHost"])

        st_idx, _, _ = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/index.html",
            headers={"Host": "evil.example.com"},
        )
        self.assertEqual(st_idx, 403)

        # X-Forwarded-Host non-loopback forces isHost=False
        st, _, body = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/api/info",
            headers={"Host": f"127.0.0.1:{self.srv.port}", "X-Forwarded-Host": "public.example.com"},
        )
        self.assertEqual(st, 200)
        self.assertFalse(json.loads(body.decode("utf-8"))["isHost"])

        # Right-to-left X-Forwarded-For hop selection ignores leftmost spoofed 127.0.0.1
        st, _, body = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/api/info",
            headers={
                "Host": "league-of-valorant.onrender.com",
                "X-Forwarded-For": "127.0.0.1, 198.51.100.42, 10.0.0.5",
            },
        )
        self.assertEqual(st, 200)
        info = json.loads(body.decode("utf-8"))
        self.assertFalse(info["isHost"])
        self.assertEqual(info["clientIp"], "198.51.100.42")

        # Forwarded header parsing
        st, _, body = raw_http_request(
            "127.0.0.1",
            self.srv.port,
            "GET",
            "/api/info",
            headers={
                "Host": "league-of-valorant.onrender.com",
                "Forwarded": 'for=127.0.0.1, for="[2001:db8::5]:1234";proto=https',
            },
        )
        self.assertEqual(st, 200)
        info = json.loads(body.decode("utf-8"))
        self.assertFalse(info["isHost"])
        self.assertEqual(info["clientIp"], "2001:db8::5")

        # On RENDER=1, even direct 127.0.0.1 + Host: localhost + X-Forwarded-For: 127.0.0.1 is NOT host
        st_r, _, body_r = raw_http_request(
            "127.0.0.1",
            self.render_srv.port,
            "GET",
            "/api/info",
            headers={"Host": f"localhost:{self.render_srv.port}", "X-Forwarded-For": "127.0.0.1"},
        )
        self.assertEqual(st_r, 200)
        self.assertFalse(json.loads(body_r.decode("utf-8"))["isHost"])

        st_r_idx, _, _ = raw_http_request(
            "127.0.0.1",
            self.render_srv.port,
            "GET",
            "/index.html",
            headers={"Host": f"localhost:{self.render_srv.port}"},
        )
        self.assertEqual(st_r_idx, 403)


class TestR3AccountAndSingleConn(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ServerProcess()
        cls.srv.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.stop()

    def setUp(self):
        self._clients = []

    def tearDown(self):
        for c in self._clients:
            c.abort()

    def _ws(self, ip):
        c = connect_ws(self.srv.port, ip=ip, host_header="play.example.test")
        self._clients.append(c)
        return c

    def test_cross_ip_duplicate_name_rejected_case_insensitive(self):
        c1 = self._ws("203.0.113.21")
        c2 = self._ws("203.0.113.22")

        c1.send_json({"type": "claim_name", "name": "AlphaWarrior", "pendingMode": "online"})
        acc, _ = c1.recv_until(lambda m: m.get("type") == "name_accepted")
        self.assertEqual(acc["name"], "AlphaWarrior")

        # Another IP tries same name in different case via claim_name, create_room, start_solo_match
        for req in (
            {"type": "claim_name", "name": "alphawarrior", "pendingMode": "online"},
            {"type": "create_room", "name": "  AlphaWarrior  "},
            {"type": "start_solo_match", "mode": "practice", "name": "ALPHAWARRIOR", "roster": []},
        ):
            c2.send_json(req)
            rej, seen = c2.recv_until(lambda m: m.get("type") == "name_rejected")
            self.assertEqual(rej["code"], "NAME_IN_USE")
            self.assertTrue(rej.get("message"))
            # Must also emit error or have already emitted error with NAME_IN_USE
            if not any(m.get("type") == "error" and m.get("code") == "NAME_IN_USE" for m in seen):
                err, _ = c2.recv_until(lambda m: m.get("type") == "error")
                self.assertEqual(err.get("code"), "NAME_IN_USE")
            extra = c2.collect_messages(0.1)
            self.assertFalse(
                any(m.get("type") in ("name_accepted", "room_created", "solo_match_started") for m in extra),
                f"Rejected request {req} unexpectedly succeeded: {extra}",
            )

    def test_same_ip_rename_and_non_match_disconnect_release_name(self):
        c1 = self._ws("203.0.113.23")
        c2 = self._ws("203.0.113.24")

        c1.send_json({"type": "claim_name", "name": "NameOne"})
        c1.recv_until(lambda m: m.get("type") == "name_accepted")

        # Same IP renames to NameTwo -> NameOne is released
        c1.send_json({"type": "claim_name", "name": "NameTwo"})
        c1.recv_until(lambda m: m.get("type") == "name_accepted" and m.get("name") == "NameTwo")

        c2.send_json({"type": "claim_name", "name": "NameOne"})
        c2.recv_until(lambda m: m.get("type") == "name_accepted" and m.get("name") == "NameOne")

        # Non-match disconnect of c1 releases NameTwo
        c1.close()
        time.sleep(0.15)

        c2.send_json({"type": "claim_name", "name": "NameTwo"})
        c2.recv_until(lambda m: m.get("type") == "name_accepted" and m.get("name") == "NameTwo")

    def test_single_active_ws_connection_per_ip_no_clobber(self):
        ip = "203.0.113.25"
        ws1 = self._ws(ip)
        ws1.send_json({"type": "create_room", "name": "SingleIpUser"})
        created, _ = ws1.recv_until(lambda m: m.get("type") == "room_created")
        room_id = created["room"]["roomId"]

        # Start a match so we also verify ws1 supersede doesn't destroy the match/account
        ws1.send_json({"type": "start_match"})
        ws1.recv_until(lambda m: m.get("type") == "match_started")

        # Second WS connection from the exact same IP supersedes ws1
        ws2 = self._ws(ip)
        msgs = ws1.wait_for_close(timeout=3.0)
        self.assertTrue(
            any(m.get("type") == "session_replaced" for m in msgs),
            f"Expected session_replaced on old WS, got {msgs}",
        )
        self.assertEqual(ws1.close_code, 4001)

        # Verify ws2 resumed into the active match on the same roomId & name before sending ping
        if not ws2.welcome.get("hasResume"):
            self.fail(f"Expected ws2 to resume active match after superseding ws1, welcome={ws2.welcome}")
        rm, _ = ws2.recv_until(lambda m: m.get("type") == "resume_match")
        self.assertEqual(rm["roomId"], room_id)
        self.assertEqual(rm["name"], "SingleIpUser")

        # Allow server finally-block for ws1 to finish running, then verify ws2 is still alive & intact
        time.sleep(0.15)
        ws2.send_json({"type": "ping", "t": 12345})
        pong, _ = ws2.recv_until(lambda m: m.get("type") == "pong")
        self.assertEqual(pong["t"], 12345)

        ws2.send_json({"type": "end_match_session", "matchEnded": True})

    def test_online_start_match_conflicting_name_rejected(self):
        c1 = self._ws("203.0.113.26")
        c2 = self._ws("203.0.113.27")

        c2.send_json({"type": "claim_name", "name": "TakenChampionName"})
        c2.recv_until(lambda m: m.get("type") == "name_accepted")

        c1.send_json({"type": "create_room", "name": "RoomHostName"})
        c1.recv_until(lambda m: m.get("type") == "room_created")

        # Attempting start_match with another IP's active name must reject with NAME_IN_USE and NOT start match
        c1.send_json({"type": "start_match", "name": "takenchampionname"})
        rej, seen = c1.recv_until(lambda m: m.get("type") == "name_rejected")
        self.assertEqual(rej["code"], "NAME_IN_USE")
        if not any(m.get("type") == "error" and m.get("code") == "NAME_IN_USE" for m in seen):
            err, _ = c1.recv_until(lambda m: m.get("type") == "error")
            self.assertEqual(err.get("code"), "NAME_IN_USE")
        extra = c1.collect_messages(0.15)
        self.assertFalse(
            any(m.get("type") == "match_started" for m in extra),
            f"Conflicting start_match unexpectedly started match: {extra}",
        )

        # Valid start_match still works cleanly afterwards
        c1.send_json({"type": "start_match", "name": "RoomHostName"})
        ms, _ = c1.recv_until(lambda m: m.get("type") == "match_started")
        self.assertEqual(ms["hostId"], c1.client_id)
        c1.send_json({"type": "end_match_session", "matchEnded": True})


class TestR4ProgressAndAutoRejoin(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ServerProcess()
        cls.srv.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.stop()

    def setUp(self):
        self._clients = []

    def tearDown(self):
        for c in self._clients:
            c.abort()

    def _ws(self, ip):
        c = connect_ws(self.srv.port, ip=ip, host_header="play.example.test")
        self._clients.append(c)
        return c

    def test_solo_practice_progress_tracking_and_auto_rejoin(self):
        ip1 = "203.0.113.31"
        ip2 = "203.0.113.32"
        ws1 = self._ws(ip1)

        roster = [
            {
                "id": "local_player",
                "isBot": False,
                "name": "SoloTester",
                "team": "blue",
                "slot": 0,
                "agentId": "jett",
                "spellF": "flash",
                "spellG": "ignite",
            }
        ]
        ws1.send_json(
            {
                "type": "start_solo_match",
                "mode": "practice",
                "mapId": "summoners_rift",
                "name": "SoloTester",
                "roster": roster,
                "localPlayerId": "local_player",
            }
        )
        started, _ = ws1.recv_until(lambda m: m.get("type") == "solo_match_started")
        match_id = started["matchId"]
        self.assertEqual(started["mapId"], "summoners_rift")

        ws1.send_json(
            {
                "type": "match_progress",
                "matchId": match_id,
                "roomId": None,
                "playerProgress": {
                    "agentId": "sova",
                    "level": 7,
                    "xp": 120,
                    "skillPoints": 2,
                    "skillRanks": {"C": 2, "Q": 2, "E": 2, "X": 1},
                    "gold": 4321,
                    "items": ["infinity_edge"],
                    "trinket": "stealth_ward",
                    "gunId": "phantom",
                    "ownedGuns": ["spectre", "phantom"],
                    "ammo": 25,
                    "kills": 3,
                    "deaths": 0,
                    "assists": 1,
                    "cs": 45,
                    "dmgDealt": 2400,
                    "hp": 750,
                    "mp": 320,
                    "shield": 0,
                    "alive": True,
                    "respawnAt": 0,
                    "pos": {"x": 12.5, "y": 0.0, "z": -8.0},
                    "yaw": 0.5,
                    "pitch": 0.0,
                    "cooldowns": {},
                    "practiceZeroCd": True,
                },
                "matchProgress": {
                    "time": 123.4,
                    "blueKills": 3,
                    "redKills": 1,
                },
            }
        )
        time.sleep(0.1)

        # Simulate page reset / disconnect
        ws1.abort()
        time.sleep(0.1)

        # While in active match (even disconnected), another IP cannot steal "SoloTester"
        ws_other = self._ws(ip2)
        ws_other.send_json({"type": "claim_name", "name": "SoloTester"})
        rej, _ = ws_other.recv_until(lambda m: m.get("type") == "name_rejected")
        self.assertEqual(rej["code"], "NAME_IN_USE")

        # IP1 reconnects -> automatically receives welcome(hasResume=True) + resume_match
        ws2 = self._ws(ip1)
        self.assertTrue(ws2.welcome.get("hasResume"))
        resumed, _ = ws2.recv_until(lambda m: m.get("type") == "resume_match")
        self.assertEqual(resumed["mode"], "practice")
        self.assertEqual(resumed["mapId"], "summoners_rift")
        self.assertEqual(resumed["matchId"], match_id)
        self.assertEqual(resumed["name"], "SoloTester")
        self.assertEqual(resumed["localPlayerId"], "local_player")
        self.assertEqual(resumed["playerProgress"]["agentId"], "sova")
        self.assertEqual(resumed["playerProgress"]["level"], 7)
        self.assertEqual(resumed["playerProgress"]["gold"], 4321)
        self.assertEqual(resumed["playerProgress"]["gunId"], "phantom")
        self.assertTrue(resumed["playerProgress"]["practiceZeroCd"])
        self.assertAlmostEqual(resumed["matchProgress"]["time"], 123.4, places=1)

        # Explicit exit clears resume state and releases account on disconnect
        ws2.send_json({"type": "end_match_session", "matchEnded": True})
        time.sleep(0.1)
        ws2.close()
        time.sleep(0.1)

        ws3 = self._ws(ip1)
        self.assertFalse(ws3.welcome.get("hasResume", False))
        extra = ws3.collect_messages(0.2)
        self.assertFalse(any(m.get("type") == "resume_match" for m in extra))

    def test_online_match_disconnect_rejoin_reuses_client_id_and_leave_clears(self):
        ip1 = "203.0.113.41"
        ip2 = "203.0.113.42"
        c1 = self._ws(ip1)
        c2 = self._ws(ip2)

        c1.send_json({"type": "create_room", "name": "BlueHost"})
        rm_created, _ = c1.recv_until(lambda m: m.get("type") == "room_created")
        room_id = rm_created["room"]["roomId"]

        c2.send_json({"type": "join_room", "roomId": room_id, "name": "RedPeer"})
        c2.recv_until(lambda m: m.get("type") == "room_joined")
        c1.collect_messages(0.1)
        c2.collect_messages(0.1)

        c1.send_json({"type": "start_match"})
        ms1, _ = c1.recv_until(lambda m: m.get("type") == "match_started")
        ms2, _ = c2.recv_until(lambda m: m.get("type") == "match_started")
        match_id = ms1["matchId"]
        seed = ms1["seed"]
        c2_orig_id = c2.client_id

        # Send progress from host & peer
        c1.send_json(
            {
                "type": "match_progress",
                "matchId": match_id,
                "roomId": room_id,
                "playerProgress": {"level": 5, "gold": 2100, "kills": 2},
                "matchProgress": {"time": 95.0, "blueKills": 2, "redKills": 1},
            }
        )
        c2.send_json(
            {
                "type": "match_progress",
                "matchId": match_id,
                "roomId": room_id,
                "playerProgress": {"level": 4, "gold": 1850, "deaths": 1},
            }
        )
        time.sleep(0.1)

        # Peer reloads/disconnects abruptly
        c2.abort()
        rs_disc, _ = c1.recv_until(lambda m: m.get("type") == "room_state")
        self.assertTrue(rs_disc["room"]["inMatch"])
        self.assertEqual(len(rs_disc["room"]["players"]), 2)

        # Peer reconnects -> reuses c2_orig_id and receives exact room/map/match/progress
        c2_re = self._ws(ip2)
        self.assertEqual(c2_re.client_id, c2_orig_id)
        self.assertTrue(c2_re.welcome.get("hasResume"))
        resumed, _ = c2_re.recv_until(lambda m: m.get("type") == "resume_match")
        self.assertEqual(resumed["mode"], "online")
        self.assertEqual(resumed["roomId"], room_id)
        self.assertEqual(resumed["mapId"], "summoners_rift")
        self.assertEqual(resumed["matchId"], match_id)
        self.assertEqual(resumed["seed"], seed)
        self.assertEqual(resumed["localPlayerId"], c2_orig_id)
        self.assertEqual(resumed["playerProgress"]["level"], 4)
        self.assertEqual(resumed["playerProgress"]["gold"], 1850)
        self.assertAlmostEqual(resumed["matchProgress"]["time"], 95.0, places=1)

        # Host sees peer connected=True again
        rs_re, _ = c1.recv_until(
            lambda m: m.get("type") == "room_state"
            and any(p["clientId"] == c2_orig_id and p.get("connected") for p in m["room"]["players"])
        )
        self.assertEqual(rs_re["room"]["roomId"], room_id)

        # Explicit leave_room clears resume state
        c2_re.send_json({"type": "leave_room"})
        c2_re.recv_until(lambda m: m.get("type") == "left_room")
        c2_re.close()
        time.sleep(0.1)

        c2_fresh = self._ws(ip2)
        self.assertFalse(c2_fresh.welcome.get("hasResume", False))
        self.assertFalse(any(m.get("type") == "resume_match" for m in c2_fresh.collect_messages(0.2)))

        c1.send_json({"type": "end_match_session", "matchEnded": True})


if __name__ == "__main__":
    unittest.main()
