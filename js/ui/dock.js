// The floating bottom area: the main action button and the tab selection.

import {
  autoFill, maxBet, playBlocker, startersOf, winChance,
} from '../engine.js';
import { opponentLabel } from './components.js';

/** Starting slots that are empty even though a benched player could fill them. */
function fillableSlots(season, state) {
  const best = autoFill(season, state.roster, state.level, state.week);
  const possible = startersOf(best).length;
  return Math.max(0, possible - startersOf(state.lineup).length);
}

function playButton({ season, state }) {
  const blocker = playBlocker(season, state);
  let detail = blocker;
  if (!blocker) {
    const opponent = state.opponents.find((o) => o.key === state.pick);
    const { percent } = winChance(season, state, opponent);
    detail = `${opponentLabel(state.pick)}, ${percent}% to win`;
    const bet = Math.min(state.bet, maxBet(state));
    if (bet) detail += `, ${bet}g bet`;
  }
  const empty = blocker ? 0 : fillableSlots(season, state);
  if (empty) detail = `${empty} empty slot${empty > 1 ? 's' : ''}! ${detail}`;

  return `
    <button class="play ${blocker ? 'blocked' : ''}" data-action="play" data-key="play">
      <span class="play-title">Play Week ${state.week}</span>
      <span class="play-detail ${empty ? 'warn' : ''}">${detail}</span>
    </button>`;
}

function afterGameButtons({ state }) {
  const next = state.outcome
    ? '<button class="play" data-action="settings" data-key="play"><span class="play-title">New run</span><span class="play-detail">This one is over</span></button>'
    : `<button class="play" data-action="next-week" data-key="play"><span class="play-title">Start Week ${state.week + 1}</span><span class="play-detail">Collect income and shop</span></button>`;
  return `
    <div class="dock-row">
      <button class="pill glass" data-action="show-result" data-key="result">Result</button>
      ${next}
    </div>`;
}

export function renderDockAction(ctx) {
  const { state } = ctx;
  return state.phase === 'shop' && !state.outcome ? playButton(ctx) : afterGameButtons(ctx);
}

/** The tabs are fixed markup in index.html; just mark the current one. */
export function updateTabs(nav, currentView) {
  const buttons = [...nav.querySelectorAll('button')];
  buttons.forEach((button, index) => {
    if (button.dataset.view === currentView) {
      button.setAttribute('aria-current', 'page');
      nav.style.setProperty('--active', index);
    } else {
      button.removeAttribute('aria-current');
    }
  });
}
