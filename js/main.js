// Boot, screen drawing and input handling.
//
// The flow is one-way: a tap calls act(), the engine returns a new state, the
// store saves it, and render() redraws the screen from that state.

import { RULES } from './rules.js';
import * as engine from './engine.js';
import { createStore, randomSeed } from './state.js';
import { renderHud } from './ui/hud.js';
import { renderDockAction, updateTabs } from './ui/dock.js';
import { renderShop } from './ui/shop.js';
import { renderLineup } from './ui/lineup.js';
import { betSummary, renderMatchup } from './ui/matchup.js';
import { renderLog } from './ui/log.js';
import { createSheetHost } from './ui/sheetHost.js';
import { assignSheet } from './ui/assignSheet.js';
import { resultSheet } from './ui/resultSheet.js';
import { manualCopySheet, settingsSheet } from './ui/settingsSheet.js';
import { rulesSheet } from './ui/rulesSheet.js';
import { toast } from './ui/toast.js';
import { countUp } from './ui/motion.js';

const VIEWS = { shop: renderShop, lineup: renderLineup, matchup: renderMatchup, log: renderLog };

const $ = (id) => document.getElementById(id);

async function loadSeason() {
  const load = async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.json();
  };
  const [players, schedule] = await Promise.all([
    load('data/players_2025.json'),
    load('data/schedule_2025.json'),
  ]);
  return engine.buildSeason(players, schedule);
}

/** The data file records the settings it was built with; warn if they've changed. */
function dataIsStale(season) {
  const built = season.meta.model;
  const now = { valueModel: RULES.valueModel, tierCutoffs: RULES.tierCutoffs };
  return JSON.stringify(built) !== JSON.stringify(now);
}

let season;
let store;
let sheet;

const context = () => ({ season, state: store.state, ui: store.ui });

// --- Drawing --------------------------------------------------------------------

let shownView = null;

function render() {
  const focusKey = document.activeElement?.dataset?.key;
  const ctx = context();
  const view = $('view');

  $('hud').innerHTML = renderHud(ctx);
  $('dock-action').innerHTML = renderDockAction(ctx);
  updateTabs($('tabs'), ctx.ui.view);

  // Preserve the expandable "Sell a starter" drawer across full view redraws
  const openDetails = view.querySelector('details[open]') !== null;
  view.innerHTML = VIEWS[ctx.ui.view](ctx);
  if (openDetails) view.querySelector('details')?.setAttribute('open', '');

  if (shownView !== ctx.ui.view) {
    shownView = ctx.ui.view;
    view.classList.remove('enter');
    void view.offsetWidth; // restart the animation
    view.classList.add('enter');
  }
  sheet.refresh();

  // Redrawing replaces elements, so put keyboard focus back where it was
  if (focusKey) {
    const scope = sheet.element.open ? sheet.element : document;
    scope.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
  }
}

function showView(view) {
  store.setUi({ view });
  render();
  window.scrollTo({ top: 0 });
}

/** Run a game action; show the rule's message if it is refused. */
function act(action) {
  try {
    store.dispatch(action);
  } catch (error) {
    if (!(error instanceof engine.GameError)) throw error;
    toast(error.message);
    return false;
  }
  render();
  return true;
}

function openResult() {
  sheet.open(resultSheet(context));
  countUp(sheet.element);
}

// --- Debug tools ------------------------------------------------------------------

function exposeDebug() {
  if (!store.ui.debug) {
    delete window.GAC;
    return;
  }
  window.GAC = {
    get state() {
      return store.state;
    },
    season,
    rules: RULES,
    engine,
    act,
  };
}

async function copyRunLog() {
  const text = JSON.stringify(engine.runLog(season, store.state), null, 1);
  try {
    await navigator.clipboard.writeText(text);
    toast('Run log copied');
  } catch {
    sheet.open(manualCopySheet(text));
  }
}

// --- Input ------------------------------------------------------------------------

/** Slots gained when levelling from `before` to `after` (display order isn't always append-only). */
function addedSlots(before, after) {
  const prev = [...engine.slotsForLevel(before)];
  return engine.slotsForLevel(after).filter((slot) => {
    const index = prev.indexOf(slot);
    if (index < 0) return true;
    prev.splice(index, 1);
    return false;
  });
}

function startRun(seed) {
  store.startRun(seed);
  sheet.close();
  showView('shop');
  toast(`New run, seed ${seed}`);
}

