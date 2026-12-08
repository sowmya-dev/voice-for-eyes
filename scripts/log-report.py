#!/usr/bin/env python3
"""Turn the backend log into raw.jsonl, app.jsonl, system.log and report.md (flow-metrics, log-streams).

  python3 scripts/log-report.py                  # reads `docker compose logs backend`
  python3 scripts/log-report.py --from-file x.log --since 2026-12-01 --dir ~/logs

The directory is --dir, else LOG_REPORT_DIR from the environment or .env. Files go to <dir>/<date>/.
"""
import argparse
import datetime
import json
import os
import re
import statistics
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LINE = re.compile(r"(?P<at>\d{4}-\d{2}-\d{2}[ T][\d:,.]+)?.*?(?:\[(?P<stream>\w+)\] (?P<call>\S+) )?\bflow=(?P<flow>[\w-]+) (?P<json>\{.*\})\s*$")
APP = re.compile(r"(?P<at>\d{4}-\d{2}-\d{2}[ T][\d:,.]+)?.*?(?:\[app\] (?P<call>\S+) )?\bbrowser (?P<json>\{.*\})\s*$")
UNITS = ("tokens_in", "tokens_out", "characters", "seconds", "images")
CLASSES = ("full", "empty", "count")


def env_value(name: str) -> str | None:
    if os.environ.get(name):
        return os.environ[name]
    try:
        for line in (ROOT / ".env").read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip() == name and value.strip():
                return value.strip().strip("'\"")
    except OSError:
        pass
    return None


def read_lines(path: str | None) -> list[str]:
    if path:
        return Path(path).read_text(errors="replace").splitlines()
    out = subprocess.run(["docker", "compose", "logs", "backend", "--no-log-prefix", "--no-color"],
                         cwd=ROOT, capture_output=True, text=True)
    if out.returncode:
        sys.exit(f"docker compose logs failed: {out.stderr.strip()[:200]}")
    return out.stdout.splitlines()


def parse(lines: list[str], since: str | None) -> list[dict]:
    calls = []
    for text in lines:
        match = LINE.search(text)
        if not match:
            continue
        if since and match["at"] and match["at"][:10] < since:
            continue
        try:
            where = {"stream": match["stream"], "call": match["call"]} if match["stream"] else {}
            calls.append({"at": match["at"], **where, "flow": match["flow"], **json.loads(match["json"])})
        except ValueError:
            continue
    return calls


def by_stream(lines: list[str], since: str | None) -> tuple[list[dict], list[dict], list[str]]:
    """Service calls, the browser's entries and the system lines (log-streams). Lines of other kinds are system."""
    calls, entries, system = parse(lines, since), [], []
    for text in lines:
        if LINE.search(text):
            continue
        match = APP.search(text)
        if match:
            try:
                entries.append({"at": match["at"], "call": match["call"], **json.loads(match["json"])})
            except ValueError:
                pass
        elif text.strip() and not re.search(r"\[(flow|app)\] ", text) and not (since and text[:4].isdigit() and text[:10] < since):
            system.append(text)  # the flow stream's http lines stay in Docker; raw.jsonl holds the calls
    return calls, entries, system


def percentile(values: list[float], p: float) -> int:
    values = sorted(values)
    return round(values[min(len(values) - 1, int(p * len(values)))]) if values else 0


def report(calls: list[dict], day: str) -> str:
    if not calls:
        return f"# Log report {day}\n\nNo metric lines (`flow=`) were found in this log.\n"
    by_flow = defaultdict(list)
    for call in calls:
        by_flow[call["flow"]].append(call)
    out = [f"# Log report {day}", "", f"{len(calls)} calls.", "",
           "| flow | calls | ok % | median ms | p95 ms | errors | units | cost |", "|---|---|---|---|---|---|---|---|"]
    classes = []
    for name, rows in sorted(by_flow.items()):
        ok = sum(1 for r in rows if r.get("outcome", "ok") == "ok")
        times = [r["ms"] for r in rows if isinstance(r.get("ms"), (int, float))]
        errors = defaultdict(int)
        for r in rows:
            if r.get("error"):
                errors[str(r["error"])] += 1
        units = {u: sum(r.get(u, 0) for r in rows) for u in UNITS if any(u in r for r in rows)}
        cost = defaultdict(float)
        sources = set()
        for r in rows:
            if "cost" in r:
                cost[r.get("currency", "?")] += r["cost"]
                sources.add(r.get("cost_source", "?"))
        out.append(f"| {name} | {len(rows)} | {round(100 * ok / len(rows))} | {round(statistics.median(times)) if times else 0} "
                   f"| {percentile(times, 0.95)} | {', '.join(f'{k} x{v}' for k, v in errors.items()) or '-'} "
                   f"| {', '.join(f'{k} {v:g}' for k, v in units.items()) or '-'} "
                   f"| {', '.join(f'{v:.4f} {k}' for k, v in cost.items()) or '-'}{' (' + '/'.join(sorted(sources)) + ')' if sources else ''} |")
        if name == "strip":
            classes.append(rows)
    for rows in classes:
        out += ["", "## Strip results per class", "", "| class | calls with it | total | mean |", "|---|---|---|---|"]
        for c in CLASSES:
            seen = [r[c] for r in rows if isinstance(r.get(c), (int, float))]
            out.append(f"| {c} | {len(seen)} | {sum(seen)} | {sum(seen) / len(seen):.1f} |" if seen else f"| {c} | 0 | - | - |")
    return "\n".join(out) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", help="where to write; default LOG_REPORT_DIR from the environment or .env")
    ap.add_argument("--from-file", help="read this log file instead of docker compose logs")
    ap.add_argument("--since", help="only lines from this date (YYYY-MM-DD)")
    args = ap.parse_args()
    target = args.dir or env_value("LOG_REPORT_DIR")
    if not target:
        sys.exit("No report directory: set LOG_REPORT_DIR in .env or pass --dir.")
    day = datetime.date.today().isoformat()
    folder = Path(target).expanduser() / day
    folder.mkdir(parents=True, exist_ok=True)
    calls, entries, system = by_stream(read_lines(args.from_file), args.since)
    (folder / "raw.jsonl").write_text("".join(json.dumps(c, ensure_ascii=False) + "\n" for c in calls))
    (folder / "app.jsonl").write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in entries))
    (folder / "system.log").write_text("".join(line + "\n" for line in system))
    (folder / "report.md").write_text(report(calls, day))
    print(f"{len(calls)} calls, {len(entries)} browser entries, {len(system)} system lines -> {folder}")


if __name__ == "__main__":
    main()
