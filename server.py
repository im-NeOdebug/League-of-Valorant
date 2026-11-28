import asyncio
import base64
import gzip
import hashlib
import json
import mimetypes
import os
import secrets
import socket
import struct
import time
from urllib.parse import unquote, urlparse

# Small in-memory gzip cache keyed by (abs_path, mtime_ns, size) for fast JS/CSS/HTML/JSON delivery
GZIP_CACHE = {}
GZIP_CACHE_MAX_BYTES = 2 * 1024 * 1024  # cache compressed files up to 2 MB raw
COMPRESSIBLE_PREFIXES = ("text/", "application/javascript", "application/json", "image/svg+xml")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
PORT = int(os.environ.get("PORT", "8080"))
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

mimetypes.init()
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("application/wasm", ".wasm")

DEFAULT_BOT_AGENTS = [
    ("breach", "flash", "ignite"),
    ("sova", "flash", "smite"),
    ("jett", "flash", "ignite"),
    ("sage", "flash", "heal"),
    ("viper", "flash", "teleport"),
    ("steve", "flash", "ghost"),
    ("mario", "flash", "ignite"),
    ("raze", "flash", "ignite"),
    ("omen", "flash", "smite"),
    ("chamber", "flash", "barrier"),
]

# Global server state
CLIENTS = {}  # client_id -> ClientConn
ROOMS = {}    # room_id -> Room


def get_lan_ips():
    ips = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except Exception:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if not ip.startswith("127.") and ip not in ips:
            ips.insert(0, ip)
    except Exception:
        pass
    return ips


