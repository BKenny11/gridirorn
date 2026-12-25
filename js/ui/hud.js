// The top bar.

import { RULES } from '../rules.js';
import { isPlayoffWeek } from '../engine.js';
import { streakText } from './format.js';

function stat(label, value, extra = '') {
  return `<div class="stat ${extra}"><span>${label}</span><b>${value}</b></div>`;
}

function levelStat(state) {
  const needed = RULES.levels[state.level - 1].xpToNext;
  const share = needed ? state.xp / needed : 1;
  const length = 2 * Math.PI * 15;
  const label = needed ? `${state.xp}/${needed} XP` : 'Max';
  return `
    <div class="stat level" title="Level ${state.level}: ${label}">
      <span>${label}</span>
      <svg viewBox="0 0 36 36" role="img" aria-label="Level ${state.level}, ${label}">
        <circle class="ring-track" cx="18" cy="18" r="15" />
        ${share ? `<circle class="ring-fill" cx="18" cy="18" r="15" stroke-dasharray="${share * length} ${length}" />` : ''}
        <text x="18" y="23" text-anchor="middle">${state.level}</text>
      </svg>
    </div>`;
}

/** League points drawn as a drive down the field towards the playoff line. */
function driveMeter(state) {
  const goal = RULES.season.playoffQualifyPoints;
  const share = Math.min(1, state.leaguePoints / goal);
  return `
    <div class="drive">
      <div class="drive-field" role="img"
           aria-label="${state.leaguePoints} of ${goal} league points needed for the playoffs">
        <div class="drive-gain" style="width:${share * 100}%"></div>
      </div>
      <span class="drive-text"><b>${state.leaguePoints}</b>/${goal} league pts</span>
    </div>`;
}

/** In the playoffs the drive meter becomes the three-round bracket. */
function bracket(state) {
  const rounds = [];
  for (let week = RULES.season.regularWeeks + 1; week <= RULES.season.totalWeeks; week++) {
    const played = state.log.find((row) => row.week === week);
    const status = played ? (played.won ? 'won' : 'lost') : week === state.week ? 'now' : '';
    const name = week === RULES.season.totalWeeks ? 'Title game' : `Week ${week}`;
    rounds.push(`<li class="${status}">${name}${played ? (played.won ? ' ✓' : ' ✕') : ''}</li>`);
  }
  return `<ol class="bracket" aria-label="Playoff bracket">${rounds.join('')}</ol>`;
}

export function renderHud({ state }) {
  return `
    <div class="hud-row">
      ${stat('Week', state.week)}
      ${stat('Gold', state.gold, 'gold')}
      ${levelStat(state)}
      ${stat('Record', `${state.wins}-${state.losses}`)}
      ${stat('Streak', streakText(state.streak))}
      <button class="icon-button" data-action="settings" data-key="settings" aria-label="Settings">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
          <circle cx="16" cy="7" r="2.4" /><circle cx="8" cy="17" r="2.4" />
        </svg>
      </button>
    </div>
    ${isPlayoffWeek(state.week) ? bracket(state) : driveMeter(state)}`;
}
