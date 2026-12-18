#!/usr/bin/env python3

import argparse
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
import html as htmllib
import time
import urllib.error
import urllib.request

from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse


ROOT = Path(__file__).resolve().parent

OLLAMA_URL = os.environ.get(
    "OLLAMA_HOST", "http://127.0.0.1:11434"
).rstrip("/")

DEFAULT_HOST = os.environ.get("HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("PORT", "8000"))

CONFIG_PATH = ROOT / "config.json"
HISTORY_DIR = ROOT / "history"
CATALOG_PATH = ROOT / "catalog.json"

LIBRARY_URL = os.environ.get(
    "OLLAMA_LIBRARY_URL", "https://ollama.com/library"
)

DISCOVER_LIVE = os.environ.get("DISCOVER_LIVE", "1") != "0"

COOKIE = "simple_webui_session"

SESSION_MAX = 12 * 3600
IDLE_TIMEOUT = int(os.environ.get("IDLE_TIMEOUT", "120"))

PBKDF2_ITERATIONS = 310_000
MAX_BODY = 64 * 1024 * 1024

MODEL_RE = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$"
)

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")

USER_RE = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9_.@-]{0,31}$"
)


class LogFormatter(logging.Formatter):

    COLORS = {
        logging.DEBUG: "\033[90m",
        logging.INFO: "\033[32m",
        logging.WARNING: "\033[33m",
        logging.ERROR: "\033[31m",
        logging.CRITICAL: "\033[1;31m",
    }

    RESET = "\033[0m"
    TIME_COLOR = "\033[90m"

    def __init__(self, color=True):
        super().__init__()
        self.color = color

    def format(self, record):
        timestamp = datetime.fromtimestamp(
            record.created
        ).strftime("%H:%M:%S")

        level = record.levelname

        if self.color:
            level_color = self.COLORS.get(
                record.levelno, self.RESET
            )

            return (
                f"{self.TIME_COLOR}{timestamp}{self.RESET} "
                f"{level_color}{level:<8}{self.RESET} "
                f"{record.getMessage()}"
            )

        return (
            f"{timestamp} "
            f"{level:<8} "
            f"{record.getMessage()}"
        )


def configure_logging(level=logging.INFO):

    logger = logging.getLogger("simple_webui")

    logger.setLevel(level)
    logger.propagate = False

    for handler in logger.handlers[:]:
        logger.removeHandler(handler)
        handler.close()

    handler = logging.StreamHandler(sys.stderr)
    handler.setLevel(level)

    color_enabled = (
        sys.stderr.isatty()
        and "NO_COLOR" not in os.environ
        and os.environ.get("TERM") != "dumb"
    )

    handler.setFormatter(
        LogFormatter(color=color_enabled)
    )

    logger.addHandler(handler)

    return logger


def parse_arguments():
    parser = argparse.ArgumentParser(
        prog="simple-webui.py",
        description="Simple WebUI — Local Ollama interface",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )

    parser.add_argument(
        "--host",
        default=DEFAULT_HOST,
        help="Bind address (0.0.0.0 to expose on the LAN).",
    )

    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help="TCP port to listen on.",
    )

    parser.add_argument(
        "--debug",
        action="store_true",
        help="Enable detailed debug logging.",
    )

    parser.add_argument(
        "--log-level",
        choices=[
            "DEBUG",
            "INFO",
            "WARNING",
            "ERROR",
            "CRITICAL",
        ],
        default="INFO",
        type=str.upper,
        metavar="LEVEL",
        help="Set logging verbosity (default: INFO).",
    )

    return parser.parse_args()


ARGS = parse_arguments()

HOST = ARGS.host
PORT = ARGS.port

LOG_LEVEL = (
    logging.DEBUG
    if ARGS.debug
    else getattr(logging, ARGS.log_level)
)

logger = configure_logging(LOG_LEVEL)


sessions = {}
failed_logins = []

lock = threading.Lock()
config_lock = threading.Lock()
resource_lock = threading.Lock()

_last_cpu_sample = None

_library = {
    "time": 0.0,
    "models": None,
    "source": "builtin",
    "error": "",
}

library_lock = threading.Lock()


def builtin_catalog():
    try:
        data = json.loads(
            CATALOG_PATH.read_text(encoding="utf-8")
        )

        return [
            model
            for model in data.get("models", [])
            if isinstance(model, dict) and model.get("name")
        ]

    except (OSError, ValueError):
        logger.debug("Built-in model catalog unavailable.")
        return []


def write_json_atomic(path, data, private=False):
    path.parent.mkdir(parents=True, exist_ok=True)

    fd, tmp = tempfile.mkstemp(
        dir=path.parent,
        prefix=".tmp-",
        suffix=".json",
    )

    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(
                data,
                file,
                ensure_ascii=False,
                indent=2,
            )

        if private:
            try:
                os.chmod(tmp, 0o600)
            except OSError:
                logger.warning(
                    "Could not restrict permissions on a private file."
                )

        os.replace(tmp, path)

        logger.debug("Updated JSON file: %s", path.name)

    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass

        raise


def slugify(name):
    return (
        re.sub(r"[^a-z0-9_-]+", "-", name.lower())
        .strip("-")[:32]
        or "user"
    )


