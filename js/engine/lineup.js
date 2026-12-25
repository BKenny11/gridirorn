// Starting lineups: which player fits which slot, the division bonus, and
// projected / actual lineup scores.
// A lineup is an array aligned with the level's slots; empty slots are null.

import { RULES } from '../rules.js';
import {
  actualOf, divisionOfTeam, positionOf, projectionOf, statusOf, teamOf, tierOf,
} from './players.js';

export const slotsForLevel = (level) => RULES.levels[level - 1].slots;

export function fitsSlot(position, slot) {
  return slot === 'FLEX' ? RULES.flexPositions.includes(position) : position === slot;
}

/**
 * Move starters into slots that fit them after the level changes.
 * Each player takes a slot of his own position first, then a FLEX slot.
 */
export function remapLineup(season, lineup, level) {
  const slots = slotsForLevel(level);
  const result = slots.map(() => null);
  const starters = [...new Set(lineup.filter((id) => id !== null))];
  const leftovers = [];

  for (const id of starters) {
    const position = positionOf(season, id);
    const index = slots.findIndex((slot, i) => result[i] === null && slot === position);
    if (index >= 0) result[index] = id;
    else leftovers.push(id);
  }
  for (const id of leftovers) {
    const position = positionOf(season, id);
    const index = slots.findIndex((slot, i) => result[i] === null && fitsSlot(position, slot));
    if (index >= 0) result[index] = id;
  }
  return result;
}

/** Best lineup by projection: fixed positions first, then FLEX. */
export function autoFill(season, roster, level, week) {
  const slots = slotsForLevel(level);
  const result = slots.map(() => null);
  const used = new Set();
  const ranked = [...roster].sort(
    (a, b) =>
      projectionOf(season, b, week) - projectionOf(season, a, week) ||
      tierOf(season, b, week) - tierOf(season, a, week) ||
      (a < b ? -1 : a > b ? 1 : 0),
  );
  const order = slots
    .map((slot, index) => index)
    .sort((a, b) => (slots[a] === 'FLEX') - (slots[b] === 'FLEX') || a - b);

  for (const index of order) {
    const id = ranked.find(
      (candidate) => !used.has(candidate) && fitsSlot(positionOf(season, candidate), slots[index]),
    );
    if (id) {
      result[index] = id;
      used.add(id);
    }
  }
  return result;
}

/**
 * The single best division bonus among these starters.
 * Free agents (FA) no longer belong to a team, so they don't count toward a division.
 * Returns { multiplier, bonus, division, starters, allTeams }.
 */
export function divisionBonus(season, ids, week) {
  const groups = new Map(); // division -> { starters, teams }
  for (const id of ids) {
    if (statusOf(season, id, week) === 'FA') continue;
    const team = teamOf(season, id, week);
    const division = divisionOfTeam(team);
    if (!division) continue;
    let group = groups.get(division);
    if (!group) groups.set(division, (group = { starters: 0, teams: new Set() }));
    group.starters += 1;
    group.teams.add(team);
  }

  const { byStarterCount, oneFromEveryTeam } = RULES.divisionBonus;
  let best = { multiplier: 1, bonus: 0, division: null, starters: 0, allTeams: false };
  for (const [division, group] of groups) {
    const allTeams = group.teams.size === RULES.divisions[division].length;
    const step = byStarterCount.find((rule) => group.starters >= rule.starters);
    let bonus = step ? step.bonus : 0;
    if (allTeams) bonus = Math.max(bonus, oneFromEveryTeam);
    if (bonus > best.bonus) {
      best = { multiplier: 1 + bonus, bonus, division, starters: group.starters, allTeams };
    }
  }
  return best;
}

/**
 * Projected score of a set of starters, and the variance used for win chance.
 * Scaling every player's score by the division multiplier scales each SD by the same factor.
 */
export function projectLineup(season, ids, week) {
  const bonus = divisionBonus(season, ids, week);
  let base = 0;
  let variance = 0;
  for (const id of ids) {
    const projection = projectionOf(season, id, week);
    base += projection;
    const sd = RULES.winModel.sdFraction * projection * bonus.multiplier;
    variance += sd * sd;
  }
  return { total: base * bonus.multiplier, base, variance, bonus };
}

/** Real score of a set of starters, rounded to 2 decimals. */
export function scoreLineup(season, ids, week) {
  const bonus = divisionBonus(season, ids, week);
  const base = ids.reduce((sum, id) => sum + (actualOf(season, id, week) ?? 0), 0);
  return Math.floor(base * bonus.multiplier * 100 + 0.5) / 100;
}

/** The players actually in the lineup (empty slots removed). */
export const startersOf = (lineup) => lineup.filter((id) => id !== null);
