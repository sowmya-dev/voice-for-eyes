"""Health checks of Roboflow, Google Cloud Vision and Sarvam: once, in the background, when the container comes up.
A service found down is used as if its key were not set, until the container restarts."""
import asyncio
import base64
import time

import httpx

from .clients import HttpClient, SarvamClient
from .config import env, log, pick, seconds, warned

SERVICES = ("roboflow", "google", "sarvam")
KEYS = {"roboflow": "ROBOFLOW_PRIVATE_API_KEY", "google": "GOOGLE_CLOUD_VISION_API_KEY", "sarvam": "SARVAM_API_KEY"}
POLICIES = {"live": None, "keys": None}  # HEALTH_CHECK_POLICY, or off
DEFAULT_TIMEOUT_S = 10.0
ROBOFLOW_URL = "https://api.roboflow.com/"
# The smallest picture Cloud Vision accepts: one white pixel (1 Vision unit).
BLANK_PNG = base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de"
    "0000000c49444154789c63f8ffff3f0005fe02fe0def46b80000000049454e44ae426082")).decode()

health: dict = {s: {"state": "unchecked"} for s in SERVICES}  # written only by run_checks


def is_down(service: str) -> bool:
    return health[service]["state"] == "down"


def states() -> dict:
    return {s: health[s]["state"] for s in SERVICES}


def timeout_s() -> float:
    return seconds("HEALTH_CHECK_TIMEOUT_S", DEFAULT_TIMEOUT_S)


async def check_roboflow(key: str) -> None:
    # Roboflow takes its key only in the URL, so the URL is never logged (httpx logs warnings only).
    (await HttpClient.get().get(ROBOFLOW_URL, params={"api_key": key})).raise_for_status()


async def check_google(key: str) -> None:
    from .ocr import VISION_URL

    body = {"requests": [{"image": {"content": BLANK_PNG}, "features": [{"type": "TEXT_DETECTION"}]}]}
    (await HttpClient.get().post(VISION_URL, json=body, headers={"X-Goog-Api-Key": key})).raise_for_status()


async def check_sarvam(key: str) -> None:
    await SarvamClient.get(key).text.identify_language(input="hello")


CHECKS = {"roboflow": check_roboflow, "google": check_google, "sarvam": check_sarvam}


async def check(service: str, policy: str, timeout: float) -> dict:
    key = env(KEYS[service])
    if not key:
        return {"state": "not_set"}
    if policy == "keys":
        return {"state": "unchecked"}
    started = time.monotonic()
    try:
        await asyncio.wait_for(CHECKS[service](key), timeout)
        result = {"state": "ok"}
    except asyncio.TimeoutError:
        result = {"state": "down", "code": "timeout"}
    except httpx.HTTPStatusError as error:
        result = {"state": "down", "code": f"http_{error.response.status_code}"}
    except Exception as error:  # any failure means down; the app goes on
        status = getattr(error, "status_code", None)
        result = {"state": "down", "code": f"http_{status}" if status else type(error).__name__}
    return {**result, "ms": round((time.monotonic() - started) * 1000)}


def record(service: str, result: dict, recheck: bool = False) -> None:
    health[service] = result
    line = "health service=%s state=%s code=%s ms=%s" + (" recheck=true" if recheck else "")
    (log.warning if result["state"] == "down" else log.info)(line, service, result["state"], result.get("code", "-"), result.get("ms", "-"))


async def run_checks() -> None:
    """One round. Never raises: the app runs whatever the services do."""
    policy = pick("HEALTH_CHECK_POLICY", POLICIES, "off", "live")
    if policy == "off":
        log.info("health checks off")
        return
    timeout = timeout_s()
    results = await asyncio.gather(*(check(s, policy, timeout) for s in SERVICES))
    for service, result in zip(SERVICES, results):
        record(service, result)
    counts = {state: sum(r["state"] == state for r in results) for state in ("ok", "down", "not_set", "unchecked")}
    log.info("health round policy=%s ok=%d down=%d not_set=%d unchecked=%d", policy, *counts.values())


def recheck_minutes() -> float | None:
    """HEALTH_RECHECK_MINUTES: unset, or not a number above 0, means a service found down stays down until restart."""
    raw = env("HEALTH_RECHECK_MINUTES")
    try:
        if raw and float(raw) > 0:
            return float(raw)
    except ValueError:
        pass
    if raw and ("HEALTH_RECHECK_MINUTES", raw) not in warned:
        warned.add(("HEALTH_RECHECK_MINUTES", raw))
        log.warning("HEALTH_RECHECK_MINUTES=%s is not a number of minutes above 0; services found down stay down", raw)
    return None


async def recheck_loop() -> None:
    """Off unless HEALTH_RECHECK_MINUTES is set. Then, each interval, only the services that are down are checked again."""
    minutes = recheck_minutes()
    if minutes is None or pick("HEALTH_CHECK_POLICY", POLICIES, "off", "live") != "live":
        return
    while True:
        await asyncio.sleep(minutes * 60)
        for service in [s for s in SERVICES if is_down(s)]:
            record(service, await check(service, "live", timeout_s()), recheck=True)
