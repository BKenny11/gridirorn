// Par scores, ghost opponents and win chance.
// Nothing here looks at your roster or lineup, so opponents can't react to you.

import { RULES } from '../rules.js';
import { projectLineup, slotsForLevel } from './lineup.js';

export const isPlayoffWeek = (week) => week > RULES.season.regularWeeks;

// --- Par ---------------------------------------------------------------------

/** "Tier T" of the par player in this week (may be fractional). */
export function parTier(week) {
  const { startTier, endTier, playoffTiers } = RULES.opponents.par;
  const lastWeek = RULES.season.regularWeeks;
  if (week > lastWeek) return playoffTiers[week - lastWeek - 1];
  return startTier + ((endTier - startTier) * (week - 1)) / (lastWeek - 1);
}

function averageProjectionOfTier(season, week, tier) {
  let sum = 0;
  let count = 0;
  for (const player of season.players) {
    if (player.c[week - 1] === tier && player.j[week - 1] > 0) {
      sum += player.j[week - 1];
      count += 1;
    }
  }
  return count ? sum / count : 0;
}

/** The slot list of the level whose size matches this week's par lineup. */
export function parSlots(week) {
  const size = RULES.opponents.par.lineupSizeByWeek[week - 1];
  const level = RULES.levels.findIndex((entry) => entry.slots.length === size) + 1;
  return slotsForLevel(level);
}

/** Linearly interpolate between the surrounding integer tiers' average projections. */
export function parScore(season, week) {
  const tier = parTier(week);
  const low = Math.floor(tier);
  const high = Math.min(low + 1, 5);
  const lowAverage = averageProjectionOfTier(season, week, low);
  const highAverage = averageProjectionOfTier(season, week, high);
  const perSlot = lowAverage + (highAverage - lowAverage) * (tier - low);
  return perSlot * parSlots(week).length;
}

// --- Ghost lineups -------------------------------------------------------------

/** Players a ghost may use this week, grouped by slot type. */
function ghostPools(season, week) {
  const pools = { QB: [], RB: [], WR: [], TE: [], FLEX: [] };
  for (const player of season.players) {
    if (player.c[week - 1] > 0 && player.j[week - 1] > 0) pools[player.p].push(player.id);
  }
  pools.FLEX = RULES.flexPositions.flatMap((position) => pools[position]);
  return pools;
}

function randomLineup(rng, slots, pools) {
  const lineup = [];
  for (const slot of slots) {
    let id = rng.pick(pools[slot]);
    for (let tries = 0; lineup.includes(id) && tries < 50; tries++) id = rng.pick(pools[slot]);
    lineup.push(id);
  }
  return lineup;
}

/** A random lineup whose projection (with its own division bonus) is near target. */
function buildGhost(season, rng, week, slots, pools, target) {
  const { samples, refineTolerance, refineSwaps } = RULES.opponents;
  let best = null;
  let bestGap = Infinity;

  const consider = (lineup) => {
    const gap = Math.abs(projectLineup(season, lineup, week).total - target);
    if (gap < bestGap) {
      best = lineup;
      bestGap = gap;
    }
  };

  for (let i = 0; i < samples; i++) consider(randomLineup(rng, slots, pools));

  // Sampling fell short (usually a very strong target): try one-player swaps
  for (let i = 0; i < refineSwaps && bestGap > target * refineTolerance; i++) {
    const slot = rng.int(slots.length);
    const id = rng.pick(pools[slots[slot]]);
    if (best.includes(id)) continue;
    const trial = [...best];
    trial[slot] = id;
    consider(trial);
  }
  return best;
}

/**
 * This week's opponents: three ghosts in the regular season, one in the playoffs.
 * Each is { key, par, ratio, target, ids, projected }.
 */
export function generateOpponents(season, rng, { week, leaguePoints }) {
  const par = parScore(season, week);
  const slots = parSlots(week);
  const pools = ghostPools(season, week);

  let kinds = RULES.opponents.ghosts;
  if (isPlayoffWeek(week)) {
    const { playoffEasyPoints, playoffOpponentRatio, playoffEasyOpponentRatio } = RULES.season;
    const ratio = leaguePoints >= playoffEasyPoints ? playoffEasyOpponentRatio : playoffOpponentRatio;
    kinds = [{ key: 'playoff', ratio }];
  }

  return kinds.map(({ key, ratio }) => {
    const ids = buildGhost(season, rng, week, slots, pools, par * ratio);
    const projected = projectLineup(season, ids, week).total;
    return { key, par, ratio, target: par * ratio, ids, projected };
  });
}

// --- Win chance ------------------------------------------------------------------

/** Error function, Abramowitz and Stegun 7.1.26. */
function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const y = 1 - poly * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/** Normal approximation. Both arguments come from projectLineup(). */
export function winProbability(mine, theirs) {
  const sd = Math.sqrt(mine.variance + theirs.variance);
  if (sd === 0) return mine.total > theirs.total ? 1 : 0;
  return 0.5 * (1 + erf((mine.total - theirs.total) / sd / Math.SQRT2));
}

/** The whole-percent win chance shown on screen. Payouts use this number. */
export function displayedWinPercent(probability) {
  const { minWinPercent, maxWinPercent } = RULES.betting;
  return Math.min(maxWinPercent, Math.max(minWinPercent, Math.floor(probability * 100 + 0.5)));
}
