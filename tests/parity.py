#!/usr/bin/env python3
"""Check that the Python engine (used by the simulator) matches the game.

    python3 tests/parity.py

tests/trace.js plays random moves in the JavaScript engine; this replays the
same moves in scripts/gac_engine.py and compares the state after every one.
Needs `node`, or macOS (which has a JavaScript engine built in).
"""

import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import gac_engine as engine  # noqa: E402  (needs the path set above)

JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"


def javascript_trace():
    if shutil.which("node"):
        command = ["node", "tests/trace.js"]
    elif Path(JSC).exists():
        command = [JSC, "-m", "tests/trace.js"]
    else:
        sys.exit("Need node (or macOS's built-in jsc) to run the JavaScript engine.")
    output = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(output.stdout)


def difference(expected, actual, path="state"):
    """The first place two JSON-like values differ, or None."""
    if isinstance(expected, dict) and isinstance(actual, dict):
        for key in expected:
            found = difference(expected[key], actual.get(key), f"{path}.{key}")
            if found:
                return found
        return None
    if isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            return f"{path}: {len(expected)} items in JavaScript, {len(actual)} in Python"
        for index, (a, b) in enumerate(zip(expected, actual)):
            found = difference(a, b, f"{path}[{index}]")
            if found:
                return found
        return None
    if isinstance(expected, float) or isinstance(actual, float):
        if (isinstance(expected, (int, float)) and isinstance(actual, (int, float))
                and math.isclose(expected, actual, rel_tol=1e-12, abs_tol=1e-12)):
            return None
    elif expected == actual:
        return None
    return f"{path}: JavaScript {expected!r}, Python {actual!r}"


def main():
    season = engine.Season.load()
    moves = weeks = champions = 0
    for run in javascript_trace():
        state = engine.new_run(season, run["seed"])
        found = difference(run["start"], state)
        if found:
            sys.exit(f"FAIL seed {run['seed']}, new run: {found}")

        for number, step in enumerate(run["steps"]):
            if "setLeaguePoints" in step:
                state["leaguePoints"] = step["setLeaguePoints"]
                continue
            action = step["action"]
            try:
                engine.apply_action(season, state, action)
                ok = True
            except engine.GameError:
                ok = False
            where = f"seed {run['seed']}, week {state['week']}, move {number} {action}"
            if ok != step["ok"]:
                sys.exit(f"FAIL {where}: allowed in one engine and not the other")
            found = difference(step["state"], state)
            if found:
                sys.exit(f"FAIL {where}: {found}")
            moves += 1
            weeks += action["type"] == "play" and ok
        champions += state["outcome"] == "champion"

    print(f"Engines match: {moves} moves, {weeks} weeks played, {champions} championships.")


if __name__ == "__main__":
    main()
