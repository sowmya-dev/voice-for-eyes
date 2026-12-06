import pytest

from app import tts
from app.clients import HttpClient, SarvamClient


@pytest.fixture(autouse=True)
def fresh_clients():
    """The clients are singletons: no test may leave a double, or a client built on its own event loop, for the next."""
    for client in (SarvamClient, HttpClient):
        client.reset()
    tts.tts_cache.clear()  # kept audio must not carry from one test to the next
    yield
    for client in (SarvamClient, HttpClient):
        client.reset()
