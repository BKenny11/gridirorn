// Rolling the 5-player shop.

import { RULES } from '../rules.js';
import { positionOf } from './players.js';

/** Buyable player ids grouped by tier: pool[1] .. pool[5]. */
export function shopPool(season, week, ownedIds) {
  const owned = new Set(ownedIds);
  const pool = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const player of season.players) {
    const tier = player.c[week - 1];
    if (tier > 0 && !owned.has(player.id)) pool[tier].push(player.id);
  }
  return pool;
}

function rollTier(rng, level) {
  const odds = RULES.shop.tierOdds[level - 1];
  const roll = rng.next() * 100;
  let total = 0;
  for (let i = 0; i < odds.length; i++) {
    total += odds[i];
    if (roll < total) return i + 1;
  }
  return 1;
}

/** A random player of the rolled tier, falling back to lower tiers, then higher. */
function pickFromTier(rng, pool, tier, taken) {
  const order = [];
  for (let t = tier; t >= 1; t--) order.push(t);
  for (let t = tier + 1; t <= 5; t++) order.push(t);
  for (const t of order) {
    const candidates = pool[t].filter((id) => !taken.includes(id));
    if (candidates.length) return rng.pick(candidates);
  }
  return null;
}

/** Week 1 only: make sure every required position is on offer. */
function guaranteePositions(season, rng, shop, pool) {
  for (const position of RULES.shop.weekOneRequiredPositions) {
    const positions = shop.map((id) => (id ? positionOf(season, id) : null));
    if (positions.includes(position)) continue;

    // Replace an empty slot, the filler position (TE), or a duplicate.
    // With 5 cards and 3 required positions, at least one such slot always exists.
    const index = positions.findIndex(
      (p) =>
        p === null ||
        p === RULES.shop.weekOneFillerPosition ||
        positions.filter((other) => other === p).length > 1,
    );
    if (index < 0) continue;

    // Tier 1 if possible, otherwise the next tier up that has one
    for (let tier = 1; tier <= 5; tier++) {
      const candidates = pool[tier].filter(
        (id) => positionOf(season, id) === position && !shop.includes(id),
      );
      if (candidates.length) {
        shop[index] = rng.pick(candidates);
        break;
      }
    }
  }
}

/** Returns an array of player ids (null if the pool has run dry). */
export function rollShop(season, rng, { week, level, ownedIds }) {
  const pool = shopPool(season, week, ownedIds);
  const shop = [];
  for (let i = 0; i < RULES.shop.size; i++) {
    shop.push(pickFromTier(rng, pool, rollTier(rng, level), shop));
  }
  if (week === 1) guaranteePositions(season, rng, shop, pool);
  return shop;
}
