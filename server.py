import asyncio
import base64
import gzip
import hashlib
import hmac
import ipaddress
import json
import mimetypes
import os
import re
import secrets
import socket
import struct
import time
from collections import deque
from dataclasses import dataclass
from urllib.parse import unquote, urlparse, urlsplit

# Small in-memory gzip cache keyed by (is_host, abs_path, mtime_ns, size) for fast JS/CSS/HTML/JSON delivery
GZIP_CACHE = {}
GZIP_CACHE_MAX_BYTES = 2 * 1024 * 1024  # cache compressed files up to 2 MB raw
COMPRESSIBLE_PREFIXES = ("text/", "application/javascript", "application/json", "image/svg+xml")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
PORT = int(os.environ.get("PORT", "8080"))
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

ALLOWED_MAPS = {"summoners_rift"}
DEFAULT_MAP_ID = "summoners_rift"

SERVER_HMAC_SECRET = secrets.token_bytes(32)
PLAY_TOKEN_COOKIE = "lov_play_token"
PLAY_TOKEN_TTL = 43200  # 12 hours
ABANDONED_MATCH_TTL = 1800  # 30 minutes

BLOCKED_NON_HOST_EXTENSIONS = {
    ".py", ".pyc", ".ps1", ".bat", ".cmd", ".sh",
    ".yaml", ".yml", ".md", ".toml", ".json",
    ".html", ".htm",
}
BLOCKED_NON_HOST_REL_PATHS = {"index.html", "preview_jett.html"}

# 192.168.0.0/16 is intentionally excluded so LAN peers cannot spoof X-Forwarded-For
TRUSTED_PROXY_NETS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("100.64.0.0/10"),
)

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

RELAY_MESSAGE_TYPES = frozenset({
    "player_state",
    "shoot_event",
    "ability_event",
    "damage_event",
    "world_sync",
    "chat_msg",
    "kill_event",
    "ward_event",
    "ping_event",
    "turret_fireball",
})


@dataclass
class TempAccount:
    name_key: str
    name: str
    ip: str
    client_id: str
    connected: bool
    in_match: bool
    updated_at: float


# Global server state
CLIENTS = {}             # client_id -> ClientConn
ROOMS = {}               # room_id -> Room
ACCOUNT_BY_KEY = {}      # name_key -> TempAccount
ACCOUNT_KEY_BY_IP = {}   # ip -> name_key
ACTIVE_CONN_BY_IP = {}   # ip -> ClientConn
IP_PROGRESS = {}         # ip -> dict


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


def _strip_ip_port_and_zone(raw: str) -> str:
    s = raw.strip().strip('"').strip("'")
    if not s:
        return ""
    if s.startswith("["):
        end = s.find("]")
        if end != -1:
            s = s[1:end]
    elif s.count(":") == 1 and "." in s:
        # IPv4:port
        s = s.split(":", 1)[0]
    if "%" in s:
        s = s.split("%", 1)[0]
    return s.strip()


def _normalize_ip(raw: str) -> str | None:
    cleaned = _strip_ip_port_and_zone(raw)
    if not cleaned:
        return None
    try:
        addr = ipaddress.ip_address(cleaned)
    except ValueError:
        return None
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return str(addr)


def ip_in_cidrs(ip_str: str, nets=TRUSTED_PROXY_NETS) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return any(addr in net for net in nets)


def _is_loopback_ip(ip_str: str | None) -> bool:
    return ip_str in ("127.0.0.1", "::1")


def _select_rightmost_untrusted_hop(hops: list[str]) -> str | None:
    valid = []
    for h in hops:
        norm = _normalize_ip(h)
        if norm:
            valid.append(norm)
    if not valid:
        return None
    for ip_str in reversed(valid):
        if not ip_in_cidrs(ip_str, TRUSTED_PROXY_NETS):
            return ip_str
    return valid[-1]


def _parse_forwarded_ips(header_val: str) -> list[str]:
    ips = []
    for entry in header_val.split(","):
        for part in entry.split(";"):
            k, sep, v = part.strip().partition("=")
            if sep and k.strip().lower() == "for":
                norm = _normalize_ip(v)
                if norm:
                    ips.append(norm)
    return ips


def _parse_host_header(host_hdr: str) -> str | None:
    raw = (host_hdr or "").strip()
    if not raw:
        return None
    try:
        hostname = urlsplit(f"//{raw}").hostname
    except ValueError:
        return "__invalid__"
    if not hostname:
        return None
    return hostname.rstrip(".").lower()


def extract_client_info(headers: dict, writer: asyncio.StreamWriter) -> tuple[str, str, bool]:
    peername = writer.get_extra_info("peername")
    raw_peer = peername[0] if isinstance(peername, (tuple, list)) and peername else ""
    peer_ip = _normalize_ip(str(raw_peer)) or "0.0.0.0"

    on_render = bool(os.environ.get("RENDER", "").strip())
    is_trusted_proxy_peer = (
        on_render
        or _is_loopback_ip(peer_ip)
        or ip_in_cidrs(peer_ip, TRUSTED_PROXY_NETS)
    )

    client_ip = None
    if is_trusted_proxy_peer:
        for hdr_name in ("cf-connecting-ip", "true-client-ip", "x-real-ip"):
            val = headers.get(hdr_name, "").strip()
            if val:
                candidate = _normalize_ip(val)
                if candidate:
                    client_ip = candidate
                    break

        if client_ip is None:
            xff = headers.get("x-forwarded-for", "").strip()
            if xff:
                client_ip = _select_rightmost_untrusted_hop(xff.split(","))

        if client_ip is None:
            fwd = headers.get("forwarded", "").strip()
            if fwd:
                fwd_ips = _parse_forwarded_ips(fwd)
                if fwd_ips:
                    client_ip = _select_rightmost_untrusted_hop(fwd_ips)

    if client_ip is None:
        client_ip = peer_ip

    # Canonicalize IPv6 loopback to 127.0.0.1 so localhost IPv4 and IPv6 share identity
    if client_ip == "::1":
        client_ip = "127.0.0.1"

    host_name = _parse_host_header(headers.get("host", ""))
    host_ok = (host_name is None) or (host_name in ("127.0.0.1", "localhost", "::1"))

    forwarded_non_loopback = False
    for hdr_name in ("cf-connecting-ip", "true-client-ip", "x-real-ip"):
        val = headers.get(hdr_name, "").strip()
        if val:
            ip_val = _normalize_ip(val)
            if not _is_loopback_ip(ip_val):
                forwarded_non_loopback = True
                break

    if not forwarded_non_loopback:
        xff = headers.get("x-forwarded-for", "").strip()
        if xff:
            hops = [x for x in xff.split(",") if x.strip()]
            if not hops:
                forwarded_non_loopback = True
            else:
                for h in hops:
                    ip_val = _normalize_ip(h)
                    if not _is_loopback_ip(ip_val):
                        forwarded_non_loopback = True
                        break

    if not forwarded_non_loopback:
        fwd = headers.get("forwarded", "").strip()
        if fwd:
            fwd_ips = _parse_forwarded_ips(fwd)
            if not fwd_ips or any(not _is_loopback_ip(ip_val) for ip_val in fwd_ips):
                forwarded_non_loopback = True

    if not forwarded_non_loopback:
        xfh = headers.get("x-forwarded-host", "").strip()
        if xfh:
            for item in xfh.split(","):
                parsed_xfh = _parse_host_header(item)
                if parsed_xfh not in ("127.0.0.1", "localhost", "::1"):
                    forwarded_non_loopback = True
                    break

    is_host = (
        not on_render
        and _is_loopback_ip(peer_ip)
        and client_ip == "127.0.0.1"
        and host_ok
        and not forwarded_non_loopback
    )
    return peer_ip, client_ip, is_host