/** One entry per data-action attribute in the markup. */
const actions = {
  tab: ({ view }) => showView(view),

  buy: ({ slot }) => act({ type: 'buy', slot: Number(slot) }),
  sell: ({ player }) => act({ type: 'sell', id: player }),
  reroll: () => act({ type: 'reroll' }),
  'buy-xp': () => {
    const before = store.state.level;
    if (act({ type: 'buyXp' }) && store.state.level > before) {
      const gained = addedSlots(before, store.state.level).join(', ');
      toast(`Level ${store.state.level}: new ${gained} slot`);
    }
  },
  'to-ir': ({ player }) => act({ type: 'toIr', id: player }),
  activate: () => act({ type: 'activate' }),

  'open-slot': ({ slot }) => sheet.open(assignSheet(context, Number(slot))),
  assign: ({ slot, player }) => {
    sheet.close();
    act({ type: 'assign', slot: Number(slot), id: player || null });
  },
  'auto-fill': () => act({ type: 'autoFill' }),

  pick: ({ opponent }) => act({ type: 'pick', key: opponent }),
  'bet-step': ({ step }) => act({ type: 'bet', amount: store.state.bet + Number(step) }),
  'bet-max': () => act({ type: 'bet', amount: engine.maxBet(store.state) }),

  play: () => {
    const { state } = store;
    const blocker = engine.playBlocker(season, state);
    if (blocker) {
      // Navigate to the screen where the player can resolve the highest-priority blocker
      if (state.ir && !engine.canGoOnIr(season, state.ir, state.week)) showView('lineup');
      else if (!engine.startersOf(state.lineup).length) showView(state.roster.length ? 'lineup' : 'shop');
      else if (!state.pick) showView('matchup');
      toast(blocker);
      return;
    }
    if (act({ type: 'play' })) openResult();
  },
  'show-result': () => openResult(),
  'next-week': () => {
    const levelBefore = store.state.level;
    sheet.close();
    if (!act({ type: 'nextWeek' })) return;
    showView('shop');
    const { income } = store.state.actions.at(-1);
    const levelNote = store.state.level > levelBefore
      ? ` · Level ${store.state.level} (+${addedSlots(levelBefore, store.state.level).join(', ')} slot)`
      : '';
    toast(`Week ${store.state.week}: +${income.total}g (${income.base} base, ` +
      `${income.interest} interest, ${income.streakGold} streak)${levelNote}`);
  },

  settings: () => sheet.open(settingsSheet(context)),
  rules: () => sheet.open(rulesSheet()),
  'close-sheet': () => sheet.close(),
  'copy-log': () => copyRunLog(),
  restart: () => {
    const raw = $('seed-input').value.trim();
    const typed = Math.floor(Number(raw));
    startRun(raw !== '' && Number.isFinite(typed) ? typed : store.state.seed);
  },
  'new-season': () => startRun(randomSeed()),
};

function onClick(event) {
  const element = event.target.closest('[data-action]');
  if (!element || element.disabled) return;

  // Buttons that throw away a run need a second tap
  if (element.dataset.confirm && !element.dataset.armed) {
    element.dataset.armed = 'true';
    element.textContent = element.dataset.confirm;
    return;
  }
  actions[element.dataset.action]?.(element.dataset);
}

/** While the bet slider is dragged, update the words without redrawing it. */
function onInput(event) {
  if (event.target.id !== 'bet-slider') return;
  const amount = Number(event.target.value);
  $('bet-amount').textContent = `${amount}g`;
  $('bet-summary').innerHTML = betSummary(context(), amount);
}

function onChange(event) {
  if (event.target.id === 'bet-slider') {
    act({ type: 'bet', amount: Number(event.target.value) });
  } else if (event.target.id === 'debug-toggle') {
    store.setUi({ debug: event.target.checked });
    exposeDebug();
    render();
  }
}

// --- Boot ---------------------------------------------------------------------------

async function boot() {
  try {
    season = await loadSeason();
  } catch (error) {
    $('view').innerHTML = '<p class="empty card">Could not load the season data. ' +
      'Serve this folder over http (see the README) and reload.</p>';
    throw error;
  }
  store = createStore(season);
  sheet = createSheetHost($('sheet'));

  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);

  exposeDebug();
  render();
  if (store.state.phase === 'result') openResult();
  if (dataIsStale(season)) {
    toast('rules.js has new value settings. Run scripts/build_data.py to apply them.');
  }
}

boot();
