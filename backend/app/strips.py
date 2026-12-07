"""/api/vision/fallback: strip detection on Roboflow, a trained model or SAM 3, and the pocket detector adapters."""
from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from . import health
from .config import MAX_IMAGE_CHARS, Engine, env, flow, log, pick, size_of, warned
from .guard import too_many_calls
from .metrics import meter, note

router = APIRouter()

def model_ids() -> list[str]:
    """ROBOFLOW_MODEL_ID, comma-separated, in order. Roboflow needs "workspace/model": an id without a "/"
    gets ROBOFLOW_WORKSPACE_ID in front. One that still has no "/" is left out, with a warning logged once."""
    workspace = env("ROBOFLOW_WORKSPACE_ID").strip("/")
    ids = []
    for model_id in (m.strip() for m in env("ROBOFLOW_MODEL_ID").split(",") if m.strip()):
        if "/" not in model_id and workspace:
            model_id = f"{workspace}/{model_id}"
        if "/" in model_id:
            ids.append(model_id)
        elif ("ROBOFLOW_MODEL_ID", model_id) not in warned:
            warned.add(("ROBOFLOW_MODEL_ID", model_id))
            log.warning("ROBOFLOW_MODEL_ID %s has no workspace and ROBOFLOW_WORKSPACE_ID is not set; it is not used", model_id)
    return ids


def roboflow_problem() -> str | None:
    if not env("ROBOFLOW_PRIVATE_API_KEY"):
        return "key_not_set"
    if health.is_down("roboflow"):
        return "down"
    return None if model_ids() else "not_configured"


def pocket_detector() -> str:
    """POCKET_DETECTOR: roboflow (YOLO models in ROBOFLOW_MODEL_ID) or none."""
    return pick("POCKET_DETECTOR", POCKET_DETECTORS, "none", "roboflow")


class ImageRequest(BaseModel):
    imageJpeg: str = Field(min_length=1, max_length=MAX_IMAGE_CHARS)


# A model that marks every pocket it sees, with a pill or empty. Its count needs no strip outline (decision 22).
POCKET_CLASSES = {"pill_present": "full", "no": "empty"}


def to_strip_result(predictions: list, minimum: float = 0.7) -> dict:
    """Roboflow boxes are centre based. Only the agreed class names count; anything else is ignored.
    With pill_present / no pockets the result also carries the count: the pockets that hold a pill."""
    result: dict = {"strip": None, "full": [], "empty": []}
    pockets = False
    for p in sorted(predictions, key=lambda p: -p.get("confidence", 0)):
        if p.get("confidence", 0) < minimum:
            continue
        box = {"x": p["x"] - p["width"] / 2, "y": p["y"] - p["height"] / 2, "w": p["width"], "h": p["height"]}
        if p["class"] == "medicine_strip" and result["strip"] is None:
            result["strip"] = box
        elif p["class"] in ("full_cavity", "empty_cavity"):
            result["full" if p["class"] == "full_cavity" else "empty"].append(box)
        elif p["class"] in POCKET_CLASSES:
            pockets = True
            result[POCKET_CLASSES[p["class"]]].append(box)
    if pockets:
        result["count"] = len(result["full"])
    return result


def infer_strip(image: str, model_id: str) -> dict:
    from inference_sdk import InferenceHTTPClient  # imported on first use: it is large

    client = InferenceHTTPClient(api_url=env("ROBOFLOW_API_URL", "https://serverless.roboflow.com"),
                                 api_key=env("ROBOFLOW_PRIVATE_API_KEY"))
    reply = client.infer(image, model_id=model_id)
    note(images=1)
    return reply


def class_renames() -> dict:
    """ROBOFLOW_CLASS_MAP="theirs=ours,..." lets a model with other class names be used."""
    pairs = (p.split("=", 1) for p in env("ROBOFLOW_CLASS_MAP").split(",") if "=" in p)
    return {theirs.strip(): ours.strip() for theirs, ours in pairs}


async def detect_strip(image: str) -> dict:
    """Models in ROBOFLOW_MODEL_ID are tried in order; the first that finds full or empty pockets wins."""
    renames = class_renames()
    result: dict = {"error": "unavailable"}
    for model_id in model_ids():
        try:
            reply = await run_in_threadpool(infer_strip, image, model_id)
        except Exception as error:  # one model failing must not stop the next
            log.warning("strip detection failed for one model: %s", type(error).__name__)
            continue
        predictions = [{**p, "class": renames.get(p.get("class"), p.get("class"))} for p in reply.get("predictions", [])]
        result = to_strip_result(predictions)
        if result["full"] or result["empty"]:  # a model with only empty cells still helps (printed total - used)
            break
    return result


