"""Limits on spending the keys: calls per minute, and requests only from this app.
The counters (here and in the route modules) and the health table are kept per process: right with the one
uvicorn worker the container runs; with more workers each would count and check for itself."""
import time
from collections import deque
from urllib.parse import urlsplit

CALLS_PER_MINUTE = 30
cloud_calls: deque = deque()


def too_many_calls(calls: deque = cloud_calls, limit: int = CALLS_PER_MINUTE) -> bool:
    now = time.monotonic()
    while calls and now - calls[0] > 60:
        calls.popleft()
    if len(calls) >= limit:
        return True
    calls.append(now)
    return False


def from_this_site(headers) -> bool:
    """True when the browser says the request came from this app, so another website cannot spend the keys."""
    origin = headers.get("origin")
    return bool(origin) and urlsplit(origin).netloc == headers.get("host")
