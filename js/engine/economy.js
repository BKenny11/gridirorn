// Weekly income and betting arithmetic.

import { RULES } from '../rules.js';

export function interestFor(gold) {
  const { interestPer, interestMax } = RULES.economy;
  return Math.min(interestMax, Math.floor(gold / interestPer));
}

/** `streak` is positive for wins in a row, negative for losses in a row. */
export function streakGoldFor(streak) {
  const step = RULES.economy.streakGold.find((rule) => Math.abs(streak) >= rule.streak);
  return step ? step.gold : 0;
}

export function incomeFor(gold, streak) {
  const base = RULES.economy.baseIncome;
  const interest = interestFor(gold);
  const streakGold = streakGoldFor(streak);
  return { base, interest, streakGold, total: base + interest + streakGold };
}

export function maxBetFor(gold, isPlayoff) {
  const { regularMaxFraction, playoffMaxFraction } = RULES.betting;
  return Math.floor(gold * (isPlayoff ? playoffMaxFraction : regularMaxFraction));
}

/**
 * What a winning bet returns (stake included) at fair odds.
 * Same as stake + floor(stake x (1/p - 1)), written with whole numbers so
 * rounding errors can't cost a gold.
 */
export function betReturn(stake, winPercent) {
  return stake + Math.floor((stake * (100 - winPercent)) / winPercent);
}
