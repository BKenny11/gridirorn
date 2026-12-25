"""A Python copy of the game engine in js/engine/, used by the balance simulator.

It reads the same js/rules.js and the same data files, so changing a number
there changes the simulator too. If you change how the game *works* in
js/engine/, make the same change here, then check the two still agree:

    python3 tests/parity.py

The sections below follow the JavaScript files one for one, with the same names
in snake_case. The only difference in style: actions here edit the state in
place (the JavaScript returns a new copy), because the simulator has no screen
to redraw.
"""

import json
import math
from pathlib import Path

from rules_js import load_rules

ROOT = Path(__file__).resolve().parent.parent


class GameError(Exception):
    """An action the rules don't allow."""


# --- engine/rng.js ------------------------------------------------------------

MASK = 0xFFFFFFFF  # keep the arithmetic to 32 bits, as JavaScript does


class Rng:
    """mulberry32. The whole generator state is one 32-bit integer."""

    def __init__(self, state):
        self.state = state & MASK

    def next(self):
        """0 <= result < 1"""
        self.state = (self.state + 0x6D2B79F5) & MASK
        t = self.state
        t = ((t ^ (t >> 15)) * (t | 1)) & MASK
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & MASK)) & MASK
        return ((t ^ (t >> 14)) & MASK) / 4294967296

    def int(self, limit):
        return math.floor(self.next() * limit)

    def pick(self, items):
        return items[math.floor(self.next() * len(items))]


# --- engine/players.js --------------------------------------------------------

class Season:
    """The rules plus the NFL data. Weeks are numbered 1..17 everywhere."""

    def __init__(self, rules, players_data, schedule):
        self.rules = rules
        self.players = players_data["players"]
        self.by_id = {player["id"]: player for player in self.players}
        self.schedule = schedule
        self.division_by_team = {
            team: division
            for division, teams in rules["divisions"].items()
            for team in teams
        }

    @classmethod
    def load(cls, rules=None, root=ROOT):
        data = Path(root) / "data"
        return cls(
            rules or load_rules(),
            json.loads((data / "players_2025.json").read_text(encoding="utf-8")),
            json.loads((data / "schedule_2025.json").read_text(encoding="utf-8")),
        )

    def name(self, pid):
        return self.by_id[pid]["n"]

    def position(self, pid):
        return self.by_id[pid]["p"]

    def team(self, pid, week):
        return self.by_id[pid]["t"][week - 1]

    def status(self, pid, week):
        return self.by_id[pid]["s"][week - 1]

    def projection(self, pid, week):
        return self.by_id[pid]["j"][week - 1]

    def tier(self, pid, week):
        return self.by_id[pid]["c"][week - 1]

    def actual(self, pid, week):
        """Real PPR points that week, or None if the player did not play."""
        return self.by_id[pid]["a"][week - 1]

    # Prices

    def full_price(self, pid, week):
        return max(self.rules["economy"]["minPrice"], self.tier(pid, week))

    def price(self, pid, week):
        economy = self.rules["economy"]
        injured = self.status(pid, week) in economy["discountStatuses"]
        discount = economy["injuryDiscount"] if injured else 0
        return max(economy["minPrice"], self.full_price(pid, week) - discount)

    def sell_value(self, pid, week):
        economy = self.rules["economy"]
        return max(economy["minSellValue"], self.price(pid, week) - economy["sellPenalty"])

    def can_go_on_ir(self, pid, week):
        return self.status(pid, week) in self.rules["roster"]["irStatuses"]


# --- engine/lineup.js ---------------------------------------------------------

def slots_for_level(season, level):
    return season.rules["levels"][level - 1]["slots"]


def fits_slot(season, position, slot):
    if slot == "FLEX":
        return position in season.rules["flexPositions"]
    return position == slot


def _first_open(slots, lineup, accepts):
    """Index of the first empty slot that `accepts`, or None."""
    for index, slot in enumerate(slots):
        if lineup[index] is None and accepts(slot):
            return index
    return None


