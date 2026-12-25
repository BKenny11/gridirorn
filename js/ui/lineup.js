// The Lineup view: starting slots, injured reserve and the bench.

import { RULES } from '../rules.js';
import {
  canGoOnIr, nameOf, positionOf, projectLineup, projectionOf, sellValueOf, slotsForLevel,
  startersOf, statusOf,
} from '../engine.js';
import {
  debugActual, matchupText, playerCard, positionChip, statusChip,
} from './components.js';
import { esc, percentBonus, points } from './format.js';
import { renderOddsStrip } from './oddsStrip.js';

export function divisionBadge(bonus) {
  if (!bonus.bonus) {
    const first = RULES.divisionBonus.byStarterCount.at(-1);
    return `<span class="badge muted">No division bonus (needs ${first.starters} starters from one division)</span>`;
  }
  const detail = bonus.allTeams ? 'one from every team' : `${bonus.starters} starters`;
  return `<span class="badge">${percentBonus(bonus.bonus)} ${bonus.division}, ${detail}</span>`;
}

function slotRow(ctx, slot, index, editable) {
  const { season, state } = ctx;
  const id = state.lineup[index];
  const body = id
    ? `<span class="slot-player">
         <span class="slot-name">${esc(nameOf(season, id))} ${statusChip(statusOf(season, id, state.week))}</span>
         <span class="slot-sub">${esc(matchupText(season, id, state.week))} ${debugActual(ctx, id)}</span>
       </span>
       <b class="slot-points">${points(projectionOf(season, id, state.week))}</b>`
    : `<span class="slot-player"><span class="slot-empty">Empty. Tap to choose a player</span></span>
       <b class="slot-points">0.0</b>`;
  return `
    <li>
      <button class="slot" data-action="open-slot" data-slot="${index}" data-key="slot-${index}"
              ${editable ? '' : 'disabled'}>
        <span class="chip position">${slot}</span>
        ${body}
      </button>
    </li>`;
}

function sellButton({ season, state }, id) {
  return `<button class="pill quiet" data-action="sell" data-player="${id}" data-key="sell-${id}">
    Sell ${sellValueOf(season, id, state.week)}g</button>`;
}

function benchCard(ctx, id, editable) {
  const { season, state } = ctx;
  if (!editable) return playerCard(ctx, id);
  const toIr = !state.ir && canGoOnIr(season, id, state.week)
    ? `<button class="pill quiet" data-action="to-ir" data-player="${id}" data-key="ir-${id}">Move to IR</button>`
    : '';
  return playerCard(ctx, id, sellButton(ctx, id) + toIr);
}

function injuredReserve(ctx, editable) {
  const { season, state } = ctx;
  if (!state.ir) {
    return `<p class="note">Empty. A player listed ${RULES.roster.irStatuses.join(' or ')} can wait here
      without using a roster spot.</p>`;
  }
  const healthy = !canGoOnIr(season, state.ir, state.week);
  const warning = healthy && editable
    ? `<p class="warning" role="alert">${esc(nameOf(season, state.ir))} is no longer injured. Activate or sell
       him before you can play Week ${state.week}.</p>`
    : '';
  const actions = editable
    ? `<button class="pill ${healthy ? 'primary' : 'quiet'}" data-action="activate" data-key="activate">Activate</button>
       ${sellButton(ctx, state.ir)}`
    : '';
  return warning + playerCard(ctx, state.ir, actions);
}

export function renderLineup(ctx) {
  const { season, state } = ctx;
  const editable = state.phase === 'shop' && !state.outcome;
  const starters = startersOf(state.lineup);
  const projected = projectLineup(season, starters, state.week);
  const bench = state.roster
    .filter((id) => !state.lineup.includes(id))
    .sort((a, b) => projectionOf(season, b, state.week) - projectionOf(season, a, state.week));
  const sellableStarters = starters.map((id) => `
    <li><span>${esc(nameOf(season, id))} ${positionChip(positionOf(season, id))}</span>${sellButton(ctx, id)}</li>`);

  return `
    ${editable ? renderOddsStrip(ctx) : ''}
    <div class="columns">
      <section>
        <div class="total card">
          <div>
            <span>Projected, Week ${state.week}</span>
            <b>${points(projected.total)}</b>
          </div>
          <button class="pill primary" data-action="auto-fill" data-key="auto-fill"
                  ${editable ? '' : 'disabled'}>Auto-fill</button>
          ${divisionBadge(projected.bonus)}
        </div>
        <ul class="slots card">
          ${slotsForLevel(state.level).map((slot, i) => slotRow(ctx, slot, i, editable)).join('')}
        </ul>
        ${editable && sellableStarters.length ? `
          <details class="card sell-starters" data-key="sell-starters">
            <summary>Sell a starter</summary>
            <ul>${sellableStarters.join('')}</ul>
          </details>` : ''}
      </section>
      <section>
        <h2>Injured reserve</h2>
        ${injuredReserve(ctx, editable)}
        <h2>Bench <small>${state.roster.length} of ${RULES.roster.size} roster spots used</small></h2>
        ${bench.length
          ? `<div class="grid">${bench.map((id) => benchCard(ctx, id, editable)).join('')}</div>`
          : '<p class="note">No one on the bench. Buy players in the Shop.</p>'}
      </section>
    </div>`;
}
