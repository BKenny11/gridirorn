// Read-only lookups on the season data, plus prices.
// "season" = the NFL data. Weeks are numbered 1..17 everywhere.
// Short keys in data/players_2025.json keep the JSON compact:
//   n = name, p = position, t = team[], s = status[], j = projection[],
//   c = tier[] (0 = out of shop), a = actual PPR points[] (null = DNP).

import { RULES } from '../rules.js';

/** Turn the two JSON files into the object the rest of the engine uses. */
export function buildSeason(playersData, scheduleData) {
  const players = playersData.players;
  return {
    players,
    byId: new Map(players.map((player) => [player.id, player])),
    schedule: scheduleData,
    meta: playersData.meta,
  };
}

export const playerOf = (season, id) => season.byId.get(id);
export const nameOf = (season, id) => season.byId.get(id).n;
export const positionOf = (season, id) => season.byId.get(id).p;
export const teamOf = (season, id, week) => season.byId.get(id).t[week - 1];
export const statusOf = (season, id, week) => season.byId.get(id).s[week - 1];
export const projectionOf = (season, id, week) => season.byId.get(id).j[week - 1];
export const tierOf = (season, id, week) => season.byId.get(id).c[week - 1];

/** Real PPR points that week, or null if the player did not play. */
export const actualOf = (season, id, week) => season.byId.get(id).a[week - 1];

/** "vs PHI", "@ PHI" or "BYE". */
export function opponentOf(season, id, week) {
  return season.schedule[teamOf(season, id, week)]?.[week - 1] ?? 'BYE';
}

const DIVISION_BY_TEAM = {};
for (const [division, teams] of Object.entries(RULES.divisions)) {
  for (const team of teams) DIVISION_BY_TEAM[team] = division;
}
export const divisionOfTeam = (team) => DIVISION_BY_TEAM[team] ?? null;

// --- Prices -----------------------------------------------------------------

/** Price before any injury discount. Tier 0 (out of the pool) counts as 1. */
export function fullPriceOf(season, id, week) {
  return Math.max(RULES.economy.minPrice, tierOf(season, id, week));
}

export function priceOf(season, id, week) {
  const { discountStatuses, injuryDiscount, minPrice } = RULES.economy;
  const discount = discountStatuses.includes(statusOf(season, id, week)) ? injuryDiscount : 0;
  return Math.max(minPrice, fullPriceOf(season, id, week) - discount);
}

export function sellValueOf(season, id, week) {
  const { sellPenalty, minSellValue } = RULES.economy;
  return Math.max(minSellValue, priceOf(season, id, week) - sellPenalty);
}

export function canGoOnIr(season, id, week) {
  return RULES.roster.irStatuses.includes(statusOf(season, id, week));
}