def remap_lineup(season, lineup, level):
    """Move starters into slots that fit them after the level changes."""
    slots = slots_for_level(season, level)
    result = [None] * len(slots)
    starters = list(dict.fromkeys(pid for pid in lineup if pid is not None))
    leftovers = []

    for pid in starters:
        position = season.position(pid)
        index = _first_open(slots, result, lambda slot: slot == position)
        if index is None:
            leftovers.append(pid)
        else:
            result[index] = pid

    for pid in leftovers:
        position = season.position(pid)
        index = _first_open(slots, result, lambda slot: fits_slot(season, position, slot))
        if index is not None:
            result[index] = pid
    return result


def auto_fill(season, roster, level, week):
    """Best lineup by projection: fixed positions first, then FLEX."""
    slots = slots_for_level(season, level)
    result = [None] * len(slots)
    used = set()
    ranked = sorted(
        roster,
        key=lambda pid: (-season.projection(pid, week), -season.tier(pid, week), pid),
    )
    order = sorted(range(len(slots)), key=lambda i: (slots[i] == "FLEX", i))

    for index in order:
        for pid in ranked:
            if pid not in used and fits_slot(season, season.position(pid), slots[index]):
                result[index] = pid
                used.add(pid)
                break
    return result


def division_bonus(season, ids, week):
    """The single best division bonus among these starters."""
    groups = {}  # division -> [starter count, set of teams]
    for pid in ids:
        if season.status(pid, week) == "FA":
            continue
        team = season.team(pid, week)
        division = season.division_by_team.get(team)
        if not division:
            continue
        group = groups.setdefault(division, [0, set()])
        group[0] += 1
        group[1].add(team)

    rules = season.rules["divisionBonus"]
    best = {"multiplier": 1, "bonus": 0, "division": None, "starters": 0, "allTeams": False}
    for division, (starters, teams) in groups.items():
        all_teams = len(teams) == len(season.rules["divisions"][division])
        bonus = 0
        for step in rules["byStarterCount"]:
            if starters >= step["starters"]:
                bonus = step["bonus"]
                break
        if all_teams:
            bonus = max(bonus, rules["oneFromEveryTeam"])
        if bonus > best["bonus"]:
            best = {"multiplier": 1 + bonus, "bonus": bonus, "division": division,
                    "starters": starters, "allTeams": all_teams}
    return best


def project_lineup(season, ids, week):
    """Projected score of these starters, and the variance used for win chance."""
    bonus = division_bonus(season, ids, week)
    sd_fraction = season.rules["winModel"]["sdFraction"]
    base = 0
    variance = 0
    for pid in ids:
        projection = season.projection(pid, week)
        base += projection
        sd = sd_fraction * projection * bonus["multiplier"]
        variance += sd * sd
    return {"total": base * bonus["multiplier"], "base": base,
            "variance": variance, "bonus": bonus}


def score_lineup(season, ids, week):
    """Real score of these starters, rounded to 2 decimals."""
    bonus = division_bonus(season, ids, week)
    base = 0
    for pid in ids:
        points = season.actual(pid, week)
        base += 0 if points is None else points
    return math.floor(base * bonus["multiplier"] * 100 + 0.5) / 100


def starters_of(lineup):
    return [pid for pid in lineup if pid is not None]


# --- engine/shop.js -----------------------------------------------------------

def shop_pool(season, week, owned_ids):
    """Buyable player ids grouped by tier: pool[1] .. pool[5]."""
    owned = set(owned_ids)
    pool = {1: [], 2: [], 3: [], 4: [], 5: []}
    for player in season.players:
        tier = player["c"][week - 1]
        if tier > 0 and player["id"] not in owned:
            pool[tier].append(player["id"])
    return pool


def _roll_tier(season, rng, level):
    odds = season.rules["shop"]["tierOdds"][level - 1]
    roll = rng.next() * 100
    total = 0
    for index, chance in enumerate(odds):
        total += chance
        if roll < total:
            return index + 1
    return 1


def _pick_from_tier(rng, pool, tier, taken):
    """A random player of the rolled tier, falling back to lower tiers, then higher."""
    for candidate_tier in list(range(tier, 0, -1)) + list(range(tier + 1, 6)):
        candidates = [pid for pid in pool[candidate_tier] if pid not in taken]
        if candidates:
            return rng.pick(candidates)
    return None


