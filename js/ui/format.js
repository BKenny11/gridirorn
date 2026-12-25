// Text helpers shared by every view.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]);

export const points = (value) => value.toFixed(1); // one player
export const score = (value) => value.toFixed(2);  // a team total

/** "Christian McCaffrey" -> "C. McCaffrey", for narrow columns. */
export function shortName(name) {
  const [first, ...rest] = name.split(' ');
  return rest.length ? `${first[0]}. ${rest.join(' ')}` : name;
}

export const percentBonus = (bonus) => `+${Math.round(bonus * 100)}%`;

export function streakText(streak) {
  if (streak > 0) return `W${streak}`;
  if (streak < 0) return `L${-streak}`;
  return '–';
}
