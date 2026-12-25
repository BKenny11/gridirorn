// The Matchup view: the opponents and the bet. After a week is played it shows
// the result instead.

import { RULES } from '../rules.js';
import {
  betReturn, isPlayoffWeek, maxBet, nameOf, positionOf, projectLineup,
  projectionOf, startersOf, statusOf, winChance,
} from '../engine.js';
import {
  debugActual, matchupText, opponentLabel, statusChip, winRing,
} from './components.js';
import { esc, percentBonus, points } from './format.js';
import { resultBody } from './resultSheet.js';

function opponentCard(ctx, opponent) {
  const { season, state } = ctx;
  const { week } = state;
  const chance = winChance(season, state, opponent);
  const ghost = RULES.opponents.ghosts.find((g) => g.key === opponent.key);
  const picked = state.pick === opponent.key;
  const bonus = chance.theirs.bonus;

  const roster = opponent.ids.map((id) => `
    <li>
      <span class="chip position">${positionOf(season, id)}</span>
      <span class="slot-player">
        <span class="slot-name">${esc(nameOf(season, id))} ${statusChip(statusOf(season, id, week))}</span>
        <span class="slot-sub">${esc(matchupText(season, id, week))} ${debugActual(ctx, id)}</span>
      </span>
      <b class="slot-points">${points(projectionOf(season, id, week))}</b>
    </li>`).join('');

  return `
    <article class="card opponent ${picked ? 'picked' : ''}">
      <header>
        ${winRing(chance.percent)}
        <div>
          <h3>${opponentLabel(opponent.key)}</h3>
          <p>${ghost ? `A win is worth <b>${ghost.leaguePoints} league pts</b>` : 'Lose and your run ends'}</p>
          <p>A winning bet returns <b>${(100 / chance.percent).toFixed(2)}×</b></p>
        </div>
      </header>
      <p class="opponent-total">
        Projects <b>${points(opponent.projected)}</b>
        <span>Target ${points(opponent.target)}, ${Math.round(opponent.ratio * 100)}% of par</span>
        ${bonus.bonus ? `<span>includes ${percentBonus(bonus.bonus)} ${bonus.division}</span>` : ''}
      </p>
      <ul class="opponent-roster">${roster}</ul>
      ${isPlayoffWeek(week) ? '' : `
        <button class="pill ${picked ? 'primary' : 'glass'} wide" data-action="pick"
                data-opponent="${opponent.key}" data-key="pick-${opponent.key}" aria-pressed="${picked}">
          ${picked ? 'Chosen' : `Choose ${opponentLabel(opponent.key).toLowerCase()}`}
        </button>`}
    </article>`;
}

/** What a winning bet of `amount` would hand back, in words. */
export function betSummary({ season, state }, amount) {
  const opponent = state.opponents.find((o) => o.key === state.pick);
  if (!opponent) return 'Choose an opponent to see the payout.';
  if (!amount) return 'No bet this week.';
  const { percent } = winChance(season, state, opponent);
  const payout = betReturn(amount, percent);
  if (payout <= amount) {
    return `At ${percent}%, a ${amount}g bet only returns <b>${payout}g</b> (0g profit). Bet more for a payout.`;
  }
  return `Win and you get back <b>${payout}g</b>. Lose and the ${amount}g is gone.`;
}

function betPanel(ctx) {
  const { state } = ctx;
  const max = maxBet(state);
  const amount = Math.min(state.bet, max);
  const limit = isPlayoffWeek(state.week) ? 'all your gold in the playoffs' : 'half your gold';
  return `
    <section class="bet card" aria-label="Bet">
      <div class="bet-head">
        <h2>Bet <small>up to ${max}g, ${limit}</small></h2>
        <output id="bet-amount">${amount}g</output>
      </div>
      <div class="bet-controls">
        <button class="round glass" data-action="bet-step" data-step="-1" data-key="bet-less"
                aria-label="Bet 1 less" ${amount <= 0 ? 'disabled' : ''}>−</button>
        <input type="range" id="bet-slider" data-key="bet-slider" min="0" max="${max}" value="${amount}"
               aria-label="Bet amount" ${max ? '' : 'disabled'}>
        <button class="round glass" data-action="bet-step" data-step="1" data-key="bet-more"
                aria-label="Bet 1 more" ${amount >= max ? 'disabled' : ''}>+</button>
        <button class="pill glass" data-action="bet-max" data-key="bet-max"
                ${max === 0 || amount >= max ? 'disabled' : ''}>Max</button>
      </div>
      <p class="note" id="bet-summary">${betSummary(ctx, amount)}</p>
    </section>`;
}

export function renderMatchup(ctx) {
  const { season, state } = ctx;
  if (state.phase === 'result' || state.outcome) {
    return `<section class="card result-inline">${resultBody(ctx)}</section>`;
  }
  const mine = projectLineup(season, startersOf(state.lineup), state.week);
  return `
    <div class="view-heading">
      <h2>${isPlayoffWeek(state.week) ? `Playoff game, Week ${state.week}` : 'This week’s opponents'}</h2>
      <p>Your lineup projects <b>${points(mine.total)}</b></p>
    </div>
    <div class="grid opponent-grid">
      ${state.opponents.map((opponent) => opponentCard(ctx, opponent)).join('')}
    </div>
    ${betPanel(ctx)}`;
}