def _guarantee_positions(season, rng, shop, pool):
    """Week 1 only: make sure every required position is on offer."""
    shop_rules = season.rules["shop"]
    for position in shop_rules["weekOneRequiredPositions"]:
        positions = [season.position(pid) if pid else None for pid in shop]
        if position in positions:
            continue

        # Replace an empty slot, the filler position (TE), or a duplicate
        index = next(
            (i for i, p in enumerate(positions)
             if p is None or p == shop_rules["weekOneFillerPosition"] or positions.count(p) > 1),
            None,
        )
        if index is None:
            continue

        # Tier 1 if possible, otherwise the next tier up that has one
        for tier in range(1, 6):
            candidates = [pid for pid in pool[tier]
                          if season.position(pid) == position and pid not in shop]
            if candidates:
                shop[index] = rng.pick(candidates)
                break


def roll_shop(season, rng, week, level, owned_ids):
    pool = shop_pool(season, week, owned_ids)
    shop = []
    for _ in range(season.rules["shop"]["size"]):
        shop.append(_pick_from_tier(rng, pool, _roll_tier(season, rng, level), shop))
    if week == 1:
        _guarantee_positions(season, rng, shop, pool)
    return shop


# --- engine/opponents.js ------------------------------------------------------

def is_playoff_week(season, week):
    return week > season.rules["season"]["regularWeeks"]


def par_tier(season, week):
    par = season.rules["opponents"]["par"]
    last_week = season.rules["season"]["regularWeeks"]
    if week > last_week:
        return par["playoffTiers"][week - last_week - 1]
    start, end = par["startTier"], par["endTier"]
    return start + ((end - start) * (week - 1)) / (last_week - 1)


def _average_projection_of_tier(season, week, tier):
    total = 0
    count = 0
    for player in season.players:
        if player["c"][week - 1] == tier and player["j"][week - 1] > 0:
            total += player["j"][week - 1]
            count += 1
    return total / count if count else 0


def par_slots(season, week):
    """The slot list of the level whose size matches this week's par lineup."""
    size = season.rules["opponents"]["par"]["lineupSizeByWeek"][week - 1]
    for entry in season.rules["levels"]:
        if len(entry["slots"]) == size:
            return entry["slots"]
    raise GameError(f"No level has {size} slots")


def par_score(season, week):
    tier = par_tier(season, week)
    low = math.floor(tier)
    high = min(low + 1, 5)
    low_average = _average_projection_of_tier(season, week, low)
    high_average = _average_projection_of_tier(season, week, high)
    per_slot = low_average + (high_average - low_average) * (tier - low)
    return per_slot * len(par_slots(season, week))


def _ghost_pools(season, week):
    pools = {"QB": [], "RB": [], "WR": [], "TE": []}
    for player in season.players:
        if player["c"][week - 1] > 0 and player["j"][week - 1] > 0:
            pools[player["p"]].append(player["id"])
    pools["FLEX"] = [pid for position in season.rules["flexPositions"] for pid in pools[position]]
    return pools


def _random_lineup(rng, slots, pools):
    lineup = []
    for slot in slots:
        pid = rng.pick(pools[slot])
        tries = 0
        while pid in lineup and tries < 50:
            pid = rng.pick(pools[slot])
            tries += 1
        lineup.append(pid)
    return lineup


def _build_ghost(season, rng, week, slots, pools, target):
    """A random lineup whose projection (with its own division bonus) is near target."""
    settings = season.rules["opponents"]
    best = None
    best_gap = math.inf

    def consider(lineup):
        nonlocal best, best_gap
        gap = abs(project_lineup(season, lineup, week)["total"] - target)
        if gap < best_gap:
            best, best_gap = lineup, gap

    for _ in range(settings["samples"]):
        consider(_random_lineup(rng, slots, pools))

    # Sampling fell short (usually a very strong target): try one-player swaps
    swaps = 0
    while swaps < settings["refineSwaps"] and best_gap > target * settings["refineTolerance"]:
        swaps += 1
        slot = rng.int(len(slots))
        pid = rng.pick(pools[slots[slot]])
        if pid in best:
            continue
        trial = list(best)
        trial[slot] = pid
        consider(trial)
    return best


