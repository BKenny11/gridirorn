// =============================================================================
//  RULES: every tunable number in the game lives in this one file.
//
//  Who reads it:
//    - the game            (js/engine/*.js, js/ui/*.js)
//    - the data pipeline   (scripts/build_data.py)
//    - the balance sim     (scripts/sim.py)
//
//  Keep it a plain data literal: numbers, strings, booleans, arrays and objects
//  only. No maths, function calls or variables, so the Python scripts can read
//  it too.
//
//  WHEN DOES A CHANGE TAKE EFFECT?
//    valueModel and tierCutoffs  -> rebuild the data:  python3 scripts/build_data.py
//    everything else             -> reload the page
// =============================================================================

export const RULES = {
  // sessionStorage key. Bump the suffix whenever the saved state changes shape;
  // older saves are then ignored.
  saveKey: 'gac-2025-v1',

  // ---------------------------------------------------------------------------
  // Season structure
  // ---------------------------------------------------------------------------
  season: {
    regularWeeks: 14,               // weeks 1..14 are the build phase
    totalWeeks: 17,                 // weeks after the build phase are playoffs
    playoffQualifyPoints: 21,       // league points needed after week 14
    playoffEasyPoints: 30,          // finish with this many for an easier bracket
    playoffOpponentRatio: 1.00,     // playoff opponent, as a share of par
    playoffEasyOpponentRatio: 0.95, // ... if you earned playoffEasyPoints
  },

  // ---------------------------------------------------------------------------
  // Economy
  // ---------------------------------------------------------------------------
  economy: {
    startGold: 10,
    startLevel: 1,
    startXp: 0,

    // Paid at the start of every week after week 1
    baseIncome: 5,
    interestPer: 10,                // +1 gold per this much gold banked
    interestMax: 3,
    streakGold: [                   // checked top to bottom; wins or losses
      { streak: 5, gold: 3 },
      { streak: 3, gold: 2 },
      { streak: 2, gold: 1 },
    ],
    freeXpPerWeek: 2,

    buyXpCost: 4,
    buyXpAmount: 4,
    rerollCost: 2,

    // Buy price = tier (1..5), less a discount for injured players
    injuryDiscount: 1,
    discountStatuses: ['IR', 'OUT'],
    minPrice: 1,
    sellPenalty: 1,                 // sell value = current buy price - this
    minSellValue: 1,
  },

  // ---------------------------------------------------------------------------
  // Levels. Entry 1 is level 1. `slots` is the starting lineup (display order).
  // `xpToNext` is the XP needed to reach the following level.
  // ---------------------------------------------------------------------------
  levels: [
    { slots: ['QB', 'RB', 'WR'],                                xpToNext: 2 },
    { slots: ['QB', 'RB', 'RB', 'WR'],                          xpToNext: 6 },
    { slots: ['QB', 'RB', 'RB', 'WR', 'WR'],                    xpToNext: 10 },
    { slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE'],              xpToNext: 16 },
    { slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX'],      xpToNext: null },
  ],
  flexPositions: ['RB', 'WR', 'TE'],

  // ---------------------------------------------------------------------------
  // Roster and injured reserve
  // ---------------------------------------------------------------------------
  roster: {
    size: 15,                       // plus the single IR slot
    irStatuses: ['IR', 'OUT'],      // who may be moved into (and stay in) IR
  },

  // ---------------------------------------------------------------------------
  // Shop
  // ---------------------------------------------------------------------------
  shop: {
    size: 5,
    // Percent chance of rolling tier 1/2/3/4/5, one row per level
    tierOdds: [
      [70, 25, 5, 0, 0],
      [50, 35, 13, 2, 0],
      [35, 35, 22, 7, 1],
      [25, 30, 28, 13, 4],
      [15, 25, 30, 20, 10],
    ],
    // Every week 1 shop (including rerolls) holds at least one of each
    weekOneRequiredPositions: ['QB', 'RB', 'WR'],
    weekOneFillerPosition: 'TE',    // this slot may be replaced to make room
  },

  // ---------------------------------------------------------------------------
  // Division bonus on starters. Only the single best division counts.
  // ---------------------------------------------------------------------------
  divisionBonus: {
    byStarterCount: [               // checked top to bottom
      { starters: 4, bonus: 0.10 },
      { starters: 3, bonus: 0.05 },
    ],
    oneFromEveryTeam: 0.20,         // a starter from each of the 4 teams
  },

  divisions: {
    'AFC East':  ['BUF', 'MIA', 'NE', 'NYJ'],
    'AFC North': ['BAL', 'CIN', 'CLE', 'PIT'],
    'AFC South': ['HOU', 'IND', 'JAX', 'TEN'],
    'AFC West':  ['DEN', 'KC', 'LAC', 'LV'],
    'NFC East':  ['DAL', 'NYG', 'PHI', 'WAS'],
    'NFC North': ['CHI', 'DET', 'GB', 'MIN'],
    'NFC South': ['ATL', 'CAR', 'NO', 'TB'],
    'NFC West':  ['ARI', 'LA', 'SEA', 'SF'],
  },

  // ---------------------------------------------------------------------------
  // Opponents. Each week has a par score that ignores your lineup.
  //   par = (average projection of "tier T" players) x (par lineup size)
  // ---------------------------------------------------------------------------
  opponents: {
    par: {
      // Par lineup size for weeks 1..17 (must match a level's slot count)
      lineupSizeByWeek: [3, 4, 4, 5, 5, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7],
      // T rises in a straight line from startTier (week 1) to endTier (week 14)
      startTier: 1.5,
      endTier: 3.5,                 // set to 3.0 for a flatter late season
      // T for the playoff weeks (15, 16, 17). These don't follow endTier.
      playoffTiers: [3.6, 3.8, 4.0],
    },
    // The three regular-season choices. `ratio` is a share of par,
    // `leaguePoints` is what a win is worth.
    ghosts: [
      { key: 'favored',  label: 'Favored',  ratio: 0.85, leaguePoints: 2 },
      { key: 'even',     label: 'Even',     ratio: 1.00, leaguePoints: 3 },
      { key: 'underdog', label: 'Underdog', ratio: 1.15, leaguePoints: 4 },
    ],
    samples: 500,                   // random lineups tried per ghost
    // Random sampling can't always reach a high target. If the closest sample
    // misses by more than this share, random one-player swaps are tried and
    // kept when they get closer. Set refineSwaps to 0 to turn this off.
    refineTolerance: 0.01,
    refineSwaps: 1500,
  },

  // ---------------------------------------------------------------------------
  // Win chance (normal approximation) and betting
  // ---------------------------------------------------------------------------
  winModel: {
    sdFraction: 0.6,                // each player's SD = this x projection
  },
  betting: {
    regularMaxFraction: 0.5,        // of your gold, rounded down
    playoffMaxFraction: 1.0,
    // The displayed win chance is kept inside this range (whole percent) so
    // that payouts can never be infinite.
    minWinPercent: 1,
    maxWinPercent: 99,
  },

  // ---------------------------------------------------------------------------
  // Player value model (used by scripts/build_data.py: rebuild after changing)
  //
  //   value = (priorWeight x prior + 2025 points so far)
  //           / (priorWeight + games played so far)
  //
  //   prior = what a player with that preseason ADP rank averaged in 2024
  // ---------------------------------------------------------------------------
  valueModel: {
    priorWeight: 4,                 // the preseason prior counts as this many games
    curveMinGames: 6,               // 2024 games needed to shape the ADP curve
    curveSmoothingWindow: 5,        // ranks averaged together to smooth the curve
    // Projection = value x this, by status known before the week's games
    statusMultipliers: {
      BYE: 0,
      IR: 0,
      OUT: 0,
      FA: 0,
      D: 0.25,
      Q: 0.85,
    },
    // A player with no ADP can't enter the shop until he has played in 2025.
    // Without this, backups who never play fill the bottom tiers.
    noAdpNeedsGameForShop: true,
    // For the first `earlyWeeks` game weeks, a tier can move at most
    // `maxEarlyTierStep` from one week to the next.
    earlyWeeks: 3,
    maxEarlyTierStep: 1,
  },

  // Last positional rank that still earns tier 5, 4, 3, 2, 1.
  // Ranked below the last number = not in the shop (still ownable and scored).
  tierCutoffs: {
    QB: [3, 7, 12, 20, 32],
    RB: [5, 12, 24, 40, 60],
    WR: [5, 12, 24, 40, 80],
    TE: [2, 5, 10, 16, 28],
  },
};
