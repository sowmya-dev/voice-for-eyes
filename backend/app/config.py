"""Settings, logging and the adapter shape every module shares."""
import itertools
import json
import logging
import os
import re
from contextvars import ContextVar
from typing import Awaitable, Callable, Literal, NamedTuple

# Every flow is logged to stdout, the Docker log, with its text: what was heard, label text, replies
# (platform-and-privacy decision 13). Images and audio appear only as their size; keys never appear.
call: ContextVar = ContextVar("call", default=None)  # the call being handled: {"name", "n"}; a dict so a route can rename it
_numbers = itertools.count(1)


class Stream(logging.Formatter):
    """Shows the line's stream (flow, app or system, from its logger) and the call that wrote it (log-streams)."""

    def format(self, record):
        record.stream = record.name.split(".")[-1] if record.name in ("voai.flow", "voai.app") else "system"
        current = call.get()
        record.call = "-" if not current else f"{current['name']}#{current['n']}" if current["n"] else current["name"]
        return super().format(record)


logging.basicConfig(level=logging.INFO)
for _handler in logging.root.handlers:
    _handler.setFormatter(Stream("%(asctime)s %(levelname)s [%(stream)s] %(call)s %(message)s"))
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("voai")  # the system stream
flow_log = logging.getLogger("voai.flow")  # service calls
app_log = logging.getLogger("voai.app")  # the browser's entries


class NoVoiceIds(logging.Filter):
    """uvicorn writes the address of every websocket it accepts; the voice id is left out of it (speaker-labels)."""

    def filter(self, record):
        if isinstance(record.args, tuple):
            record.args = tuple(re.sub(r"(voices=)[^&\s]*", r"\1-", a) if isinstance(a, str) else a for a in record.args)
        return True


logging.getLogger("uvicorn.error").addFilter(NoVoiceIds())


def begin_call(name: str, numbered: bool = True) -> None:
    """Name and number the call being handled: every line it writes shows it, e.g. speak#12."""
    call.set({"name": name, "n": next(_numbers) if numbered else 0})


def rename_call(name: str) -> None:
    """A route that learns more about its call (the agent's mode) renames it; the number stays, and the
    middleware's own http line, written after the route, shows the new name too."""
    if call.get():
        call.get()["name"] = name
    else:
        begin_call(name)


MAX_IMAGE_CHARS = 4_000_000
# The one list of languages on the server; web/js/core/language.js has the browser's (a test keeps them equal).
LANGUAGE_NAMES = {"en": "English", "hi": "Hindi", "te": "Telugu", "kn": "Kannada", "bn": "Bengali", "gu": "Gujarati",
                  "ml": "Malayalam", "mr": "Marathi", "od": "Odia", "pa": "Punjabi", "ta": "Tamil"}
# Every language Sarvam speech recognition understands: the browser's REGISTRY has the same codes (a test keeps them equal).
UNDERSTOOD = ("en", "hi", "te", "kn", "bn", "gu", "ml", "mr", "od", "pa", "ta",
              "as", "brx", "doi", "kok", "ks", "mai", "mni", "ne", "sa", "sat", "sd", "ur")
Language = Literal[tuple(LANGUAGE_NAMES)]  # type: ignore[valid-type]


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, "").strip() or default


# ---------- swappable vision engines ----------
class Engine(NamedTuple):
    """One adapter: why it cannot run now (None when it can), and the call itself."""
    problem: Callable[[], str | None]
    run: Callable[..., Awaitable]


warned: set = set()


def pick(setting: str, registry: dict, off: str, default: str) -> str:
    """The engine named in a setting, or the default when the name is unknown (logged once)."""
    name = env(setting).lower() or default
    if name != off and name not in registry:
        if (setting, name) not in warned:
            warned.add((setting, name))
            log.warning("%s=%s is not one of %s; using %s", setting, name, sorted([*registry, off]), default)
        name = default
    return name


def seconds(setting: str, default: float) -> float:
    """A setting in seconds above 0, or the default (logged once when the setting is not that)."""
    raw = env(setting)
    try:
        value = float(raw) if raw else default
        if value > 0:
            return value
    except ValueError:
        pass
    if (setting, raw) not in warned:
        warned.add((setting, raw))
        log.warning("%s=%s is not a number of seconds above 0; using %s", setting, raw, default)
    return default


def flow(name: str, meter=None, **fields) -> None:
    """One line for one flow, its fields as JSON so the line never breaks, whatever the text holds.
    With a meter (metrics.py) it also has the time taken, the units billed and the cost; every line has an outcome."""
    if meter:
        fields.update(meter.fields())
    fields.setdefault("outcome", "error" if fields.get("error") else "ok")
    flow_log.info("flow=%s %s", name, json.dumps(fields, ensure_ascii=False, default=str))


def size_of(base64_text: str | None) -> int:
    """Bytes in a base64 image or audio, which is logged instead of the data itself."""
    return len(base64_text) * 3 // 4 if base64_text else 0


# ---------- log sinks ----------
def syslog_sink() -> logging.Handler:
    from logging.handlers import SysLogHandler

    host, _, port = env("LOG_SYSLOG_ADDRESS").partition(":")
    if not host:
        raise ValueError("LOG_SYSLOG_ADDRESS is not set")
    handler = SysLogHandler(address=(host, int(port or 514)))  # UDP
    handler.setFormatter(Stream("voai-%(stream)s: %(call)s %(message)s"))
    return handler


# Where log lines go besides stdout, which is the Docker log and always on. A new sink is one more entry here.
SINKS: dict = {"docker": None, "syslog": syslog_sink}


def add_sinks() -> list:
    """LOG_SINKS names the sinks, comma separated. An unknown name or a sink that cannot be built warns once; a call never fails."""
    added = []
    for name in (n.strip() for n in env("LOG_SINKS", "docker").lower().split(",") if n.strip()):
        if name not in SINKS:
            if ("LOG_SINKS", name) not in warned:
                warned.add(("LOG_SINKS", name))
                log.warning("LOG_SINKS names %s, which is not one of %s; ignored", name, sorted(SINKS))
        elif SINKS[name]:
            try:
                handler = SINKS[name]()
            except (OSError, ValueError) as error:
                log.warning("log sink %s failed: %s", name, type(error).__name__)
                continue
            log.addHandler(handler)
            added.append(handler)
    return added


add_sinks()
