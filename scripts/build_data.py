#!/usr/bin/env python3
"""Build data/players_2025.json and data/schedule_2025.json.

    python3 scripts/build_data.py              # download (once) and build
    python3 scripts/build_data.py --refresh    # download everything again

Standard library only. Downloads are cached in .data-cache/ (git-ignored), so
rebuilding after a change to js/rules.js takes a few seconds and works offline.

Sources
    nflverse      weekly player stats (2024, 2025), injuries, weekly rosters
    dynastyprocess  player id table, to match ADP names to nflverse ids
    Fantasy Football Calculator  2025 preseason 12-team PPR ADP
"""

import argparse
import csv
import json
import re
import sys
import urllib.request
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
REPO_DIR = SCRIPTS_DIR.parent
sys.path.insert(0, str(SCRIPTS_DIR))  # so rules_js imports under `python3 -I` too

from rules_js import load_rules  # noqa: E402

NFLVERSE = "https://github.com/nflverse/nflverse-data/releases/download"
SOURCES = {
    "stats_player_week_2025.csv": f"{NFLVERSE}/stats_player/stats_player_week_2025.csv",
    "stats_player_week_2024.csv": f"{NFLVERSE}/stats_player/stats_player_week_2024.csv",
    "injuries_2025.csv": f"{NFLVERSE}/injuries/injuries_2025.csv",
    "roster_weekly_2025.csv": f"{NFLVERSE}/weekly_rosters/roster_weekly_2025.csv",
    "db_playerids.csv": "https://github.com/dynastyprocess/data/raw/master/files/db_playerids.csv",
}
ADP_API_URL = "https://fantasyfootballcalculator.com/api/v1/adp/ppr?teams=12&year=2025"
ADP_PAGE_URL = "https://fantasyfootballcalculator.com/adp/ppr/12-team/all/2025"
ADP_MANUAL_CSV = SCRIPTS_DIR / "adp_2025.csv"  # columns: name,pos,team,adp
USER_AGENT = "gridiron-data-build/1.0"

POSITIONS = ["QB", "RB", "WR", "TE"]

# Other sources' team codes -> nflverse team codes
TEAM_ALIASES = {
    "LAR": "LA", "JAC": "JAX", "KCC": "KC", "SFO": "SF", "GBP": "GB",
    "LVR": "LV", "NOS": "NO", "NEP": "NE", "TBB": "TB",
}
# Names that differ between ADP and nflverse (both in normalised form)
NAME_ALIASES = {
    "hollywood brown": "marquise brown",
}

INJURY_CODES = {"Out": "OUT", "Doubtful": "D", "Questionable": "Q"}
INJURY_SEVERITY = {"": 0, "Q": 1, "D": 2, "OUT": 3}


# ----------------------------------------------------------------------------
# Small helpers
# ----------------------------------------------------------------------------
def fetch(url, path, refresh):
    """Download url to path unless it is already cached."""
    if path.exists() and not refresh:
        return path
    print(f"  downloading {url}")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=180) as response:
        data = response.read()
    partial = path.with_suffix(path.suffix + ".part")
    partial.write_bytes(data)
    partial.replace(path)
    return path


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as handle:
        yield from csv.DictReader(handle)


def team_code(team):
    return TEAM_ALIASES.get(team, team)


def normalize_name(name):
    """'Kenneth Walker III' -> 'kenneth walker', "Ja'Marr" -> 'jamarr'."""
    name = name.lower().replace(".", "").replace("'", "").replace("\u2019", "")
    name = name.replace("-", " ")
    words = [w for w in name.split() if w not in ("jr", "sr", "ii", "iii", "iv", "v")]
    joined = " ".join(words)
    return NAME_ALIASES.get(joined, joined)


def to_float(text):
    return float(text) if text not in (None, "", "NA") else 0.0


# ----------------------------------------------------------------------------
# Loading
# ----------------------------------------------------------------------------
def load_stats_2025(path, total_weeks):
    """Points, team and position by player and week, plus the schedule."""
    points, stat_team, names, positions = {}, {}, {}, {}
    schedule = {}  # team -> {week: "vs XXX" / "@ XXX"}
    for row in read_csv(path):
        if row["season_type"] != "REG":
            continue
        week = int(row["week"])
        if week > total_weeks:
            continue
        away, home = row["game_id"].split("_")[2:4]
        schedule.setdefault(home, {})[week] = f"vs {away}"
        schedule.setdefault(away, {})[week] = f"@ {home}"

        pid = row["player_id"]
        points[(pid, week)] = round(to_float(row["fantasy_points_ppr"]), 2)
        stat_team[(pid, week)] = row["team"]
        names[pid] = row["player_display_name"]
        positions.setdefault(pid, Counter())[row["position"]] += 1
    positions = {pid: c.most_common(1)[0][0] for pid, c in positions.items()}
    return points, stat_team, names, positions, schedule


