// A run: its starting state and every action the player can take.
//
// applyAction(season, state, action) never changes the state you pass in. It
// returns a new one, or throws GameError with a message the UI can show.

import { RULES } from '../rules.js';
import { createRng } from './rng.js';
import {
  actualOf, canGoOnIr, nameOf, positionOf, priceOf, projectionOf, sellValueOf,
} from './players.js';
import {
  autoFill, fitsSlot, projectLineup, remapLineup, scoreLineup, slotsForLevel, startersOf,
} from './lineup.js';
import { rollShop } from './shop.js';
import {
  displayedWinPercent, generateOpponents, isPlayoffWeek, parSlots, winProbability,
} from './opponents.js';
import { betReturn, incomeFor, maxBetFor } from './economy.js';

export const STATE_VERSION = 1;

export class GameError extends Error {}

// --- Starting a run and a week ------------------------------------------------

export function newRun(season, seed) {
  const { startGold, startLevel, startXp } = RULES.economy;
  const state = {
    version: STATE_VERSION,
    seed,
    rngState: 0,
    week: 1,
    phase: 'shop',        // 'shop' (before the games) or 'result' (after)
    outcome: null,        // null, 'missed', 'eliminated' or 'champion'
    gold: startGold,
    level: startLevel,
    xp: startXp,
    roster: [],           // player ids
    ir: null,             // the player on injured reserve
    lineup: slotsForLevel(startLevel).map(() => null),
    shop: [],             // player ids, null once bought
    opponents: [],
    pick: null,           // chosen opponent key
    bet: 0,
    wins: 0,
    losses: 0,
    streak: 0,            // + wins in a row, - losses in a row
    leaguePoints: 0,
    result: null,         // the week just played
    log: [],              // one row per played week
    actions: [],          // everything the player did
  };
  const rng = createRng(seed);
  startWeek(season, state, rng);
  state.rngState = rng.state;
  return state;
}

/** Fresh shop and opponents. Consumes random numbers in that order. */
function startWeek(season, draft, rng) {
  draft.phase = 'shop';
  draft.result = null;
  draft.bet = 0;
  draft.pick = isPlayoffWeek(draft.week) ? 'playoff' : null;
  draft.shop = rollShop(season, rng, shopContext(draft));
  draft.opponents = generateOpponents(season, rng, draft);
}

const shopContext = (state) => ({
  week: state.week,
  level: state.level,
  ownedIds: state.ir ? [...state.roster, state.ir] : state.roster,
});

function withRng(draft, use) {
  const rng = createRng(draft.rngState);
  use(rng);
  draft.rngState = rng.state;
}

// --- Questions the UI asks ----------------------------------------------------

export const maxBet = (state) => maxBetFor(state.gold, isPlayoffWeek(state.week));

/** Win chance against one opponent with the current lineup. */
export function winChance(season, state, opponent) {
  const mine = projectLineup(season, startersOf(state.lineup), state.week);
  const theirs = projectLineup(season, opponent.ids, state.week);
  const probability = winProbability(mine, theirs);
  return { probability, percent: displayedWinPercent(probability), mine, theirs };
}

/** Why the week can't be played yet, or null if it can. */
export function playBlocker(season, state) {
  if (state.outcome) return 'This run is over';
  if (state.phase !== 'shop') return 'This week has been played';
  if (state.ir && !canGoOnIr(season, state.ir, state.week)) {
    return `${nameOf(season, state.ir)} is healthy: activate or sell him first`;
  }
  if (!startersOf(state.lineup).length) return 'Start at least one player';
  if (!state.pick) return 'Choose an opponent';
  return null;
}

/** The run as plain data, for the "Copy run log" button. */
export function runLog(season, state) {
  return {
    game: 'Gridiron Auto Chess',
    saveKey: RULES.saveKey,
    seed: state.seed,
    current: {
      week: state.week, phase: state.phase, outcome: state.outcome, gold: state.gold,
      level: state.level, wins: state.wins, losses: state.losses,
      leaguePoints: state.leaguePoints,
      roster: state.roster.map((id) => nameOf(season, id)),
      ir: state.ir ? nameOf(season, state.ir) : null,
    },
    weeks: state.log,
    actions: state.actions,
    rules: RULES,
  };
}

// --- Actions ------------------------------------------------------------------
// Each handler edits `draft` and returns what to record in the action log
// (null = don't record it).

function requireShopPhase(draft) {
  if (draft.outcome) throw new GameError('This run is over');
  if (draft.phase !== 'shop') throw new GameError('Wait for next week');
}

