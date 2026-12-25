// The Log view: one row per week played.

import { opponentLabel } from './components.js';
import { score } from './format.js';

function betText(row) {
  if (!row.bet) return '–';
  return row.won ? `+${row.payout - row.bet}g` : `−${row.bet}g`;
}

export function renderLog({ state }) {
  const rows = [...state.log].reverse().map((row) => `
    <tr>
      <td>${row.week}</td>
      <td>${opponentLabel(row.opponent).replace(' game', '')}</td>
      <td>${row.winPercent}%</td>
      <td class="${row.won ? 'win' : 'loss'}">
        ${row.won ? 'W' : 'L'} <span class="log-score">${score(row.myScore)}<br>${score(row.oppScore)}</span>
      </td>
      <td>${betText(row)}</td>
      <td>${row.gold}</td>
      <td>${row.wins}-${row.losses}</td>
      <td>${row.leaguePoints}</td>
    </tr>`);

  return `
    <div class="view-heading">
      <h2>Season log</h2>
      <button class="pill glass" data-action="copy-log" data-key="copy-log">Copy run log</button>
    </div>
    ${rows.length ? `
      <div class="card scroll">
        <table class="log">
          <tr>
            <th>Wk</th><th>Opponent</th><th>Win</th><th>Score</th>
            <th>Bet</th><th>Gold</th><th>Record</th><th>LP</th>
          </tr>
          ${rows.join('')}
        </table>
      </div>` : '<p class="empty card">Play a week and it will show up here.</p>'}
    <p class="note">Seed ${state.seed}</p>`;
}
