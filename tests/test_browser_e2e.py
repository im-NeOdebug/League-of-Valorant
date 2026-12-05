import asyncio
import base64
import hashlib
import json
import os
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.request


REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_PATH = os.path.join(REPO_ROOT, "server.py")


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def find_edge_executable():
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("msedge"),
        shutil.which("msedge.exe"),
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return None


class ServerProcess:
    def __init__(self, port=None):
        self.port = port or find_free_port()
        self.proc = None

    def start(self, timeout=10.0):
        env = os.environ.copy()
        env["PORT"] = str(self.port)
        env.pop("RENDER", None)
        self.proc = subprocess.Popen(
            [sys.executable, SERVER_PATH],
            cwd=REPO_ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                out, err = self.proc.communicate(timeout=2)
                raise RuntimeError(f"server.py exited early: {out!r} {err!r}")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/healthz", timeout=1.0) as r:
                    if r.status == 200 and r.read() == b"ok":
                        return
            except Exception:
                pass
            time.sleep(0.05)
        raise RuntimeError(f"server.py failed to start on port {self.port}")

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
        for p in (self.proc.stdout, self.proc.stderr):
            try:
                if p:
                    p.close()
            except Exception:
                pass
        self.proc = None


class ReverseProxyServer:
    """Async TCP HTTP+WebSocket proxy injecting X-Forwarded-For and non-loopback Host."""

    def __init__(self, target_host, target_port, simulated_ip, fake_host="play.example.test"):
        self.target_host = target_host
        self.target_port = target_port
        self.simulated_ip = simulated_ip
        self.fake_host = fake_host
        self.port = find_free_port()
        self._loop = None
        self._thread = None
        self._ready = threading.Event()
        self._conns = set()

    async def _pipe(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        try:
            while True:
                data = await reader.read(65536)
                if not data:
                    break
                writer.write(data)
                await writer.drain()
        except (asyncio.CancelledError, Exception):
            pass
        finally:
            try:
                writer.close()
            except Exception:
                pass

    async def _handle_conn(self, client_reader: asyncio.StreamReader, client_writer: asyncio.StreamWriter):
        task = asyncio.current_task()
        if task is not None:
            self._conns.add(task)
        up_writer = None
        try:
            try:
                raw_head = await asyncio.wait_for(client_reader.readuntil(b"\r\n\r\n"), timeout=10.0)
            except Exception:
                try:
                    client_writer.close()
                except Exception:
                    pass
                return

            head_text = raw_head[:-4].decode("iso-8859-1", errors="replace")
            lines = head_text.split("\r\n")
            if not lines:
                client_writer.close()
                return

            req_line = lines[0]
            is_ws = False
            new_lines = [req_line]
            for line in lines[1:]:
                if ":" not in line:
                    continue
                k, v = line.split(":", 1)
                kl = k.strip().lower()
                if kl in ("host", "x-forwarded-for", "x-real-ip", "x-forwarded-host", "forwarded"):
                    continue
                if kl == "upgrade" and v.strip().lower() == "websocket":
                    is_ws = True
                if kl == "connection" and not is_ws:
                    continue
                new_lines.append(f"{k.strip()}: {v.strip()}")

            new_lines.append(f"Host: {self.fake_host}:{self.port}")
            new_lines.append(f"X-Forwarded-For: {self.simulated_ip}")
            if not is_ws:
                new_lines.append("Connection: close")

            rewritten = ("\r\n".join(new_lines) + "\r\n\r\n").encode("iso-8859-1")

            try:
                up_reader, up_writer = await asyncio.open_connection(self.target_host, self.target_port)
                up_writer.write(rewritten)
                await up_writer.drain()
                t_c2u = asyncio.create_task(self._pipe(client_reader, up_writer))
                t_u2c = asyncio.create_task(self._pipe(up_reader, client_writer))
                _, pending = await asyncio.wait(
                    {t_c2u, t_u2c},
                    return_when=asyncio.FIRST_COMPLETED,
                )
                for t in pending:
                    t.cancel()
                if pending:
                    await asyncio.gather(*pending, return_exceptions=True)
            except (asyncio.CancelledError, Exception):
                pass
        finally:
            if task is not None:
                self._conns.discard(task)
            for w in (up_writer, client_writer):
                if w:
                    try:
                        w.close()
                    except Exception:
                        pass

    def start(self):
        def _runner():
            self._loop = asyncio.new_event_loop()
            asyncio.set_event_loop(self._loop)

            async def _serve():
                srv = await asyncio.start_server(self._handle_conn, "127.0.0.1", self.port)
                self._server = srv
                self._ready.set()
                try:
                    await srv.serve_forever()
                except asyncio.CancelledError:
                    pass
                finally:
                    for t in list(self._conns):
                        t.cancel()
                    if self._conns:
                        await asyncio.gather(*list(self._conns), return_exceptions=True)
                    srv.close()
                    try:
                        await srv.wait_closed()
                    except Exception:
                        pass

            self._main_task = self._loop.create_task(_serve())
            try:
                self._loop.run_until_complete(self._main_task)
            except Exception:
                pass
            finally:
                self._loop.close()

        self._thread = threading.Thread(target=_runner, daemon=True)
        self._thread.start()
        if not self._ready.wait(timeout=5.0):
            raise RuntimeError("ReverseProxyServer failed to start")

    def stop(self):
        if self._loop and self._loop.is_running():
            def _shutdown():
                for t in list(self._conns):
                    t.cancel()
                if hasattr(self, "_server") and self._server:
                    self._server.close()
                if hasattr(self, "_main_task") and self._main_task:
                    self._main_task.cancel()
            self._loop.call_soon_threadsafe(_shutdown)
        if self._thread:
            self._thread.join(timeout=5.0)


class StdlibCDPWebSocket:
    """Thread-safe stdlib RFC 6455 WebSocket client for Chrome DevTools Protocol."""

    def __init__(self, ws_url):
        assert ws_url.startswith("ws://")
        rest = ws_url[5:]
        host_port, path = rest.split("/", 1)
        path = "/" + path
        if ":" in host_port:
            host, port_s = host_port.split(":", 1)
            port = int(port_s)
        else:
            host, port = host_port, 80

        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.settimeout(10.0)
        self.sock.connect((host, port))
        self._buf = bytearray()
        self._send_lock = threading.Lock()
        self.closed = False

        ws_key = base64.b64encode(secrets.token_bytes(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        ).encode("ascii")
        self.sock.sendall(req)

        while b"\r\n\r\n" not in self._buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("CDP WS handshake EOF")
            self._buf.extend(chunk)
        sep = self._buf.index(b"\r\n\r\n")
        head = bytes(self._buf[:sep]).decode("iso-8859-1")
        del self._buf[: sep + 4]
        if "101" not in head.split("\r\n", 1)[0]:
            raise ConnectionError(f"CDP WS handshake rejected: {head}")
        self.sock.settimeout(None)

    def _read_exact(self, n):
        while len(self._buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("CDP WS closed")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def send_text(self, text):
        payload = text.encode("utf-8")
        mask = secrets.token_bytes(4)
        length = len(payload)
        hdr = bytearray([0x81])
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
        with self._send_lock:
            self.sock.sendall(bytes(hdr) + bytes(masked))

    def recv_message(self):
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
            if opcode == 0x9:
                with self._send_lock:
                    pmask = secrets.token_bytes(4)
                    plen = len(payload)
                    hdr = bytearray([0x8A])
                    if plen < 126:
                        hdr.append(0x80 | plen)
                    elif plen < 65536:
                        hdr.append(0x80 | 126)
                        hdr.extend(struct.pack("!H", plen))
                    else:
                        hdr.append(0x80 | 127)
                        hdr.extend(struct.pack("!Q", plen))
                    hdr.extend(pmask)
                    pmasked = bytearray(payload)
                    for i in range(plen):
                        pmasked[i] ^= pmask[i & 3]
                    self.sock.sendall(bytes(hdr) + bytes(pmasked))
                continue
            if opcode == 0xA:
                continue
            if opcode == 0x8:
                self.closed = True
                return None
            if opcode in (0x1, 0x0):
                frag.extend(payload)
                if fin:
                    return bytes(frag).decode("utf-8", errors="replace")

    def close(self):
        self.closed = True
        try:
            self.sock.close()
        except Exception:
            pass


class CDPClient:
    """High-level CDP helper for a browser or page target."""

    def __init__(self, ws_url):
        self.ws = StdlibCDPWebSocket(ws_url)
        self._id = 0
        self._id_lock = threading.Lock()
        self._pending = {}
        self._pending_lock = threading.Lock()
        self.console_errors = []
        self.page_errors = []
        self.failed_requests = []
        self.dialogs = []
        self.events = []
        self._stop = False
        self._reader = threading.Thread(target=self._read_loop, daemon=True)
        self._reader.start()

    def _read_loop(self):
        while not self._stop:
            try:
                raw = self.ws.recv_message()
            except (socket.timeout, TimeoutError):
                continue
            except Exception:
                break
            if raw is None:
                break
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            if "id" in msg:
                with self._pending_lock:
                    entry = self._pending.get(msg["id"])
                if entry:
                    entry["resp"] = msg
                    entry["ev"].set()
            else:
                method = msg.get("method")
                params = msg.get("params", {})
                self.events.append(msg)
                if method == "Runtime.consoleAPICalled" and params.get("type") == "error":
                    args = [a.get("value") or a.get("description") or str(a) for a in params.get("args", [])]
                    self.console_errors.append(" ".join(str(x) for x in args))
                elif method == "Runtime.exceptionThrown":
                    ex = params.get("exceptionDetails", {})
                    text = ex.get("exception", {}).get("description") or ex.get("text", "Exception")
                    self.page_errors.append(text)
                elif method == "Page.javascriptDialogOpening":
                    self.dialogs.append(params)
                    # Auto-accept beforeunload dialogs so Page.reload never hangs
                    threading.Thread(
                        target=self._auto_accept_dialog, daemon=True
                    ).start()

    def _auto_accept_dialog(self):
        try:
            self.call("Page.handleJavaScriptDialog", {"accept": True}, timeout=3.0)
        except Exception:
            pass

    def call(self, method, params=None, timeout=15.0):
        with self._id_lock:
            self._id += 1
            cid = self._id
        ev = threading.Event()
        entry = {"ev": ev, "resp": None}
        with self._pending_lock:
            self._pending[cid] = entry
        self.ws.send_text(json.dumps({"id": cid, "method": method, "params": params or {}}))
        ok = ev.wait(timeout=timeout)
        with self._pending_lock:
            self._pending.pop(cid, None)
        if not ok:
            raise TimeoutError(f"CDP command timed out: {method}")
        resp = entry["resp"]
        if "error" in resp:
            raise RuntimeError(f"CDP error on {method}: {resp['error']}")
        return resp.get("result", {})

    def enable_page_tracking(self):
        self.call("Page.enable")
        self.call("Runtime.enable")

    def navigate(self, url, timeout=45.0):
        self.call("Page.navigate", {"url": url})
        self.wait_for_js("document.readyState === 'complete'", timeout=timeout)

    def reload(self, timeout=45.0):
        # Clear previous error trackers or keep checking across reload
        self.call("Page.reload", {"ignoreCache": True})
        time.sleep(0.25)
        self.wait_for_js("document.readyState === 'complete'", timeout=timeout)

    def eval_js(self, expr, await_promise=False, timeout=30.0):
        res = self.call(
            "Runtime.evaluate",
            {
                "expression": expr,
                "returnByValue": True,
                "awaitPromise": await_promise,
            },
            timeout=timeout,
        )
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    def wait_for_js(self, expr, timeout=45.0, interval=0.15):
        deadline = time.monotonic() + timeout
        last_val = None
        last_err = None
        while time.monotonic() < deadline:
            rem = max(5.0, deadline - time.monotonic())
            try:
                last_val = self.eval_js(f"Boolean({expr})", timeout=min(45.0, rem))
                last_err = None
                if last_val:
                    return True
            except Exception as exc:
                last_err = repr(exc)
            time.sleep(interval)
        raise AssertionError(
            f"Timed out after {timeout}s waiting for JS: {expr} (last={last_val}, err={last_err})"
        )

    def set_input_value(self, selector, value):
        val_json = json.dumps(value)
        ok = self.eval_js(
            f"""(() => {{
                const el = document.querySelector({json.dumps(selector)});
                if (!el) return false;
                el.focus();
                el.value = {val_json};
                el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                return true;
            }})()"""
        )
        if not ok:
            raise AssertionError(f"Element not found: {selector}")

    def click(self, selector):
        ok = self.eval_js(
            f"""(() => {{
                const el = document.querySelector({json.dumps(selector)});
                if (!el || el.disabled) return false;
                el.click();
                return true;
            }})()"""
        )
        if not ok:
            raise AssertionError(f"Element not clickable: {selector}")

    def close(self):
        self._stop = True
        self.ws.close()


class EdgeBrowserSession:
    def __init__(self, edge_exe):
        self.edge_exe = edge_exe
        self.cdp_port = find_free_port()
        self.user_data_dir = tempfile.mkdtemp(prefix="lov_edge_cdp_")
        self.proc = None
        self.browser_cdp = None
        self._pages = []
        self._contexts = []

    def start(self, timeout=15.0):
        cmd = [
            self.edge_exe,
            "--headless=new",
            f"--remote-debugging-port={self.cdp_port}",
            f"--user-data-dir={self.user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-gpu-sandbox",
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--autoplay-policy=no-user-gesture-required",
            "--window-size=640,360",
            "about:blank",
        ]
        self.proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.cdp_port}/json/version", timeout=1.0) as r:
                    info = json.loads(r.read().decode("utf-8"))
                    self.browser_cdp = CDPClient(info["webSocketDebuggerUrl"])
                    return
            except Exception:
                time.sleep(0.1)
        raise RuntimeError("Headless Edge CDP did not become ready")

    def create_context(self):
        res = self.browser_cdp.call("Target.createBrowserContext")
        ctx_id = res["browserContextId"]
        self._contexts.append(ctx_id)
        return ctx_id

    def open_page(self, browser_context_id=None):
        params = {"url": "about:blank"}
        if browser_context_id:
            params["browserContextId"] = browser_context_id
        res = self.browser_cdp.call("Target.createTarget", params)
        target_id = res["targetId"]
        page_ws = f"ws://127.0.0.1:{self.cdp_port}/devtools/page/{target_id}"
        page = CDPClient(page_ws)
        page.target_id = target_id
        page.enable_page_tracking()
        self._pages.append(page)
        return page

    def close_page(self, page):
        try:
            page.close()
        except Exception:
            pass
        try:
            self.browser_cdp.call("Target.closeTarget", {"targetId": page.target_id})
        except Exception:
            pass

    def dispose_context(self, ctx_id):
        try:
            self.browser_cdp.call("Target.disposeBrowserContext", {"browserContextId": ctx_id})
        except Exception:
            pass

    def stop(self):
        for p in self._pages:
            try:
                p.close()
            except Exception:
                pass
        if self.browser_cdp:
            try:
                self.browser_cdp.close()
            except Exception:
                pass
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=3)
        shutil.rmtree(self.user_data_dir, ignore_errors=True)


class TestBrowserE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        edge = find_edge_executable()
        if not edge:
            raise unittest.SkipTest("Microsoft Edge (msedge.exe) not found")
        cls.srv = ServerProcess()
        cls.srv.start()
        cls.edge = EdgeBrowserSession(edge)
        cls.edge.start()

    @classmethod
    def tearDownClass(cls):
        if hasattr(cls, "edge"):
            cls.edge.stop()
        if hasattr(cls, "srv"):
            cls.srv.stop()
        time.sleep(0.5)

    def setUp(self):
        self._proxies = []
        self._contexts = []
        self._pages = []

    def tearDown(self):
        for p in self._pages:
            self.edge.close_page(p)
        for c in self._contexts:
            self.edge.dispose_context(c)
        for px in self._proxies:
            px.stop()

    def _new_proxy(self, ip):
        px = ReverseProxyServer("127.0.0.1", self.srv.port, ip)
        px.start()
        self._proxies.append(px)
        return px

    def _new_page(self, ctx_id=None):
        if ctx_id is None:
            ctx_id = self.edge.create_context()
            self._contexts.append(ctx_id)
        p = self.edge.open_page(ctx_id)
        self._pages.append(p)
        return p, ctx_id

    def _assert_no_errors(self, page, label=""):
        self.assertEqual(page.console_errors, [], f"{label} console errors: {page.console_errors}")
        self.assertEqual(page.page_errors, [], f"{label} page errors: {page.page_errors}")

    def test_host_vs_non_host_browser_load_and_protection(self):
        # 1. Host access on 127.0.0.1
        host_page, _ = self._new_page()
        host_page.navigate(f"http://127.0.0.1:{self.srv.port}/")
        host_page.wait_for_js("document.getElementById('home-player-name') !== null")
        host_page.wait_for_js("document.getElementById('home-server-info')?.textContent.length > 0")

        host_info = host_page.eval_js("fetch('/api/info').then(r => r.json())", await_promise=True)
        self.assertTrue(host_info["isHost"])

        host_idx_status = host_page.eval_js("fetch('/index.html').then(r => r.status)", await_promise=True)
        self.assertEqual(host_idx_status, 200)

        host_ctrl_u_prevented = host_page.eval_js(
            """(() => {
                const ev = new KeyboardEvent('keydown', {key: 'u', code: 'KeyU', ctrlKey: true, cancelable: true, bubbles: true});
                window.dispatchEvent(ev);
                return ev.defaultPrevented;
            })()"""
        )
        self.assertFalse(host_ctrl_u_prevented, "Host Ctrl+U outside fullscreen must stay unrestricted")
        self._assert_no_errors(host_page, "host_page")

        # 2. Non-host access through local reverse proxy (203.0.113.101)
        px = self._new_proxy("203.0.113.101")
        client_page, _ = self._new_page()
        client_page.navigate(f"http://127.0.0.1:{px.port}/")
        client_page.wait_for_js("document.getElementById('home-player-name') !== null")
        client_page.wait_for_js("document.querySelector('#screen-home.active') !== null")
        client_page.wait_for_js("document.getElementById('home-server-info')?.textContent.includes('công khai') || document.getElementById('home-server-info')?.textContent.includes('trực tuyến')")

        client_info = client_page.eval_js("fetch('/api/info').then(r => r.json())", await_promise=True)
        self.assertFalse(client_info["isHost"])
        self.assertEqual(client_info["clientIp"], "203.0.113.101")

        # Direct fetch of raw source/command paths must return 403 even from browser JS
        for p in ("/js/main.js", "/index.html", "/preview_jett.html", "/server.py", "/start_game.bat"):
            st = client_page.eval_js(f"fetch({json.dumps(p)}).then(r => r.status)", await_promise=True)
            self.assertEqual(st, 403, f"Non-host browser fetch({p}) expected 403, got {st}")

        # Ctrl+U and contextmenu must be blocked for non-host even outside fullscreen
        nh_ctrl_u = client_page.eval_js(
            """(() => {
                const ev = new KeyboardEvent('keydown', {key: 'u', code: 'KeyU', ctrlKey: true, cancelable: true, bubbles: true});
                window.dispatchEvent(ev);
                return ev.defaultPrevented;
            })()"""
        )
        nh_ctx = client_page.eval_js(
            """(() => {
                const ev = new MouseEvent('contextmenu', {cancelable: true, bubbles: true});
                document.body.dispatchEvent(ev);
                return ev.defaultPrevented;
            })()"""
        )
        self.assertTrue(nh_ctrl_u, "Non-host Ctrl+U must be prevented")
        self.assertTrue(nh_ctx, "Non-host contextmenu must be prevented")
        self._assert_no_errors(client_page, "non_host_page")

    def test_duplicate_account_name_rejected_in_ui(self):
        px1 = self._new_proxy("203.0.113.102")
        px2 = self._new_proxy("203.0.113.103")
        p1, _ = self._new_page()
        p2, _ = self._new_page()

        p1.navigate(f"http://127.0.0.1:{px1.port}/")
        p2.navigate(f"http://127.0.0.1:{px2.port}/")
        p1.wait_for_js("document.getElementById('home-player-name') !== null")
        p2.wait_for_js("document.getElementById('home-player-name') !== null")

        # Client 1 claims AcePlayer and enters online lobby
        p1.set_input_value("#home-player-name", "AcePlayer")
        p1.click("#btn-mode-online")
        p1.wait_for_js("document.querySelector('#screen-lobby.active') !== null")

        # Client 2 tries same name (case-insensitive) -> rejected and stays on home screen
        p2.set_input_value("#home-player-name", "aceplayer")
        p2.click("#btn-mode-online")
        p2.wait_for_js("!(document.getElementById('toast-banner')?.classList.contains('hidden'))")
        self.assertTrue(p2.eval_js("document.querySelector('#screen-home.active') !== null"))
        self.assertFalse(p2.eval_js("document.querySelector('#screen-lobby.active') !== null"))
        toast_text = p2.eval_js("document.getElementById('toast-banner')?.textContent || ''")
        self.assertTrue(len(toast_text.strip()) > 0)

        # Client 2 chooses a free name -> enters lobby cleanly
        p2.set_input_value("#home-player-name", "BravoPlayer")
        p2.click("#btn-mode-online")
        p2.wait_for_js("document.querySelector('#screen-lobby.active') !== null")

        # Clean up rooms
        p1.click("#btn-room-leave")
        p2.click("#btn-room-leave")
        self._assert_no_errors(p1, "dup_p1")
        self._assert_no_errors(p2, "dup_p2")

    def test_single_active_connection_per_ip_in_browser(self):
        px = self._new_proxy("203.0.113.104")
        p1, ctx = self._new_page()
        p1.navigate(f"http://127.0.0.1:{px.port}/")
        p1.wait_for_js("document.getElementById('home-player-name') !== null")

        p1.set_input_value("#home-player-name", "SingleTabHero")
        p1.click("#btn-mode-online")
        p1.wait_for_js("document.querySelector('#screen-lobby.active') !== null")

        # Second tab in same context (same IP) opens the game
        p2, _ = self._new_page(ctx_id=ctx)
        p2.navigate(f"http://127.0.0.1:{px.port}/")
        p2.wait_for_js("document.getElementById('home-player-name') !== null")

        # Old tab p1 should be returned to home screen / notified without reconnect-looping
        p1.wait_for_js("document.querySelector('#screen-home.active') !== null")
        time.sleep(2.3)  # longer than old 2s reconnect interval to ensure no reconnect loop
        self.assertTrue(p1.eval_js("document.querySelector('#screen-home.active') !== null"))

        # New tab p2 remains active and can claim & enter lobby cleanly
        p2.set_input_value("#home-player-name", "SingleTabHero")
        p2.click("#btn-mode-online")
        p2.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        p2.click("#btn-room-leave")

        self._assert_no_errors(p1, "single_ip_p1")
        self._assert_no_errors(p2, "single_ip_p2")

    def test_two_browsers_same_room_shared_map_and_third_room_isolated(self):
        edge_a = EdgeBrowserSession(self.edge.edge_exe)
        edge_a.start()
        self.addCleanup(edge_a.stop)
        edge_b = EdgeBrowserSession(self.edge.edge_exe)
        edge_b.start()
        self.addCleanup(edge_b.stop)
        px1 = self._new_proxy("203.0.113.105")
        px2 = self._new_proxy("203.0.113.106")
        px3 = self._new_proxy("203.0.113.107")
        p1 = edge_a.open_page(edge_a.create_context())
        p2 = edge_b.open_page(edge_b.create_context())
        p3, _ = self._new_page()

        p1.navigate(f"http://127.0.0.1:{px1.port}/")
        p2.navigate(f"http://127.0.0.1:{px2.port}/")
        p3.navigate(f"http://127.0.0.1:{px3.port}/")
        for p in (p1, p2, p3):
            p.wait_for_js("document.getElementById('home-player-name') !== null")

        # p1 creates Room A
        p1.set_input_value("#home-player-name", "RoomOneHost")
        p1.click("#btn-mode-online")
        p1.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        p1.wait_for_js("(document.getElementById('lobby-room-input')?.value || '').trim().length >= 4")
        code_a = p1.eval_js("document.getElementById('lobby-room-input').value.trim()")

        # p2 joins Room A
        p2.set_input_value("#home-player-name", "RoomOnePeer")
        p2.set_input_value("#home-room-code", code_a)
        p2.click("#btn-home-join")
        p2.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        p1.wait_for_js("document.getElementById('room-status-line')?.textContent.includes('2/10')")
        p2.wait_for_js("document.getElementById('room-status-line')?.textContent.includes('2/10')")

        # p3 creates Room B
        p3.set_input_value("#home-player-name", "RoomTwoHost")
        p3.click("#btn-mode-online")
        p3.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        p3.wait_for_js("(document.getElementById('lobby-room-input')?.value || '').trim().length >= 4")
        code_b = p3.eval_js("document.getElementById('lobby-room-input').value.trim()")
        self.assertNotEqual(code_a, code_b)

        # p1 starts Room A match
        p1.click("#btn-start-match")
        p1.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=75.0)
        p2.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=75.0)

        g1 = p1.eval_js("({roomId: window.__lovGame.roomId, mapId: window.__lovGame.mapId, seed: window.__lovGame.matchSeed})")
        g2 = p2.eval_js("({roomId: window.__lovGame.roomId, mapId: window.__lovGame.mapId, seed: window.__lovGame.matchSeed})")
        self.assertEqual(g1["roomId"], code_a)
        self.assertEqual(g2["roomId"], code_a)
        self.assertEqual(g1["mapId"], "summoners_rift")
        self.assertEqual(g1["mapId"], g2["mapId"])
        self.assertEqual(g1["seed"], g2["seed"])

        # p3 in Room B remains isolated in lobby
        time.sleep(0.5)
        self.assertTrue(p3.eval_js("document.querySelector('#screen-lobby.active') !== null"))
        self.assertTrue(p3.eval_js("document.getElementById('room-status-line')?.textContent.includes('1/10')"))

        # Clean exit (close p3 first to free SwiftShader CPU before quitting match)
        p3.click("#btn-room-leave")
        self._assert_no_errors(p3, "room_p3")
        self.edge.close_page(p3)
        p1.click("#btn-quit-match")
        p2.click("#btn-quit-match")
        self._assert_no_errors(p1, "room_p1")
        self._assert_no_errors(p2, "room_p2")

    def test_page_reload_mid_match_auto_rejoins_solo_and_online(self):
        # Part A: Solo Practice Mode reload
        edge_solo = EdgeBrowserSession(self.edge.edge_exe)
        edge_solo.start()
        self.addCleanup(edge_solo.stop)
        px_solo = self._new_proxy("203.0.113.108")
        ps = edge_solo.open_page(edge_solo.create_context())
        ps.navigate(f"http://127.0.0.1:{px_solo.port}/")
        ps.wait_for_js("document.getElementById('home-player-name') !== null")

        ps.set_input_value("#home-player-name", "ReloadSoloHero")
        ps.click("#btn-mode-practice")
        ps.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        ps.click("#btn-start-match")
        ps.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=45.0)

        # Mutate progress via practice toolbar buttons (+10,000 gold and +1 level)
        ps.click('#practice-toolbar button[data-pt="gold"]')
        ps.click('#practice-toolbar button[data-pt="level"]')
        ps.wait_for_js("window.__lovGame.localPlayer?.level >= 2 && window.__lovGame.localPlayer?.gold >= 20000")
        time.sleep(1.3)  # ensure periodic/event match_progress reaches server

        # Reload page mid-match
        ps.reload(timeout=45.0)
        ps.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=45.0)
        self.assertFalse(ps.eval_js("document.querySelector('#screen-home.active') !== null"))
        solo_state = ps.eval_js(
            """({
                mode: window.__lovGame.mode,
                mapId: window.__lovGame.mapId,
                level: window.__lovGame.localPlayer?.level,
                gold: window.__lovGame.localPlayer?.gold
            })"""
        )
        self.assertEqual(solo_state["mode"], "practice")
        self.assertEqual(solo_state["mapId"], "summoners_rift")
        self.assertGreaterEqual(solo_state["level"], 2)
        self.assertGreaterEqual(solo_state["gold"], 20000)

        # Quit solo match cleanly and stop solo Edge process before Part B
        ps.click("#btn-quit-match")
        self._assert_no_errors(ps, "reload_solo")
        edge_solo.stop()
        px_solo.stop()

        # Part B: Online match reload (separate Edge processes so SwiftShader GPU thread isn't shared)
        edge_a = EdgeBrowserSession(self.edge.edge_exe)
        edge_a.start()
        self.addCleanup(edge_a.stop)
        edge_b = EdgeBrowserSession(self.edge.edge_exe)
        edge_b.start()
        self.addCleanup(edge_b.stop)
        px_a = self._new_proxy("203.0.113.109")
        px_b = self._new_proxy("203.0.113.110")
        pa = edge_a.open_page(edge_a.create_context())
        pb = edge_b.open_page(edge_b.create_context())
        pa.navigate(f"http://127.0.0.1:{px_a.port}/")
        pb.navigate(f"http://127.0.0.1:{px_b.port}/")
        pa.wait_for_js("document.getElementById('home-player-name') !== null")
        pb.wait_for_js("document.getElementById('home-player-name') !== null")

        pa.set_input_value("#home-player-name", "OnlineRejoinHost")
        pa.click("#btn-mode-online")
        pa.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        pa.wait_for_js("(document.getElementById('lobby-room-input')?.value || '').trim().length >= 4")
        room_code = pa.eval_js("document.getElementById('lobby-room-input').value.trim()")

        pb.set_input_value("#home-player-name", "OnlineRejoinPeer")
        pb.set_input_value("#home-room-code", room_code)
        pb.click("#btn-home-join")
        pb.wait_for_js("document.querySelector('#screen-lobby.active') !== null")
        pa.wait_for_js("document.getElementById('room-status-line')?.textContent.includes('2/10')")

        pa.click("#btn-start-match")
        pa.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=75.0)
        pb.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=75.0)

        pre_b = pb.eval_js(
            """({
                roomId: window.__lovGame.roomId,
                mapId: window.__lovGame.mapId,
                seed: window.__lovGame.matchSeed,
                localId: window.__lovGame.localPlayer?.id
            })"""
        )
        time.sleep(1.3)

        # Peer reloads page mid-match -> auto-rejoins exact room, map, seed, and localPlayerId
        pb.reload(timeout=60.0)
        pb.wait_for_js("document.querySelector('#screen-game.active') !== null && window.__lovGame?.running === true", timeout=75.0)
        self.assertFalse(pb.eval_js("document.querySelector('#screen-home.active') !== null"))
        post_b = pb.eval_js(
            """({
                mode: window.__lovGame.mode,
                roomId: window.__lovGame.roomId,
                mapId: window.__lovGame.mapId,
                seed: window.__lovGame.matchSeed,
                localId: window.__lovGame.localPlayer?.id
            })"""
        )
        self.assertEqual(post_b["mode"], "online")
        self.assertEqual(post_b["roomId"], pre_b["roomId"])
        self.assertEqual(post_b["mapId"], pre_b["mapId"])
        self.assertEqual(post_b["seed"], pre_b["seed"])
        self.assertEqual(post_b["localId"], pre_b["localId"])

        pa.click("#btn-quit-match")
        pb.click("#btn-quit-match")
        self._assert_no_errors(pa, "reload_online_a")
        self._assert_no_errors(pb, "reload_online_b")


if __name__ == "__main__":
    unittest.main()
