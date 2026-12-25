// The rules, written from the values in rules.js so they can't drift from the code.

import { RULES } from '../rules.js';

const percent = (share) => `${Math.round(share * 100)}%`;
const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

function levelsTable() {
  const rows = RULES.levels.map((level, i) => {
    const odds = RULES.shop.tierOdds[i].join('/');
    return `<tr><td>${i + 1}</td><td>${level.slots.join(', ')}</td>
      <td>${level.xpToNext ?? '–'}</td><td>${odds}</td></tr>`;
  });
  return `<div class="scroll"><table>
    <thead><tr><th scope="col">Level</th><th scope="col">Starting slots</th><th scope="col">Next XP</th><th scope="col">Tier 1–5 odds %</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
}

export function rulesSheet() {
  const { season, economy, roster, shop, divisionBonus, opponents, winModel, betting,
    valueModel, tierCutoffs } = RULES;
  const playoffWeeks = `${season.regularWeeks + 1} to ${season.totalWeeks}`;
  const streak = [...economy.streakGold].reverse()
    .map((rule) => `${rule.streak}+ gives ${rule.gold}g`).join(', ');
  const counts = [...divisionBonus.byStarterCount].reverse()
    .map((rule) => `${rule.starters} starters from one division: +${percent(rule.bonus)}`);
  const multipliers = Object.entries(valueModel.statusMultipliers)
    .map(([status, m]) => `${status} ×${m}`).join(', ');
  const cutoffs = Object.entries(tierCutoffs)
    .map(([position, c]) => `<tr><td>${position}</td>${c.map((rank) => `<td>${rank}</td>`).join('')}</tr>`)
    .join('');

  return () => ({
    title: 'Rules',
    wide: true,
    body: `
      <div class="rules card">
        <h3>Season</h3>
        ${list([
          `Weeks 1 to ${season.regularWeeks} build your team. Weeks ${playoffWeeks} are the playoffs.`,
          `Earn ${season.playoffQualifyPoints} league points to qualify. The playoffs are single elimination.`,
          `Finishing with ${season.playoffEasyPoints}+ points lowers the playoff opponent to ${percent(season.playoffEasyOpponentRatio)} of par (otherwise ${percent(season.playoffOpponentRatio)}).`,
        ])}
        <h3>Gold and XP</h3>
        ${list([
          `Start with ${economy.startGold}g at level ${economy.startLevel}.`,
          `Each new week: ${economy.baseIncome}g, plus 1g per ${economy.interestPer}g banked (max ${economy.interestMax}g), plus ${economy.freeXpPerWeek} free XP.`,
          `Win or loss streaks: ${streak}.`,
          `Buy ${economy.buyXpAmount} XP for ${economy.buyXpCost}g. Reroll the shop for ${economy.rerollCost}g.`,
          `A player costs his tier in gold. ${economy.discountStatuses.join(' and ')} players cost ${economy.injuryDiscount}g less (minimum ${economy.minPrice}g).`,
          `Selling returns the current price minus ${economy.sellPenalty}g (minimum ${economy.minSellValue}g).`,
        ])}
        <h3>Levels, lineup and shop</h3>
        ${levelsTable()}
        ${list([
          `FLEX takes ${RULES.flexPositions.join(', ')}. Roster limit ${roster.size}, plus one IR slot.`,
          `Only ${roster.irStatuses.join(' or ')} players can go to IR. Once healthy, activate or sell him before you can play.`,
          `The shop offers ${shop.size} players. Week 1 always includes a ${shop.weekOneRequiredPositions.join(', a ')}.`,
        ])}
        <h3>Division bonus</h3>
        ${list([
          ...counts,
          `A starter from each of one division's four teams: +${percent(divisionBonus.oneFromEveryTeam)}.`,
          'Only your best division counts. Opponents get the bonus too.',
        ])}
        <h3>Opponents</h3>
        ${list([
          `Par rises from tier ${opponents.par.startTier} quality in Week 1 to tier ${opponents.par.endTier} in Week ${season.regularWeeks}, then ${opponents.par.playoffTiers.join(', ')} in the playoffs.`,
          `Par lineup size by week: ${opponents.par.lineupSizeByWeek.join(', ')}.`,
          ...opponents.ghosts.map((g) => `${g.label}: ${percent(g.ratio)} of par, a win is worth ${g.leaguePoints} league points.`),
          'Opponents never depend on your lineup. A tie counts as a loss.',
        ])}
        <h3>Win chance and betting</h3>
        ${list([
          `Each player's spread is ${winModel.sdFraction} × his projection. The win chance treats both totals as normal.`,
          `Bet up to ${percent(betting.regularMaxFraction)} of your gold (${percent(betting.playoffMaxFraction)} in the playoffs).`,
          'A winning bet returns your stake plus stake × (1 ÷ win chance − 1), rounded down, using the win chance on screen when you press Play.',
        ])}
        <h3>Player values</h3>
        ${list([
          `Each preseason ADP rank gets a prior from what that rank scored in 2024. The prior counts as ${valueModel.priorWeight} games against 2025 results.`,
          `Projection = value × status: ${multipliers}.`,
          `In the first ${valueModel.earlyWeeks} weeks of results a tier moves at most ${valueModel.maxEarlyTierStep} per week.`,
          'Scores are real 2025 PPR points. No kickers or defenses.',
        ])}
        <div class="scroll"><table>
          <thead><tr><th scope="col">Last rank in tier</th><th scope="col">5</th><th scope="col">4</th><th scope="col">3</th><th scope="col">2</th><th scope="col">1</th></tr></thead>
          <tbody>${cutoffs}</tbody>
        </table></div>
      </div>`,
  });
}