def load_config():

    if not CONFIG_PATH.exists():
        logger.debug("No account configuration exists yet.")
        return None

    try:
        cfg = json.loads(
            CONFIG_PATH.read_text(encoding="utf-8")
        )

        if (
            "users" not in cfg
            and cfg.get("username")
            and cfg.get("password_hash")
        ):
            cfg = {
                "users": [
                    {
                        "username": cfg["username"],
                        "dir": slugify(cfg["username"]),
                        "salt": cfg["salt"],
                        "password_hash": cfg["password_hash"],
                        "iterations": cfg.get(
                            "iterations",
                            PBKDF2_ITERATIONS,
                        ),
                        "created": cfg.get("created", ""),
                        "admin": True,
                    }
                ]
            }

            logger.debug("Legacy account configuration detected.")

        if (
            isinstance(cfg.get("users"), list)
            and cfg["users"]
            and all(
                isinstance(user, dict)
                and user.get("username")
                and user.get("password_hash")
                for user in cfg["users"]
            )
        ):
            logger.debug(
                "Loaded account configuration (%d account(s)).",
                len(cfg["users"]),
            )
            return cfg

    except (OSError, ValueError, KeyError, AttributeError):
        logger.exception("Could not read account configuration.")

    logger.error(
        "Configuration file '%s' is invalid. Fix or delete it "
        "to run account setup again.",
        CONFIG_PATH.name,
    )

    return {"invalid": True, "users": []}


def save_config(cfg):
    write_json_atomic(
        CONFIG_PATH,
        {"users": cfg["users"]},
        private=True,
    )


def find_user(cfg, name):
    if not cfg or not isinstance(name, str):
        return None

    name = name.strip().lower()

    return next(
        (
            user
            for user in cfg.get("users", [])
            if user["username"].lower() == name
        ),
        None,
    )


def hash_password(
    password,
    salt=None,
    iterations=PBKDF2_ITERATIONS,
):
    salt = salt or secrets.token_bytes(16)

    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )

    return {
        "salt": salt.hex(),
        "password_hash": digest.hex(),
        "iterations": iterations,
    }


def check_password(user, password):
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(user["salt"]),
        int(user.get("iterations", PBKDF2_ITERATIONS)),
    )

    return hmac.compare_digest(
        digest.hex(),
        user["password_hash"],
    )


def make_user(username, password, cfg, admin=False):
    taken = {
        user["dir"]
        for user in cfg.get("users", [])
    }

    base = slugify(username)
    folder = base
    number = 2

    while folder in taken:
        folder = f"{base}-{number}"
        number += 1

    return {
        "username": username.strip(),
        "dir": folder,
        **hash_password(password),
        "created": datetime.now(
            timezone.utc
        ).isoformat(timespec="seconds"),
        "admin": admin,
    }


def migrate_legacy():

    cfg = load_config()

    if not cfg or cfg.get("invalid"):
        return

    try:
        original = json.loads(
            CONFIG_PATH.read_text(encoding="utf-8")
        )

        if "users" not in original:
            save_config(cfg)

            logger.info(
                "Upgraded configuration to multi-user format."
            )

    except (OSError, ValueError):
        logger.exception("Could not migrate account configuration.")
        return

    admin = next(
        (
            user
            for user in cfg["users"]
            if user.get("admin")
        ),
        cfg["users"][0],
    )

    old_chats = (
        list(HISTORY_DIR.glob("*.json"))
        if HISTORY_DIR.is_dir()
        else []
    )

    if old_chats:
        destination = HISTORY_DIR / admin["dir"]
        destination.mkdir(parents=True, exist_ok=True)

        moved = 0

        for file in old_chats:
            try:
                os.replace(
                    file,
                    destination / file.name,
                )
                moved += 1
            except OSError:
                logger.exception(
                    "Could not migrate history file: %s",
                    file.name,
                )

        if moved:
            logger.info(
                "Migrated %d existing chat(s) into the admin history folder.",
                moved,
            )


def _strip(value):
    return re.sub(
        r"\s+",
        " ",
        htmllib.unescape(
            re.sub(r"<[^>]+>", "", value)
        ),
    ).strip()


def parse_library_html(page):

    blocks = re.split(
        r"(?=<li[^>]*x-test-model)",
        page,
    )[1:]

    if len(blocks) < 5:
        blocks = [
            block
            for block in re.split(r"(?=<li[\s>])", page)[1:]
            if 'href="/library/' in block
        ]

    models = []
    seen = set()

    for block in blocks:
        block = block.split("</li>")[0]

        match = re.search(
            r'href="/library/([^"/?#]+)"',
            block,
        )

        if not match:
            continue

        name = htmllib.unescape(match.group(1))

        if name in seen:
            continue

        seen.add(name)

        description = re.search(
            r"<p[^>]*>(.*?)</p>",
            block,
            re.S,
        )

        capabilities = [
            _strip(value).lower()
            for value in re.findall(
                r"<span[^>]*x-test-capability[^>]*>(.*?)</span>",
                block,
                re.S,
            )
        ]

        sizes = [
            _strip(value)
            for value in re.findall(
                r"<span[^>]*x-test-size[^>]*>(.*?)</span>",
                block,
                re.S,
            )
        ]

        pulls = re.search(
            r"x-test-pull-count[^>]*>\s*([^<]+?)\s*<",
            block,
        )

        updated = re.search(
            r"x-test-updated[^>]*>\s*([^<]+?)\s*<",
            block,
        )

        models.append({
            "name": name,
            "description": (
                _strip(description.group(1))
                if description else ""
            ),
            "sizes": [
                size
                for size in sizes
                if size and not size.endswith("cloud")
            ],
            "capabilities": [
                capability
                for capability in capabilities
                if capability in (
                    "tools",
                    "vision",
                    "thinking",
                    "embedding",
                    "code",
                )
            ],
            "pulls": pulls.group(1) if pulls else "",
            "updated": updated.group(1) if updated else "",
        })

    return models