def generate_opponents(season, rng, week, league_points):
    """Three ghosts in the regular season, one opponent in the playoffs."""
    par = par_score(season, week)
    slots = par_slots(season, week)
    pools = _ghost_pools(season, week)

    kinds = season.rules["opponents"]["ghosts"]
    if is_playoff_week(season, week):
        rules = season.rules["season"]
        easier = league_points >= rules["playoffEasyPoints"]
        ratio = rules["playoffEasyOpponentRatio" if easier else "playoffOpponentRatio"]
        kinds = [{"key": "playoff", "ratio": ratio}]

    opponents = []
    for kind in kinds:
        ids = _build_ghost(season, rng, week, slots, pools, par * kind["ratio"])
        opponents.append({
            "key": kind["key"], "par": par, "ratio": kind["ratio"],
            "target": par * kind["ratio"], "ids": ids,
            "projected": project_lineup(season, ids, week)["total"],
        })
    return opponents


def _erf(x):
    """Abramowitz and Stegun 7.1.26 (the same approximation as the game)."""
    t = 1 / (1 + 0.3275911 * abs(x))
    poly = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t
             + 0.254829592) * t)
    y = 1 - poly * math.exp(-x * x)
    return y if x >= 0 else -y


def win_probability(mine, theirs):
    sd = math.sqrt(mine["variance"] + theirs["variance"])
    if sd == 0:
        return 1 if mine["total"] > theirs["total"] else 0
    return 0.5 * (1 + _erf((mine["total"] - theirs["total"]) / sd / math.sqrt(2)))


def displayed_win_percent(season, probability):
    betting = season.rules["betting"]
    percent = math.floor(probability * 100 + 0.5)
    return min(betting["maxWinPercent"], max(betting["minWinPercent"], percent))


# --- engine/economy.js --------------------------------------------------------

def interest_for(season, gold):
    economy = season.rules["economy"]
    return min(economy["interestMax"], math.floor(gold / economy["interestPer"]))


def streak_gold_for(season, streak):
    for step in season.rules["economy"]["streakGold"]:
        if abs(streak) >= step["streak"]:
            return step["gold"]
    return 0


def income_for(season, gold, streak):
    return (season.rules["economy"]["baseIncome"]
            + interest_for(season, gold)
            + streak_gold_for(season, streak))


def max_bet_for(season, gold, playoff):
    betting = season.rules["betting"]
    fraction = betting["playoffMaxFraction" if playoff else "regularMaxFraction"]
    return math.floor(gold * fraction)


def bet_return(stake, win_percent):
    """What a winning bet returns (stake included) at fair odds."""
    return stake + (stake * (100 - win_percent)) // win_percent


# --- engine/season.js ---------------------------------------------------------

def new_run(season, seed):
    economy = season.rules["economy"]
    state = {
        "seed": seed, "rngState": 0, "week": 1, "phase": "shop", "outcome": None,
        "gold": economy["startGold"], "level": economy["startLevel"], "xp": economy["startXp"],
        "roster": [], "ir": None,
        "lineup": [None] * len(slots_for_level(season, economy["startLevel"])),
        "shop": [], "opponents": [], "pick": None, "bet": 0,
        "wins": 0, "losses": 0, "streak": 0, "leaguePoints": 0,
        "result": None, "log": [],
    }
    rng = Rng(seed)
    _start_week(season, state, rng)
    state["rngState"] = rng.state
    return state


def _start_week(season, state, rng):
    """Fresh shop and opponents. Consumes random numbers in that order."""
    state["phase"] = "shop"
    state["result"] = None
    state["bet"] = 0
    state["pick"] = "playoff" if is_playoff_week(season, state["week"]) else None
    state["shop"] = roll_shop(season, rng, state["week"], state["level"], owned_ids(state))
    state["opponents"] = generate_opponents(season, rng, state["week"], state["leaguePoints"])


def owned_ids(state):
    return state["roster"] + ([state["ir"]] if state["ir"] else [])


def max_bet(season, state):
    return max_bet_for(season, state["gold"], is_playoff_week(season, state["week"]))


def win_chance(season, state, opponent):
    """(probability, whole percent shown on screen) with the current lineup."""
    mine = project_lineup(season, starters_of(state["lineup"]), state["week"])
    theirs = project_lineup(season, opponent["ids"], state["week"])
    probability = win_probability(mine, theirs)
    return probability, displayed_win_percent(season, probability)


