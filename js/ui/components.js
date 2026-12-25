// Small reusable pieces of markup. Each function returns an HTML string.
// `ctx` is { season, state, ui }.

import {
  actualOf, divisionOfTeam, fullPriceOf, nameOf, opponentOf, positionOf,
  priceOf, projectionOf, statusOf, teamOf, tierOf,
} from '../engine.js';
import { RULES } from '../rules.js';
import { esc, points } from './format.js';

const STATUS_NAMES = {
  Q: 'Questionable', D: 'Doubtful', OUT: 'Out', IR: 'Injured reserve',
  FA: 'Free agent (released)', BYE: 'Bye week',
};

export function statusChip(status) {
  if (!status) return '';
  return `<span class="chip status-${status}" title="${STATUS_NAMES[status]}">` +
    `${status}<span class="sr-only"> (${STATUS_NAMES[status]})</span></span>`;
}

export function opponentLabel(key) {
  return RULES.opponents.ghosts.find((ghost) => ghost.key === key)?.label ?? 'Playoff game';
}

export const positionChip = (position) => `<span class="chip position">${position}</span>`;

export function stars(tier) {
  if (!tier) return '<span class="stars t0">Not in shop</span>';
  return `<span class="stars t${tier}" role="img" aria-label="Tier ${tier} of 5">` +
    `${'★'.repeat(tier)}<span class="stars-off">${'★'.repeat(5 - tier)}</span></span>`;
}

/** "DET vs CHI", "DET @ CHI", "DET BYE" or "Free agent". */
export function matchupText(season, id, week) {
  if (statusOf(season, id, week) === 'FA') return 'Free agent';
  return `${teamOf(season, id, week)} ${opponentOf(season, id, week)}`;
}

/** Last week's real points: a number, "DNP", "bye" or a dash in week 1. */
export function lastWeekText(season, id, week) {
  if (week === 1) return '–';
  const actual = actualOf(season, id, week - 1);
  if (actual !== null) return points(actual);
  return statusOf(season, id, week - 1) === 'BYE' ? 'bye' : 'DNP';
}

/** Debug mode only: the points this player is about to score. */
export function debugActual({ season, state, ui }, id) {
  if (!ui.debug || state.phase !== 'shop') return '';
  const actual = actualOf(season, id, state.week);
  return `<span class="chip debug" title="Debug: real points this week">` +
    `will score ${actual === null ? 'DNP' : points(actual)}</span>`;
}

/** Current price, with the pre-discount price struck through for injured players. */
export function priceText(season, id, week) {
  const price = priceOf(season, id, week);
  const full = fullPriceOf(season, id, week);
  const struck = price < full ? `<s><span class="sr-only">was </span>${full}g</s> ` : '';
  return `${struck}<b>${price}g</b>`;
}

export function playerCard(ctx, id, actions = '') {
  const { season, state } = ctx;
  const { week } = state;
  const status = statusOf(season, id, week);
  const division = status === 'FA' ? '' : (divisionOfTeam(teamOf(season, id, week)) ?? '');
  return `
    <article class="card player tier-${tierOf(season, id, week)}">
      <div class="player-title">
        <h3>${esc(nameOf(season, id))}</h3>
        ${positionChip(positionOf(season, id))}
        ${statusChip(status)}
      </div>
      <div class="player-meta">
        <span>${esc(matchupText(season, id, week))}</span>
        <span>${division}</span>
      </div>
      <div class="player-numbers">
        ${stars(tierOf(season, id, week))}
        <span>Proj <b>${points(projectionOf(season, id, week))}</b></span>
        <span>Last <b>${lastWeekText(season, id, week)}</b></span>
        ${debugActual(ctx, id)}
      </div>
      <div class="player-actions">${actions}</div>
    </article>`;
}

/** A ring that fills to the win chance. */
export function winRing(percent) {
  const radius = 26;
  const length = 2 * Math.PI * radius;
  return `
    <svg class="ring" viewBox="0 0 64 64" role="img" aria-label="${percent}% win chance">
      <circle class="ring-track" cx="32" cy="32" r="${radius}" />
      <circle class="ring-fill" cx="32" cy="32" r="${radius}"
        stroke-dasharray="${(percent / 100) * length} ${length}" />
      <text x="32" y="37" text-anchor="middle">${percent}%</text>
    </svg>`;
}
