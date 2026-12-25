// The game engine: pure functions, no DOM, no storage.
//
// This file is the single entry point. The code is split by topic:
//
//   engine/season.js     starting a run and every player action (start here)
//   engine/shop.js       shop rolls and the week 1 guarantee
//   engine/lineup.js     slots, auto-fill, division bonus, scoring
//   engine/opponents.js  par score, ghost lineups, win chance
//   engine/economy.js    income, interest, betting
//   engine/players.js    season data lookups and prices
//   engine/rng.js        the seeded random number generator
//
// Every number these use comes from rules.js.

export * from './engine/season.js';
export * from './engine/shop.js';
export * from './engine/lineup.js';
export * from './engine/opponents.js';
export * from './engine/economy.js';
export * from './engine/players.js';
export * from './engine/rng.js';