def play_blocker(season, state):
    if state["outcome"]:
        return "This run is over"
    if state["phase"] != "shop":
        return "This week has been played"
    if state["ir"] and not season.can_go_on_ir(state["ir"], state["week"]):
        return "The IR player is healthy: activate or sell him first"
    if not starters_of(state["lineup"]):
        return "Start at least one player"
    if not state["pick"]:
        return "Choose an opponent"
    return None


def _require_shop_phase(state):
    if state["outcome"]:
        raise GameError("This run is over")
    if state["phase"] != "shop":
        raise GameError("Wait for next week")


def _spend(season, state, cost):
    """Deduct gold and keep any active bet within the new max_bet cap."""
    if state["gold"] < cost:
        raise GameError(f"Not enough gold (need {cost})")
    state["gold"] -= cost
    state["bet"] = min(state["bet"], max_bet(season, state))


def _add_xp(season, state, amount):
    levels = season.rules["levels"]
    state["xp"] += amount
    before = state["level"]
    while state["level"] < len(levels) and state["xp"] >= levels[state["level"] - 1]["xpToNext"]:
        state["xp"] -= levels[state["level"] - 1]["xpToNext"]
        state["level"] += 1
    if state["level"] == len(levels):
        state["xp"] = 0
    if state["level"] != before:
        state["lineup"] = remap_lineup(season, state["lineup"], state["level"])


def _remove_from_lineup(state, pid):
    state["lineup"] = [None if starter == pid else starter for starter in state["lineup"]]


def buy(season, state, slot):
    _require_shop_phase(state)
    pid = state["shop"][slot] if 0 <= slot < len(state["shop"]) else None
    if not pid:
        raise GameError("That card is already gone")
    size = season.rules["roster"]["size"]
    if len(state["roster"]) >= size:
        raise GameError(f"Roster full ({size}). Sell someone first")
    _spend(season, state, season.price(pid, state["week"]))
    state["roster"].append(pid)
    state["shop"][slot] = None

    # Drop him into an empty slot if one fits (his position before FLEX)
    slots = slots_for_level(season, state["level"])
    position = season.position(pid)
    empty = _first_open(slots, state["lineup"], lambda s: s == position)
    if empty is None:
        empty = _first_open(slots, state["lineup"], lambda s: fits_slot(season, position, s))
    if empty is not None:
        state["lineup"][empty] = pid


def sell(season, state, id):
    _require_shop_phase(state)
    if id not in state["roster"] and state["ir"] != id:
        raise GameError("You don't own him")
    state["gold"] += season.sell_value(id, state["week"])
    state["roster"] = [other for other in state["roster"] if other != id]
    if state["ir"] == id:
        state["ir"] = None
    _remove_from_lineup(state, id)


def reroll(season, state):
    _require_shop_phase(state)
    _spend(season, state, season.rules["economy"]["rerollCost"])
    rng = Rng(state["rngState"])
    state["shop"] = roll_shop(season, rng, state["week"], state["level"], owned_ids(state))
    state["rngState"] = rng.state


def buy_xp(season, state):
    _require_shop_phase(state)
    if state["level"] >= len(season.rules["levels"]):
        raise GameError("Already at max level")
    _spend(season, state, season.rules["economy"]["buyXpCost"])
    _add_xp(season, state, season.rules["economy"]["buyXpAmount"])


def assign(season, state, slot, id):
    """Put a roster player in a lineup slot, or clear the slot (id = None)."""
    _require_shop_phase(state)
    slots = slots_for_level(season, state["level"])
    if not 0 <= slot < len(slots):
        raise GameError("No such slot")
    if id is None:
        state["lineup"][slot] = None
        return
    if id not in state["roster"]:
        raise GameError("He isn't on your roster")
    if not fits_slot(season, season.position(id), slots[slot]):
        raise GameError(f"{season.name(id)} can't play {slots[slot]}")

    # If he is already starting elsewhere, swap the two
    lineup = state["lineup"]
    if id in lineup and lineup.index(id) != slot:
        origin = lineup.index(id)
        occupant = lineup[slot]
        swaps = occupant and fits_slot(season, season.position(occupant), slots[origin])
        lineup[origin] = occupant if swaps else None
    lineup[slot] = id


