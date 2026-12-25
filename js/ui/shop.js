// The Shop view.

import { RULES } from '../rules.js';
import { isPlayoffWeek, priceOf, projectLineup, startersOf } from '../engine.js';
import { playerCard, priceText } from './components.js';
import { points } from './format.js';
import { renderOddsStrip } from './oddsStrip.js';

function shopCard(ctx, id, slot) {
  if (!id) return '<div class="card bought">Bought</div>';
  const { season, state } = ctx;
  const price = priceOf(season, id, state.week);
  const full = state.roster.length >= RULES.roster.size;
  const blocked = full || state.gold < price;
  return playerCard(ctx, id, `
    <button class="pill primary" data-action="buy" data-slot="${slot}" data-key="buy-${slot}"
            ${blocked ? 'data-blocked' : ''}>
      Buy ${priceText(season, id, state.week)}
    </button>`);
}

function oddsLine(level) {
  const odds = RULES.shop.tierOdds[level - 1]
    .map((chance, i) => `<span class="t${i + 1}" title="Tier ${i + 1}">${i + 1}★ ${chance}%</span>`)
    .join('');
  return `<p class="tier-odds"><span class="sr-only">Shop odds at level ${level}: </span>${odds}</p>`;
}

export function renderShop(ctx) {
  const { season, state } = ctx;
  if (state.phase !== 'shop' || state.outcome) {
    return `
      <section class="empty card">
        <h2>The shop is closed</h2>
        <p>${state.outcome
          ? 'This run is over. Start a new one from Settings.'
          : `Week ${state.week} has been played. Start next week to get a new shop.`}</p>
      </section>`;
  }

  const { economy } = RULES;
  const maxLevel = state.level >= RULES.levels.length;
  const projected = projectLineup(season, startersOf(state.lineup), state.week).total;
  return `
    ${renderOddsStrip(ctx)}
    <div class="view-heading">
      <h2>${isPlayoffWeek(state.week) ? 'Playoff shop' : 'Shop'}</h2>
      <p>Your lineup projects <b>${points(projected)}</b></p>
    </div>
    <div class="toolbar">
      <button class="pill glass" data-action="reroll" data-key="reroll"
              ${state.gold < economy.rerollCost ? 'data-blocked' : ''}>
        Reroll <b>${economy.rerollCost}g</b>
      </button>
      <button class="pill glass" data-action="buy-xp" data-key="buy-xp"
              ${maxLevel || state.gold < economy.buyXpCost ? 'data-blocked' : ''}>
        ${maxLevel ? 'Max level' : `Buy ${economy.buyXpAmount} XP <b>${economy.buyXpCost}g</b>`}
      </button>
    </div>
    <div class="grid shop-grid">
      ${state.shop.map((id, slot) => shopCard(ctx, id, slot)).join('')}
    </div>
    ${oddsLine(state.level)}
    <p class="note">${state.roster.length} of ${RULES.roster.size} roster spots used.</p>`;
}