class ClientConn:
    def __init__(self, client_id, reader, writer):
        self.id = client_id
        self.reader = reader
        self.writer = writer
        self.room_id = None
        self.name = f"Player_{client_id[:4]}"
        self.closed = False
        self._write_lock = asyncio.Lock()

    async def send_json(self, payload):
        if self.closed:
            return
        try:
            text = json.dumps(payload, separators=(",", ":"))
            await self.send_ws_frame(0x1, text.encode("utf-8"))
        except Exception:
            self.closed = True

    async def send_ws_frame(self, opcode, data: bytes):
        if self.closed:
            return
        length = len(data)
        header = bytearray()
        header.append(0x80 | (opcode & 0x0F))
        if length < 126:
            header.append(length)
        elif length < 65536:
            header.append(126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(127)
            header.extend(struct.pack("!Q", length))
        async with self._write_lock:
            if self.closed:
                return
            self.writer.write(bytes(header) + data)
            await self.writer.drain()


class Room:
    def __init__(self, room_id, host_client):
        self.id = room_id
        self.host_id = host_client.id
        self.in_match = False
        self.seed = secrets.randbelow(2**31 - 1)
        self.created_at = time.time()
        # slots: 0..4 blue, 5..9 red
        self.players = {}  # client_id -> dict

    def add_player(self, client, name, preferred_team=None):
        if client.id in self.players:
            return True, None
        blue_used = {p["slot"] for p in self.players.values() if p["team"] == "blue"}
        red_used = {p["slot"] for p in self.players.values() if p["team"] == "red"}
        if len(blue_used) >= 5 and len(red_used) >= 5:
            return False, "Phòng đã đầy (10/10 người chơi)."

        if preferred_team == "red" and len(red_used) < 5:
            team = "red"
        elif preferred_team == "blue" and len(blue_used) < 5:
            team = "blue"
        elif len(blue_used) <= len(red_used) and len(blue_used) < 5:
            team = "blue"
        elif len(red_used) < 5:
            team = "red"
        else:
            team = "blue"

        used = blue_used if team == "blue" else red_used
        slot = next(i for i in range(5) if i not in used)
        self.players[client.id] = {
            "clientId": client.id,
            "name": (name or client.name)[:20],
            "team": team,
            "slot": slot,
            "agentId": "jett" if team == "blue" else "phoenix",
            "spellF": "flash",
            "spellG": "ignite",
            "ready": False,
        }
        client.room_id = self.id
        return True, None

    def switch_team(self, client_id):
        p = self.players.get(client_id)
        if not p or self.in_match:
            return False, "Không thể đổi đội lúc này."
        target_team = "red" if p["team"] == "blue" else "blue"
        used = {pl["slot"] for pl in self.players.values() if pl["team"] == target_team}
        if len(used) >= 5:
            return False, "Đội bên kia đã đầy (5/5)."
        p["team"] = target_team
        p["slot"] = next(i for i in range(5) if i not in used)
        p["ready"] = False
        return True, None

    def remove_player(self, client_id):
        if client_id in self.players:
            del self.players[client_id]
        if not self.players:
            return True  # room empty
        if self.host_id == client_id:
            self.host_id = next(iter(self.players.keys()))
        return False

    def to_state(self):
        return {
            "roomId": self.id,
            "hostId": self.host_id,
            "inMatch": self.in_match,
            "seed": self.seed,
            "players": list(self.players.values()),
        }

    def build_match_roster(self):
        roster = []
        used_agents = {p["agentId"] for p in self.players.values()}
        bot_pool = [b for b in DEFAULT_BOT_AGENTS if b[0] not in used_agents] + list(DEFAULT_BOT_AGENTS)
        bot_idx = 0
        for team in ("blue", "red"):
            by_slot = {p["slot"]: p for p in self.players.values() if p["team"] == team}
            for slot in range(5):
                if slot in by_slot:
                    p = by_slot[slot]
                    roster.append({
                        "id": p["clientId"],
                        "isBot": False,
                        "name": p["name"],
                        "team": team,
                        "slot": slot,
                        "agentId": p["agentId"],
                        "spellF": p["spellF"],
                        "spellG": p["spellG"],
                    })
                else:
                    ag, sf, sg = bot_pool[bot_idx % len(bot_pool)]
                    bot_idx += 1
                    roster.append({
                        "id": f"bot_{team}_{slot}",
                        "isBot": True,
                        "name": f"Bot {ag.upper()}",
                        "team": team,
                        "slot": slot,
                        "agentId": ag,
                        "spellF": sf,
                        "spellG": sg,
                    })
        return roster


async def broadcast_room(room, payload, exclude_id=None):
    for cid in list(room.players.keys()):
        if cid == exclude_id:
            continue
        conn = CLIENTS.get(cid)
        if conn and not conn.closed:
            await conn.send_json(payload)


async def handle_ws_message(client: ClientConn, msg: dict):
    mtype = msg.get("type")

    if mtype == "ping":
        await client.send_json({"type": "pong", "t": msg.get("t", 0)})
        return

    if mtype == "set_name":
        name = str(msg.get("name", "")).strip()[:20]
        if name:
            client.name = name
        return

    if mtype == "create_room":
        # Leave old room if any
        if client.room_id and client.room_id in ROOMS:
            old = ROOMS[client.room_id]
            if old.remove_player(client.id):
                del ROOMS[client.room_id]
            else:
                await broadcast_room(old, {"type": "room_state", "room": old.to_state()})
            client.room_id = None

        name = str(msg.get("name", client.name)).strip()[:20] or client.name
        client.name = name
        room_id = secrets.token_hex(4).upper()
        while room_id in ROOMS:
            room_id = secrets.token_hex(4).upper()
        room = Room(room_id, client)
        room.add_player(client, name, "blue")
        if msg.get("agentId"):
            room.players[client.id]["agentId"] = str(msg["agentId"])
        if msg.get("spellF"):
            room.players[client.id]["spellF"] = str(msg["spellF"])
        if msg.get("spellG"):
            room.players[client.id]["spellG"] = str(msg["spellG"])
        ROOMS[room_id] = room
        await client.send_json({"type": "room_created", "room": room.to_state()})
        return

    if mtype == "join_room":
        room_id = str(msg.get("roomId", "")).strip().upper()
        name = str(msg.get("name", client.name)).strip()[:20] or client.name
        client.name = name
        room = ROOMS.get(room_id)
        if not room:
            await client.send_json({"type": "error", "message": f"Không tìm thấy phòng {room_id}."})
            return
        if room.in_match:
            await client.send_json({"type": "error", "message": "Trận đấu trong phòng này đã bắt đầu."})
            return
        if client.room_id and client.room_id != room_id and client.room_id in ROOMS:
            old = ROOMS[client.room_id]
            if old.remove_player(client.id):
                del ROOMS[client.room_id]
            else:
                await broadcast_room(old, {"type": "room_state", "room": old.to_state()})
            client.room_id = None

        ok, err = room.add_player(client, name)
        if not ok:
            await client.send_json({"type": "error", "message": err})
            return
        if msg.get("agentId"):
            room.players[client.id]["agentId"] = str(msg["agentId"])
        await client.send_json({"type": "room_joined", "room": room.to_state()})
        await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    room = ROOMS.get(client.room_id) if client.room_id else None
    if not room:
        if mtype in ("leave_room",):
            client.room_id = None
            await client.send_json({"type": "left_room"})
        return

    if mtype == "leave_room":
        empty = room.remove_player(client.id)
        client.room_id = None
        await client.send_json({"type": "left_room"})
        if empty:
            ROOMS.pop(room.id, None)
        else:
            await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    if mtype == "switch_team":
        ok, err = room.switch_team(client.id)
        if not ok:
            await client.send_json({"type": "error", "message": err})
        else:
            await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    if mtype == "select_agent":
        p = room.players.get(client.id)
        if p:
            if msg.get("agentId"):
                p["agentId"] = str(msg["agentId"])
            if msg.get("spellF"):
                p["spellF"] = str(msg["spellF"])
            if msg.get("spellG"):
                p["spellG"] = str(msg["spellG"])
            if msg.get("name"):
                p["name"] = str(msg["name"])[:20]
            await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    if mtype == "toggle_ready":
        p = room.players.get(client.id)
        if p:
            p["ready"] = not p["ready"]
            await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    if mtype == "start_match":
        if client.id != room.host_id:
            await client.send_json({"type": "error", "message": "Chỉ chủ phòng mới có thể bắt đầu trận."})
            return
        room.in_match = True
        room.seed = secrets.randbelow(2**31 - 1)
        roster = room.build_match_roster()
        await broadcast_room(room, {
            "type": "match_started",
            "roomId": room.id,
            "hostId": room.host_id,
            "seed": room.seed,
            "roster": roster,
        })
        return

    if mtype == "return_lobby":
        if client.id == room.host_id:
            room.in_match = False
            for p in room.players.values():
                p["ready"] = False
            await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    # Real-time match relay messages
    if mtype in ("player_state", "shoot_event", "ability_event", "damage_event", "world_sync", "chat_msg", "kill_event", "ward_event", "ping_event", "turret_fireball"):
        msg["senderId"] = client.id
        await broadcast_room(room, msg, exclude_id=client.id)
        return


async def read_ws_frame(reader: asyncio.StreamReader):
    header = await reader.readexactly(2)
    b1, b2 = header[0], header[1]
    fin = (b1 & 0x80) != 0
    opcode = b1 & 0x0F
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F

    if length == 126:
        ext = await reader.readexactly(2)
        length = struct.unpack("!H", ext)[0]
    elif length == 127:
        ext = await reader.readexactly(8)
        length = struct.unpack("!Q", ext)[0]

    if length > 4 * 1024 * 1024:
        raise ValueError("Frame too large")

    mask_key = await reader.readexactly(4) if masked else None
    payload = bytearray(await reader.readexactly(length))
    if mask_key:
        for i in range(length):
            payload[i] ^= mask_key[i & 3]
    return fin, opcode, bytes(payload)


async def handle_websocket(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, headers: dict):
    ws_key = headers.get("sec-websocket-key")
    if not ws_key:
        writer.close()
        return

    accept_raw = hashlib.sha1((ws_key.strip() + WS_GUID).encode("ascii")).digest()
    accept_val = base64.b64encode(accept_raw).decode("ascii")
    resp = (
        "HTTP/1.1 101 Switching Protocols\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Accept: {accept_val}\r\n"
        "\r\n"
    )
    writer.write(resp.encode("ascii"))
    await writer.drain()

    client_id = secrets.token_hex(6)
    client = ClientConn(client_id, reader, writer)
    CLIENTS[client_id] = client
    await client.send_json({"type": "welcome", "clientId": client_id})

    frag_buf = bytearray()
    try:
        while True:
            fin, opcode, payload = await read_ws_frame(reader)
            if opcode == 0x8:  # Close
                try:
                    await client.send_ws_frame(0x8, b"")
                except Exception:
                    pass
                break
            elif opcode == 0x9:  # Ping -> Pong
                await client.send_ws_frame(0xA, payload)
                continue
            elif opcode == 0xA:  # Pong
                continue
            elif opcode in (0x1, 0x0):
                frag_buf.extend(payload)
                if fin:
                    text = frag_buf.decode("utf-8", errors="replace")
                    frag_buf.clear()
                    try:
                        data = json.loads(text)
                        if isinstance(data, dict):
                            await handle_ws_message(client, data)
                    except json.JSONDecodeError:
                        pass
    except (asyncio.IncompleteReadError, ConnectionResetError, BrokenPipeError, OSError):
        pass
    except Exception:
        pass
    finally:
        client.closed = True
        CLIENTS.pop(client_id, None)
        if client.room_id and client.room_id in ROOMS:
            room = ROOMS[client.room_id]
            empty = room.remove_player(client_id)
            if empty:
                ROOMS.pop(room.id, None)
            else:
                await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


async def send_http_response(writer, status_code, status_text, content_type, body: bytes, extra_headers=None, cache_control="no-cache"):
    hdrs = [
        f"HTTP/1.1 {status_code} {status_text}",
        f"Content-Type: {content_type}",
        f"Content-Length: {len(body)}",
        f"Cache-Control: {cache_control}",
        "X-Content-Type-Options: nosniff",
        "Connection: close",
    ]
    if extra_headers:
        for k, v in extra_headers.items():
            hdrs.append(f"{k}: {v}")
    raw = ("\r\n".join(hdrs) + "\r\n\r\n").encode("ascii") + body
    writer.write(raw)
    await writer.drain()


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    try:
        raw_head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10.0)
    except Exception:
        try:
            writer.close()
        except Exception:
            pass
        return

    lines = raw_head.decode("iso-8859-1", errors="replace").split("\r\n")
    if not lines or not lines[0]:
        writer.close()
        return

    parts = lines[0].split(" ")
    if len(parts) < 2:
        writer.close()
        return
    method, raw_target = parts[0].upper(), parts[1]

    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()

    parsed = urlparse(raw_target)
    path = unquote(parsed.path)

    # WebSocket upgrade check (supports Cloudflare / reverse-proxy headers)
    if path == "/ws" or headers.get("upgrade", "").lower() == "websocket":
        await handle_websocket(reader, writer, headers)
        return

    try:
        if method not in ("GET", "HEAD"):
            await send_http_response(writer, 405, "Method Not Allowed", "text/plain; charset=utf-8", b"Method Not Allowed")
            return

        if path == "/healthz":
            body = b"ok"
            await send_http_response(writer, 200, "OK", "text/plain; charset=utf-8", body if method == "GET" else b"")
            return

        if path == "/api/info":
            info = {
                "game": "LEAGUE OF VALORANT (RIFT: FIRST STRIKE)",
                "port": PORT,
                "lanIps": get_lan_ips(),
                "rooms": len(ROOMS),
                "clients": len(CLIENTS),
            }
            body = json.dumps(info).encode("utf-8")
            await send_http_response(writer, 200, "OK", "application/json; charset=utf-8", body if method == "GET" else b"")
            return

        if path == "/" or path == "":
            rel_path = "index.html"
        else:
            rel_path = path.lstrip("/")

        safe_path = os.path.normpath(os.path.join(PUBLIC_DIR, rel_path))
        public_real = os.path.abspath(PUBLIC_DIR)
        target_real = os.path.abspath(safe_path)
        if not (target_real == public_real or target_real.startswith(public_real + os.sep)):
            await send_http_response(writer, 403, "Forbidden", "text/plain", b"Forbidden")
            return

        if os.path.isdir(target_real):
            target_real = os.path.join(target_real, "index.html")

        if not os.path.isfile(target_real):
            await send_http_response(writer, 404, "Not Found", "text/plain; charset=utf-8", b"Not Found")
            return

        ctype, _ = mimetypes.guess_type(target_real)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"

        st = os.stat(target_real)
        etag = f'"{st.st_size:x}-{st.st_mtime_ns:x}"'
        has_ver = "v=" in (parsed.query or "")
        cache_ctrl = "public, max-age=604800, immutable" if has_ver else "no-cache"

        if headers.get("if-none-match") == etag:
            await send_http_response(
                writer, 304, "Not Modified", ctype, b"",
                extra_headers={"ETag": etag}, cache_control=cache_ctrl
            )
            return

        accept_gzip = "gzip" in headers.get("accept-encoding", "").lower()
        # Skip slow live CPU gzip on large binary GLBs (>2MB) so cached/initial downloads stream at full wire speed!
        is_compressible = any(ctype.startswith(p) for p in COMPRESSIBLE_PREFIXES) or (
            ctype == "model/gltf-binary" and st.st_size <= GZIP_CACHE_MAX_BYTES
        )
        extra = {"ETag": etag, "Vary": "Accept-Encoding"}

        if method == "HEAD":
            data = b""
            extra["X-Raw-Length"] = str(st.st_size)
        elif accept_gzip and is_compressible and st.st_size >= 1024:
            cache_key = (target_real, st.st_mtime_ns, st.st_size)
            if st.st_size <= GZIP_CACHE_MAX_BYTES and cache_key in GZIP_CACHE:
                data = GZIP_CACHE[cache_key]
            else:
                with open(target_real, "rb") as f:
                    raw_bytes = f.read()
                comp = gzip.compress(raw_bytes, compresslevel=5)
                if len(comp) < len(raw_bytes) * 0.94:
                    data = comp
                    if st.st_size <= GZIP_CACHE_MAX_BYTES:
                        if len(GZIP_CACHE) > 256:
                            GZIP_CACHE.clear()
                        GZIP_CACHE[cache_key] = data
                else:
                    data = raw_bytes
            if data[:2] == b"\x1f\x8b":
                extra["Content-Encoding"] = "gzip"
        else:
            with open(target_real, "rb") as f:
                data = f.read()

        await send_http_response(writer, 200, "OK", ctype, data, extra_headers=extra, cache_control=cache_ctrl)
    except Exception:
        pass
    finally:
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


async def main():
    server = await asyncio.start_server(handle_client, "0.0.0.0", PORT)
    lan_ips = get_lan_ips()
    print(f"LEAGUE OF VALORANT server running at http://localhost:{PORT}")
    for ip in lan_ips:
        print(f"LAN invite URL: http://{ip}:{PORT}")
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
