// HUD icons, drawn for this game: flat white shapes on round dark buttons.
const svg = (body) => `<svg viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
const line = (d, w = 6) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fist = '<g fill="#fff" stroke="#15171a" stroke-width="2.5" stroke-linejoin="round"><path d="M17 44 L15 56 L42 56 L43 45 Z"/><path d="M10 26 Q7 36 14 43 Q19 48 28 48 L43 47 Q54 44 55 33 L55 26 Z"/><rect x="9" y="13" width="12" height="22" rx="6"/><rect x="20" y="9" width="12.5" height="25" rx="6"/><rect x="32" y="11" width="12.5" height="23" rx="6"/><rect x="44" y="15" width="11" height="19" rx="5.5"/><path d="M11 36 Q16 30 26 32 L39 34 Q45 36 43 41 Q40 45 33 43 L27 42 Q23 47 16 44 Z"/></g>';

export const ICONS = Object.freeze({
  fist: svg(fist),
  car: svg('<path fill="#fff" d="M16 18 Q18 13 23 13 H41 Q46 13 48 18 L52 28 Q58 29 58 36 V46 H6 V36 Q6 29 12 28 Z M20 19 L17 28 H47 L44 19 Z M15 34 a4 4 0 1 0 .1 0 Z M49 34 a4 4 0 1 0 .1 0 Z" fill-rule="evenodd"/><path fill="#fff" d="M10 46 h10 v5 q0 3-3 3 h-4 q-3 0-3-3 Z M44 46 h10 v5 q0 3-3 3 h-4 q-3 0-3-3 Z"/>'),
  run: svg('<circle cx="42" cy="10" r="6" fill="#fff"/>' + line('M36 21 L29 37 L40 44 L37 57', 7) + line('M29 37 L22 49 L10 50', 7) + line('M36 21 L25 22 L19 31 M36 21 L43 31 L53 31', 5)),
  crouch: svg('<circle cx="37" cy="12" r="7" fill="#fff"/>' + line('M31 25 L24 40', 9) + line('M24 40 L42 39 L42 54 L49 54', 7) + line('M24 40 L20 54 L10 54', 7) + line('M32 27 L40 33 L48 30', 5)),
  kick: svg('<circle cx="18" cy="11" r="6" fill="#fff"/>' + line('M20 22 L28 37', 9) + line('M28 37 L43 31 L57 23', 7) + line('M28 37 L26 47 L28 58', 7) + line('M21 23 L32 24 L39 17 M21 23 L13 33', 5)),
  guard: svg('<path fill="#fff" d="M32 6 L54 13 V30 Q53 49 32 59 Q11 49 10 30 V13 Z"/>' + '<path d="M32 14 V50" stroke="#15171a" stroke-width="3"/>'),
  heavy: svg('<path fill="#fff" d="M32 1 L39 13 L52 8 L50 22 L63 28 L51 36 L58 50 L43 48 L40 63 L30 52 L17 60 L17 45 L2 43 L13 32 L3 19 L18 19 L17 5 L28 13 Z"/><g transform="translate(17 17) scale(.47)">' + fist.replace('fill="#fff"', 'fill="#c8361d"') + '</g>'),
  dodge: svg(line('M50 50 Q52 20 18 20') + line('M29 8 L16 20 L29 32')),
  heart: svg('<path fill="currentColor" d="M32 56 L9 33 Q2 24 8 15 Q14 7 24 11 Q29 13 32 19 Q35 13 40 11 Q50 7 56 15 Q62 24 55 33 Z"/>'),
  shield: svg('<path fill="currentColor" d="M32 6 L54 13 V30 Q53 49 32 59 Q11 49 10 30 V13 Z"/>')
});
