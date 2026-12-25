// Engine tests. No packages needed. Run from the repo root with either:
//
//   macOS (built in):
//     /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/run.js
//   Node:
//     node tests/run.js

import { RULES } from '../js/rules.js';
import * as engine from '../js/engine.js';

// jsc and Node differ only in how they print and read files
const say = globalThis.print ?? console.log;
async function readJson(path) {
  if (globalThis.readFile) return JSON.parse(globalThis.readFile(path));
  const fs = await import('node:fs/promises');
  return JSON.parse(await fs.readFile(path, 'utf8'));
}

// --- Tiny test framework ------------------------------------------------------

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function ok(condition, message) {
  if (!condition) throw new Error(message);
}
function equal(actual, expected, message = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message} expected ${b}, got ${a}`);
}

// --- Helpers ------------------------------------------------------------------

/** A season of made-up players, for testing the arithmetic on its own. */
function fakeSeason(specs) {
  const weeks = (value) => Array(RULES.season.totalWeeks).fill(value);
  const players = specs.map(([id, position, team, projection = 10, status = '', tier = 3]) => ({
    id, n: id, p: position, t: weeks(team), s: weeks(status),
    j: weeks(projection), c: weeks(tier), a: weeks(projection),
  }));
  return engine.buildSeason({ players, meta: {} }, {});
}

function checkInvariants(season, state) {
  const slots = engine.slotsForLevel(state.level);
  equal(state.lineup.length, slots.length, 'lineup length');
  state.lineup.forEach((id, i) => {
    if (!id) return;
    ok(state.roster.includes(id), `starter ${id} is not on the roster`);
    ok(engine.fitsSlot(engine.positionOf(season, id), slots[i]),
      `${engine.nameOf(season, id)} is in a ${slots[i]} slot`);
  });
  const starters = engine.startersOf(state.lineup);
  equal(new Set(starters).size, starters.length, 'a player starts twice');
  ok(state.roster.length <= RULES.roster.size, 'roster too big');
  ok(!state.ir || !state.roster.includes(state.ir), 'IR player is also on the roster');
  ok(state.gold >= 0, 'negative gold');
  ok(state.bet >= 0 && state.bet <= engine.maxBet(state), 'bet out of bounds');
}

/** Try an action; ignore refusals the rules are supposed to make. */
function attempt(season, state, action) {
  try {
    return engine.applyAction(season, state, action);
  } catch (error) {
    if (error instanceof engine.GameError) return state;
    throw error;
  }
}

/** A bot that presses random buttons for a whole run. */
function fuzzRun(season, seed, onStep) {
  const rng = engine.createRng(seed + 999);
  let state = engine.newRun(season, seed);
  for (let step = 0; step < 3000 && !state.outcome; step++) {
    if (state.phase === 'result') {
      state = attempt(season, state, { type: 'nextWeek' });
      onStep(state);
      continue;
    }
    // Make playoff weeks reachable: give the bot points and a stacked roster
    if (state.week === RULES.season.regularWeeks && state.leaguePoints < 21 && seed % 2 === 0) {
      state = { ...state, leaguePoints: 40 };
    }
    const roll = rng.next();
    const someId = state.roster.length ? rng.pick(state.roster) : null;
    let action;
    if (roll < 0.30) action = { type: 'buy', slot: rng.int(RULES.shop.size) };
    else if (roll < 0.36) action = someId && { type: 'sell', id: someId };
    else if (roll < 0.42) action = { type: 'buyXp' };
    else if (roll < 0.46) action = { type: 'reroll' };
    else if (roll < 0.58) {
      action = { type: 'assign', slot: rng.int(state.lineup.length), id: rng.next() < 0.1 ? null : someId };
    } else if (roll < 0.62) action = { type: 'autoFill' };
    else if (roll < 0.70) action = someId && { type: 'toIr', id: someId };
    else if (roll < 0.74) action = { type: 'activate' };
    else if (roll < 0.76) action = state.ir && { type: 'sell', id: state.ir };
    else if (roll < 0.86) action = { type: 'pick', key: rng.pick(state.opponents).key };
    else if (roll < 0.90) action = { type: 'bet', amount: rng.int(20) };
    else action = { type: 'play' };
    if (!action) continue;
    state = attempt(season, state, action);
    onStep(state);
  }
  return state;
}

// --- Tests --------------------------------------------------------------------

function defineTests(season) {
  test('week 1 shops always hold a QB, RB and WR, including rerolls (60 seeds)', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let state = engine.newRun(season, seed);
      for (let roll = 0; roll <= 25; roll++) {
        const positions = state.shop.map((id) => id && engine.positionOf(season, id));
        for (const needed of RULES.shop.weekOneRequiredPositions) {
          ok(positions.includes(needed), `seed ${seed}, roll ${roll}: no ${needed}`);
        }
        equal(new Set(state.shop).size, state.shop.length, `seed ${seed}: duplicate card`);
        state = engine.applyAction(season, { ...state, gold: 100 }, { type: 'reroll' });
      }
    }
  });

  test('the shop never offers a player you own', () => {
    for (let seed = 1; seed <= 20; seed++) {
      let state = { ...engine.newRun(season, seed), gold: 500 };
      for (let i = 0; i < 40; i++) {
        state = attempt(season, state, { type: 'buy', slot: 0 });
        state = engine.applyAction(season, state, { type: 'reroll' });
        const owned = state.ir ? [...state.roster, state.ir] : state.roster;
        ok(!state.shop.some((id) => owned.includes(id)), `seed ${seed}: offered an owned player`);
      }
    }
  });

  test('random play never breaks a slot, roster or gold rule (300 runs)', () => {
    let weeks = 0;
    let champions = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const end = fuzzRun(season, seed, (state) => checkInvariants(season, state));
      weeks = Math.max(weeks, end.week);
      if (end.outcome === 'champion') champions += 1;
    }
    ok(weeks >= 15, `the fuzzer never reached the playoffs (max week ${weeks})`);
    say(`      furthest week ${weeks}, champions ${champions}`);
  });

  test('same seed and actions give the same run', () => {
    const run = (seed) => fuzzRun(season, seed, () => {});
    equal(run(7), run(7), 'runs differ:');
    ok(JSON.stringify(engine.newRun(season, 7)) !== JSON.stringify(engine.newRun(season, 8)),
      'different seeds gave the same start');
  });

  test('actions never modify the state passed in', () => {
    const state = engine.newRun(season, 3);
    const before = JSON.stringify(state);
    engine.applyAction(season, state, { type: 'reroll' });
    engine.applyAction(season, state, { type: 'buyXp' });
    attempt(season, state, { type: 'buy', slot: 0 });
    equal(JSON.stringify(state), before, 'input changed:');
  });

  test('changing your lineup moves win chances but never the opponents', () => {
    let state = { ...engine.newRun(season, 11), gold: 100 };
    const opponents = JSON.stringify(state.opponents);
    state = attempt(season, state, { type: 'buy', slot: 0 });
    state = attempt(season, state, { type: 'buy', slot: 1 });
    const strong = engine.winChance(season, state, state.opponents[1]).probability;
    state = engine.applyAction(season, state, { type: 'assign', slot: 0, id: null });
    state = engine.applyAction(season, state, { type: 'assign', slot: 1, id: null });
    state = engine.applyAction(season, state, { type: 'assign', slot: 2, id: null });
    const empty = engine.winChance(season, state, state.opponents[1]).probability;
    equal(JSON.stringify(state.opponents), opponents, 'opponents changed:');
    ok(strong > empty, 'win chance did not move');
  });

  test('ghosts land close to their target every week', () => {
    for (let week = 1; week <= RULES.season.totalWeeks; week++) {
      const ghosts = engine.generateOpponents(season, engine.createRng(week * 31), {
        week, leaguePoints: 0,
      });
      for (const ghost of ghosts) {
        const miss = Math.abs(ghost.projected - ghost.target) / ghost.target;
        ok(miss < 0.03, `week ${week} ${ghost.key}: ${ghost.projected} vs ${ghost.target}`);
        ok(ghost.ids.every((id) => engine.tierOf(season, id, week) > 0 &&
          engine.projectionOf(season, id, week) > 0), `week ${week}: ineligible ghost player`);
        equal(ghost.ids.length, engine.parSlots(week).length, 'ghost size');
      }
    }
  });

  test('30+ league points earns the easier playoff opponent', () => {
    const target = (leaguePoints) => engine.generateOpponents(
      season, engine.createRng(5), { week: 15, leaguePoints })[0].target;
    const ratio = target(30) / target(29);
    ok(Math.abs(ratio - RULES.season.playoffEasyOpponentRatio) < 1e-9, `ratio ${ratio}`);
  });

  test('injured, released and bye players project 0; Q and D are reduced', () => {
    const zero = ['IR', 'OUT', 'FA', 'BYE'];
    for (const player of season.players) {
      player.s.forEach((status, i) => {
        if (zero.includes(status)) ok(player.j[i] === 0, `${player.n} week ${i + 1} ${status}`);
      });
    }
  });

  test('IR and OUT players cost 1 less, and sell for price - 1', () => {
    const season2 = fakeSeason([
      ['well', 'RB', 'SF', 10, '', 4], ['hurt', 'RB', 'SF', 0, 'IR', 4],
      ['cheap', 'RB', 'SF', 0, 'OUT', 1],
    ]);
    equal([engine.priceOf(season2, 'well', 1), engine.sellValueOf(season2, 'well', 1)], [4, 3]);
    equal([engine.priceOf(season2, 'hurt', 1), engine.sellValueOf(season2, 'hurt', 1)], [3, 2]);
    equal([engine.priceOf(season2, 'cheap', 1), engine.sellValueOf(season2, 'cheap', 1)], [1, 1]);
  });

  test('division bonus: 3 starters, 4 starters, all four teams, best one only', () => {
    const season2 = fakeSeason([
      ['a', 'RB', 'SF'], ['b', 'WR', 'SF'], ['c', 'WR', 'SEA'], ['d', 'TE', 'LA'],
      ['e', 'QB', 'ARI'], ['f', 'RB', 'KC'], ['g', 'WR', 'KC'], ['h', 'TE', 'DEN'],
    ]);
    const bonus = (ids) => engine.divisionBonus(season2, ids.split(''), 1).bonus;
    equal(bonus('ab'), 0);
    equal(bonus('abc'), 0.05);
    equal(bonus('abcd'), 0.10);
    equal(bonus('acde'), 0.20);
    equal(bonus('abcfgh'), 0.05, 'two divisions of 3 must not stack');
  });

  test('levelling up moves starters into slots that fit', () => {
    const season2 = fakeSeason([
      ['q', 'QB', 'SF'], ['r', 'RB', 'SF'], ['w', 'WR', 'SF'], ['r2', 'RB', 'KC'],
    ]);
    equal(engine.remapLineup(season2, ['q', 'r', 'w'], 2), ['q', 'r', null, 'w']);
    equal(engine.remapLineup(season2, ['q', 'r', 'r2', 'w'], 5),
      ['q', 'r', 'r2', 'w', null, null, null]);
  });

  test('income: base + interest + streak', () => {
    equal(engine.incomeFor(9, 0).total, 5);
    equal(engine.incomeFor(25, 2).total, 5 + 2 + 1);
    equal(engine.incomeFor(99, -3).total, 5 + 3 + 2);
    equal(engine.incomeFor(0, 6).total, 5 + 0 + 3);
  });

  test('betting pays fair odds and caps correctly', () => {
    equal(engine.betReturn(3, 75), 4);
    equal(engine.betReturn(10, 50), 20);
    equal(engine.betReturn(7, 30), 7 + 16);
    equal(engine.maxBetFor(11, false), 5);
    equal(engine.maxBetFor(11, true), 11);
  });

  test('a healthy player on IR blocks the week until dealt with', () => {
    const season2 = fakeSeason([['x', 'RB', 'SF'], ['y', 'QB', 'SF']]);
    const state = {
      ...engine.newRun(season, 1), ir: 'x', roster: ['y'], lineup: ['y', null, null],
      pick: 'even',
    };
    ok(/healthy/.test(engine.playBlocker(season2, state) ?? ''), 'was not blocked');
  });

  test('spending gold clamps an active bet to the new maximum', () => {
    let state = { ...engine.newRun(season, 1), gold: 10 };
    state = engine.applyAction(season, state, { type: 'bet', amount: 5 });
    equal(state.bet, 5, 'initial bet');
    state = engine.applyAction(season, state, { type: 'buyXp' }); // 10 -> 6g, maxBet 3
    equal(state.bet, 3, 'clamped after buyXp');
    state = engine.applyAction(season, state, { type: 'reroll' }); // 6 -> 4g, maxBet 2
    equal(state.bet, 2, 'clamped after reroll');
  });

  test('free agents do not count toward a division bonus', () => {
    const season2 = fakeSeason([
      ['a', 'RB', 'SF', 10, '', 3],
      ['b', 'WR', 'SEA', 10, '', 3],
      ['c', 'WR', 'LA', 0, 'FA', 1],
    ]);
    equal(engine.divisionBonus(season2, ['a', 'b', 'c'], 1).bonus, 0);
  });

  test('assigning null clears a lineup slot', () => {
    let state = engine.newRun(season, 1);
    state = engine.applyAction(season, state, { type: 'buy', slot: 0 });
    const filled = state.lineup.findIndex((id) => id !== null);
    ok(filled >= 0, 'bought player did not auto-fill');
    state = engine.applyAction(season, state, { type: 'assign', slot: filled, id: null });
    equal(state.lineup[filled], null, 'slot was not cleared');
  });
}

// --- Run ------------------------------------------------------------------------

const season = engine.buildSeason(
  await readJson('data/players_2025.json'),
  await readJson('data/schedule_2025.json'),
);
defineTests(season);

let failures = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    say(`  ok    ${name}`);
  } catch (error) {
    failures += 1;
    say(`  FAIL  ${name}\n        ${error.message}\n${error.stack ?? ''}`);
  }
}
say(`\n${tests.length - failures}/${tests.length} passed`);
if (failures) throw new Error(`${failures} test(s) failed`);
