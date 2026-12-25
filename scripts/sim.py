#!/usr/bin/env python3
"""Balance simulator: bots play many seasons so you can compare strategies.

    python3 scripts/sim.py                      # 200 seeds per strategy
    python3 scripts/sim.py --seeds 1000         # steadier numbers
    python3 scripts/sim.py --set opponents.par.endTier=3.0
    python3 scripts/sim.py --set economy.rerollCost=1 --set economy.startGold=12

`--set` tries a rule change without editing js/rules.js. (valueModel and
tierCutoffs are baked into the data, so change those in rules.js and run
build_data.py instead.)

The game engine is in gac_engine.py. This file is only the bots and the report.
The bots see what a player sees: prices, tiers, this week's projections and
statuses. They never look at results before the games are played.

The numbers describe how *these bots* do. A person who plays better or worse
will see different rates, so compare strategies and rule changes against each
other rather than reading a rate as "how hard the game is".
"""

import argparse
import json
import multiprocessing
from collections import defaultdict
from dataclasses import dataclass

import gac_engine as engine
from rules_js import load_rules


# --- The strategies -----------------------------------------------------------

@dataclass
class Strategy:
    opponent: str   # "best" (most expected league points), "favored" or "underdog"
    betting: str    # "none", "small" (a quarter of the maximum, when favoured) or "max"
    rush_levels: bool  # True: buy XP as fast as possible. False: keep pace with par
    bank: int       # gold held back mid-season to earn interest


STRATEGIES = {
    "balanced":      Strategy(opponent="best",     betting="small", rush_levels=False, bank=20),
    "favored-only":  Strategy(opponent="favored",  betting="none",  rush_levels=False, bank=20),
    "underdog-bets": Strategy(opponent="underdog", betting="max",   rush_levels=False, bank=10),
    "fast-leveler":  Strategy(opponent="best",     betting="small", rush_levels=True,  bank=10),
}
MIXED = "balanced"      # the strategy that is supposed to come out on top
DOMINANCE_GAP = 15      # warn when playoff rates differ by more than this (points)

# How much a player who scores nothing this week is still worth keeping, as a
# share of a typical player of the same tier
LATER_WORTH = {"BYE": 0.95, "D": 0.8, "OUT": 0.6, "IR": 0.15, "FA": 0.0}

MIN_GAIN = 0.5          # projected points an upgrade must add to be worth buying


