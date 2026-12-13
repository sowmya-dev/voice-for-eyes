"""/api/path: the objects Google Cloud Vision finds in one photo of the path ahead (path-objects).
The phone works out distance and side from the boxes; the core decides what is said."""
import asyncio
import time
from collections import deque

from fastapi import APIRouter
from pydantic import BaseModel

from . import health
from .config import env, flow, log, size_of
from .guard import too_many_calls
from .metrics import meter, note
from .ocr import VISION  # the one shared Cloud Vision client, used as it is

router = APIRouter()

PATH_CALLS_PER_MINUTE = 40  # walking mode sends at most one photo every 1.5 s
PATH_CALLS_PER_DAY = 2000
MAX_PATH_IMAGE_CHARS = 1_000_000  # the phone sends 640 px JPEGs of about 70,000 characters
PATH_TIMEOUT_S = 3.0  # a later answer is about where the user was, not where they are
MIN_SCORE = 0.5
MAX_OBJECTS = 20
path_calls: deque = deque()
day = {"date": "", "count": 0}


class PathRequest(BaseModel):
    imageJpeg: str


def calls_per_day() -> int:
    raw = env("PATH_CALLS_PER_DAY")
    return int(raw) if raw.isdigit() else PATH_CALLS_PER_DAY


def over_day_cap() -> bool:
    today = time.strftime("%Y-%m-%d", time.gmtime())
    if day["date"] != today:
        day.update(date=today, count=0)
    if day["count"] >= calls_per_day():
        return True
    day["count"] += 1
    return False


def objects_from(response: dict) -> list[dict]:
    """Cloud Vision's objects as { name, score, box } with the box in fractions of the image, best first."""
    found = []
    for item in response.get("localizedObjectAnnotations") or []:
        score = float(item.get("score") or 0)
        corners = (item.get("boundingPoly") or {}).get("normalizedVertices") or []
        if score < MIN_SCORE or not corners or not item.get("name"):
            continue
        # Cloud Vision leaves out a coordinate that is 0.
        xs = [min(max(float(v.get("x", 0)), 0.0), 1.0) for v in corners]
        ys = [min(max(float(v.get("y", 0)), 0.0), 1.0) for v in corners]
        found.append({"name": item["name"], "score": round(score, 3),
                      "box": {"x": round(min(xs), 4), "y": round(min(ys), 4),
                              "w": round(max(xs) - min(xs), 4), "h": round(max(ys) - min(ys), 4)}})
    return sorted(found, key=lambda o: -o["score"])[:MAX_OBJECTS]


async def find_objects(image: str) -> dict:
    if env("PATH_CHECK").lower() == "off":
        return {"error": "off"}
    key = env("GOOGLE_CLOUD_VISION_API_KEY")
    if not key:
        return {"error": "key_not_set"}
    if len(image) > MAX_PATH_IMAGE_CHARS:
        return {"error": "too_large"}
    if health.is_down("google"):
        return {"error": "down"}
    if too_many_calls(path_calls, PATH_CALLS_PER_MINUTE) or over_day_cap():
        return {"error": "rate_limited"}
    body = {"requests": [{"image": {"content": image}, "features": [{"type": "OBJECT_LOCALIZATION", "maxResults": MAX_OBJECTS}]}]}
    try:
        # httpx's timeout is per phase; wait_for bounds the whole call.
        reply = await asyncio.wait_for(VISION.post(key, body, timeout=PATH_TIMEOUT_S), PATH_TIMEOUT_S)
        note(images=1)
        reply.raise_for_status()
        responses = reply.json().get("responses") or [{}]
    except Exception as error:  # timeouts, network failures and bad replies all mean the same to the phone
        log.warning("path check failed: %s", type(error).__name__)
        return {"error": "unavailable"}
    if responses[0].get("error"):
        log.warning("path check refused: %s", (responses[0]["error"] or {}).get("message", "")[:200])
        return {"error": "unavailable"}
    return {"objects": objects_from(responses[0])}


@router.post("/api/path")
async def path(request: PathRequest):
    m = meter("google-vision-objects")
    result = await find_objects(request.imageJpeg)
    # The photo itself is never logged or kept, only its size.
    flow("path", meter=m, image_bytes=size_of(request.imageJpeg),
         **({"objects": [[o["name"], o["score"]] for o in result["objects"]]} if "objects" in result else result))
    return result