def _b64u_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64u_decode(s: str) -> bytes:
    pad = "=" * ((4 - len(s) % 4) % 4)
    return base64.urlsafe_b64decode(s + pad)


def create_play_token(client_ip: str) -> str:
    payload = json.dumps({"ip": client_ip, "ts": int(time.time())}, separators=(",", ":")).encode("utf-8")
    payload_b64 = _b64u_encode(payload)
    sig = hmac.new(SERVER_HMAC_SECRET, payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{payload_b64}.{sig}"


def _parse_cookies(cookie_header: str) -> dict[str, str]:
    cookies = {}
    for item in (cookie_header or "").split(";"):
        k, sep, v = item.strip().partition("=")
        if sep:
            cookies[k.strip()] = v.strip()
    return cookies


def verify_play_token(headers: dict, client_ip: str) -> bool:
    cookies = _parse_cookies(headers.get("cookie", ""))
    token = cookies.get(PLAY_TOKEN_COOKIE, "")
    if not token or "." not in token:
        return False
    payload_b64, sig = token.split(".", 1)
    expected_sig = hmac.new(SERVER_HMAC_SECRET, payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return False
    try:
        data = json.loads(_b64u_decode(payload_b64).decode("utf-8"))
    except Exception:
        return False
    if not isinstance(data, dict):
        return False
    if data.get("ip") != client_ip:
        return False
    try:
        ts = int(data.get("ts", 0))
    except (TypeError, ValueError):
        return False
    age = time.time() - ts
    return -60 <= age <= PLAY_TOKEN_TTL


_MAIN_SCRIPT_RE = re.compile(
    r'<script\b[^>]*\bsrc=["\']\./js/main\.js["\'][^>]*>\s*</script>',
    re.IGNORECASE,
)
_HEAD_END_RE = re.compile(r"</head>", re.IGNORECASE)
_BODY_OPEN_RE = re.compile(r"<body\b[^>]*>", re.IGNORECASE)
_BODY_CLOSE_RE = re.compile(r"</body>", re.IGNORECASE)


def build_protected_bootstrap_html(raw_html: str) -> bytes:
    head_end = _HEAD_END_RE.search(raw_html)
    body_open = _BODY_OPEN_RE.search(raw_html)
    body_close = _BODY_CLOSE_RE.search(raw_html)
    if not (head_end and body_open and body_close and body_open.end() <= body_close.start()):
        head_section = "<!DOCTYPE html><html lang=\"vi\"><head><meta charset=\"UTF-8\" /></head>"
        body_inner = _MAIN_SCRIPT_RE.sub("", raw_html)
    else:
        head_section = raw_html[:head_end.end()]
        body_inner = raw_html[body_open.end():body_close.start()]
        body_inner = _MAIN_SCRIPT_RE.sub("", body_inner)

    # Compact head whitespace slightly while preserving importmap JSON and link/meta tags
    body_bytes = body_inner.encode("utf-8")
    xor_key = secrets.token_bytes(32)
    masked = bytes(b ^ xor_key[i & 31] for i, b in enumerate(body_bytes))
    masked_b64 = base64.b64encode(masked).decode("ascii")
    key_b64 = base64.b64encode(xor_key).decode("ascii")

    shell = (
        f"{head_section}"
        f"<body>"
        f'<script>(function(){{'
        f'var d=atob("{masked_b64}"),k=atob("{key_b64}"),b=new Uint8Array(d.length);'
        f'for(var i=0;i<d.length;i++)b[i]=d.charCodeAt(i)^k.charCodeAt(i&31);'
        f'document.body.innerHTML=new TextDecoder("utf-8").decode(b);'
        f'if(document.currentScript)document.currentScript.remove();'
        f'}})();</script>'
        f'<script type="module" src="./js/main.js"></script>'
        f"</body></html>"
    )
    return shell.encode("utf-8")


_REGEX_PRE_KEYWORDS = frozenset({
    "return", "throw", "case", "delete", "void", "typeof",
    "in", "instanceof", "new", "await", "yield", "do", "else",
    "of", "export", "default",
})
_COND_PARENS_KEYWORDS = frozenset({"if", "for", "while", "with"})


def _is_ident_start(ch: str) -> bool:
    return ch.isalpha() or ch in ("_", "$")


def _is_ident_part(ch: str) -> bool:
    return ch.isalnum() or ch in ("_", "$")


def strip_js_comments_and_compact(source: str) -> str:
    """Token-aware JS comment & whitespace stripper preserving strings, templates, regexes, and single \\n for ASI."""
    n = len(source)
    i = 0
    lines = []
    cur = []
    can_start_regex = True
    prev_was_dot = False
    last_ident = ""
    # Stack entries: ("paren", is_cond_paren) or ("tpl_brace", depth) or ("brace", None)
    paren_stack = []
    # Template literal brace depth stack: each entry tracks open `{` count inside `${...}`
    tpl_stack = []

    def emit_space():
        if cur and cur[-1] not in (" ", "\t"):
            cur.append(" ")

    def flush_line():
        if cur:
            line = "".join(cur).strip(" \t")
            cur.clear()
            if line:
                lines.append(line)

    while i < n:
        ch = source[i]

        # Newline handling (preserve line boundaries for ASI)
        if ch == "\r":
            if i + 1 < n and source[i + 1] == "\n":
                i += 1
            flush_line()
            i += 1
            continue
        if ch == "\n":
            flush_line()
            i += 1
            continue

        # Horizontal whitespace
        if ch in (" ", "\t", "\v", "\f"):
            if cur:
                emit_space()
            i += 1
            continue

        # Line comment //
        if ch == "/" and i + 1 < n and source[i + 1] == "/":
            i += 2
            while i < n and source[i] not in ("\n", "\r"):
                i += 1
            continue

        # Block comment /* ... */
        if ch == "/" and i + 1 < n and source[i + 1] == "*":
            i += 2
            has_nl = False
            while i < n:
                if source[i] in ("\n", "\r"):
                    has_nl = True
                    if source[i] == "\r" and i + 1 < n and source[i + 1] == "\n":
                        i += 1
                elif source[i] == "*" and i + 1 < n and source[i + 1] == "/":
                    i += 2
                    break
                i += 1
            if has_nl:
                flush_line()
            elif cur:
                emit_space()
            continue

        # String literal '...' or "..."
        if ch in ("'", '"'):
            quote = ch
            start = i
            i += 1
            while i < n:
                c = source[i]
                if c == "\\":
                    i += 2
                    continue
                if c == quote:
                    i += 1
                    break
                if c in ("\n", "\r"):
                    break
                i += 1
            cur.append(source[start:i])
            can_start_regex = False
            prev_was_dot = False
            last_ident = ""
            continue

        # Template literal `...` (including nested ${...})
        if ch == "`":
            start = i
            i += 1
            while i < n:
                c = source[i]
                if c == "\\":
                    i += 2
                    continue
                if c == "$" and i + 1 < n and source[i + 1] == "{":
                    i += 2
                    cur.append(source[start:i])
                    tpl_stack.append(1)
                    can_start_regex = True
                    prev_was_dot = False
                    last_ident = ""
                    break
                if c == "`":
                    i += 1
                    cur.append(source[start:i])
                    can_start_regex = False
                    prev_was_dot = False
                    last_ident = ""
                    break
                if c == "\r":
                    # Normalize \r\n inside template to \n
                    cur.append(source[start:i])
                    cur.append("\n")
                    if i + 1 < n and source[i + 1] == "\n":
                        i += 2
                    else:
                        i += 1
                    start = i
                    continue
                i += 1
            else:
                cur.append(source[start:i])
                can_start_regex = False
                prev_was_dot = False
                last_ident = ""
            continue

        # Resume template literal if closing `}` of `${...}`
        if ch == "}" and tpl_stack:
            tpl_stack[-1] -= 1
            if tpl_stack[-1] == 0:
                tpl_stack.pop()
                cur.append("}")
                i += 1
                start = i
                while i < n:
                    c = source[i]
                    if c == "\\":
                        i += 2
                        continue
                    if c == "$" and i + 1 < n and source[i + 1] == "{":
                        i += 2
                        cur.append(source[start:i])
                        tpl_stack.append(1)
                        can_start_regex = True
                        prev_was_dot = False
                        last_ident = ""
                        break
                    if c == "`":
                        i += 1
                        cur.append(source[start:i])
                        can_start_regex = False
                        prev_was_dot = False
                        last_ident = ""
                        break
                    if c == "\r":
                        cur.append(source[start:i])
                        cur.append("\n")
                        if i + 1 < n and source[i + 1] == "\n":
                            i += 2
                        else:
                            i += 1
                        start = i
                        continue
                    i += 1
                else:
                    cur.append(source[start:i])
                continue
            else:
                cur.append("}")
                i += 1
                can_start_regex = True
                prev_was_dot = False
                last_ident = ""
                continue

        # Track nested `{` inside `${...}`
        if ch == "{" and tpl_stack:
            tpl_stack[-1] += 1
            cur.append("{")
            i += 1
            can_start_regex = True
            prev_was_dot = False
            last_ident = ""
            continue

        # Regex literal vs division
        if ch == "/" and can_start_regex:
            start = i
            i += 1
            in_class = False
            while i < n:
                c = source[i]
                if c == "\\":
                    i += 2
                    continue
                if c == "[" and not in_class:
                    in_class = True
                    i += 1
                    continue
                if c == "]" and in_class:
                    in_class = False
                    i += 1
                    continue
                if c == "/" and not in_class:
                    i += 1
                    while i < n and source[i].isalpha():
                        i += 1
                    break
                if c in ("\n", "\r"):
                    break
                i += 1
            cur.append(source[start:i])
            can_start_regex = False
            prev_was_dot = False
            last_ident = ""
            continue

        # Identifier / Keyword
        if _is_ident_start(ch):
            start = i
            i += 1
            while i < n and _is_ident_part(source[i]):
                i += 1
            ident = source[start:i]
            cur.append(ident)
            if prev_was_dot:
                can_start_regex = False
            elif ident in _REGEX_PRE_KEYWORDS:
                can_start_regex = True
            else:
                can_start_regex = False
            prev_was_dot = False
            last_ident = ident
            continue

        # Number literal (including hex/bin/oct/float/bigint)
        if ch.isdigit() or (ch == "." and i + 1 < n and source[i + 1].isdigit()):
            start = i
            i += 1
            while i < n and (source[i].isalnum() or source[i] in (".", "_")):
                if source[i] in ("e", "E") and i + 1 < n and source[i + 1] in ("+", "-"):
                    i += 2
                    continue
                i += 1
            cur.append(source[start:i])
            can_start_regex = False
            prev_was_dot = False
            last_ident = ""
            continue

        # Multi-char operators that affect regex state
        two = source[i:i + 2]
        if two in ("++", "--"):
            cur.append(two)
            i += 2
            can_start_regex = False
            prev_was_dot = False
            last_ident = ""
            continue
        if two == "?.":
            cur.append("?.")
            i += 2
            can_start_regex = False
            prev_was_dot = True
            last_ident = ""
            continue
        if source[i:i + 3] == "...":
            cur.append("...")
            i += 3
            can_start_regex = True
            prev_was_dot = False
            last_ident = ""
            continue

        # Single-char punctuation/operators
        if ch == "(":
            paren_stack.append(last_ident in _COND_PARENS_KEYWORDS)
            cur.append("(")
            i += 1
            can_start_regex = True
            prev_was_dot = False
            last_ident = ""
            continue
        if ch == ")":
            is_cond = paren_stack.pop() if paren_stack else False
            cur.append(")")
            i += 1
            can_start_regex = is_cond
            prev_was_dot = False
            last_ident = ""
            continue
        if ch == "]":
            cur.append("]")
            i += 1
            can_start_regex = False
            prev_was_dot = False
            last_ident = ""
            continue
        if ch == ".":
            cur.append(".")
            i += 1
            can_start_regex = False
            prev_was_dot = True
            last_ident = ""
            continue

        cur.append(ch)
        i += 1
        can_start_regex = True
        prev_was_dot = False
        last_ident = ""

    flush_line()
    return "\n".join(lines)


def strip_css_comments_and_compact(source: str) -> str:
    n = len(source)
    i = 0
    out = []
    pending_ws = False

    def flush_ws(before_ch=""):
        nonlocal pending_ws
        if not pending_ws:
            return
        pending_ws = False
        if not out:
            return
        prev = out[-1]
        if prev in ("{", "}", ";", ",") or before_ch in ("{", "}", ";", ","):
            return
        out.append(" ")

    while i < n:
        ch = source[i]
        if ch in (" ", "\t", "\r", "\n", "\v", "\f"):
            pending_ws = True
            i += 1
            continue
        if ch == "/" and i + 1 < n and source[i + 1] == "*":
            i += 2
            while i < n:
                if source[i] == "*" and i + 1 < n and source[i + 1] == "/":
                    i += 2
                    break
                i += 1
            pending_ws = True
            continue
        if ch in ("'", '"'):
            flush_ws(ch)
            quote = ch
            start = i
            i += 1
            while i < n:
                c = source[i]
                if c == "\\":
                    i += 2
                    continue
                if c == quote:
                    i += 1
                    break
                i += 1
            out.append(source[start:i])
            continue

        flush_ws(ch)
        out.append(ch)
        i += 1

    return "".join(out).strip()


def normalize_map_id(raw_map_id) -> str:
    val = str(raw_map_id or DEFAULT_MAP_ID).strip().lower()
    return val if val in ALLOWED_MAPS else DEFAULT_MAP_ID


def _is_ip_connected(ip_str: str) -> bool:
    conn = ACTIVE_CONN_BY_IP.get(ip_str)
    return conn is not None and not conn.closed


def _release_account_for_ip(ip_str: str):
    key = ACCOUNT_KEY_BY_IP.get(ip_str)
    if key:
        acc = ACCOUNT_BY_KEY.get(key)
        if acc and acc.ip == ip_str:
            ACCOUNT_BY_KEY.pop(key, None)
        ACCOUNT_KEY_BY_IP.pop(ip_str, None)


def purge_abandoned_state(now: float | None = None):
    if now is None:
        now = time.time()

    for ip_str, prog in list(IP_PROGRESS.items()):
        if _is_ip_connected(ip_str):
            continue
        if now - float(prog.get("updatedAt", now)) > ABANDONED_MATCH_TTL:
            IP_PROGRESS.pop(ip_str, None)
            if prog.get("mode") == "online" and prog.get("roomId") in ROOMS:
                room = ROOMS[prog["roomId"]]
                pid = prog.get("localPlayerId")
                if pid in room.players and not room.players[pid].get("connected"):
                    room.remove_player(pid)
                    if not room.players:
                        ROOMS.pop(room.id, None)
            _release_account_for_ip(ip_str)

    for room_id, room in list(ROOMS.items()):
        if not room.players:
            ROOMS.pop(room_id, None)
            continue
        if room.in_match:
            any_connected = any(p.get("connected") for p in room.players.values())
            if not any_connected:
                newest_disc = max(
                    float(p.get("disconnectedAt") or room.created_at)
                    for p in room.players.values()
                )
                any_prog = any(
                    (p.get("ip") in IP_PROGRESS and IP_PROGRESS[p["ip"]].get("roomId") == room_id)
                    for p in room.players.values()
                )
                if not any_prog or (now - newest_disc > ABANDONED_MATCH_TTL):
                    ROOMS.pop(room_id, None)

    for key, acc in list(ACCOUNT_BY_KEY.items()):
        if acc.connected or acc.in_match:
            continue
        if acc.ip in IP_PROGRESS and IP_PROGRESS[acc.ip].get("inMatch"):
            continue
        if now - acc.updated_at > ABANDONED_MATCH_TTL:
            ACCOUNT_BY_KEY.pop(key, None)
            if ACCOUNT_KEY_BY_IP.get(acc.ip) == key:
                ACCOUNT_KEY_BY_IP.pop(acc.ip, None)


def claim_account_name(client, raw_name) -> tuple[bool, str | None, str | None]:
    display_name = str(raw_name or "").strip()[:20]
    if not display_name:
        return False, "EMPTY_NAME", "Vui lòng nhập tên tài khoản."

    name_key = display_name.casefold()
    existing = ACCOUNT_BY_KEY.get(name_key)
    if existing is not None:
        if existing.ip != client.ip:
            prog = IP_PROGRESS.get(existing.ip)
            other_in_match = existing.in_match or bool(prog and prog.get("inMatch"))
            other_connected = existing.connected or _is_ip_connected(existing.ip)
            if other_connected or other_in_match:
                return (
                    False,
                    "NAME_IN_USE",
                    f'Đã có người dùng tên "{display_name}". Vui lòng chọn tên khác!',
                )
            # Stale inactive account from another IP: reclaim cleanly
            ACCOUNT_BY_KEY.pop(name_key, None)
            if ACCOUNT_KEY_BY_IP.get(existing.ip) == name_key:
                ACCOUNT_KEY_BY_IP.pop(existing.ip, None)

    old_key = ACCOUNT_KEY_BY_IP.get(client.ip)
    if old_key and old_key != name_key:
        old_acc = ACCOUNT_BY_KEY.get(old_key)
        if old_acc and old_acc.ip == client.ip:
            ACCOUNT_BY_KEY.pop(old_key, None)

    prog = IP_PROGRESS.get(client.ip)
    in_match = bool(prog and prog.get("inMatch"))
    ACCOUNT_BY_KEY[name_key] = TempAccount(
        name_key=name_key,
        name=display_name,
        ip=client.ip,
        client_id=client.id,
        connected=not client.closed,
        in_match=in_match,
        updated_at=time.time(),
    )
    ACCOUNT_KEY_BY_IP[client.ip] = name_key
    client.name = display_name
    if prog:
        prog["name"] = display_name
        prog["nameKey"] = name_key
    return True, None, None


def build_ws_frame(opcode: int, data: bytes) -> bytes:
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
    return bytes(header) + data


class ClientConn:
    def __init__(self, client_id, reader, writer, ip="127.0.0.1", is_host=True):
        self.id = client_id
        self.reader = reader
        self.writer = writer
        self.ip = ip
        self.is_host = is_host
        self.room_id = None
        self.name = ""
        self.closed = False
        self.replaced = False
        self._write_lock = asyncio.Lock()
        self._out_queue = deque()
        self._coalesce_map = {}
        self._wake = None
        self._writer_task = None

    def _ensure_writer(self):
        if self.closed or self.writer is None:
            return
        if self._wake is None:
            self._wake = asyncio.Event()
        if self._writer_task is None or self._writer_task.done():
            try:
                loop = asyncio.get_running_loop()
            except RuntimeError:
                return
            self._writer_task = loop.create_task(self._writer_loop())

    def _drain_pending_bytes(self) -> bytearray:
        buf = bytearray()
        while self._out_queue:
            ckey, frame = self._out_queue.popleft()
            if ckey is not None and self._coalesce_map.get(ckey) is not None:
                self._coalesce_map.pop(ckey, None)
            buf.extend(frame)
        return buf

    def enqueue_frame(self, frame: bytes, coalesce_key: str | None = None) -> bool:
        if self.closed:
            return False
        if coalesce_key is not None:
            existing = self._coalesce_map.get(coalesce_key)
            if existing is not None:
                existing[1] = frame
                if self._wake is not None:
                    self._wake.set()
                self._ensure_writer()
                return True
            entry = [coalesce_key, frame]
            self._coalesce_map[coalesce_key] = entry
            self._out_queue.append(entry)
        else:
            if len(self._out_queue) >= 512:
                # Evict oldest coalesced state entries first if queue backs up
                for idx in range(len(self._out_queue)):
                    if self._out_queue[idx][0] is not None:
                        evicted = self._out_queue[idx]
                        del self._out_queue[idx]
                        self._coalesce_map.pop(evicted[0], None)
                        break
            self._out_queue.append([None, frame])
        if self._wake is None:
            try:
                asyncio.get_running_loop()
                self._wake = asyncio.Event()
            except RuntimeError:
                pass
        if self._wake is not None:
            self._wake.set()
        self._ensure_writer()
        return True

    async def _writer_loop(self):
        if self._wake is None:
            self._wake = asyncio.Event()
        try:
            while not self.closed:
                if not self._out_queue:
                    self._wake.clear()
                    if not self._out_queue:
                        await self._wake.wait()
                    if self.closed:
                        break
                batch = self._drain_pending_bytes()
                if not batch:
                    continue
                async with self._write_lock:
                    if self.closed:
                        break
                    self.writer.write(bytes(batch))
                    await self.writer.drain()
        except (asyncio.CancelledError, ConnectionResetError, BrokenPipeError, OSError, RuntimeError):
            pass
        except Exception:
            pass
        finally:
            if not self.closed and not isinstance(self.writer, type(None)):
                pass

    def stop_writer(self):
        self.closed = True
        if self._wake is not None:
            self._wake.set()
        if self._writer_task is not None and not self._writer_task.done():
            self._writer_task.cancel()

    async def send_json(self, payload, coalesce_key: str | None = None):
        if self.closed:
            return
        try:
            text = json.dumps(payload, separators=(",", ":"))
            frame = build_ws_frame(0x1, text.encode("utf-8"))
            self.enqueue_frame(frame, coalesce_key=coalesce_key)
        except Exception:
            self.stop_writer()

    async def send_close(self, code: int = 1000, reason: str = ""):
        if self.closed:
            return
        try:
            payload = struct.pack("!H", code) + reason.encode("utf-8")[:120]
            await self.send_ws_frame(0x8, payload)
        except Exception:
            self.stop_writer()

    async def send_ws_frame(self, opcode, data: bytes):
        if self.closed:
            return
        frame = build_ws_frame(opcode, data)
        try:
            async with self._write_lock:
                if self.closed:
                    return
                pending = self._drain_pending_bytes()
                pending.extend(frame)
                self.writer.write(bytes(pending))
                await self.writer.drain()
        except Exception:
            self.stop_writer()


class Room:
    def __init__(self, room_id, host_client, map_id=DEFAULT_MAP_ID):
        self.id = room_id
        self.map_id = normalize_map_id(map_id)
        self.host_id = host_client.id
        self.in_match = False
        self.match_id = None
        self.seed = secrets.randbelow(2**31 - 1)
        self.created_at = time.time()
        # slots: 0..4 blue, 5..9 red
        self.players = {}  # client_id -> dict
        self.roster = None
        self.match_state = {}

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
            "ip": client.ip,
            "name": (name or client.name)[:20],
            "team": team,
            "slot": slot,
            "agentId": "jett" if team == "blue" else "phoenix",
            "spellF": "flash",
            "spellG": "ignite",
            "ready": False,
            "connected": True,
            "disconnectedAt": None,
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
            next_host = next((pid for pid, pl in self.players.items() if pl.get("connected")), None)
            self.host_id = next_host if next_host is not None else next(iter(self.players.keys()))
        return False

    def to_state(self):
        return {
            "roomId": self.id,
            "mapId": self.map_id,
            "hostId": self.host_id,
            "inMatch": self.in_match,
            "matchId": self.match_id,
            "seed": self.seed,
            "players": [
                {k: v for k, v in p.items() if k != "ip"}
                for p in self.players.values()
            ],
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
    mtype = payload.get("type")
    if mtype == "player_state":
        coalesce_key = f"ps:{payload.get('senderId', '')}"
    elif mtype == "world_sync":
        coalesce_key = "ws"
    else:
        coalesce_key = None

    frame = build_ws_frame(0x1, json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    for cid, p in list(room.players.items()):
        if cid == exclude_id:
            continue
        if not p.get("connected", True):
            continue
        conn = CLIENTS.get(cid)
        if conn and not conn.closed:
            conn.enqueue_frame(frame, coalesce_key=coalesce_key)


async def send_name_rejection(client: ClientConn, code: str, raw_name, err_msg: str):
    display_name = str(raw_name or "").strip()[:20]
    await client.send_json({
        "type": "name_rejected",
        "code": code,
        "name": display_name,
        "message": err_msg,
    })
    await client.send_json({
        "type": "error",
        "code": code,
        "message": err_msg,
    })


async def leave_current_room(client: ClientConn):
    if not client.room_id or client.room_id not in ROOMS:
        client.room_id = None
        return
    old = ROOMS[client.room_id]
    empty = old.remove_player(client.id)
    client.room_id = None
    if empty:
        ROOMS.pop(old.id, None)
        return
    if old.in_match:
        any_live = any(
            pl.get("connected") or (pl.get("ip") in IP_PROGRESS and IP_PROGRESS[pl["ip"]].get("roomId") == old.id)
            for pl in old.players.values()
        )
        if not any_live:
            ROOMS.pop(old.id, None)
            return
    await broadcast_room(old, {"type": "room_state", "room": old.to_state()})


def _clear_ip_match_state(ip_str: str):
    IP_PROGRESS.pop(ip_str, None)
    key = ACCOUNT_KEY_BY_IP.get(ip_str)
    if key and key in ACCOUNT_BY_KEY:
        acc = ACCOUNT_BY_KEY[key]
        if acc.ip == ip_str:
            acc.in_match = False
            acc.updated_at = time.time()


async def handle_ws_message(client: ClientConn, msg: dict):
    purge_abandoned_state()
    mtype = msg.get("type")

    if mtype == "ping":
        await client.send_json({"type": "pong", "t": msg.get("t", 0)})
        return

    if mtype == "claim_name":
        raw_name = msg.get("name")
        ok, code, err = claim_account_name(client, raw_name)
        if not ok:
            await send_name_rejection(client, code, raw_name, err)
            return
        await client.send_json({
            "type": "name_accepted",
            "name": client.name,
            "pendingMode": msg.get("pendingMode"),
        })
        return

    if mtype == "set_name":
        raw_name = msg.get("name")
        ok, code, err = claim_account_name(client, raw_name)
        if not ok:
            await send_name_rejection(client, code, raw_name, err)
            return
        if client.room_id and client.room_id in ROOMS:
            room = ROOMS[client.room_id]
            if client.id in room.players:
                room.players[client.id]["name"] = client.name
                await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    if mtype == "create_room":
        raw_name = msg.get("name") if "name" in msg else client.name
        ok, code, err = claim_account_name(client, raw_name)
        if not ok:
            await send_name_rejection(client, code, raw_name, err)
            return

        await leave_current_room(client)
        _clear_ip_match_state(client.ip)

        room_id = secrets.token_hex(4).upper()
        while room_id in ROOMS:
            room_id = secrets.token_hex(4).upper()
        room = Room(room_id, client, map_id=msg.get("mapId"))
        room.add_player(client, client.name, "blue")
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
        raw_name = msg.get("name") if "name" in msg else client.name
        ok, code, err = claim_account_name(client, raw_name)
        if not ok:
            await send_name_rejection(client, code, raw_name, err)
            return

        room_id = str(msg.get("roomId", "")).strip().upper()
        room = ROOMS.get(room_id)
        if not room:
            await client.send_json({
                "type": "error",
                "code": "ROOM_NOT_FOUND",
                "message": f"Không tìm thấy phòng {room_id}.",
            })
            return
        if room.in_match:
            await client.send_json({
                "type": "error",
                "code": "MATCH_IN_PROGRESS",
                "message": "Trận đấu trong phòng này đã bắt đầu.",
            })
            return

        if client.room_id and client.room_id != room_id:
            await leave_current_room(client)
        _clear_ip_match_state(client.ip)

        ok, err = room.add_player(client, client.name)
        if not ok:
            await client.send_json({"type": "error", "code": "ROOM_FULL", "message": err})
            return
        if msg.get("agentId"):
            room.players[client.id]["agentId"] = str(msg["agentId"])
        if msg.get("spellF"):
            room.players[client.id]["spellF"] = str(msg["spellF"])
        if msg.get("spellG"):
            room.players[client.id]["spellG"] = str(msg["spellG"])
        await client.send_json({"type": "room_joined", "room": room.to_state()})
        await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    if mtype == "start_solo_match":
        raw_name = msg.get("name") if "name" in msg else client.name
        ok, code, err = claim_account_name(client, raw_name)
        if not ok:
            await send_name_rejection(client, code, raw_name, err)
            return

        await leave_current_room(client)

        mode = str(msg.get("mode", "bot")).strip().lower()
        if mode not in ("bot", "practice"):
            mode = "bot"
        map_id = normalize_map_id(msg.get("mapId"))
        match_id = secrets.token_hex(6)
        try:
            seed = int(msg.get("seed")) if msg.get("seed") is not None else secrets.randbelow(2**31 - 1)
        except (TypeError, ValueError):
            seed = secrets.randbelow(2**31 - 1)
        local_player_id = str(msg.get("localPlayerId") or "local_player")
        roster = msg.get("roster") if isinstance(msg.get("roster"), list) else []

        now = time.time()
        IP_PROGRESS[client.ip] = {
            "ip": client.ip,
            "name": client.name,
            "nameKey": client.name.casefold(),
            "inMatch": True,
            "mode": mode,
            "roomId": None,
            "mapId": map_id,
            "matchId": match_id,
            "seed": seed,
            "localPlayerId": local_player_id,
            "roster": roster,
            "playerProgress": None,
            "matchProgress": None,
            "updatedAt": now,
        }
        key = ACCOUNT_KEY_BY_IP.get(client.ip)
        if key and key in ACCOUNT_BY_KEY:
            ACCOUNT_BY_KEY[key].in_match = True
            ACCOUNT_BY_KEY[key].updated_at = now

        await client.send_json({
            "type": "solo_match_started",
            "mode": mode,
            "matchId": match_id,
            "mapId": map_id,
            "seed": seed,
            "localPlayerId": local_player_id,
        })
        return

    if mtype == "match_progress":
        prog = IP_PROGRESS.get(client.ip)
        if not prog or not prog.get("inMatch"):
            return
        if msg.get("matchId") and prog.get("matchId") and msg.get("matchId") != prog.get("matchId"):
            return
        now = time.time()
        p_prog = msg.get("playerProgress")
        if isinstance(p_prog, dict):
            prog["playerProgress"] = p_prog
            if prog.get("mode") == "practice" and p_prog.get("agentId"):
                new_agent = str(p_prog["agentId"])
                for entry in prog.get("roster") or []:
                    if isinstance(entry, dict) and entry.get("id") == prog.get("localPlayerId"):
                        entry["agentId"] = new_agent
                        break
        m_prog = msg.get("matchProgress")
        if isinstance(m_prog, dict):
            if prog.get("mode") == "online" and prog.get("roomId") in ROOMS:
                room = ROOMS[prog["roomId"]]
                if client.id == room.host_id:
                    room.match_state = m_prog
                    prog["matchProgress"] = m_prog
            else:
                prog["matchProgress"] = m_prog
        prog["updatedAt"] = now
        key = ACCOUNT_KEY_BY_IP.get(client.ip)
        if key and key in ACCOUNT_BY_KEY:
            ACCOUNT_BY_KEY[key].updated_at = now
        return

    if mtype == "end_match_session":
        prog = IP_PROGRESS.get(client.ip)
        room_id = msg.get("roomId") or (prog.get("roomId") if prog else None) or client.room_id
        _clear_ip_match_state(client.ip)
        room = ROOMS.get(room_id) if room_id else None
        if room:
            if msg.get("matchEnded"):
                room.in_match = False
                room.match_id = None
                room.roster = None
                room.match_state = {}
                for pid, pl in list(room.players.items()):
                    pl["ready"] = False
                    if pl.get("ip"):
                        _clear_ip_match_state(pl["ip"])
                    if not pl.get("connected", True):
                        room.remove_player(pid)
                if msg.get("leaveRoom"):
                    await leave_current_room(client)
                elif not room.players:
                    ROOMS.pop(room.id, None)
                else:
                    await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
            else:
                await leave_current_room(client)
        await client.send_json({"type": "match_session_ended"})
        return

    room = ROOMS.get(client.room_id) if client.room_id else None
    if not room:
        if mtype == "leave_room":
            client.room_id = None
            _clear_ip_match_state(client.ip)
            await client.send_json({"type": "left_room"})
        return

    if mtype == "leave_room":
        _clear_ip_match_state(client.ip)
        await leave_current_room(client)
        await client.send_json({"type": "left_room"})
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
            if "name" in msg and msg.get("name") is not None:
                raw_name = msg.get("name")
                ok, code, err = claim_account_name(client, raw_name)
                if not ok:
                    await send_name_rejection(client, code, raw_name, err)
                    return
                p["name"] = client.name
            if msg.get("agentId"):
                p["agentId"] = str(msg["agentId"])
            if msg.get("spellF"):
                p["spellF"] = str(msg["spellF"])
            if msg.get("spellG"):
                p["spellG"] = str(msg["spellG"])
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
        raw_name = msg.get("name") if "name" in msg else client.name
        ok, code, err = claim_account_name(client, raw_name)
        if not ok:
            await send_name_rejection(client, code, raw_name, err)
            return
        if client.id in room.players:
            room.players[client.id]["name"] = client.name

        now = time.time()
        room.in_match = True
        room.match_id = secrets.token_hex(6)
        room.seed = secrets.randbelow(2**31 - 1)
        room.roster = room.build_match_roster()
        room.match_state = {"time": 0, "blueKills": 0, "redKills": 0}

        for p in room.players.values():
            p_ip = p.get("ip")
            if p_ip:
                IP_PROGRESS[p_ip] = {
                    "ip": p_ip,
                    "name": p["name"],
                    "nameKey": p["name"].casefold(),
                    "inMatch": True,
                    "mode": "online",
                    "roomId": room.id,
                    "mapId": room.map_id,
                    "matchId": room.match_id,
                    "seed": room.seed,
                    "localPlayerId": p["clientId"],
                    "roster": room.roster,
                    "playerProgress": None,
                    "matchProgress": room.match_state,
                    "updatedAt": now,
                }
                key = ACCOUNT_KEY_BY_IP.get(p_ip)
                if key and key in ACCOUNT_BY_KEY:
                    ACCOUNT_BY_KEY[key].in_match = True
                    ACCOUNT_BY_KEY[key].updated_at = now

        await broadcast_room(room, {
            "type": "match_started",
            "roomId": room.id,
            "mapId": room.map_id,
            "matchId": room.match_id,
            "seed": room.seed,
            "hostId": room.host_id,
            "roster": room.roster,
        })
        return

    if mtype == "return_lobby":
        if client.id == room.host_id:
            room.in_match = False
            room.match_id = None
            room.roster = None
            room.match_state = {}
            for pid, p in list(room.players.items()):
                p["ready"] = False
                if p.get("ip"):
                    _clear_ip_match_state(p["ip"])
                if not p.get("connected", True):
                    room.remove_player(pid)
            if not room.players:
                ROOMS.pop(room.id, None)
            else:
                await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
        return

    # Real-time match relay messages (strictly room-scoped)
    if mtype in RELAY_MESSAGE_TYPES:
        msg["senderId"] = client.id
        msg["roomId"] = room.id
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
    raw_payload = await reader.readexactly(length)
    if mask_key and length:
        full_mask = (mask_key * ((length + 3) // 4))[:length]
        payload = (int.from_bytes(raw_payload, "big") ^ int.from_bytes(full_mask, "big")).to_bytes(length, "big")
    else:
        payload = bytes(raw_payload)
    return fin, opcode, payload


async def handle_websocket(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    headers: dict,
    peer_ip: str = "127.0.0.1",
    client_ip: str = "127.0.0.1",
    is_host: bool = True,
):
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
    try:
        sock = writer.get_extra_info("socket")
        if sock is not None:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    except OSError:
        pass

    # Synchronous critical section (zero awaits): check resume, supersede old IP connection, bind new connection
    purge_abandoned_state()
    now = time.time()
    prog = IP_PROGRESS.get(client_ip)
    resume_mode = None
    resume_room = None

    if prog and prog.get("inMatch"):
        mode = prog.get("mode")
        if mode == "online":
            cand_room = ROOMS.get(prog.get("roomId"))
            lpid = prog.get("localPlayerId")
            if cand_room and cand_room.in_match and lpid in cand_room.players:
                resume_mode = "online"
                resume_room = cand_room
                client_id = lpid
            else:
                _clear_ip_match_state(client_ip)
                client_id = secrets.token_hex(6)
        elif mode in ("bot", "practice"):
            resume_mode = mode
            client_id = secrets.token_hex(6)
        else:
            _clear_ip_match_state(client_ip)
            client_id = secrets.token_hex(6)
    else:
        client_id = secrets.token_hex(6)

    old_conn = ACTIVE_CONN_BY_IP.get(client_ip)
    if old_conn is not None and not old_conn.closed:
        old_conn.replaced = True

    client = ClientConn(client_id, reader, writer, ip=client_ip, is_host=is_host)
    ACTIVE_CONN_BY_IP[client_ip] = client
    CLIENTS[client_id] = client

    if resume_mode == "online" and resume_room is not None:
        client.room_id = resume_room.id
        client.name = prog["name"]
        pl = resume_room.players[client_id]
        pl["connected"] = True
        pl["disconnectedAt"] = None
        pl["ip"] = client_ip
        if resume_room.host_id not in resume_room.players or not resume_room.players[resume_room.host_id].get("connected"):
            resume_room.host_id = client_id
        prog["updatedAt"] = now
    elif resume_mode in ("bot", "practice") and prog is not None:
        client.name = prog["name"]
        prog["updatedAt"] = now

    if resume_mode is not None and prog is not None:
        key = ACCOUNT_KEY_BY_IP.get(client_ip)
        if key and key in ACCOUNT_BY_KEY:
            acc = ACCOUNT_BY_KEY[key]
            acc.client_id = client_id
            acc.connected = True
            acc.in_match = True
            acc.updated_at = now
        elif prog.get("name"):
            nkey = prog["name"].casefold()
            ACCOUNT_BY_KEY[nkey] = TempAccount(
                name_key=nkey,
                name=prog["name"],
                ip=client_ip,
                client_id=client_id,
                connected=True,
                in_match=True,
                updated_at=now,
            )
            ACCOUNT_KEY_BY_IP[client_ip] = nkey

    # Now notify & close superseded connection cleanly
    if old_conn is not None and not old_conn.closed:
        try:
            await old_conn.send_json({
                "type": "session_replaced",
                "message": "Kết nối mới từ IP của bạn đã mở; phiên cũ đã được đóng.",
            })
            await old_conn.send_close(4001, "Replaced")
        except Exception:
            pass
        old_conn.stop_writer()
        try:
            old_conn.writer.close()
        except Exception:
            pass

    await client.send_json({
        "type": "welcome",
        "clientId": client_id,
        "clientIp": client_ip,
        "isHost": is_host,
        "hasResume": resume_mode is not None,
    })

    if resume_mode == "online" and resume_room is not None and prog is not None:
        await client.send_json({
            "type": "resume_match",
            "mode": "online",
            "roomId": resume_room.id,
            "mapId": resume_room.map_id,
            "matchId": resume_room.match_id,
            "seed": resume_room.seed,
            "hostId": resume_room.host_id,
            "localPlayerId": client_id,
            "name": prog["name"],
            "roster": resume_room.roster,
            "room": resume_room.to_state(),
            "playerProgress": prog.get("playerProgress"),
            "matchProgress": resume_room.match_state or prog.get("matchProgress"),
        })
        await broadcast_room(resume_room, {"type": "room_state", "room": resume_room.to_state()}, exclude_id=client_id)
    elif resume_mode in ("bot", "practice") and prog is not None:
        await client.send_json({
            "type": "resume_match",
            "mode": resume_mode,
            "roomId": None,
            "mapId": prog.get("mapId", DEFAULT_MAP_ID),
            "matchId": prog.get("matchId"),
            "seed": prog.get("seed", 0),
            "hostId": client_id,
            "localPlayerId": prog.get("localPlayerId", "local_player"),
            "name": prog["name"],
            "roster": prog.get("roster") or [],
            "playerProgress": prog.get("playerProgress"),
            "matchProgress": prog.get("matchProgress"),
        })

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
        client.stop_writer()
        if CLIENTS.get(client_id) is client:
            CLIENTS.pop(client_id, None)
        if ACTIVE_CONN_BY_IP.get(client_ip) is client:
            ACTIVE_CONN_BY_IP.pop(client_ip, None)

        superseded = client.replaced or (ACTIVE_CONN_BY_IP.get(client_ip) is not None)
        if not superseded:
            disc_now = time.time()
            in_active_match = False

            if client.room_id and client.room_id in ROOMS:
                room = ROOMS[client.room_id]
                if room.in_match and client_id in room.players:
                    in_active_match = True
                    pl = room.players[client_id]
                    pl["connected"] = False
                    pl["disconnectedAt"] = disc_now
                    if room.host_id == client_id:
                        next_host = next((pid for pid, p in room.players.items() if p.get("connected")), None)
                        if next_host:
                            room.host_id = next_host
                    await broadcast_room(room, {"type": "room_state", "room": room.to_state()})
                else:
                    empty = room.remove_player(client_id)
                    if empty:
                        ROOMS.pop(room.id, None)
                    else:
                        await broadcast_room(room, {"type": "room_state", "room": room.to_state()})

            prog_entry = IP_PROGRESS.get(client_ip)
            if prog_entry and prog_entry.get("inMatch"):
                in_active_match = True
                prog_entry["updatedAt"] = disc_now

            key = ACCOUNT_KEY_BY_IP.get(client_ip)
            if key and key in ACCOUNT_BY_KEY:
                acc = ACCOUNT_BY_KEY[key]
                if acc.ip == client_ip:
                    if in_active_match:
                        acc.connected = False
                        acc.in_match = True
                        acc.updated_at = disc_now
                    else:
                        _release_account_for_ip(client_ip)
        else:
            # If superseded while sitting in a non-match lobby with old client_id, detach old lobby entry cleanly
            if client.room_id and client.room_id in ROOMS:
                room = ROOMS[client.room_id]
                if not room.in_match and client_id in room.players:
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


async def send_http_response(
    writer,
    status_code,
    status_text,
    content_type,
    body: bytes,
    extra_headers=None,
    cache_control="no-cache",
):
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


def _has_suspicious_win_segment(rel_path: str) -> bool:
    if any(ord(c) < 32 for c in rel_path):
        return True
    if ":" in rel_path or "~" in rel_path:
        return True
    for seg in rel_path.replace("\\", "/").split("/"):
        if not seg:
            continue
        if seg.endswith(".") or seg != seg.rstrip():
            return True
    return False


def _is_non_host_blocked_path(rel_path: str, target_real: str) -> bool:
    norm_rel = rel_path.replace("\\", "/").lstrip("/")
    if not norm_rel or norm_rel == ".":
        return True
    parts = [p for p in norm_rel.split("/") if p]
    if any(p.startswith(".") for p in parts):
        return True
    rel_lower = norm_rel.lower()
    if rel_lower.startswith("public/") or rel_lower == "public":
        return True
    if rel_lower in BLOCKED_NON_HOST_REL_PATHS:
        return True
    basename = os.path.basename(rel_lower)
    if basename == "dockerfile" or basename.startswith(".git") or basename.startswith(".env"):
        return True
    _, ext = os.path.splitext(basename)
    if ext in BLOCKED_NON_HOST_EXTENSIONS:
        return True
    if os.path.isdir(target_real):
        return True
    return False


def _is_protected_code_subresource(rel_path: str) -> tuple[bool, str]:
    norm_rel = rel_path.replace("\\", "/").lstrip("/").lower()
    if norm_rel.startswith("js/"):
        return True, "js"
    if norm_rel.startswith("css/"):
        return True, "css"
    if norm_rel.startswith("vendor/"):
        return True, "vendor"
    return False, ""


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
    peer_ip, client_ip, is_host = extract_client_info(headers, writer)

    # WebSocket upgrade check (supports Cloudflare / reverse-proxy headers)
    if path == "/ws" or headers.get("upgrade", "").lower() == "websocket":
        await handle_websocket(reader, writer, headers, peer_ip, client_ip, is_host)
        return

    try:
        if method not in ("GET", "HEAD"):
            await send_http_response(
                writer, 405, "Method Not Allowed", "text/plain; charset=utf-8", b"Method Not Allowed"
            )
            return

        if path == "/healthz":
            body = b"ok"
            await send_http_response(
                writer, 200, "OK", "text/plain; charset=utf-8", body if method == "GET" else b""
            )
            return

        if path == "/api/info":
            purge_abandoned_state()
            info = {
                "game": "LEAGUE OF VALORANT (RIFT: FIRST STRIKE)",
                "port": PORT,
                "lanIps": get_lan_ips() if is_host else [],
                "rooms": len(ROOMS),
                "clients": len(CLIENTS),
                "isHost": is_host,
                "clientIp": "127.0.0.1" if is_host else client_ip,
            }
            body = json.dumps(info).encode("utf-8")
            await send_http_response(
                writer,
                200,
                "OK",
                "application/json; charset=utf-8",
                body if method == "GET" else b"",
                cache_control="no-store",
            )
            return

        # Non-host protected entry page ("/")
        if not is_host and path in ("/", ""):
            index_path = os.path.abspath(os.path.join(PUBLIC_DIR, "index.html"))
            if not os.path.isfile(index_path):
                await send_http_response(writer, 404, "Not Found", "text/plain; charset=utf-8", b"Not Found")
                return
            token = create_play_token(client_ip)
            extra = {
                "Set-Cookie": f"{PLAY_TOKEN_COOKIE}={token}; HttpOnly; SameSite=Strict; Path=/",
                "X-Robots-Tag": "noindex, noarchive",
                "Vary": "Accept-Encoding",
            }
            if method == "HEAD":
                await send_http_response(
                    writer,
                    200,
                    "OK",
                    "text/html; charset=utf-8",
                    b"",
                    extra_headers=extra,
                    cache_control="no-store",
                )
                return

            with open(index_path, "r", encoding="utf-8") as f:
                raw_html = f.read()
            shell_bytes = build_protected_bootstrap_html(raw_html)
            accept_gzip = "gzip" in headers.get("accept-encoding", "").lower()
            if accept_gzip and len(shell_bytes) >= 1024:
                comp = gzip.compress(shell_bytes, compresslevel=5)
                if len(comp) < len(shell_bytes) * 0.94:
                    shell_bytes = comp
                    extra["Content-Encoding"] = "gzip"

            await send_http_response(
                writer,
                200,
                "OK",
                "text/html; charset=utf-8",
                shell_bytes,
                extra_headers=extra,
                cache_control="no-store",
            )
            return

        if path in ("/", ""):
            rel_path = "index.html"
        else:
            rel_path = path.lstrip("/")

        if not is_host and _has_suspicious_win_segment(rel_path):
            await send_http_response(writer, 403, "Forbidden", "text/plain; charset=utf-8", b"Forbidden")
            return

        public_real = os.path.realpath(PUBLIC_DIR)
        safe_path = os.path.normpath(os.path.join(public_real, rel_path))
        target_real = os.path.realpath(safe_path)
        if not (target_real == public_real or target_real.startswith(public_real + os.sep)):
            await send_http_response(writer, 403, "Forbidden", "text/plain; charset=utf-8", b"Forbidden")
            return

        canon_rel = os.path.relpath(target_real, public_real).replace("\\", "/")
        if not is_host and _is_non_host_blocked_path(canon_rel, target_real):
            await send_http_response(writer, 403, "Forbidden", "text/plain; charset=utf-8", b"Forbidden")
            return

        is_code_subresource, code_kind = _is_protected_code_subresource(canon_rel)
        if not is_host and is_code_subresource:
            sec_dest = headers.get("sec-fetch-dest", "").strip().lower()
            sec_mode = headers.get("sec-fetch-mode", "").strip().lower()
            if (
                not verify_play_token(headers, client_ip)
                or sec_dest not in ("script", "style")
                or sec_mode == "navigate"
            ):
                await send_http_response(writer, 403, "Forbidden", "text/plain; charset=utf-8", b"Forbidden")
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
        disable_etag = (not is_host) and is_code_subresource

        if disable_etag:
            cache_ctrl = "no-store"
            extra = {"Vary": "Accept-Encoding", "X-Robots-Tag": "noindex, noarchive"}
        else:
            etag = f'"{st.st_size:x}-{st.st_mtime_ns:x}"'
            has_ver = "v=" in (parsed.query or "")
            cache_ctrl = "public, max-age=604800, immutable" if has_ver else "no-cache"
            if headers.get("if-none-match") == etag:
                await send_http_response(
                    writer,
                    304,
                    "Not Modified",
                    ctype,
                    b"",
                    extra_headers={"ETag": etag},
                    cache_control=cache_ctrl,
                )
                return
            extra = {"ETag": etag, "Vary": "Accept-Encoding"}

        accept_gzip = "gzip" in headers.get("accept-encoding", "").lower()
        is_compressible = any(ctype.startswith(p) for p in COMPRESSIBLE_PREFIXES) or (
            ctype == "model/gltf-binary" and st.st_size <= GZIP_CACHE_MAX_BYTES
        )

        if method == "HEAD":
            data = b""
            if is_host:
                extra["X-Raw-Length"] = str(st.st_size)
        else:
            def load_processed_bytes() -> bytes:
                with open(target_real, "rb") as f:
                    raw_b = f.read()
                if not is_host and code_kind == "js":
                    transformed = strip_js_comments_and_compact(raw_b.decode("utf-8"))
                    return transformed.encode("utf-8")
                if not is_host and code_kind == "css":
                    transformed = strip_css_comments_and_compact(raw_b.decode("utf-8"))
                    return transformed.encode("utf-8")
                return raw_b

            if accept_gzip and is_compressible and st.st_size >= 1024:
                cache_key = (is_host, target_real, st.st_mtime_ns, st.st_size)
                if st.st_size <= GZIP_CACHE_MAX_BYTES and cache_key in GZIP_CACHE:
                    data = GZIP_CACHE[cache_key]
                else:
                    raw_bytes = load_processed_bytes()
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
                data = load_processed_bytes()

        await send_http_response(writer, 200, "OK", ctype, data, extra_headers=extra, cache_control=cache_ctrl)
    except Exception:
        pass
    finally:
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


def _create_ipv6_server_socket(port: int) -> socket.socket:
    sock = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    except OSError:
        pass
    try:
        sock.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
    except OSError:
        pass
    sock.bind(("::", port))
    sock.listen(128)
    sock.setblocking(False)
    return sock


async def start_dual_stack_servers(port: int):
    servers = []
    srv_v4 = await asyncio.start_server(handle_client, "0.0.0.0", port, family=socket.AF_INET)
    servers.append(srv_v4)
    bound_port = srv_v4.sockets[0].getsockname()[1] if srv_v4.sockets else port
    try:
        v6_sock = _create_ipv6_server_socket(bound_port)
    except OSError:
        v6_sock = None
    if v6_sock is not None:
        try:
            srv_v6 = await asyncio.start_server(handle_client, sock=v6_sock)
            servers.append(srv_v6)
        except OSError:
            try:
                v6_sock.close()
            except OSError:
                pass
    return servers


async def main():
    servers = await start_dual_stack_servers(PORT)
    lan_ips = get_lan_ips()
    print(f"LEAGUE OF VALORANT server running at http://localhost:{PORT}")
    for ip in lan_ips:
        print(f"LAN invite URL: http://{ip}:{PORT}")
    try:
        await asyncio.gather(*(s.serve_forever() for s in servers))
    finally:
        for s in servers:
            s.close()
        await asyncio.gather(*(s.wait_closed() for s in servers), return_exceptions=True)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