def get_library(refresh=False):

    with library_lock:
        now = time.time()

        ttl = (
            6 * 3600
            if _library["source"] == "live"
            else 600
        )

        if (
            _library["models"] is not None
            and not refresh
            and now - _library["time"] < ttl
        ):
            logger.debug("Using cached model library.")
            return dict(_library)

        models = None
        source = "builtin"
        error = ""

        if DISCOVER_LIVE:
            try:
                logger.debug("Refreshing Ollama model library.")

                request = urllib.request.Request(
                    LIBRARY_URL,
                    headers={
                        "User-Agent": "Simple-WebUI",
                        "Accept": "text/html",
                    },
                )

                with urllib.request.urlopen(
                    request,
                    timeout=6,
                ) as response:
                    live = parse_library_html(
                        response.read(3_000_000).decode(
                            "utf-8",
                            "replace",
                        )
                    )

                if len(live) >= 8:
                    models = live
                    source = "live"
                    logger.info(
                        "Retrieved %d models from Ollama library.",
                        len(live),
                    )
                else:
                    error = (
                        "ollama.com returned a page this app "
                        "can't read yet."
                    )

            except Exception as exc:
                error = (
                    "Could not reach ollama.com "
                    f"({exc.__class__.__name__})."
                )

                logger.warning(
                    "Live model discovery unavailable; "
                    "using built-in catalog."
                )

        if models is None:
            models = builtin_catalog()

        _library.update(
            time=now,
            models=models,
            source=source,
            error=error,
        )

        return dict(_library)


def valid_credentials(username, password):
    if not isinstance(username, str) or not isinstance(password, str):
        return "A username and password are required."

    if not USER_RE.match(username.strip()):
        return (
            "Usernames are 1 to 32 characters: letters, numbers, "
            "and . _ - @ (starting with a letter or number)."
        )

    if len(password) < 8:
        return "The password must be at least 8 characters."

    if len(password) > 256:
        return "The password is too long."

    return None


def session_valid(entry, now):
    return (
        bool(entry)
        and now - entry[1] < IDLE_TIMEOUT
        and now - entry[0] < SESSION_MAX
    )


def new_session(username):
    token = secrets.token_urlsafe(32)

    with lock:
        now = time.time()

        expired = [
            token_id
            for token_id, entry in sessions.items()
            if not session_valid(entry, now)
        ]

        for token_id in expired:
            del sessions[token_id]

        sessions[token] = [now, now, username]

    logger.debug("Created session for user '%s'.", username)

    return token


def cookie_header(token, expire=False):
    return (
        f"{COOKIE}={token}; HttpOnly; "
        "SameSite=Strict; Path=/"
        + ("; Max-Age=0" if expire else "")
    )


def read_resource_stats():

    global _last_cpu_sample

    result = {
        "platform": "linux",
        "cpu_percent": None,
        "memory": {},
        "swap": {},
        "disk": {},
        "uptime_seconds": None,
        "load_average": None,
        "ollama": {
            "available": False,
            "models": [],
        },
    }

    try:
        with open("/proc/stat", encoding="ascii") as file:
            fields = file.readline().split()[1:]

        values = [int(value) for value in fields]

        idle = values[3] + (
            values[4] if len(values) > 4 else 0
        )

        total = sum(values)

        with resource_lock:
            previous = _last_cpu_sample
            _last_cpu_sample = (total, idle)

        if previous:
            total_delta = total - previous[0]
            idle_delta = idle - previous[1]

            if total_delta > 0:
                result["cpu_percent"] = round(
                    max(
                        0,
                        min(
                            100,
                            (1 - idle_delta / total_delta) * 100,
                        ),
                    ),
                    1,
                )

    except (OSError, ValueError, IndexError):
        logger.debug("Could not read CPU statistics.", exc_info=True)

    try:
        memory = {}

        with open("/proc/meminfo", encoding="ascii") as file:
            for line in file:
                key, value = line.split(":", 1)
                parts = value.strip().split()

                if parts and parts[0].isdigit():
                    memory[key] = int(parts[0]) * 1024

        total = memory.get("MemTotal", 0)
        available = memory.get(
            "MemAvailable",
            memory.get("MemFree", 0),
        )

        used = max(0, total - available)

        result["memory"] = {
            "total": total,
            "used": used,
            "available": available,
            "percent": (
                round(used / total * 100, 1)
                if total else None
            ),
        }

        swap_total = memory.get("SwapTotal", 0)
        swap_free = memory.get("SwapFree", 0)

        result["swap"] = {
            "total": swap_total,
            "used": max(0, swap_total - swap_free),
            "percent": (
                round(
                    (swap_total - swap_free) / swap_total * 100,
                    1,
                )
                if swap_total else 0
            ),
        }

    except (OSError, ValueError):
        logger.debug("Could not read memory statistics.", exc_info=True)

    try:
        usage = shutil.disk_usage(ROOT)

        result["disk"] = {
            "total": usage.total,
            "used": usage.used,
            "free": usage.free,
            "percent": (
                round(usage.used / usage.total * 100, 1)
                if usage.total else None
            ),
            "path": str(ROOT),
        }

    except OSError:
        logger.debug("Could not read disk statistics.", exc_info=True)

    try:
        with open("/proc/uptime", encoding="ascii") as file:
            result["uptime_seconds"] = int(
                float(file.read().split()[0])
            )

    except (OSError, ValueError, IndexError):
        logger.debug("Could not read system uptime.", exc_info=True)

    try:
        with open("/proc/loadavg", encoding="ascii") as file:
            result["load_average"] = [
                round(float(value), 2)
                for value in file.read().split()[:3]
            ]

    except (OSError, ValueError):
        logger.debug("Could not read load average.", exc_info=True)

    try:
        request = urllib.request.Request(
            f"{OLLAMA_URL}/api/ps"
        )

        with urllib.request.urlopen(
            request,
            timeout=1.5,
        ) as response:
            data = json.loads(
                response.read().decode("utf-8")
            )

        models = []

        for model in data.get("models", []):
            models.append({
                "name": str(model.get("name", "Unknown")),
                "size": int(model.get("size", 0) or 0),
                "size_vram": int(model.get("size_vram", 0) or 0),
                "expires_at": model.get("expires_at", ""),
            })

        result["ollama"] = {
            "available": True,
            "models": models,
        }

    except Exception as exc:
        result["ollama"] = {
            "available": False,
            "models": [],
            "error": str(exc)[:180],
        }

        logger.debug(
            "Ollama resource query failed: %s",
            exc.__class__.__name__,
        )

    return result