def load_stats_2024(path):
    """pid -> (points per game, games played, position)."""
    totals = {}
    for row in read_csv(path):
        if row["season_type"] != "REG":
            continue
        entry = totals.setdefault(row["player_id"], [0.0, 0, row["position"]])
        entry[0] += to_float(row["fantasy_points_ppr"])
        entry[1] += 1
    return {pid: (pts / games, games, pos) for pid, (pts, games, pos) in totals.items()}


def load_injuries(path):
    """(pid, week) -> 'OUT' | 'D' | 'Q'."""
    report = {}
    for row in read_csv(path):
        if row["season_type"] != "REG":
            continue
        code = INJURY_CODES.get(row["report_status"], "")
        key = (row["gsis_id"], int(row["week"]))
        if INJURY_SEVERITY[code] > INJURY_SEVERITY[report.get(key, "")]:
            report[key] = code
    return report


def load_rosters(path):
    """(pid, week) -> (team, roster status), plus name/position/team per player."""
    weekly, people = {}, {}
    for row in read_csv(path):
        if row["game_type"] != "REG" or not row["gsis_id"]:
            continue
        pid = row["gsis_id"]
        weekly[(pid, int(row["week"]))] = (row["team"], row["status"])
        person = people.setdefault(pid, {"names": set(), "position": row["position"], "teams": set()})
        person["names"].add(normalize_name(row["full_name"]))
        if row.get("football_name"):
            person["names"].add(normalize_name(f"{row['football_name']} {row['last_name']}"))
        person["teams"].add(row["team"])
    return weekly, people


# ----------------------------------------------------------------------------
# ADP: JSON API, then the web page, then a hand-made CSV
# ----------------------------------------------------------------------------
class _AdpTable(HTMLParser):
    """Collect the text of every cell in the page's <table class="... adp">."""

    def __init__(self):
        super().__init__()
        self.rows, self.row, self.cell, self.inside = [], None, None, False

    def handle_starttag(self, tag, attrs):
        if tag == "table" and "adp" in (dict(attrs).get("class") or "").split():
            self.inside = True
        elif self.inside and tag == "tr":
            self.row = []
        elif self.inside and tag in ("td", "th") and self.row is not None:
            self.cell = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag == "table":
            self.inside = False
        elif self.inside and tag in ("td", "th") and self.cell is not None:
            self.row.append("".join(self.cell).strip())
            self.cell = None
        elif self.inside and tag == "tr" and self.row:
            self.rows.append(self.row)
            self.row = None


def adp_from_api(cache, refresh):
    data = json.loads(fetch(ADP_API_URL, cache / "adp_api.json", refresh).read_text("utf-8"))
    return [
        {"name": p["name"], "pos": p["position"], "team": p["team"], "adp": float(p["adp"])}
        for p in data["players"]
    ]


def adp_from_page(cache, refresh):
    parser = _AdpTable()
    parser.feed(fetch(ADP_PAGE_URL, cache / "adp_page.html", refresh).read_text("utf-8"))
    header = parser.rows[0]
    col = {title: header.index(title) for title in ("Name", "Pos", "Team", "Overall")}
    return [
        {"name": r[col["Name"]], "pos": r[col["Pos"]], "team": r[col["Team"]],
         "adp": float(r[col["Overall"]])}
        for r in parser.rows[1:]
    ]


def adp_from_csv():
    return [
        {"name": r["name"], "pos": r["pos"], "team": r["team"], "adp": float(r["adp"])}
        for r in read_csv(ADP_MANUAL_CSV)
    ]


def load_adp(cache, refresh):
    attempts = [
        ("Fantasy Football Calculator JSON API", lambda: adp_from_api(cache, refresh)),
        ("Fantasy Football Calculator web page", lambda: adp_from_page(cache, refresh)),
        (str(ADP_MANUAL_CSV), adp_from_csv),
    ]
    for label, attempt in attempts:
        try:
            entries = [e for e in attempt() if e["pos"] in POSITIONS]
            if len(entries) < 100:
                raise ValueError(f"only {len(entries)} players")
        except Exception as error:  # any failure means "try the next source"
            print(f"  ADP: {label} failed ({error})")
            continue
        print(f"  ADP: {len(entries)} QB/RB/WR/TE from {label}")
        return sorted(entries, key=lambda e: e["adp"]), label
    sys.exit(f"No ADP available. Save one by hand as {ADP_MANUAL_CSV} (name,pos,team,adp).")


