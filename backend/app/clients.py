"""One client per outside service for the life of the app (shared-clients-and-timeouts decision 1).

Each client is a singleton: built on first use, so the app starts with no keys; reused by every request, so a call
after the first opens no new connection; closed at shutdown. Tests swap it with use() and restore it with reset()."""
import httpx

from .config import env


class ServiceClient:
    _instance = None
    _key = None  # the key a client was built with, for clients that need one

    @classmethod
    def get(cls):
        if cls._instance is None:
            cls._instance = cls.build()
        return cls._instance

    @classmethod
    def use(cls, double) -> None:
        cls._instance, cls._key = double, None

    @classmethod
    def reset(cls) -> None:
        cls._instance, cls._key = None, None

    @classmethod
    async def close(cls) -> None:
        client = cls._instance
        cls.reset()
        if client is not None:
            await cls.release(client)

    @classmethod
    def build(cls):
        raise NotImplementedError

    @classmethod
    async def release(cls, client) -> None:
        raise NotImplementedError


class HttpClient(ServiceClient):
    """The shared connection pool: one connection kept per host. Every call gives its own timeout."""

    @classmethod
    def build(cls):
        # Idle connections are dropped after 20 s, so a call is not sent down one the service has already closed.
        return httpx.AsyncClient(timeout=10.0, follow_redirects=True, limits=httpx.Limits(keepalive_expiry=20.0))

    @classmethod
    async def release(cls, client) -> None:
        await client.aclose()


class SarvamClient(ServiceClient):
    """Sarvam's SDK client, on the shared pool. The speech stream is not shared: each session opens its own."""

    @classmethod
    def get(cls, key: str | None = None):
        key = key or env("SARVAM_API_KEY")
        if key and cls._instance is not None and cls._key not in (None, key):
            cls._instance = None  # the key changed (only in tests: .env is read once per container start)
        if cls._instance is None:
            cls._instance, cls._key = cls.build(key), key
        return cls._instance

    @classmethod
    def build(cls, key: str | None = None):
        from sarvamai import AsyncSarvamAI  # imported on first use: it is large

        return AsyncSarvamAI(api_subscription_key=key, httpx_client=HttpClient.get())

    @classmethod
    async def release(cls, client) -> None:
        pass  # its pool is HttpClient's, closed by close_all


class RestService:
    """One outside REST service: its URL and how it takes its key. Calls go through the shared HTTP client."""

    def __init__(self, url: str, auth):
        self.url, self.auth = url, auth

    async def post(self, key: str, body: dict, timeout: float = 10.0):
        return await HttpClient.get().post(self.url, json=body, headers=self.auth(key), timeout=timeout)


async def close_all() -> None:
    for client in (SarvamClient, HttpClient):  # the one that uses the pool goes first
        await client.close()