class WebUIHTTPServer(ThreadingHTTPServer):

    daemon_threads = True
    allow_reuse_address = True


class Handler(BaseHTTPRequestHandler):

    protocol_version = "HTTP/1.1"
    user = None

    def log_message(self, fmt, *args):
        logger.debug(
            "%s | %s",
            self.address_string(),
            fmt % args,
        )

    def log_error(self, fmt, *args):
        logger.error(
            "%s | %s",
            self.address_string(),
            fmt % args,
        )

    def send_bytes(
        self,
        status,
        body,
        content_type,
        headers=None,
        close=False,
    ):
        self.send_response(status)

        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")

        for key, value in (headers or {}).items():
            self.send_header(key, value)

        if close:
            self.send_header("Connection", "close")
            self.close_connection = True

        self.end_headers()

        self.wfile.write(body)

    def send_json(self, status, obj, headers=None, close=False):
        self.send_bytes(
            status,
            json.dumps(obj).encode("utf-8"),
            "application/json",
            headers,
            close,
        )

    def fail(self, status, message, close=False):
        logger.debug(
            "Request rejected with HTTP %d.",
            status,
        )

        self.send_json(
            status,
            {"error": message},
            close=close,
        )

    def read_json(self):
        length = int(
            self.headers.get("Content-Length", "0") or 0
        )

        if length < 0 or length > MAX_BODY:
            raise ValueError("Request is too large.")

        raw = self.rfile.read(length) if length else b""

        return (
            json.loads(raw.decode("utf-8"))
            if raw else {}
        )

    def session_token(self):
        raw = self.headers.get("Cookie")

        if not raw:
            return None

        try:
            cookies = SimpleCookie(raw)

            return (
                cookies[COOKIE].value
                if COOKIE in cookies
                else None
            )

        except Exception:
            return None

    def current_user(self):

        token = self.session_token()

        if not token:
            return None

        with lock:
            now = time.time()
            entry = sessions.get(token)

            if not session_valid(entry, now):
                sessions.pop(token, None)

                logger.debug("Session expired or invalid.")

                return None

            entry[1] = now
            username = entry[2]

        user = find_user(
            load_config(),
            username,
        )

        if not user:
            with lock:
                sessions.pop(token, None)

            logger.warning(
                "Session invalidated because its account no longer exists."
            )

        return user

    def same_origin(self):
        origin = self.headers.get("Origin")

        return (
            not origin
            or urlparse(origin).netloc == self.headers.get("Host")
        )

    def require_auth(self):
        self.user = self.current_user()

        if self.user:
            return True

        self.fail(
            401,
            "Sign in required.",
            close=True,
        )

        return False

    def guard_write(self):
        if not self.same_origin():
            logger.warning(
                "Rejected cross-origin write request from %s.",
                self.address_string(),
            )

            self.fail(
                403,
                "Cross-origin request blocked.",
                close=True,
            )

            return False

        return True

    def do_GET(self):
        path = urlparse(self.path).path

        logger.debug("Handling GET request: %s", path)

        if path == "/api/auth/status":
            user = self.current_user()

            return self.send_json(
                200,
                {
                    "configured": load_config() is not None,
                    "authenticated": bool(user),
                    "username": user["username"] if user else "",
                    "admin": bool(user and user.get("admin")),
                },
            )

        if path.startswith("/api/"):
            if not self.require_auth():
                return

            if path == "/api/auth/ping":
                return self.send_json(200, {"ok": True})

            if path == "/api/models":
                return self.proxy_list(
                    "/api/tags",
                    "name",
                    "size",
                )

            if path == "/api/running":
                return self.proxy_list(
                    "/api/ps",
                    "name",
                    "size",
                    "size_vram",
                    "expires_at",
                )

            if path == "/api/library":
                return self.library()

            if path == "/api/installed":
                return self.installed()

            if path == "/api/resources":
                return self.send_json(
                    200,
                    read_resource_stats(),
                )

            if path == "/api/history":
                return self.history_list()

            if path == "/api/folders":
                return self.folders_list()

            if path == "/api/users":
                return self.users_list()

            return self.fail(404, "Not found")

        if path in ("/", "/index.html"):
            target = ROOT / "static" / "index.html"
            content_type = "text/html; charset=utf-8"

        elif path.startswith("/static/"):
            name = Path(path).name
            target = ROOT / "static" / name

            content_type = (
                "text/css; charset=utf-8"
                if name.endswith(".css")
                else "text/javascript; charset=utf-8"
            )

        else:
            return self.send_bytes(
                404,
                b"Not found",
                "text/plain",
            )

        try:
            self.send_bytes(
                200,
                target.read_bytes(),
                content_type,
            )

        except FileNotFoundError:
            logger.warning(
                "Static resource not found: %s",
                target.name,
            )

            self.send_bytes(
                404,
                b"Not found",
                "text/plain",
            )

    def proxy_list(self, endpoint, *keys):
        try:
            logger.debug(
                "Requesting Ollama endpoint: %s",
                endpoint,
            )

            request = urllib.request.Request(
                f"{OLLAMA_URL}{endpoint}"
            )

            with urllib.request.urlopen(
                request,
                timeout=8,
            ) as response:
                data = json.loads(
                    response.read().decode("utf-8")
                )

            items = [
                {
                    key: model.get(
                        key,
                        "" if key in ("name", "expires_at") else 0,
                    )
                    for key in keys
                }
                for model in data.get("models", [])
            ]

            self.send_json(
                200,
                {"models": items},
            )

        except Exception as exc:
            logger.warning(
                "Ollama request failed (%s).",
                exc.__class__.__name__,
            )

            self.fail(
                502,
                f"Cannot reach Ollama at {OLLAMA_URL}: {exc}",
            )

    def do_POST(self):
        route = urlparse(self.path).path

        logger.debug("Handling POST request: %s", route)

        if not self.guard_write():
            return

        if route.startswith("/api/auth/"):
            return self.auth_post(route)

        if not self.require_auth():
            return

        if route == "/api/users":
            return self.users_add()

        if route == "/api/unload":
            return self.model_keepalive(0)

        if route == "/api/load":
            return self.model_keepalive(
                os.environ.get("KEEP_ALIVE", "30m")
            )

        if route == "/api/chat":
            return self.proxy_chat()

        if route == "/api/pull":
            return self.pull_model()

        if route == "/api/models/delete":
            return self.delete_model()

        return self.fail(404, "Not found")

    def auth_post(self, route):
        try:
            body = self.read_json()

        except Exception:
            logger.warning(
                "Invalid authentication request from %s.",
                self.address_string(),
            )

            return self.fail(
                400,
                "Invalid request body.",
                close=True,
            )

        if route == "/api/auth/setup":
            with config_lock:
                if load_config() is not None:
                    return self.fail(
                        409,
                        "An account already exists. Sign in instead.",
                    )

                error = valid_credentials(
                    body.get("username"),
                    body.get("password"),
                )

                if error:
                    return self.fail(400, error)

                user = make_user(
                    body["username"],
                    body["password"],
                    {},
                    admin=True,
                )

                save_config({"users": [user]})

            migrate_legacy()

            (
                HISTORY_DIR / user["dir"]
            ).mkdir(
                parents=True,
                exist_ok=True,
            )

            logger.info(
                "Initial administrator account created."
            )

            return self.send_json(
                200,
                {
                    "ok": True,
                    "username": user["username"],
                    "admin": True,
                },
                {
                    "Set-Cookie": cookie_header(
                        new_session(user["username"])
                    )
                },
            )

        if route == "/api/auth/login":
            cfg = load_config()

            if cfg is None:
                return self.fail(
                    409,
                    "No account yet. Create one first.",
                )

            now = time.time()

            with lock:
                failed_logins[:] = [
                    timestamp
                    for timestamp in failed_logins
                    if now - timestamp < 300
                ]

                if len(failed_logins) >= 8:
                    logger.warning(
                        "Login temporarily blocked due to repeated failures."
                    )

                    return self.fail(
                        429,
                        "Too many failed attempts. "
                        "Wait a few minutes and try again.",
                    )

            username = body.get("username")
            password = body.get("password")

            user = find_user(cfg, username)

            if not isinstance(password, str):
                password = ""

            ok = (
                check_password(user, password)
                if user
                else (hash_password(password) and False)
            )

            if not ok:
                with lock:
                    failed_logins.append(time.time())

                logger.warning(
                    "Failed authentication attempt from %s.",
                    self.address_string(),
                )

                time.sleep(0.6)

                return self.fail(
                    401,
                    "Incorrect username or password.",
                )

            with lock:
                failed_logins.clear()

            logger.info(
                "User '%s' authenticated successfully.",
                user["username"],
            )

            return self.send_json(
                200,
                {
                    "ok": True,
                    "username": user["username"],
                    "admin": bool(user.get("admin")),
                },
                {
                    "Set-Cookie": cookie_header(
                        new_session(user["username"])
                    )
                },
            )

        if route == "/api/auth/logout":
            token = self.session_token()

            username = self.user["username"] if self.user else None

            with lock:
                sessions.pop(token, None)

            logger.info(
                "User logged out%s.",
                f": {username}" if username else "",
            )

            return self.send_json(
                200,
                {"ok": True},
                {
                    "Set-Cookie": cookie_header(
                        "",
                        expire=True,
                    )
                },
            )

        if route == "/api/auth/password":
            if not self.require_auth():
                return

            if not check_password(
                self.user,
                str(body.get("current", "")),
            ):
                return self.fail(
                    401,
                    "Your current password is incorrect.",
                )

            error = valid_credentials(
                self.user["username"],
                body.get("new"),
            )

            if error:
                return self.fail(400, error)

            with config_lock:
                cfg = load_config()

                target = find_user(
                    cfg,
                    self.user["username"],
                )

                target.update(
                    hash_password(body["new"])
                )

                save_config(cfg)

            keep = self.session_token()

            with lock:
                for token_id in [
                    token_id
                    for token_id, entry in sessions.items()
                    if (
                        entry[2] == self.user["username"]
                        and token_id != keep
                    )
                ]:
                    del sessions[token_id]

            logger.info(
                "Password changed for user '%s'.",
                self.user["username"],
            )

            return self.send_json(
                200,
                {"ok": True},
            )

        return self.fail(404, "Not found")

    def require_admin(self):
        if not self.require_auth():
            return False

        if not self.user.get("admin"):
            logger.warning(
                "Unauthorized user-management attempt by '%s'.",
                self.user["username"],
            )

            self.fail(
                403,
                "Only the admin can manage users.",
            )

            return False

        return True

    def users_list(self):
        if not self.require_admin():
            return

        users = [
            {
                "username": user["username"],
                "admin": bool(user.get("admin")),
                "created": user.get("created", ""),
            }
            for user in load_config()["users"]
        ]

        self.send_json(
            200,
            {"users": users},
        )

    def users_add(self):
        if not self.require_admin():
            return

        try:
            body = self.read_json()

        except Exception:
            return self.fail(
                400,
                "Invalid request body.",
                close=True,
            )

        error = valid_credentials(
            body.get("username"),
            body.get("password"),
        )

        if error:
            return self.fail(400, error)

        with config_lock:
            cfg = load_config()

            if find_user(cfg, body["username"]):
                return self.fail(
                    409,
                    "That username is already taken.",
                )

            user = make_user(
                body["username"],
                body["password"],
                cfg,
            )

            cfg["users"].append(user)
            save_config(cfg)

        (
            HISTORY_DIR / user["dir"]
        ).mkdir(
            parents=True,
            exist_ok=True,
        )

        logger.info(
            "Administrator created account '%s'.",
            user["username"],
        )

        self.send_json(
            200,
            {
                "ok": True,
                "username": user["username"],
            },
        )

    def users_delete(self, name):
        if not self.require_admin():
            return

        with config_lock:
            cfg = load_config()
            target = find_user(cfg, name)

            if not target:
                return self.fail(
                    404,
                    "No such user.",
                )

            if target.get("admin"):
                return self.fail(
                    400,
                    "The admin account can't be removed.",
                )

            cfg["users"] = [
                user
                for user in cfg["users"]
                if user is not target
            ]

            save_config(cfg)

        with lock:
            for token_id in [
                token_id
                for token_id, entry in sessions.items()
                if entry[2] == target["username"]
            ]:
                del sessions[token_id]

        logger.info(
            "Administrator removed account '%s'.",
            target["username"],
        )

        self.send_json(
            200,
            {"ok": True},
        )

    def history_list(self):
        chats = []
        folder = self.user_dir()

        if folder.is_dir():
            for file in sorted(folder.glob("*.json")):
                if file.name == "folders.json":
                    continue

                try:
                    chat = json.loads(
                        file.read_text(encoding="utf-8")
                    )

                    if (
                        isinstance(chat, dict)
                        and isinstance(chat.get("messages"), list)
                    ):
                        chat["id"] = file.stem
                        chats.append(chat)

                except (OSError, ValueError):
                    logger.warning(
                        "Skipping unreadable history file: %s",
                        file.name,
                    )

        logger.debug(
            "Loaded %d chat(s) for user '%s'.",
            len(chats),
            self.user["username"],
        )

        self.send_json(
            200,
            {"chats": chats},
        )

    def folders_list(self):
        path = self.user_dir() / "folders.json"

        try:
            folders = (
                json.loads(path.read_text(encoding="utf-8"))
                if path.exists()
                else []
            )

            if not isinstance(folders, list):
                folders = []

            folders = [
                folder
                for folder in folders
                if (
                    isinstance(folder, dict)
                    and ID_RE.match(str(folder.get("id", "")))
                    and isinstance(folder.get("name"), str)
                )
            ]

            self.send_json(
                200,
                {"folders": folders},
            )

        except (OSError, ValueError):
            logger.warning(
                "Could not read folders for user '%s'.",
                self.user["username"],
            )

            self.send_json(
                200,
                {"folders": []},
            )

    def user_dir(self):
        return HISTORY_DIR / self.user["dir"]

    def history_id(self):
        match = re.fullmatch(
            r"/api/history/([^/]+)",
            urlparse(self.path).path,
        )

        return (
            match.group(1)
            if match and ID_RE.match(match.group(1))
            else None
        )

    def do_PUT(self):
        if not self.guard_write() or not self.require_auth():
            return

        route = urlparse(self.path).path

        if route == "/api/folders":
            try:
                folders = self.read_json().get("folders")

                if (
                    not isinstance(folders, list)
                    or len(folders) > 200
                ):
                    raise ValueError(
                        "Folders must be a list of at most 200 items."
                    )

                clean = []
                seen = set()

                for item in folders:
                    if not isinstance(item, dict):
                        continue

                    folder_id = item.get("id")
                    name = item.get("name")

                    if (
                        not isinstance(folder_id, str)
                        or not ID_RE.match(folder_id)
                        or folder_id in seen
                    ):
                        continue

                    if not isinstance(name, str) or not name.strip():
                        continue

                    seen.add(folder_id)

                    clean.append({
                        "id": folder_id,
                        "name": name.strip()[:48],
                        "collapsed": bool(item.get("collapsed")),
                    })

                write_json_atomic(
                    self.user_dir() / "folders.json",
                    clean,
                    private=True,
                )

                logger.debug(
                    "Updated folders for user '%s'.",
                    self.user["username"],
                )

                return self.send_json(
                    200,
                    {
                        "ok": True,
                        "folders": clean,
                    },
                )

            except Exception:
                logger.warning(
                    "Invalid folder update request.",
                    exc_info=logger.isEnabledFor(logging.DEBUG),
                )

                return self.fail(
                    400,
                    "Invalid folder data.",
                    close=True,
                )

        chat_id = self.history_id()

        if not chat_id:
            return self.fail(
                404,
                "Not found",
                close=True,
            )

        try:
            chat = self.read_json()

            if (
                not isinstance(chat, dict)
                or not isinstance(chat.get("messages"), list)
            ):
                raise ValueError(
                    "A chat with a messages list is required."
                )

            chat["id"] = chat_id

            write_json_atomic(
                self.user_dir() / f"{chat_id}.json",
                chat,
            )

            logger.debug(
                "Saved chat history for user '%s'.",
                self.user["username"],
            )

            self.send_json(
                200,
                {"ok": True},
            )

        except Exception:
            logger.warning(
                "Could not save chat history.",
                exc_info=logger.isEnabledFor(logging.DEBUG),
            )

            self.fail(
                400,
                "Invalid chat data or unable to save history.",
                close=True,
            )

    def do_DELETE(self):
        if not self.guard_write() or not self.require_auth():
            return

        match = re.fullmatch(
            r"/api/users/([^/]+)",
            urlparse(self.path).path,
        )

        if match:
            return self.users_delete(
                unquote(match.group(1))
            )

        chat_id = self.history_id()

        if not chat_id:
            return self.fail(
                404,
                "Not found",
            )

        try:
            (
                self.user_dir() / f"{chat_id}.json"
            ).unlink(missing_ok=True)

            logger.info(
                "Deleted chat history for user '%s'.",
                self.user["username"],
            )

            self.send_json(
                200,
                {"ok": True},
            )

        except OSError:
            logger.exception("Could not delete chat history.")

            self.fail(
                500,
                "Could not delete chat history.",
            )

    def model_keepalive(self, keep_alive):

        try:
            body = self.read_json()
            model = body.get("model")

            if not model or not isinstance(model, str):
                raise ValueError("A model name is required.")

            payload = {
                "model": model,
                "keep_alive": keep_alive,
            }

            supplied = body.get("options")

            if isinstance(supplied, dict):
                runner = {}

                for key in (
                    "num_ctx",
                    "num_batch",
                    "num_gpu",
                    "main_gpu",
                    "num_thread",
                    "draft_num_predict",
                ):
                    value = supplied.get(key)

                    if (
                        isinstance(value, (int, float))
                        and not isinstance(value, bool)
                        and value == int(value)
                    ):
                        runner[key] = int(value)

                if isinstance(supplied.get("use_mmap"), bool):
                    runner["use_mmap"] = supplied["use_mmap"]

                if runner:
                    payload["options"] = runner

            logger.info(
                "%s model '%s'.",
                "Loading" if keep_alive else "Unloading",
                model,
            )

            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/generate",
                data=json.dumps(payload).encode(),
                headers={
                    "Content-Type": "application/json",
                },
                method="POST",
            )

            with urllib.request.urlopen(
                request,
                timeout=600,
            ) as response:
                response.read()

            logger.info(
                "Model operation completed: %s.",
                model,
            )

            self.send_json(
                200,
                {
                    "ok": True,
                    "model": model,
                },
            )

        except urllib.error.HTTPError as exc:
            logger.error(
                "Ollama model operation failed (HTTP %d).",
                exc.code,
            )

            self.fail(
                exc.code,
                exc.read().decode("utf-8", "replace") or str(exc),
            )

        except Exception as exc:
            logger.error(
                "Model operation failed: %s.",
                exc.__class__.__name__,
            )

            self.fail(
                400,
                str(exc),
            )

    def library(self):
        refresh = (
            "refresh=1"
            in (urlparse(self.path).query or "")
        )

        info = get_library(refresh)

        self.send_json(
            200,
            {
                "models": info["models"],
                "source": info["source"],
                "error": info["error"],
                "fetched": int(info["time"]),
            },
        )

    def installed(self):
        try:
            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/tags"
            )

            with urllib.request.urlopen(
                request,
                timeout=8,
            ) as response:
                data = json.loads(
                    response.read().decode("utf-8")
                )

            output = []

            for model in data.get("models", []):
                details = model.get("details") or {}

                output.append({
                    "name": model.get("name", ""),
                    "size": model.get("size", 0),
                    "modified_at": model.get("modified_at", ""),
                    "family": details.get("family", ""),
                    "parameter_size": details.get(
                        "parameter_size", ""
                    ),
                    "quantization_level": details.get(
                        "quantization_level", ""
                    ),
                })

            logger.debug(
                "Retrieved %d installed Ollama models.",
                len(output),
            )

            self.send_json(
                200,
                {"models": output},
            )

        except Exception as exc:
            logger.warning(
                "Could not retrieve installed models (%s).",
                exc.__class__.__name__,
            )

            self.fail(
                502,
                f"Cannot reach Ollama at {OLLAMA_URL}: {exc}",
            )

    def pull_model(self):

        upstream = None

        try:
            model = self.read_json().get("model")

            if (
                not isinstance(model, str)
                or not MODEL_RE.match(model.strip())
            ):
                raise ValueError(
                    "Enter a valid model name, for example llama3.2:3b."
                )

            model = model.strip()

            logger.info(
                "Starting model download: %s.",
                model,
            )

            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/pull",
                data=json.dumps({
                    "model": model,
                    "stream": True,
                }).encode(),
                headers={
                    "Content-Type": "application/json",
                },
                method="POST",
            )

            upstream = urllib.request.urlopen(
                request,
                timeout=600,
            )

            self.send_response(200)

            self.send_header(
                "Content-Type",
                "application/x-ndjson; charset=utf-8",
            )

            self.send_header(
                "Cache-Control",
                "no-cache",
            )

            self.send_header(
                "Transfer-Encoding",
                "chunked",
            )

            self.end_headers()

            try:
                while True:
                    reader = (
                        getattr(upstream, "read1", None)
                        or upstream.read
                    )

                    chunk = reader(2048)

                    if not chunk:
                        break

                    self.wfile.write(
                        f"{len(chunk):X}\r\n".encode("ascii")
                        + chunk
                        + b"\r\n"
                    )

                    self.wfile.flush()

            finally:
                upstream.close()
                upstream = None

            self.wfile.write(b"0\r\n\r\n")

            logger.info(
                "Model download stream completed: %s.",
                model,
            )

        except urllib.error.HTTPError as exc:
            logger.error(
                "Model download failed (HTTP %d).",
                exc.code,
            )

            try:
                self.fail(
                    exc.code,
                    exc.read().decode("utf-8", "replace") or str(exc),
                )

            except (BrokenPipeError, ConnectionResetError):
                logger.debug(
                    "Client disconnected during model download."
                )

        except (BrokenPipeError, ConnectionResetError):
            logger.debug(
                "Client disconnected during model download."
            )

        except Exception as exc:
            logger.error(
                "Model download failed: %s.",
                exc.__class__.__name__,
            )

            try:
                self.fail(
                    400,
                    str(exc),
                )

            except (BrokenPipeError, ConnectionResetError):
                pass

        finally:
            if upstream is not None:
                upstream.close()

    def delete_model(self):
        if not self.require_admin():
            return

        try:
            model = self.read_json().get("model")

            if (
                not isinstance(model, str)
                or not MODEL_RE.match(model.strip())
            ):
                raise ValueError("A valid model name is required.")

            model = model.strip()

            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/delete",
                data=json.dumps({
                    "model": model,
                }).encode(),
                headers={
                    "Content-Type": "application/json",
                },
                method="DELETE",
            )

            with urllib.request.urlopen(
                request,
                timeout=60,
            ) as response:
                response.read()

            logger.info(
                "Administrator deleted model '%s'.",
                model,
            )

            self.send_json(
                200,
                {"ok": True},
            )

        except urllib.error.HTTPError as exc:
            logger.error(
                "Model deletion failed (HTTP %d).",
                exc.code,
            )

            self.fail(
                exc.code,
                exc.read().decode("utf-8", "replace") or str(exc),
            )

        except Exception as exc:
            logger.error(
                "Model deletion failed: %s.",
                exc.__class__.__name__,
            )

            self.fail(
                400,
                str(exc),
            )

    def proxy_chat(self):
        upstream = None

        try:
            payload = self.read_json()

            if (
                not payload.get("model")
                or not isinstance(payload.get("messages"), list)
            ):
                raise ValueError(
                    "A model and messages array are required."
                )

            model = payload["model"]

            payload["stream"] = True

            logger.debug(
                "Starting chat request using model '%s'.",
                model,
            )

            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/chat",
                data=json.dumps(payload).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                },
                method="POST",
            )

            upstream = urllib.request.urlopen(
                request,
                timeout=600,
            )

            self.send_response(200)

            self.send_header(
                "Content-Type",
                "application/x-ndjson; charset=utf-8",
            )

            self.send_header(
                "Cache-Control",
                "no-cache",
            )

            self.send_header(
                "Transfer-Encoding",
                "chunked",
            )

            self.end_headers()

            try:
                while True:
                    reader = (
                        getattr(upstream, "read1", None)
                        or upstream.read
                    )

                    chunk = reader(4096)

                    if not chunk:
                        break

                    self.wfile.write(
                        f"{len(chunk):X}\r\n".encode("ascii")
                        + chunk
                        + b"\r\n"
                    )

                    self.wfile.flush()

            finally:
                upstream.close()
                upstream = None

            self.wfile.write(b"0\r\n\r\n")

            logger.debug(
                "Chat stream completed using model '%s'.",
                model,
            )

        except urllib.error.HTTPError as exc:
            logger.error(
                "Ollama chat request failed (HTTP %d).",
                exc.code,
            )

            try:
                self.fail(
                    exc.code,
                    exc.read().decode("utf-8", "replace") or str(exc),
                )

            except (BrokenPipeError, ConnectionResetError):
                logger.debug(
                    "Client disconnected during chat response."
                )

        except (BrokenPipeError, ConnectionResetError):
            logger.debug(
                "Client disconnected during chat response."
            )

        except Exception as exc:
            logger.error(
                "Chat request failed: %s.",
                exc.__class__.__name__,
            )

            try:
                self.fail(
                    400,
                    str(exc),
                )

            except (BrokenPipeError, ConnectionResetError):
                pass

        finally:
            if upstream is not None:
                upstream.close()


