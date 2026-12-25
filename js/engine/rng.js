// Seeded random numbers (mulberry32). The generator's whole state is one 32-bit
// integer, which is stored in the game state, so a run can be replayed from its
// seed and the player's actions. scripts/gac_engine.py has an identical copy.

export function createRng(initialState) {
  let state = initialState >>> 0;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // 0 <= result < 1
  }

  return {
    next,
    int: (limit) => Math.floor(next() * limit),
    pick: (list) => list[Math.floor(next() * list.length)],
    get state() {
      return state;
    },
  };
}