def match_adp(entries, id_table_path, roster_people, played_ids):
    """Give each ADP entry an nflverse (gsis) id.

    1. name + position in the dynastyprocess id table
    2. name + position (+ team) in the 2025 weekly rosters
    """
    known = set(roster_people) | played_ids

    by_table = {}
    for row in read_csv(id_table_path):
        pid = row["gsis_id"]
        if pid in ("", "NA") or pid not in known:
            continue
        for name in {row["merge_name"], row["name"]}:
            key = (normalize_name(name), row["position"])
            by_table.setdefault(key, {})[pid] = team_code(row["team"])

    by_roster = {}
    for pid, person in roster_people.items():
        for name in person["names"]:
            by_roster.setdefault((name, person["position"]), {})[pid] = person["teams"]

    matched, unmatched = {}, []
    for entry in entries:
        key = (normalize_name(entry["name"]), entry["pos"])
        team = team_code(entry["team"])

        candidates = list(by_table.get(key, {}))
        if len(candidates) > 1:
            candidates = [p for p in candidates if by_table[key][p] == team] or candidates
        if len(candidates) != 1:
            candidates = list(by_roster.get(key, {}))
            if len(candidates) > 1:
                candidates = [p for p in candidates if team in by_roster[key][p]] or candidates

        if len(candidates) == 1 and candidates[0] not in matched:
            matched[candidates[0]] = entry
        else:
            unmatched.append(entry)
    return matched, unmatched


def positional_ranks(entries):
    """Set entry['posRank'] (RB12, WR30 ...) from overall ADP order."""
    counts = Counter()
    for entry in entries:  # already sorted by ADP
        counts[entry["pos"]] += 1
        entry["posRank"] = counts[entry["pos"]]


# ----------------------------------------------------------------------------
# The value model (all constants come from js/rules.js)
# ----------------------------------------------------------------------------
def expected_ppg_curve(stats_2024, position, rules):
    """Smoothed 2024 points-per-game by positional rank; index 0 is rank 1."""
    model = rules["valueModel"]
    ppg = sorted(
        (p for p, games, pos in stats_2024.values()
         if pos == position and games >= model["curveMinGames"]),
        reverse=True,
    )
    half = model["curveSmoothingWindow"] // 2
    curve = []
    for i in range(len(ppg)):
        window = ppg[max(0, i - half): i + half + 1]
        curve.append(sum(window) / len(window))
    return curve


def curve_at(curve, rank):
    return curve[min(rank, len(curve)) - 1]


def tier_for_rank(rank, cutoffs):
    """cutoffs = last rank for tier 5, 4, 3, 2, 1."""
    for index, last_rank in enumerate(cutoffs):
        if rank <= last_rank:
            return 5 - index
    return 0


def player_prior(pid, position, adp_entry, curves, stats_2024, rules):
    if adp_entry:
        return curve_at(curves[position], adp_entry["posRank"])
    replacement = curve_at(curves[position], rules["tierCutoffs"][position][-1])
    if pid in stats_2024:
        return min(replacement, stats_2024[pid][0])
    return replacement


def weekly_values(pid, prior, points, total_weeks, rules):
    """Bayesian blend for weeks 1..17, and games played before each week."""
    k = rules["valueModel"]["priorWeight"]
    values, games_before = [], []
    total, games = 0.0, 0
    for week in range(1, total_weeks + 1):
        values.append((k * prior + total) / (k + games))
        games_before.append(games)
        if (pid, week) in points:  # only games actually played count
            total += points[(pid, week)]
            games += 1
    return values, games_before


def weekly_teams_and_statuses(pid, adp_entry, rosters, stat_team, injuries, playing, total_weeks):
    """Team and status for each week, using only what was known beforehand."""
    teams, statuses = [], []
    fallback = None
    for week in range(1, total_weeks + 1):
        row = rosters.get((pid, week))
        if row:
            fallback = row[0]
            break
    if fallback is None:
        fallback = team_code(adp_entry["team"]) if adp_entry else None

    team, roster_status = fallback, None
    for week in range(1, total_weeks + 1):
        if (pid, week) in rosters:
            team, roster_status = rosters[(pid, week)]
        elif (pid, week) in stat_team:
            team, roster_status = stat_team[(pid, week)], "ACT"
        elif team in playing[week]:
            roster_status = None  # his old team plays and he isn't listed
        # otherwise his team is on bye: carry last week's status forward

        if roster_status == "RES":
            status = "IR"
        elif roster_status in (None, "CUT", "RET"):
            status = "FA"
        elif team not in playing[week]:
            status = "BYE"
        else:
            status = injuries.get((pid, week), "")
        teams.append(team or "FA")
        statuses.append(status)
    return teams, statuses