def main():
    logger.info("Starting Simple WebUI.")

    logger.debug(
        "Python version: %s",
        sys.version.split()[0],
    )

    logger.debug(
        "Application directory: %s",
        ROOT,
    )

    logger.debug(
        "Configured logging level: %s",
        logging.getLevelName(LOG_LEVEL),
    )

    logger.debug(
        "Live model discovery: %s",
        "enabled" if DISCOVER_LIVE else "disabled",
    )

    try:
        HISTORY_DIR.mkdir(
            parents=True,
            exist_ok=True,
        )

        migrate_legacy()

        if load_config() is None:
            logger.info(
                "First-run setup required. Create your administrator "
                "account through the web interface."
            )

        server = WebUIHTTPServer(
            (HOST, PORT),
            Handler,
        )

        server.timeout = 1

        logger.info(
            "Listening on http://%s:%d",
            HOST,
            PORT,
        )

        logger.info(
            "Ollama endpoint: %s",
            OLLAMA_URL,
        )

        logger.info(
            "History directory: %s",
            HISTORY_DIR,
        )

        logger.info(
            "Press Ctrl+C to stop."
        )

        logger.debug(
            "HTTP server initialized with threaded request handling."
        )

        try:
            server.serve_forever(
                poll_interval=0.5,
            )

        finally:
            logger.info("Shutting down HTTP server.")

            server.server_close()

            logger.info("Simple WebUI stopped.")

    except KeyboardInterrupt:
        logger.info("Shutdown requested by user.")

    except OSError as exc:
        logger.critical(
            "Could not start HTTP server: %s",
            exc,
        )

        return 1

    except Exception:
        logger.exception(
            "Unexpected application failure."
        )

        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