/** Deduct gold and keep any active bet within the new maxBet cap. */
function spend(draft, cost) {
  if (draft.gold < cost) throw new GameError(`Not enough gold (need ${cost})`);
  draft.gold -= cost;
  draft.bet = Math.min(draft.bet, maxBet(draft));
}

function addXp(season, draft, amount) {
  draft.xp += amount;
  const before = draft.level;
  while (draft.level < RULES.levels.length && draft.xp >= RULES.levels[draft.level - 1].xpToNext) {
    draft.xp -= RULES.levels[draft.level - 1].xpToNext;
    draft.level += 1;
  }
  if (draft.level === RULES.levels.length) draft.xp = 0;
  if (draft.level !== before) draft.lineup = remapLineup(season, draft.lineup, draft.level);
}

function removeFromLineup(draft, id) {
  draft.lineup = draft.lineup.map((starter) => (starter === id ? null : starter));
}

const player = (season, id) => ({ id, player: nameOf(season, id) });

const HANDLERS = {
  buy(season, draft, { slot }) {
    requireShopPhase(draft);
    const id = draft.shop[slot];
    if (!id) throw new GameError('That card is already gone');
    if (draft.roster.length >= RULES.roster.size) {
      throw new GameError(`Roster full (${RULES.roster.size}). Sell someone first`);
    }
    const price = priceOf(season, id, draft.week);
    spend(draft, price);
    draft.roster.push(id);
    draft.shop[slot] = null;

    // Drop him into an empty slot if one fits (his position before FLEX)
    const slots = slotsForLevel(draft.level);
    const position = positionOf(season, id);
    let empty = slots.findIndex((s, i) => !draft.lineup[i] && s === position);
    if (empty < 0) empty = slots.findIndex((s, i) => !draft.lineup[i] && fitsSlot(position, s));
    if (empty >= 0) draft.lineup[empty] = id;

    return { ...player(season, id), price };
  },

  sell(season, draft, { id }) {
    requireShopPhase(draft);
    if (!draft.roster.includes(id) && draft.ir !== id) throw new GameError('You don\'t own him');
    const price = sellValueOf(season, id, draft.week);
    draft.gold += price;
    draft.roster = draft.roster.filter((other) => other !== id);
    if (draft.ir === id) draft.ir = null;
    removeFromLineup(draft, id);
    return { ...player(season, id), price };
  },

  reroll(season, draft) {
    requireShopPhase(draft);
    spend(draft, RULES.economy.rerollCost);
    withRng(draft, (rng) => {
      draft.shop = rollShop(season, rng, shopContext(draft));
    });
    return { shop: draft.shop.map((id) => (id ? nameOf(season, id) : null)) };
  },

  buyXp(season, draft) {
    requireShopPhase(draft);
    if (draft.level >= RULES.levels.length) throw new GameError('Already at max level');
    spend(draft, RULES.economy.buyXpCost);
    addXp(season, draft, RULES.economy.buyXpAmount);
    return { level: draft.level, xp: draft.xp };
  },

  /** Put a roster player in a lineup slot, or clear the slot (id = null). */
  assign(season, draft, { slot, id }) {
    requireShopPhase(draft);
    const slots = slotsForLevel(draft.level);
    if (!Number.isInteger(slot) || slot < 0 || slot >= slots.length) throw new GameError('No such slot');
    if (id === null) {
      draft.lineup[slot] = null;
      return { slot: slots[slot], player: null };
    }
    if (!draft.roster.includes(id)) throw new GameError('He isn\'t on your roster');
    if (!fitsSlot(positionOf(season, id), slots[slot])) {
      throw new GameError(`${nameOf(season, id)} can't play ${slots[slot]}`);
    }
    // If he is already starting elsewhere, swap the two
    const from = draft.lineup.indexOf(id);
    const occupant = draft.lineup[slot];
    if (from >= 0 && from !== slot) {
      draft.lineup[from] =
        occupant && fitsSlot(positionOf(season, occupant), slots[from]) ? occupant : null;
    }
    draft.lineup[slot] = id;
    return { slot: slots[slot], ...player(season, id) };
  },

  autoFill(season, draft) {
    requireShopPhase(draft);
    draft.lineup = autoFill(season, draft.roster, draft.level, draft.week);
    return { lineup: draft.lineup.map((id) => (id ? nameOf(season, id) : null)) };
  },

  toIr(season, draft, { id }) {
    requireShopPhase(draft);
    if (draft.ir) throw new GameError('The IR slot is taken');
    if (!draft.roster.includes(id)) throw new GameError('He isn\'t on your roster');
    if (!canGoOnIr(season, id, draft.week)) {
      throw new GameError(`Only ${RULES.roster.irStatuses.join(' or ')} players can go on IR`);
    }
    draft.ir = id;
    draft.roster = draft.roster.filter((other) => other !== id);
    removeFromLineup(draft, id);
    return player(season, id);
  },

  activate(season, draft) {
    requireShopPhase(draft);
    if (!draft.ir) throw new GameError('The IR slot is empty');
    if (draft.roster.length >= RULES.roster.size) {
      throw new GameError('Roster full: sell someone first');
    }
    const id = draft.ir;
    draft.roster.push(id);
    draft.ir = null;
    return player(season, id);
  },

  pick(season, draft, { key }) {
    requireShopPhase(draft);
    if (!draft.opponents.some((o) => o.key === key)) throw new GameError('No such opponent');
    draft.pick = key;
    return null;
  },

  bet(season, draft, { amount }) {
    requireShopPhase(draft);
    draft.bet = Math.max(0, Math.min(maxBet(draft), Math.floor(Number(amount) || 0)));
    return null;
  },

  play(season, draft) {
    const blocker = playBlocker(season, draft);
    if (blocker) throw new GameError(blocker);

    const { week } = draft;
    const playoff = isPlayoffWeek(week);
    const opponent = draft.opponents.find((o) => o.key === draft.pick);
    const chance = winChance(season, draft, opponent);
    const bet = Math.min(draft.bet, maxBet(draft));

    const starters = startersOf(draft.lineup);
    const myScore = scoreLineup(season, starters, week);
    const oppScore = scoreLineup(season, opponent.ids, week);
    const won = myScore > oppScore; // a tie is a loss

    draft.gold -= bet;
    draft.bet = 0;
    const payout = won && bet ? betReturn(bet, chance.percent) : 0;
    draft.gold += payout;

    if (won) {
      draft.wins += 1;
      draft.streak = draft.streak > 0 ? draft.streak + 1 : 1;
    } else {
      draft.losses += 1;
      draft.streak = draft.streak < 0 ? draft.streak - 1 : -1;
    }
    const kind = RULES.opponents.ghosts.find((g) => g.key === opponent.key);
    const pointsEarned = won && kind ? kind.leaguePoints : 0;
    draft.leaguePoints += pointsEarned;

    // Resolve end-of-season / elimination outcomes (playoff loss checked before week 17 title)
    if (week === RULES.season.regularWeeks &&
        draft.leaguePoints < RULES.season.playoffQualifyPoints) {
      draft.outcome = 'missed';
    } else if (playoff && !won) {
      draft.outcome = 'eliminated';
    } else if (week === RULES.season.totalWeeks) {
      draft.outcome = 'champion';
    }

    const row = (slot, id) => ({
      slot,
      id,
      projected: id ? projectionOf(season, id, week) : 0,
      actual: id ? actualOf(season, id, week) : null,
    });
    draft.result = {
      week,
      opponent: opponent.key,
      winPercent: chance.percent,
      won,
      myScore,
      oppScore,
      myBonus: chance.mine.bonus,
      oppBonus: chance.theirs.bonus,
      bet,
      payout,
      pointsEarned,
      mine: slotsForLevel(draft.level).map((slot, i) => row(slot, draft.lineup[i])),
      theirs: parSlots(week).map((slot, i) => row(slot, opponent.ids[i])),
    };
    draft.log.push({
      week, opponent: opponent.key, winPercent: chance.percent, myScore, oppScore, won,
      bet, payout, gold: draft.gold, wins: draft.wins, losses: draft.losses,
      leaguePoints: draft.leaguePoints,
    });
    draft.phase = 'result';

    return {
      opponent: opponent.key,
      winPercent: chance.percent,
      bet,
      payout,
      won,
      myScore,
      oppScore,
      lineup: starters.map((id) => nameOf(season, id)),
      against: opponent.ids.map((id) => nameOf(season, id)),
    };
  },

  nextWeek(season, draft) {
    if (draft.outcome) throw new GameError('This run is over');
    if (draft.phase !== 'result') throw new GameError('Play this week first');
    draft.week += 1;
    const income = incomeFor(draft.gold, draft.streak);
    draft.gold += income.total;
    addXp(season, draft, RULES.economy.freeXpPerWeek);
    withRng(draft, (rng) => startWeek(season, draft, rng));
    return { income };
  },
};

export function applyAction(season, state, action) {
  const handler = HANDLERS[action.type];
  if (!handler) throw new GameError(`Unknown action: ${action.type}`);
  const draft = JSON.parse(JSON.stringify(state));
  const week = draft.week;
  const detail = handler(season, draft, action);
  if (detail) {
    draft.actions.push({
      week: action.type === 'nextWeek' ? draft.week : week,
      type: action.type,
      ...detail,
      gold: draft.gold,
    });
  }
  return draft;
}
