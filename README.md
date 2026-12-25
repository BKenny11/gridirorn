# Gridiron Auto Chess

A fantasy football auto-battler that replays the 2025 NFL season, built for
playtesting the game design. It is a static site: plain HTML, CSS and
JavaScript modules, with no framework, no build step and no server code. The
season data is committed as JSON.

## Run it on your computer

The page loads JavaScript modules and JSON, so it needs a web server (opening
`index.html` straight from disk won't work). From this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Put it on GitHub Pages

1. Commit and push to GitHub.
2. In the repository: **Settings → Pages → Build and deployment**.
3. Source **Deploy from a branch**, branch `main`, folder `/ (root)`.

It appears at `https://<user>.github.io/<repo>/`. Every path in the project is
relative, so it works in that subfolder. The empty `.nojekyll` file tells Pages
to serve the files as they are.

## Where things are

```
index.html            page shell and the tab bar
css/app.css           all styling, in numbered sections (theme colours come first)
js/rules.js           EVERY tunable number
js/engine.js          the game logic's entry point; the code is in js/engine/
  engine/season.js      a run and every player action  <- start reading here
  engine/shop.js        shop rolls, week 1 guarantee
  engine/lineup.js      slots, auto-fill, division bonus, scoring
  engine/opponents.js   par score, opponents, win chance
  engine/economy.js     income, interest, betting
  engine/players.js     data lookups and prices
  engine/rng.js         seeded random numbers
js/state.js           holds the run and saves it
js/main.js            start-up, drawing the screen, what each button does
js/ui/                one file per screen or component
data/                 generated season data (don't edit by hand)
scripts/              data pipeline and balance simulator (Python)
tests/                engine tests
```

One loop runs the whole interface: a tap calls `act()` in `main.js`, the engine
turns the old state into a new one, the store saves it, and `render()` redraws
the screen. The engine never touches the page or storage.

## Change the game

| To change                                   | Edit                 | Then                              |
| ------------------------------------------- | -------------------- | --------------------------------- |
| Prices, odds, gold, XP, opponents, betting  | `js/rules.js`        | reload the page                   |
| Player values and tiers (`valueModel`, `tierCutoffs`) | `js/rules.js` | `python3 scripts/build_data.py` |
| How a rule *works*                          | `js/engine/`         | copy it to `scripts/gac_engine.py`, run the tests |
| A screen                                    | `js/ui/`             | reload                            |
| Colours, spacing, glass effects             | `css/app.css`        | reload                            |

`rules.js` must stay a plain list of values (no maths or functions), because the
Python scripts read it too. The rules screen inside the game is generated from
it, so it stays correct when you change numbers.

A game in progress is saved in the browser tab (`sessionStorage`, key
`gac-2025-v1`): a reload restores it and a new tab starts fresh. If you change
what the saved state contains, bump `saveKey` in `rules.js` so old saves are
ignored.

## Rebuild the season data

```bash
python3 scripts/build_data.py
```

Needs Python 3.9 or later and nothing else. The first run downloads about 40 MB
into `.data-cache/` (not committed); later runs reuse it. Add `--refresh` to
download again.

Sources: nflverse (weekly stats for 2024 and 2025, injuries, weekly rosters),
dynastyprocess (player id table) and Fantasy Football Calculator (2025 preseason
12-team PPR ADP). If Fantasy Football Calculator can't be reached, save the ADP
list by hand as `scripts/adp_2025.csv` with the columns `name,pos,team,adp`.

The script ends with a Week 1 audit table: check it after changing the value
settings.

## Rules in brief

The in-game rules screen (Settings → Read the rules) has the exact numbers.

- **Season.** Weeks 1–14 build your team; weeks 15–17 are single-elimination
  playoffs. You need 21 league points after week 14. With 30 or more, playoff
  opponents are slightly weaker.
- **Money.** Start with 10 gold. Each later week pays 5, plus 1 per 10 gold
  banked (up to 3), plus a streak bonus for wins or losses in a row.
- **Levels.** Two free XP a week, or buy 4 XP for 4 gold. Each level adds a
  lineup slot (3 slots at level 1, 7 at level 5) and improves shop odds.
- **Shop.** Five cards, free each week; reroll for 2. Price is the tier (1–5),
  one less for IR or OUT players. Selling returns one less than the price. Week 1
  shops always offer a QB, an RB and a WR.
- **Roster.** 15 players plus one IR slot.
- **Lineup.** 3 starters from one division add 5%, 4 add 10%, and one from each
  of its four teams adds 20%. Only the best division counts.
- **Opponents.** Three each week, at 85%, 100% and 115% of that week's par
  score, worth 2, 3 and 4 league points. They never react to your lineup.
- **Scoring.** Real 2025 PPR points. A tie is a loss.
- **Betting.** Optional: up to half your gold (all of it in the playoffs), paid
  at fair odds from the win chance on screen.

## Playtest tools

In **Settings**: restart the same seed, start a new random season, copy the run
log (seed, every move and result, and the rules used) and turn on **debug
mode**. Debug mode shows each player's actual points before the games, and puts
`window.GAC` (state, data, rules, engine, `act`) in the browser console.

The same seed with the same moves always plays out the same way.

## Tests

On a Mac, with nothing to install:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/run.js
```

With Node: `node tests/run.js`.

The simulator has its own Python copy of the engine. This checks that the two
behave identically, move for move:

```bash
python3 tests/parity.py
```

Run it after any change in `js/engine/`.

## Balance simulator

```bash
python3 scripts/sim.py
```

Four bots each play 200 seasons (about 20 seconds on a 10-core Mac). Try a rule
change without editing anything:

```bash
python3 scripts/sim.py --set opponents.par.endTier=3.0
```

The bots:

| Bot             | Opponent                   | Bets                | Levels        |
| --------------- | -------------------------- | ------------------- | ------------- |
| `balanced`      | most expected league points | small, when favoured | keeps pace  |
| `favored-only`  | always favored             | none                | keeps pace    |
| `underdog-bets` | always underdog            | maximum             | keeps pace    |
| `fast-leveler`  | most expected league points | small, when favoured | as fast as possible |

Their settings are the `STRATEGIES` table at the top of `scripts/sim.py`.

Baseline with the rules as first built (1,000 seasons each; playoff rates are
within about 3 points):

| Bot             | Playoffs | Titles | With `endTier=3.0` (600 seasons): playoffs |
| --------------- | -------: | -----: | ------------------: |
| `balanced`      |      70% |    35% |                 78% |
| `favored-only`  |      43% |    27% |                 49% |
| `underdog-bets` |      48% |    27% |                 59% |
| `fast-leveler`  |      74% |    38% |                 83% |

- Choosing opponents week by week beats always taking the favored or the
  underdog by more than 20 points.
- The win chance on screen is honest: in the regular season bots won within
  about 1 point of it, and about 4 points more often than shown in the playoffs.
- Spending early looks stronger than saving for interest. In a side test with
  600 seasons, a balanced bot that banked nothing made the playoffs 75% of the
  time, against 62% for one that banked 30.
- The underdog bot does about the same without betting (48%), so it is the
  opponent choice that hurts it, not the bets.

These describe how the bots play, not how hard the game is for a person. Use
them to compare strategies and rule changes.

## Choices made beyond the original spec

- **Early tier cap.** The value formula alone let some players jump two tiers in
  a single game in weeks 1–3. In those weeks a tier now moves at most one step.
  `valueModel.maxEarlyTierStep: 4` turns this off.
- **No-ADP players** enter the shop only after they have played in 2025.
  Otherwise backups who never play fill the low tiers.
- **Opponent lineups** start as the closest of 500 random lineups. If that is
  still more than 1% off target (usually the strongest underdog), single players
  are swapped to close the gap. `opponents.refineSwaps: 0` turns this off.
- **Cut or retired players** can still turn up in the shop if their rank keeps
  them in a tier. They are marked FA and project 0.
