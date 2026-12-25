// Holds the current run and saves it to sessionStorage after every change.
// Reloading the tab restores the run; a new tab starts a fresh one.
// The game keeps working if storage is blocked.

import { RULES } from './rules.js';
import { STATE_VERSION, applyAction, newRun } from './engine.js';

export const randomSeed = () => Math.floor(Math.random() * 1000000);

/** A save is only usable if it has our shape and every player still exists. */
function isCompatible(season, saved) {
  const state = saved?.state;
  if (state?.version !== STATE_VERSION) return false;
  const ids = [
    ...state.roster, state.ir, ...state.lineup, ...state.shop,
    ...state.opponents.flatMap((opponent) => opponent.ids),
  ];
  return ids.every((id) => !id || season.byId.has(id));
}

function restore(season) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RULES.saveKey));
    return isCompatible(season, saved) ? saved : null;
  } catch {
    return null;
  }
}

export function createStore(season) {
  const data = restore(season) ?? {
    state: newRun(season, randomSeed()),
    ui: { view: 'shop', debug: false },
  };

  function save() {
    try {
      sessionStorage.setItem(RULES.saveKey, JSON.stringify(data));
    } catch {
      // storage is full or blocked: play on without saving
    }
  }
  save();

  return {
    get state() {
      return data.state;
    },
    get ui() {
      return data.ui; // view preferences, not part of the run
    },
    dispatch(action) {
      data.state = applyAction(season, data.state, action);
      save();
    },
    startRun(seed) {
      data.state = newRun(season, seed);
      save();
    },
    setUi(changes) {
      Object.assign(data.ui, changes);
      save();
    },
  };
}
