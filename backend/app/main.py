"""The app server. It holds the keys; the browser never sees them. It starts with no keys at all.

/ws/stt              relays microphone audio to Sarvam realtime speech-to-text
/api/tts             speaks a reply with Sarvam text-to-speech
/api/cloud           surroundings and general questions through OpenRouter free models
/api/vision/fallback strip detection on Roboflow: a trained model when its id is configured, or SAM 3 when chosen
/api/agent           conversation with Sarvam's model: understands an utterance (decide) or words a reply (word)
/api/ocr             label text read by Google Cloud Vision
/api/path            objects in a photo of the path ahead, found by Google Cloud Vision
/api/log             the browser's log entries, written to the Docker log

Each route lives in its own module (speech, tts, cloud, strips, agent, ocr, logs); this file wires them together.
Health checks of Roboflow, Google Cloud Vision and Sarvam run once in the background at start-up (health.py).
"""
import asyncio
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from . import agent, cloud, health, logs, ocr, path, speech, strips, tts
from .clients import close_all
from .config import begin_call, env, flow_log, log
from .agent import conversation
from .guard import from_another_site
from .ocr import text_reader
from .strips import POCKET_DETECTORS, pocket_detector



@asynccontextmanager
async def lifespan(_app):
    # Once per container start, in the background: the app answers at once, whatever the services do.
    tasks = [asyncio.create_task(health.run_checks()), asyncio.create_task(health.recheck_loop())]
    yield
    for task in tasks:
        task.cancel()
    await close_all()


app = FastAPI(title="Voice for Eyes", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
for module in (tts, cloud, agent, ocr, strips, speech, logs, path):
    app.include_router(module.router)


@app.get("/api/status")
def status():
    detector = pocket_detector()
    return {"voice": bool(env("SARVAM_API_KEY")) and not health.is_down("sarvam"), "cloud": bool(env("OPENROUTER_API_KEY")),
            "visionFallback": detector != "none" and POCKET_DETECTORS[detector].problem() is None, "textReader": text_reader(),
            "agent": conversation() == "sarvam", "health": health.states(),
            # Whether each key is set, never its value: the browser names a step that runs without its key.
            "keys": {service: bool(env(name)) for service, name in {**health.KEYS, "openrouter": "OPENROUTER_API_KEY"}.items()},
            # The key tablet counting needs follows the detector (missing-key-banner): sam3 and the Roboflow model use Roboflow's.
            "countKey": "openrouter" if detector == "vlm" else "roboflow"}


@app.get("/api/cloud/status")
def cloud_status():
    return {"keyConfigured": bool(env("OPENROUTER_API_KEY"))}


# Each /api path: the name its calls go by and the stream its http line is in (log-streams). Others are system, unnamed.
CALLS = {"/api/tts": ("speak", flow_log), "/api/cloud": ("ask-cloud", flow_log), "/api/agent": ("agent", flow_log),
         "/api/ocr": ("read-text", flow_log), "/api/path": ("find-objects", flow_log), "/api/vision/fallback": ("find-pockets", flow_log),
         "/api/status": ("status", log), "/api/cloud/status": ("cloud-status", log), "/api/log": ("browser-log", log)}


@app.middleware("http")
async def refuse_other_websites(request, call_next):
    # Browsers send an Origin header with cross-site POSTs.
    if request.method == "POST" and from_another_site(request.headers):
        return JSONResponse({"error": "forbidden"}, status_code=403)
    return await call_next(request)


@app.middleware("http")
async def log_requests(request, call_next):
    # Added last, so it runs first: every /api request gets one line, refused ones included.
    started = time.monotonic()
    path = request.url.path
    name, stream = CALLS.get(path, ("-", log))
    if path.startswith("/api/"):
        begin_call(name)
    response = await call_next(request)
    if path.startswith("/api/"):
        stream.info("http %s %s %s %dms", request.method, path, response.status_code, (time.monotonic() - started) * 1000)
    return response
