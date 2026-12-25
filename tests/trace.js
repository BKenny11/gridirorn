// Plays a few runs with random moves in the JavaScript engine and prints a
// record of every move and the state after it, as JSON. tests/parity.py replays
// the same moves in the Python engine and checks that nothing differs.
//
// You don't run this directly: python3 tests/parity.py does.

import { RULES } from '../js/rules.js';
import * as engine from '../js/engine.js';

const say = globalThis.print ?? console.log;
async function readJson(path) {
  if (globalThis.readFile) return JSON.parse(globalThis.readFile(path));
  const fs = await import('node:fs/promises');
  return JSON.parse(await fs.readFile(path, 'utf8'));
}

const SEEDS = [1, 7, 42, 77, 4242, 99999, 123456, 2147483646];

/** The parts of the state both engines must agree on. */
function snapshot(state) {
  const {
    rngState, week, phase, outcome, gold, level, xp, roster, ir, lineup, shop, opponents,
    pick, bet, wins, losses, streak, leaguePoints,
  } = state;
  const played = state.result && {
    opponent: state.result.opponent,
    winPercent: state.result.winPercent,
    myScore: state.result.myScore,
    oppScore: state.result.oppScore,
    won: state.result.won,
    bet: state.result.bet,
    payout: state.result.payout,
  };
  return {
    rngState, week, phase, outcome, gold, level, xp, roster, ir, lineup, shop, opponents,
    pick, bet, wins, losses, streak, leaguePoints, result: played,
  };
}

/** A random move. Some are illegal on purpose: both engines must refuse those. */
function randomAction(rng, season, state) {
  const owned = state.ir ? [...state.roster, state.ir] : state.roster;
  const anyOwned = () => (owned.length ? rng.pick(owned) : 'nobody');
  const roll = rng.int(100);
  if (roll < 30) return { type: 'buy', slot: rng.int(RULES.shop.size) };
  if (roll < 36) return { type: 'sell', id: anyOwned() };
  if (roll < 44) return { type: 'reroll' };
  if (roll < 52) return { type: 'buyXp' };
  if (roll < 60) return { type: 'assign', slot: rng.int(state.lineup.length), id: anyOwned() };
  if (roll < 70) return { type: 'autoFill' };
  if (roll < 74) return { type: 'toIr', id: anyOwned() };
  if (roll < 77) return { type: 'activate' };
  if (roll < 85) return { type: 'pick', key: rng.pick(state.opponents).key };
  return { type: 'bet', amount: rng.int(12) };
}

function playRun(season, seed) {
  const choices = engine.createRng(seed ^ 0x5eed);
  let state = engine.newRun(season, seed);
  const steps = [];
  const start = snapshot(state);

  const attempt = (action) => {
    let ok = true;
    try {
      state = engine.applyAction(season, state, action);
    } catch (error) {
      if (!(error instanceof engine.GameError)) throw error;
      ok = false;
    }
    steps.push({ action, ok, state: snapshot(state) });
  };

  while (!state.outcome) {
    // Shop a while, mostly buying, then make sure the week can be played
    for (let i = choices.int(14) + 4; i > 0; i--) attempt(randomAction(choices, season, state));
    if (state.ir && !engine.canGoOnIr(season, state.ir, state.week)) {
      attempt({ type: 'sell', id: state.ir });
    }
    for (let slot = 0; slot < RULES.shop.size; slot++) attempt({ type: 'buy', slot });
    attempt({ type: 'autoFill' });
    if (!state.pick) attempt({ type: 'pick', key: choices.pick(state.opponents).key });
    // A very unlucky roster can't field anyone: stop this run there
    if (engine.playBlocker(season, state)) break;
    attempt({ type: 'play' });
    if (!state.outcome) attempt({ type: 'nextWeek' });
    // Random picks often miss the playoffs; keep some runs alive to test them
    if (state.week === RULES.season.regularWeeks && seed % 2 === 0) {
      state = { ...state, leaguePoints: RULES.season.playoffEasyPoints + 1 };
      steps.push({ setLeaguePoints: state.leaguePoints });
    }
  }
  return { seed, start, steps };
}

const season = engine.buildSeason(
  await readJson('data/players_2025.json'),
  await readJson('data/schedule_2025.json'),
);
say(JSON.stringify(SEEDS.map((seed) => playRun(season, seed))));
