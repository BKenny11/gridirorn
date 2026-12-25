// Bottom sheet for filling one lineup slot.

import {
  fitsSlot, nameOf, positionOf, projectionOf, slotsForLevel, statusOf,
} from '../engine.js';
import { debugActual, matchupText, positionChip, statusChip } from './components.js';
import { esc, points } from './format.js';

export function assignSheet(getContext, slotIndex) {
  return () => {
    const ctx = getContext();
    const { season, state } = ctx;
    const slot = slotsForLevel(state.level)[slotIndex];
    const current = state.lineup[slotIndex];
    const slots = slotsForLevel(state.level);

    const eligible = state.roster
      .filter((id) => fitsSlot(positionOf(season, id), slot))
      .sort((a, b) => projectionOf(season, b, state.week) - projectionOf(season, a, state.week));

    const rows = eligible.map((id) => {
      const startingAt = state.lineup.indexOf(id);
      const where = id === current
        ? 'in this slot'
        : startingAt >= 0 ? `starting at ${slots[startingAt]}` : 'on the bench';
      return `
        <li>
          <button class="slot ${id === current ? 'current' : ''}" data-action="assign"
                  data-slot="${slotIndex}" data-player="${id}" data-key="assign-${id}">
            ${positionChip(positionOf(season, id))}
            <span class="slot-player">
              <span class="slot-name">${esc(nameOf(season, id))} ${statusChip(statusOf(season, id, state.week))}</span>
              <span class="slot-sub">${esc(matchupText(season, id, state.week))}, ${where} ${debugActual(ctx, id)}</span>
            </span>
            <b class="slot-points">${points(projectionOf(season, id, state.week))}</b>
          </button>
        </li>`;
    });

    return {
      title: `Choose your ${slot}`,
      body: `
        ${rows.length
          ? `<ul class="slots card">${rows.join('')}</ul>`
          : `<p class="note">No one on your roster can play ${slot}. Buy a player in the Shop.</p>`}
        ${current ? `
          <button class="pill quiet wide" data-action="assign" data-slot="${slotIndex}" data-player=""
                  data-key="assign-none">Leave this slot empty</button>` : ''}`,
    };
  };
}