# ---------- pills found by name: SAM 3 on Roboflow ----------
SAM3_WORDS = ("pill", "blister pack")
# Measured on 12 hand-counted photos: used pockets and false marks scored at most 0.68, real pills at least 0.76.
SAM3_BAR = 0.7


def sam3_segment(image: str) -> dict:
    from inference_sdk import InferenceHTTPClient  # imported on first use: it is large

    client = InferenceHTTPClient(api_url=env("ROBOFLOW_API_URL", "https://serverless.roboflow.com"),
                                 api_key=env("ROBOFLOW_PRIVATE_API_KEY"))
    reply = client.sam3_concept_segment(image, prompts=[{"type": "text", "text": word} for word in SAM3_WORDS])
    note(images=1)
    return reply


def polygons_of(prediction: dict) -> list:
    """The outline of one SAM 3 prediction: one or more polygons, each a list of [x, y]."""
    return [polygon for polygon in prediction.get("masks") or [] if len(polygon) >= 3]


def inside(point: tuple, polygon: list) -> bool:
    """Ray casting: is the point inside the polygon itself, not just its bounding box?"""
    x, y = point
    hit = False
    for (x1, y1), (x2, y2) in zip(polygon, polygon[1:] + polygon[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def box_of(polygons: list) -> dict:
    xs = [point[0] for polygon in polygons for point in polygon]
    ys = [point[1] for polygon in polygons for point in polygon]
    return {"x": min(xs), "y": min(ys), "w": max(xs) - min(xs), "h": max(ys) - min(ys)}


def sam3_result(reply: dict) -> dict:
    """SAM 3's outlines as the result every pocket detector gives, plus how many strips it outlined.
    A pill counts only inside the one strip outline and at SAM3_BAR or more, so loose pills, pills printed
    on a box and used pockets are left out. With no strip outline, or more than one, nothing is counted."""
    found: dict = {}
    for position, result in enumerate(reply.get("prompt_results") or []):
        index = result.get("prompt_index", position)
        word = (result.get("echo") or {}).get("text") or (SAM3_WORDS[index] if 0 <= index < len(SAM3_WORDS) else None)
        found[word] = result.get("predictions") or []
    strips = [polygons_of(strip) for strip in found.get("blister pack", []) if polygons_of(strip)]
    if len(strips) != 1:
        return {"strip": None, "full": [], "empty": [], "strips": len(strips)}
    full = []
    for pill in found.get("pill", []):
        shape = polygons_of(pill)
        if not shape or pill.get("confidence", 0) < SAM3_BAR:
            continue
        box = box_of(shape)
        centre = (box["x"] + box["w"] / 2, box["y"] + box["h"] / 2)
        if any(inside(centre, polygon) for polygon in strips[0]):
            full.append(box)
    return {"strip": box_of(strips[0]), "full": full, "empty": [], "strips": 1}


async def detect_with_sam3(image: str) -> dict:
    """Pocket detector adapter: a base64 JPEG in, the common result out. Works on any strip, with no trained model."""
    return sam3_result(await run_in_threadpool(sam3_segment, image))


@router.post("/api/vision/fallback")
async def vision_fallback(request: ImageRequest):
    m = meter("roboflow-sam3" if pocket_detector() == "sam3" else "roboflow-model")
    result = await find_pockets(request)
    found = {"strip": result.get("strip") is not None, "full": len(result.get("full", [])), "empty": len(result.get("empty", [])),
             **{k: result[k] for k in ("count", "strips") if k in result}} if "error" not in result else result
    flow("strip", meter=m, detector=pocket_detector(), image_bytes=size_of(request.imageJpeg), **found)
    return result


async def find_pockets(request: ImageRequest) -> dict:
    name = pocket_detector()
    if name == "none":
        return {"error": "off"}
    if problem := POCKET_DETECTORS[name].problem():
        return {"error": problem}
    if too_many_calls():
        return {"error": "rate_limited"}
    try:
        return await POCKET_DETECTORS[name].run(request.imageJpeg)
    except Exception as error:  # the app must keep running whatever the service does
        log.warning("strip detection failed: %s", type(error).__name__)
        return {"error": "unavailable"}


# The pocket detectors. A new engine is one more adapter here, chosen with POCKET_DETECTOR.
POCKET_DETECTORS = {
    "roboflow": Engine(roboflow_problem, detect_strip),
    # Chosen with POCKET_DETECTOR=sam3, never the default: alone it was wrong on 1 of 10 strips (see test_sam3.py).
    "sam3": Engine(lambda: ("down" if health.is_down("roboflow") else None) if env("ROBOFLOW_PRIVATE_API_KEY") else "key_not_set", detect_with_sam3),
}