def auto_fill_action(season, state):
    _require_shop_phase(state)
    state["lineup"] = auto_fill(season, state["roster"], state["level"], state["week"])


def to_ir(season, state, id):
    _require_shop_phase(state)
    if state["ir"]:
        raise GameError("The IR slot is taken")
    if id not in state["roster"]:
        raise GameError("He isn't on your roster")
    if not season.can_go_on_ir(id, state["week"]):
        raise GameError("Only injured players can go on IR")
    state["ir"] = id
    state["roster"] = [other for other in state["roster"] if other != id]
    _remove_from_lineup(state, id)


def activate(season, state):
    _require_shop_phase(state)
    if not state["ir"]:
        raise GameError("The IR slot is empty")
    if len(state["roster"]) >= season.rules["roster"]["size"]:
        raise GameError("Roster full: sell someone first")
    state["roster"].append(state["ir"])
    state["ir"] = None


def pick(season, state, key):
    _require_shop_phase(state)
    if not any(opponent["key"] == key for opponent in state["opponents"]):
        raise GameError("No such opponent")
    state["pick"] = key


def set_bet(season, state, amount):
    _require_shop_phase(state)
    state["bet"] = max(0, min(max_bet(season, state), math.floor(amount or 0)))


def play(season, state):
    blocker = play_blocker(season, state)
    if blocker:
        raise GameError(blocker)

    week = state["week"]
    playoff = is_playoff_week(season, week)
    opponent = next(o for o in state["opponents"] if o["key"] == state["pick"])
    _, percent = win_chance(season, state, opponent)
    stake = min(state["bet"], max_bet(season, state))

    my_score = score_lineup(season, starters_of(state["lineup"]), week)
    opp_score = score_lineup(season, opponent["ids"], week)
    won = my_score > opp_score  # a tie is a loss

    state["gold"] -= stake
    state["bet"] = 0
    payout = bet_return(stake, percent) if won and stake else 0
    state["gold"] += payout

    if won:
        state["wins"] += 1
        state["streak"] = state["streak"] + 1 if state["streak"] > 0 else 1
    else:
        state["losses"] += 1
        state["streak"] = state["streak"] - 1 if state["streak"] < 0 else -1
    points = 0
    if won:
        for ghost in season.rules["opponents"]["ghosts"]:
            if ghost["key"] == opponent["key"]:
                points = ghost["leaguePoints"]
    state["leaguePoints"] += points

    rules = season.rules["season"]
    if week == rules["regularWeeks"] and state["leaguePoints"] < rules["playoffQualifyPoints"]:
        state["outcome"] = "missed"
    elif playoff and not won:
        state["outcome"] = "eliminated"
    elif week == rules["totalWeeks"]:
        state["outcome"] = "champion"

    state["result"] = {
        "week": week, "opponent": opponent["key"], "winPercent": percent, "won": won,
        "myScore": my_score, "oppScore": opp_score, "bet": stake, "payout": payout,
    }
    state["log"].append(dict(state["result"], gold=state["gold"],
                             leaguePoints=state["leaguePoints"]))
    state["phase"] = "result"


def next_week(season, state):
    if state["outcome"]:
        raise GameError("This run is over")
    if state["phase"] != "result":
        raise GameError("Play this week first")
    state["week"] += 1
    state["gold"] += income_for(season, state["gold"], state["streak"])
    _add_xp(season, state, season.rules["economy"]["freeXpPerWeek"])
    rng = Rng(state["rngState"])
    _start_week(season, state, rng)
    state["rngState"] = rng.state


# Action names exactly as the JavaScript engine spells them
ACTIONS = {
    "buy": buy,
    "sell": sell,
    "reroll": reroll,
    "buyXp": buy_xp,
    "assign": assign,
    "autoFill": auto_fill_action,
    "toIr": to_ir,
    "activate": activate,
    "pick": pick,
    "bet": set_bet,
    "play": play,
    "nextWeek": next_week,
}


def apply_action(season, state, action):
    """Same shape as applyAction in JavaScript: {"type": "buy", "slot": 0}."""
    arguments = {key: value for key, value in action.items() if key != "type"}
    ACTIONS[action["type"]](season, state, **arguments)