def assign_tiers(players, rules, total_weeks):
    """Price tier per week: rank by value within position."""
    model = rules["valueModel"]
    raw_jumps = []  # early-season moves bigger than the cap, before capping
    for p in players:
        p["c"] = [0] * total_weeks
        p["raw_c"] = [0] * total_weeks

    for week in range(total_weeks):  # 0-based
        for position in POSITIONS:
            pool = [
                p for p in players
                if p["p"] == position
                and (p["adpRank"] or not model["noAdpNeedsGameForShop"] or p["games_before"][week])
            ]
            pool.sort(key=lambda p: (-p["values"][week], p["adpRank"] or 999, p["id"]))
            for rank, p in enumerate(pool, 1):
                p["raw_c"][week] = tier_for_rank(rank, rules["tierCutoffs"][position])
                p["c"][week] = p["raw_c"][week]

        if 1 <= week <= model["earlyWeeks"]:
            step = model["maxEarlyTierStep"]
            for p in players:
                previous = p["c"][week - 1]
                if abs(p["raw_c"][week] - previous) > step:
                    raw_jumps.append((week + 1, p["n"], p["p"], previous, p["raw_c"][week]))
                p["c"][week] = max(previous - step, min(previous + step, p["c"][week]))
    return raw_jumps


# ----------------------------------------------------------------------------
# Validation report
# ----------------------------------------------------------------------------
def print_report(players, raw_jumps, unmatched, rules):
    def adp_tier(p):
        return tier_for_rank(p["adpRank"], rules["tierCutoffs"][p["p"]])

    print("\n=== WEEK 1 VALUE AUDIT (price tier next to ADP) ===")
    for position, how_many in (("RB", 24), ("WR", 24), ("QB", 12), ("TE", 12)):
        pool = [p for p in players if p["p"] == position and p["c"][0]]
        pool.sort(key=lambda p: (-p["c"][0], -p["values"][0], p["adpRank"] or 999))
        print(f"\nTop {how_many} {position}")
        print(f"  {'#':>2}  {'Player':24} {'Tier':>4} {'ADP tier':>8} {'ADP':>6} {'Pos ADP':>8} {'Proj':>6}  Status")
        for number, p in enumerate(pool[:how_many], 1):
            tier_from_adp = adp_tier(p) if p["adpRank"] else 0
            flag = "  <-- FLAG" if abs(p["c"][0] - tier_from_adp) >= 2 else ""
            overall = f"{p['adpOverall']:.1f}" if p["adpRank"] else "-"
            pos_rank = f"{position}{p['adpRank']}" if p["adpRank"] else "-"
            print(f"  {number:>2}  {p['n']:24} {p['c'][0]:>4} {tier_from_adp:>8} {overall:>6} "
                  f"{pos_rank:>8} {p['j'][0]:>6.1f}  {p['s'][0]}{flag}")

    flagged = [p for p in players if p["adpRank"] and abs(p["c"][0] - adp_tier(p)) >= 2]
    print(f"\nPlayers whose week 1 tier is 2+ from their ADP tier: {len(flagged)}")
    for p in flagged:
        print(f"  {p['n']} ({p['p']}{p['adpRank']}): tier {p['c'][0]} vs ADP tier {adp_tier(p)}")

    print("\n=== SANITY CHECKS ===")
    by_name = {p["n"]: p for p in players}
    for name in ("Christian McCaffrey", "Ashton Jeanty", "Tetairoa McMillan", "Emeka Egbuka"):
        p = by_name.get(name)
        if p:
            print(f"  {name:22} tiers weeks 1-4: {p['c'][:4]}   week 1 projection {p['j'][0]:.1f}")
        else:
            print(f"  {name:22} MISSING")

    early = rules["valueModel"]["earlyWeeks"]
    over = sum(
        1 for p in players for w in range(1, early + 1)
        if abs(p["c"][w] - p["c"][w - 1]) > rules["valueModel"]["maxEarlyTierStep"]
    )
    print(f"  Tier moves bigger than the cap in weeks 2-{early + 1}: {over} after capping, "
          f"{len(raw_jumps)} before")
    for week, name, position, was, would_be in raw_jumps:
        print(f"    capped: week {week} {name} ({position}) tier {was} -> {would_be}")

    print(f"\n=== ADP players with no nflverse id: {len(unmatched)} ===")
    for entry in unmatched:
        print(f"  {entry['name']} ({entry['pos']}, {entry['team']}, ADP {entry['adp']})")


