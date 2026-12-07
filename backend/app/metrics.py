"""One call's time and cost (flow-metrics). A route opens a meter; the code that makes the call notes what it used."""
import json
import time
from contextvars import ContextVar
from pathlib import Path

RATES = json.loads(Path(__file__).with_name("rates.json").read_text())
_current: ContextVar = ContextVar("meter", default=None)


class Meter:
    def __init__(self, rate: str):
        self.rate, self.started, self.units, self.reported = rate, time.monotonic(), {}, None

    def fields(self) -> dict:
        """The line's time, units and cost. Cost: the provider's own figure, else units x the rate, else none."""
        out = {"ms": round((time.monotonic() - self.started) * 1000), **self.units}
        rate = RATES.get(self.rate)
        if self.reported is not None:
            return {**out, "cost": self.reported, "currency": (rate or {}).get("currency", "USD"), "cost_source": "reported"}
        if not rate or not self.units:
            return {**out, "cost_source": "none"}
        cost = sum(n * price / per for unit, n in self.units.items() for price, per in [rate["units"].get(unit, [0, 1])])
        return {**out, "cost": round(cost, 6), "currency": rate["currency"],
                "cost_source": "rate_unverified" if rate.get("unverified") else "rate"}


def meter(rate: str) -> Meter:
    """Start timing a call, billed by the rate named `rate` in rates.json."""
    current = Meter(rate)
    _current.set(current)
    return current


def note(cost: float | None = None, **units) -> None:
    """What the call just used: units (tokens_in, tokens_out, characters, seconds, images), or the provider's cost.
    Does nothing outside a meter. A call run in a worker thread reaches the same meter."""
    current = _current.get()
    if current is None:
        return
    for unit, n in units.items():
        if n is not None:
            current.units[unit] = current.units.get(unit, 0) + n
    if cost is not None:
        current.reported = (current.reported or 0) + cost
