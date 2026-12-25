// The result of the week just played. Used in the sheet and in the Matchup view.

import { RULES } from '../rules.js';
import { nameOf, opponentOf, teamOf } from '../engine.js';
import { opponentLabel } from './components.js';
import { esc, percentBonus, points, score, shortName } from './format.js';

/** One player's half of a side-by-side row. */
function side({ season, state }, player, week, className) {
  if (!player?.id) return `<div class="vs-side ${className}"><span class="vs-name">Empty</span></div><b class="vs-points">0.0</b>`;
  const game = `${teamOf(season, player.id, week)} ${opponentOf(season, player.id, week)}`;
  const actual = player.actual === null ? 'DNP' : points(player.actual);
  return `
    <div class="vs-side ${className}">
      <span class="vs-name" title="${esc(nameOf(season, player.id))}">${esc(shortName(nameOf(season, player.id)))}</span>
      <span class="vs-sub">${esc(game)}</span>
      <span class="vs-sub">proj ${points(player.projected)}</span>
    </div>
    <b class="vs-points">${actual}</b>`;
}

/** Your starters on the left, theirs on the right, matched up slot by slot. */
function versus(ctx, result) {
  // The two lineups can differ in size, so pair them by slot name
  const remaining = [...result.theirs];
  const pairs = result.mine.map((mine) => {
    const index = remaining.findIndex((theirs) => theirs.slot === mine.slot);
    const theirs = index >= 0 ? remaining.splice(index, 1)[0] : null;
    return { slot: mine.slot, mine, theirs };
  });
  for (const theirs of remaining) pairs.push({ slot: theirs.slot, mine: null, theirs });

  const none = '<div class="vs-side"></div><b class="vs-points"></b>';
  return pairs.map(({ slot, mine, theirs }) => `
    <div class="versus-row">
      ${mine ? side(ctx, mine, result.week, 'mine') : none}
      <span class="chip position">${slot}</span>
      ${theirs ? side(ctx, theirs, result.week, 'theirs') : none}
    </div>`).join('');
}

function verdict(state) {
  const { regularWeeks, playoffQualifyPoints } = RULES.season;
  if (state.outcome === 'champion') return 'You won the title!';
  if (state.outcome === 'eliminated') return `Eliminated in Week ${state.week}.`;
  if (state.outcome === 'missed') {
    return `Missed the playoffs with ${state.leaguePoints} league points (needed ${playoffQualifyPoints}).`;
  }
  if (state.week === regularWeeks) return 'You made the playoffs!';
  return '';
}

export function resultBody(ctx) {
  const { state } = ctx;
  const result = state.result;
  if (!result) return '<p class="note">No game has been played yet.</p>';

  const bet = !result.bet
    ? 'No bet.'
    : result.won
      ? `Your ${result.bet}g bet returned <b>${result.payout}g</b>.`
      : `You lost your <b>${result.bet}g</b> bet.`;
  const earned = result.pointsEarned ? `<b>+${result.pointsEarned}</b> league points.` : '';
  const bonusNote = (bonus) => (bonus.bonus ? `<span>${percentBonus(bonus.bonus)} ${bonus.division}</span>` : '');
  const end = verdict(state);

  return `
    <p class="result-line ${result.won ? 'win' : 'loss'}">
      Week ${result.week}: ${result.won ? 'Win' : 'Loss'}
    </p>
    <div class="scoreboard">
      <div>
        <span>You</span>
        <b data-count-to="${result.myScore}">${score(result.myScore)}</b>
        ${bonusNote(result.myBonus)}
      </div>
      <div>
        <span>${opponentLabel(result.opponent)} (you had ${result.winPercent}%)</span>
        <b data-count-to="${result.oppScore}">${score(result.oppScore)}</b>
        ${bonusNote(result.oppBonus)}
      </div>
    </div>
    <p class="outcome">${bet} ${earned}</p>
    ${end ? `<p class="verdict">${end}</p>` : ''}
    <div class="versus card">${versus(ctx, result)}</div>
    ${state.outcome
      ? '<button class="pill primary wide" data-action="settings" data-key="result-new">Start a new run</button>'
      : `<button class="pill primary wide" data-action="next-week" data-key="result-next">Next week</button>`}`;
}

export function resultSheet(getContext) {
  return () => ({ title: 'Result', body: resultBody(getContext()), wide: true });
}
