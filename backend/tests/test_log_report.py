"""flow-metrics: Log report."""
import importlib.util
import json
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("log_report", Path(__file__).resolve().parents[2] / "scripts" / "log-report.py")
report = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(report)

LOG = "\n".join([
    '2026-12-07 10:00:00,1 INFO flow=tts {"ms": 100, "outcome": "ok", "characters": 50, "cost": 0.15, "currency": "INR", "cost_source": "rate"}',
    '2026-12-07 10:00:01,1 INFO flow=tts {"ms": 300, "outcome": "ok", "characters": 50, "cost": 0.15, "currency": "INR", "cost_source": "rate"}',
    '2026-12-07 10:00:02,1 INFO flow=tts {"ms": 20, "outcome": "error", "error": "rate_limited"}',
    '2026-12-07 10:00:03,1 INFO flow=strip {"ms": 900, "outcome": "ok", "full": 4, "empty": 6, "count": 4}',
    '2026-12-07 10:00:04,1 INFO http POST /api/tts 200 12ms',
])


def run(tmp_path, monkeypatch, *args, env=None):
    log = tmp_path / "in.log"
    log.write_text(LOG)
    monkeypatch.setattr("sys.argv", ["log-report", "--from-file", str(log), *args])
    if env is not None:
        monkeypatch.setenv("LOG_REPORT_DIR", env)
    report.main()
    return next(p for p in tmp_path.rglob("report.md") if p.parent.parent.name != "in")


def test_directory_from_env(tmp_path, monkeypatch):
    monkeypatch.setattr(report, "ROOT", tmp_path)  # no .env here
    out = run(tmp_path, monkeypatch, env=str(tmp_path / "from_env"))
    assert out.parent.parent == tmp_path / "from_env" and out.with_name("raw.jsonl").exists()


def test_directory_chosen_on_the_command_line(tmp_path, monkeypatch):
    monkeypatch.setenv("LOG_REPORT_DIR", str(tmp_path / "from_env"))
    out = run(tmp_path, monkeypatch, "--dir", str(tmp_path / "chosen"))
    assert out.parent.parent == tmp_path / "chosen"


def test_per_flow_table(tmp_path, monkeypatch):
    text = run(tmp_path, monkeypatch, "--dir", str(tmp_path / "d")).read_text()
    row = next(r for r in text.splitlines() if r.startswith("| tts "))
    assert "| 3 | 67 |" in row and "rate_limited x1" in row and "characters 100" in row and "0.3000 INR" in row
    assert "| full | 1 | 4 | 4.0 |" in text
    raw = [json.loads(l) for l in (tmp_path / "d").rglob("raw.jsonl").__next__().read_text().splitlines()]
    assert len(raw) == 4  # the http line is not a metric line


def test_empty_log(tmp_path):
    assert "No metric lines" in report.report([], "2026-12-07")


STREAMS = "\n".join([
    '2026-12-07 10:00:00,1 INFO [flow] speak#12 http POST /api/tts 200 143ms',
    '2026-12-07 10:00:00,2 INFO [flow] speak#12 flow=tts {"ms": 100, "outcome": "ok"}',
    '2026-12-07 10:00:01,1 INFO [system] status#13 http GET /api/status 200 1ms',
    '2026-12-07 10:00:02,1 INFO [app] label@turn3 browser {"stage": "label", "outcome": "ok"}',
])


def test_one_file_per_stream(tmp_path, monkeypatch):
    log = tmp_path / "in.log"
    log.write_text(STREAMS)
    monkeypatch.setattr("sys.argv", ["log-report", "--from-file", str(log), "--dir", str(tmp_path / "d")])
    report.main()
    folder = next((tmp_path / "d").iterdir())
    [call] = [json.loads(l) for l in (folder / "raw.jsonl").read_text().splitlines()]
    assert call["stream"] == "flow" and call["call"] == "speak#12" and call["flow"] == "tts"
    [entry] = [json.loads(l) for l in (folder / "app.jsonl").read_text().splitlines()]
    assert entry["call"] == "label@turn3" and entry["stage"] == "label"
    assert (folder / "system.log").read_text().count("\n") == 1 and "status#13" in (folder / "system.log").read_text()


def test_older_lines_still_read(tmp_path, monkeypatch):
    run(tmp_path, monkeypatch, "--dir", str(tmp_path / "d"))
    raw = [json.loads(l) for l in next((tmp_path / "d").rglob("raw.jsonl")).read_text().splitlines()]
    assert len(raw) == 4 and all("stream" not in r and "call" not in r for r in raw)