class Bot:
    def __init__(self, season, strategy):
        self.season = season
        self.strategy = strategy
        self._typical = {}  # (week, tier) -> average projection

    # --- Judging players ------------------------------------------------------

    def typical(self, week, tier):
        key = (week, tier)
        if key not in self._typical:
            points = [p["j"][week - 1] for p in self.season.players
                      if p["c"][week - 1] == tier and p["j"][week - 1] > 0]
            self._typical[key] = sum(points) / len(points) if points else 0
        return self._typical[key]

    def outlook(self, pid, week):
        """Rough points per week from here on (not just this week)."""
        status = self.season.status(pid, week)
        projection = self.season.projection(pid, week)
        if projection > 0 and status != "D":
            return projection
        tier = self.season.tier(pid, week)
        return self.typical(week, tier) * LATER_WORTH.get(status, 0.5) if tier else 0

    def keep_value(self, pid, week):
        return self.outlook(pid, week) + 0.5 * self.season.projection(pid, week)

    def lineup_now(self, roster, state):
        season, week = self.season, state["week"]
        lineup = engine.auto_fill(season, roster, state["level"], week)
        return engine.project_lineup(season, engine.starters_of(lineup), week)["total"]

    def lineup_later(self, roster, state):
        """Strength once the next slot opens, ignoring byes and short injuries."""
        season, week = self.season, state["week"]
        level = min(state["level"] + 1, len(season.rules["levels"]))
        slots = engine.slots_for_level(season, level)
        free = sorted(roster, key=lambda pid: -self.outlook(pid, week))
        total = 0
        # FLEX last, so it takes the best of whoever is left
        for slot in sorted(slots, key=lambda s: s == "FLEX"):
            for pid in free:
                if engine.fits_slot(season, season.position(pid), slot):
                    total += self.outlook(pid, week)
                    free.remove(pid)
                    break
        return total

    def gain(self, pid, state):
        roster = state["roster"]
        with_him = roster + [pid]
        now = self.lineup_now(with_him, state) - self.lineup_now(roster, state)
        later = self.lineup_later(with_him, state) - self.lineup_later(roster, state)
        return 0.5 * now + 0.5 * later

    # --- Decisions ------------------------------------------------------------

    def worst_bench(self, state):
        season, week = self.season, state["week"]
        lineup = engine.auto_fill(season, state["roster"], state["level"], week)
        bench = [pid for pid in state["roster"] if pid not in lineup]
        return min(bench, key=lambda pid: self.keep_value(pid, week), default=None)

    def manage_injuries(self, state):
        season, week = self.season, state["week"]
        if state["ir"] and not season.can_go_on_ir(state["ir"], week):
            if len(state["roster"]) >= season.rules["roster"]["size"]:
                engine.sell(season, state, self.worst_bench(state))
            engine.activate(season, state)
        if not state["ir"]:
            hurt = [pid for pid in state["roster"] if season.can_go_on_ir(pid, week)]
            if hurt:
                engine.to_ir(season, state, max(hurt, key=lambda p: self.keep_value(p, week)))
        for pid in list(state["roster"]):
            if season.status(pid, week) == "FA":
                engine.sell(season, state, pid)

    def target_level(self, state):
        levels = self.season.rules["levels"]
        if self.strategy.rush_levels:
            return len(levels)
        size = len(engine.par_slots(self.season, state["week"]))
        return next(i + 1 for i, level in enumerate(levels) if len(level["slots"]) >= size)

    def buy_levels(self, state):
        cost = self.season.rules["economy"]["buyXpCost"]
        gold_to_keep = 3 if self.strategy.rush_levels else 4
        while state["level"] < self.target_level(state) and state["gold"] >= cost + gold_to_keep:
            engine.buy_xp(self.season, state)

    def reserve(self, state):
        """Gold this bot won't spend on players this week."""
        season, week = self.season, state["week"]
        if week >= season.rules["season"]["regularWeeks"]:
            return 0  # gold is no use after the last week that pays interest
        bank = min(self.strategy.bank, 10 * (week // 3))
        even = next((o for o in state["opponents"] if o["key"] == "even"), None)
        if even:
            lineup = engine.auto_fill(season, state["roster"], state["level"], week)
            trial = dict(state, lineup=lineup)
            if engine.win_chance(season, trial, even)[0] < 0.45:
                bank = max(0, bank - 20)  # falling behind: spend the savings
        return bank

    def buy_best_card(self, state):
        """Buy the shop card that helps most. False if none is worth it."""
        season, week = self.season, state["week"]
        spare = state["gold"] - self.reserve(state)
        # an empty lineup slot is worth breaking the bank for
        if None in engine.auto_fill(season, state["roster"], state["level"], week):
            spare = state["gold"]

        best_slot, best_gain = None, MIN_GAIN
        for slot, pid in enumerate(state["shop"]):
            if pid and season.price(pid, week) <= spare:
                gain = self.gain(pid, state)
                if gain > best_gain:
                    best_slot, best_gain = slot, gain
        if best_slot is None:
            return False

        if len(state["roster"]) >= season.rules["roster"]["size"]:
            engine.sell(season, state, self.worst_bench(state))
        engine.buy(season, state, best_slot)
        return True

    def shop(self, state):
        season = self.season
        playoffs = engine.is_playoff_week(season, state["week"])
        rerolls_left = 10 if playoffs else 2
        cost = season.rules["economy"]["rerollCost"]
        while True:
            if self.buy_best_card(state):
                continue
            if rerolls_left and state["gold"] - cost >= self.reserve(state) + 3:
                engine.reroll(season, state)
                rerolls_left -= 1
                continue
            return

    def choose_opponent(self, state):
        season = self.season
        if engine.is_playoff_week(season, state["week"]):
            return
        if self.strategy.opponent != "best":
            engine.pick(season, state, self.strategy.opponent)
            return

        points = {g["key"]: g["leaguePoints"] for g in season.rules["opponents"]["ghosts"]}
        chances = {o["key"]: engine.win_chance(season, state, o)[0] for o in state["opponents"]}
        need = season.rules["season"]["playoffQualifyPoints"] - state["leaguePoints"]
        last_week = state["week"] == season.rules["season"]["regularWeeks"]
        enough = [key for key in chances if points[key] >= need]
        if last_week and need > 0 and enough:
            key = max(enough, key=chances.get)  # must win: take the likeliest that qualifies
        else:
            key = max(chances, key=lambda k: chances[k] * points[k])
        engine.pick(season, state, key)

    def place_bet(self, state):
        season = self.season
        maximum = engine.max_bet(season, state)
        amount = 0
        if self.strategy.betting == "max":
            amount = maximum
        elif self.strategy.betting == "small" and not engine.is_playoff_week(season, state["week"]):
            opponent = next(o for o in state["opponents"] if o["key"] == state["pick"])
            if engine.win_chance(season, state, opponent)[0] >= 0.55:
                amount = maximum // 4
        engine.set_bet(season, state, amount)

    def play_week(self, state):
        self.manage_injuries(state)
        self.buy_levels(state)
        self.shop(state)
        self.buy_levels(state)  # spare gold may now cover another level
        engine.auto_fill_action(self.season, state)
        self.choose_opponent(state)
        self.place_bet(state)
        engine.play(self.season, state)


def play_season(season, strategy, seed):
    """One whole run. Returns the numbers the report needs."""
    bot = Bot(season, strategy)
    state = engine.new_run(season, seed)
    gold_at_end_of_build = None
    points_at_end_of_build = 0
    while True:
        bot.play_week(state)
        if state["week"] == season.rules["season"]["regularWeeks"]:
            gold_at_end_of_build = state["gold"]
            points_at_end_of_build = state["leaguePoints"]
        if state["outcome"]:
            break
        engine.next_week(season, state)

    return {
        "playoffs": state["outcome"] != "missed",
        "champion": state["outcome"] == "champion",
        "gold": gold_at_end_of_build,
        "points": points_at_end_of_build,
        "wins": state["wins"],
        "level": state["level"],
        "games": [(row["opponent"], row["winPercent"], row["won"]) for row in state["log"]],
    }


# --- Running many seasons on all CPU cores -------------------------------------

_SEASON = None  # loaded once in each worker process


def _start_worker(rules):
    global _SEASON
    _SEASON = engine.Season.load(rules)


def _run_job(job):
    name, seed = job
    return name, play_season(_SEASON, STRATEGIES[name], seed)


def simulate(rules, names, seeds, jobs):
    work = [(name, seed) for name in names for seed in seeds]
    results = defaultdict(list)
    with multiprocessing.Pool(jobs, initializer=_start_worker, initargs=(rules,)) as pool:
        for name, result in pool.imap(_run_job, work, chunksize=4):
            results[name].append(result)
    return results


# --- The report ----------------------------------------------------------------

def mean(values):
    return sum(values) / len(values)


def margin(rate, count):
    """95% margin of error, in points, for a percentage measured over `count` runs."""
    return 196 * ((rate / 100) * (1 - rate / 100) / count) ** 0.5


def report(results, names):
    print(f"\n{'strategy':<15}{'playoffs':>9}{'+/-':>5}{'titles':>8}{'gold wk14':>11}"
          f"{'pts wk14':>10}{'wins':>7}{'level':>7}")
    rates = {}
    for name in names:
        runs = results[name]
        rates[name] = 100 * mean([r["playoffs"] for r in runs])
        print(f"{name:<15}{rates[name]:>8.1f}%"
              f"{margin(rates[name], len(runs)):>5.0f}"
              f"{100 * mean([r['champion'] for r in runs]):>7.1f}%"
              f"{mean([r['gold'] for r in runs]):>11.1f}"
              f"{mean([r['points'] for r in runs]):>10.1f}"
              f"{mean([r['wins'] for r in runs]):>7.1f}"
              f"{mean([r['level'] for r in runs]):>7.1f}")

    # Is the win chance on screen honest? Payouts depend on it.
    games = defaultdict(list)
    for name in names:
        for run in results[name]:
            for key, percent, won in run["games"]:
                games[key].append((percent, won))
    print(f"\nWin chance shown vs. how often the bot actually won\n"
          f"{'opponent':<15}{'shown':>9}{'actual':>8}{'games':>11}")
    for key in ("favored", "even", "underdog", "playoff"):
        if games[key]:
            print(f"{key:<15}{mean([p for p, _ in games[key]]):>8.1f}%"
                  f"{100 * mean([w for _, w in games[key]]):>7.1f}%{len(games[key]):>11}")

    best = max(rates, key=rates.get)
    print()
    for name in names:
        gap = rates[best] - rates[name]
        if gap > DOMINANCE_GAP:
            print(f"WARNING: {best} makes the playoffs {gap:.0f} points more often than {name}.")
    if MIXED in rates and rates[best] - rates[MIXED] > margin(rates[MIXED], len(results[MIXED])):
        print(f"NOTE: {best} beats {MIXED} on playoff rate by more than chance explains; "
              f"mixed play is meant to do best.")
    if all(rates[best] - rate <= DOMINANCE_GAP for rate in rates.values()):
        print(f"No strategy is more than {DOMINANCE_GAP} points ahead on playoff rate.")


# --- Command line ---------------------------------------------------------------

def override(rules, setting):
    """Apply "a.b.0.c=value" to the rules dictionary."""
    path, separator, text = setting.partition("=")
    if not separator:
        raise SystemExit(f"--set needs name=value, got: {setting}")
    *parents, last = path.split(".")
    target = rules
    try:
        for part in parents:
            target = target[int(part)] if isinstance(target, list) else target[part]
        if isinstance(target, list):
            last = int(last)
        target[last]  # the setting must already exist, to catch typos
    except (KeyError, IndexError, ValueError, TypeError):
        raise SystemExit(f"No such rule: {path}")
    target[last] = json.loads(text)
    if path.split(".")[0] in ("valueModel", "tierCutoffs"):
        print(f"NOTE: {path} has no effect here. Edit rules.js and run build_data.py.")


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--seeds", type=int, default=200, help="seasons per strategy")
    parser.add_argument("--start", type=int, default=1, help="first seed")
    parser.add_argument("--strategies", default=",".join(STRATEGIES),
                        help=f"comma-separated, from: {', '.join(STRATEGIES)}")
    parser.add_argument("--set", action="append", default=[], metavar="RULE=VALUE",
                        help="try a rule change, e.g. opponents.par.endTier=3.0")
    parser.add_argument("--jobs", type=int, default=None, help="processes (default: all cores)")
    args = parser.parse_args()

    names = args.strategies.split(",")
    unknown = [name for name in names if name not in STRATEGIES]
    if unknown:
        raise SystemExit(f"Unknown strategy: {', '.join(unknown)}")
    rules = load_rules()
    for setting in args.set:
        override(rules, setting)

    seeds = range(args.start, args.start + args.seeds)
    changes = f", with {' '.join(args.set)}" if args.set else ""
    print(f"{args.seeds} seasons per strategy (seeds {seeds[0]} to {seeds[-1]}){changes}")
    report(simulate(rules, names, seeds, args.jobs), names)


if __name__ == "__main__":
    main()