# ----------------------------------------------------------------------------
# Main
# ----------------------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--cache-dir", type=Path, default=REPO_DIR / ".data-cache")
    parser.add_argument("--out-dir", type=Path, default=REPO_DIR / "data")
    parser.add_argument("--refresh", action="store_true", help="re-download all sources")
    args = parser.parse_args()

    rules = load_rules()
    total_weeks = rules["season"]["totalWeeks"]
    cache = args.cache_dir
    cache.mkdir(parents=True, exist_ok=True)
    args.out_dir.mkdir(parents=True, exist_ok=True)

    print("Loading sources")
    files = {name: fetch(url, cache / name, args.refresh) for name, url in SOURCES.items()}
    points, stat_team, stat_names, stat_positions, schedule = load_stats_2025(
        files["stats_player_week_2025.csv"], total_weeks)
    stats_2024 = load_stats_2024(files["stats_player_week_2024.csv"])
    injuries = load_injuries(files["injuries_2025.csv"])
    rosters, roster_people = load_rosters(files["roster_weekly_2025.csv"])
    adp_entries, adp_source = load_adp(cache, args.refresh)
    positional_ranks(adp_entries)

    played_ids = {pid for pid, _ in points}
    adp_by_id, unmatched = match_adp(adp_entries, files["db_playerids.csv"], roster_people, played_ids)

    playing = {w: {team for team, games in schedule.items() if w in games}
               for w in range(1, total_weeks + 1)}
    curves = {pos: expected_ppg_curve(stats_2024, pos, rules) for pos in POSITIONS}

    print("Valuing players")
    fantasy_ids = set(adp_by_id) | {pid for pid in played_ids if stat_positions[pid] in POSITIONS}
    players = []
    for pid in sorted(fantasy_ids):
        entry = adp_by_id.get(pid)
        position = entry["pos"] if entry else stat_positions[pid]
        name = stat_names.get(pid) or entry["name"]
        prior = player_prior(pid, position, entry, curves, stats_2024, rules)
        values, games_before = weekly_values(pid, prior, points, total_weeks, rules)
        teams, statuses = weekly_teams_and_statuses(
            pid, entry, rosters, stat_team, injuries, playing, total_weeks)
        multipliers = rules["valueModel"]["statusMultipliers"]
        players.append({
            "id": pid,
            "n": name,
            "p": position,
            "adpRank": entry["posRank"] if entry else None,
            "adpOverall": entry["adp"] if entry else None,
            "t": teams,
            "s": statuses,
            "j": [round(v * multipliers.get(s, 1), 2) for v, s in zip(values, statuses)],
            "a": [points.get((pid, w)) for w in range(1, total_weeks + 1)],  # None = did not play
            "values": values,
            "games_before": games_before,
        })

    raw_jumps = assign_tiers(players, rules, total_weeks)

    # Keep the file small: drop players who can never be bought (so never owned)
    keep = [p for p in players if any(p["c"])]
    fields = ("id", "n", "p", "adpRank", "t", "s", "j", "c", "a")
    model_stamp = {"valueModel": rules["valueModel"], "tierCutoffs": rules["tierCutoffs"]}
    output = {
        "meta": {"season": 2025, "adpSource": adp_source, "model": model_stamp},
        "players": [{key: p[key] for key in fields} for p in keep],
    }
    teams_out = {
        team: [schedule[team].get(w, "BYE") for w in range(1, total_weeks + 1)]
        for team in sorted(schedule)
    }

    players_path = args.out_dir / "players_2025.json"
    schedule_path = args.out_dir / "schedule_2025.json"
    players_path.write_text(json.dumps(output, separators=(",", ":")) + "\n", "utf-8")
    schedule_path.write_text(json.dumps(teams_out, separators=(",", ":")) + "\n", "utf-8")

    print_report(players, raw_jumps, unmatched, rules)
    print(f"\nWrote {players_path} ({players_path.stat().st_size // 1024} KB, {len(keep)} players)")
    print(f"Wrote {schedule_path}")


if __name__ == "__main__":
    main()
