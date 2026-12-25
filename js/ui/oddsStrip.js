// Live win chances while you shop and set your lineup. Tap one to choose it.

import { winChance } from '../engine.js';
import { opponentLabel } from './components.js';

export function renderOddsStrip({ season, state }) {
  const options = state.opponents.map((opponent) => {
    const { percent } = winChance(season, state, opponent);
    return `
      <button data-action="pick" data-opponent="${opponent.key}" data-key="odds-${opponent.key}"
              aria-pressed="${state.pick === opponent.key}">
        <span>${opponentLabel(opponent.key)}</span>
        <b>${percent}%</b>
      </button>`;
  });
  return `<div class="segmented glass" role="group" aria-label="Your win chance against each opponent">
    ${options.join('')}
  </div>`;
}
