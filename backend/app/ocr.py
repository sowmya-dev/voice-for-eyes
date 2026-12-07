"""/api/ocr: label text read by Google Cloud Vision, and the text reader adapters."""
import math
from collections import deque

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import health
from .clients import RestService
from .config import MAX_IMAGE_CHARS, Engine, env, flow, log, pick, size_of
from .guard import too_many_calls
from .metrics import meter, note

router = APIRouter()

OCR_CALLS_PER_MINUTE = 20  # each call reads up to 2 frames (2 Cloud Vision units)
ocr_calls: deque = deque()
VISION_TIMEOUT_S = 10
VISION_URL = "https://vision.googleapis.com/v1/images:annotate"
VISION = RestService(VISION_URL, lambda key: {"X-Goog-Api-Key": key})


class OcrRequest(BaseModel):
    images: list[str] = Field(min_length=1, max_length=2)


async def ask_vision(key: str, images: list[str]) -> list[dict]:
    """Document text detection on each image. The key goes in a header, never in a URL."""
    body = {"requests": [{"image": {"content": image}, "features": [{"type": "DOCUMENT_TEXT_DETECTION"}],
                          "imageContext": {"languageHints": ["en"]}} for image in images]}
    reply = await VISION.post(key, body, timeout=VISION_TIMEOUT_S)
    reply.raise_for_status()
    return reply.json().get("responses", [])


def vision_lines(response: dict) -> dict:
    """Cloud Vision symbols joined into lines at its line breaks. Each line keeps an axis-aligned box in image
    pixels (for guidance) and its real letter height, which stays right for text running up the strip."""
    page = ((response.get("fullTextAnnotation") or {}).get("pages") or [{}])[0]
    lines, text, words = [], "", []

    def point(v):
        return (v.get("x", 0), v.get("y", 0))  # Cloud Vision leaves out zero values

    def close():
        nonlocal text, words
        if text.strip() and words:
            corners = [point(v) for w in words for v in w["boundingBox"]["vertices"]]
            xs, ys = [c[0] for c in corners], [c[1] for c in corners]
            heights = sorted(math.dist(point(w["boundingBox"]["vertices"][0]), point(w["boundingBox"]["vertices"][3])) for w in words)
            lines.append({"text": text.strip(), "score": sum(w.get("confidence", 0) for w in words) / len(words),
                          "box": {"x": min(xs), "y": min(ys), "w": max(xs) - min(xs), "h": max(ys) - min(ys)},
                          "size": heights[len(heights) // 2]})
        text, words = "", []

    for block in page.get("blocks", []):
        for paragraph in block.get("paragraphs", []):
            for word in paragraph.get("words", []):
                words.append(word)
                for symbol in word.get("symbols", []):
                    text += symbol.get("text", "")
                    kind = ((symbol.get("property") or {}).get("detectedBreak") or {}).get("type")
                    if kind in ("SPACE", "SURE_SPACE"):
                        text += " "
                    elif kind in ("EOL_SURE_SPACE", "LINE_BREAK", "HYPHEN"):
                        close()
            close()
    return {"width": page.get("width", 0), "height": page.get("height", 0), "lines": lines}


async def read_with_google(images: list[str]) -> list[dict] | None:
    """Text reader adapter: base64 JPEGs in, one page of lines per image out, or None."""
    responses = await ask_vision(env("GOOGLE_CLOUD_VISION_API_KEY"), images)
    note(images=len(images))
    if len(responses) != len(images) or any(r.get("error") for r in responses):
        return None
    return [vision_lines(r) for r in responses]


@router.post("/api/ocr")
async def read_text(request: OcrRequest):
    m = meter("google-vision")
    result = await read_label(request)
    pages = result.get("pages") if isinstance(result, dict) else None
    flow("ocr", meter=m, image_bytes=[size_of(image) for image in request.images],
         **({"lines": [[line["text"] for line in page["lines"]] for page in pages]} if pages else
            result if isinstance(result, dict) else {"error": "too_large"}))
    return result


def configured_reader() -> str:
    """The reader named in TEXT_READER (or the default), whether or not it can run now."""
    return pick("TEXT_READER", TEXT_READERS, "device", "google" if env("GOOGLE_CLOUD_VISION_API_KEY") else "device")


async def read_label(request: OcrRequest):
    name = configured_reader()
    if name == "device":
        return {"error": "off"}  # the browser reads the label itself
    if problem := TEXT_READERS[name].problem():
        return {"error": problem}
    if any(len(image) > MAX_IMAGE_CHARS for image in request.images):
        return JSONResponse({"error": "too_large"}, status_code=413)
    if too_many_calls(ocr_calls, OCR_CALLS_PER_MINUTE):
        return {"error": "rate_limited"}
    try:
        pages = await TEXT_READERS[name].run(request.images)
    except Exception as error:  # the browser reads the label on the device instead
        log.warning("cloud text reading failed: %s", type(error).__name__)
        return {"error": "unavailable"}
    return {"pages": pages} if pages else {"error": "unavailable"}


def text_reader() -> str:
    """TEXT_READER: google (Cloud Vision on the server) or device (PaddleOCR in the browser), as actually usable."""
    name = configured_reader()
    return name if name == "device" or TEXT_READERS[name].problem() is None else "device"


# The text readers. A new engine is one more adapter here, chosen with TEXT_READER.
TEXT_READERS = {"google": Engine(lambda: ("down" if health.is_down("google") else None) if env("GOOGLE_CLOUD_VISION_API_KEY") else "key_not_set",
                                 read_with_google)}
