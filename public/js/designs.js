// The catalog of card, envelope, seal, font and color choices.
// Shared by the browser (to draw them) and the server (to check a saved design is valid).

export const CARDS = [
  { id: 'classic', name: 'Classic' },
  { id: 'candy', name: 'Candy cane' },
  { id: 'snowfall', name: 'Snowfall' },
  { id: 'holly', name: 'Holly' },
  { id: 'gingham', name: 'Gingham' },
  { id: 'midnight', name: 'Midnight' },
  { id: 'kraft', name: 'Kraft' },
  { id: 'gingerbread', name: 'Gingerbread' },
  { id: 'peppermint', name: 'Peppermint' },
  { id: 'evergreen', name: 'Evergreen' },
  { id: 'ornaments', name: 'Ornaments' },
  { id: 'lights', name: 'Twinkle lights' },
  { id: 'nordic', name: 'Nordic knit' },
  { id: 'goldfoil', name: 'Gold foil' },
  { id: 'poinsettia', name: 'Poinsettia' },
];

export const ENVELOPES = [
  { id: 'berry', name: 'Berry' },
  { id: 'pine', name: 'Pine' },
  { id: 'kraft', name: 'Kraft' },
  { id: 'starry', name: 'Starry night' },
  { id: 'airmail', name: 'Airmail' },
  { id: 'gold', name: 'Gold foil' },
  { id: 'plaid', name: 'Plaid' },
  { id: 'santa', name: 'Santa’s suit' },
  { id: 'giftwrap', name: 'Gift wrap' },
  { id: 'sweater', name: 'Christmas sweater' },
  { id: 'village', name: 'Snowy village' },
  { id: 'aurora', name: 'Northern lights' },
  { id: 'frost', name: 'Frosted glass' },
  { id: 'holly', name: 'Holly' },
  { id: 'gingerbread', name: 'Gingerbread' },
  { id: 'candy', name: 'Candy cane' },
  { id: 'velvet', name: 'Velvet damask' },
];

export const SEALS = [
  { id: 'star', name: 'Star', wax: '#b3202c' },
  { id: 'snowflake', name: 'Snowflake', wax: '#7f9bb8' },
  { id: 'heart', name: 'Heart', wax: '#8c1a3a' },
  { id: 'tree', name: 'Tree', wax: '#2e6b3e' },
  { id: 'bell', name: 'Bell', wax: '#c3902f' },
  { id: 'holly', name: 'Holly', wax: '#a3222c' },
  { id: 'initial', name: 'Your initial', wax: '#22355e' },
];

export const FONTS = [
  { id: 'festive', name: 'Festive', family: "'Mountains of Christmas', cursive", scale: 1.05 },
  { id: 'script', name: 'Script', family: "'Dancing Script', cursive", scale: 1.05 },
  { id: 'handwritten', name: 'Handwritten', family: "'Caveat', cursive", scale: 1.15 },
  { id: 'playful', name: 'Playful', family: "'Fredoka', sans-serif", scale: 0.92 },
  { id: 'elegant', name: 'Elegant', family: "'Playfair Display', serif", scale: 0.92 },
  { id: 'typewriter', name: 'Typewriter', family: "'Special Elite', monospace", scale: 0.85 },
  { id: 'modern', name: 'Modern', family: "'Figtree', sans-serif", scale: 0.88 },
];

export const COLORS = [
  { id: 'berry', name: 'Berry', hex: '#b3202c' },
  { id: 'pine', name: 'Pine', hex: '#1f6b45' },
  { id: 'gold', name: 'Gold', hex: '#b8862b' },
  { id: 'navy', name: 'Navy', hex: '#1e3a6b' },
  { id: 'plum', name: 'Plum', hex: '#6b2d6b' },
  { id: 'rose', name: 'Rose', hex: '#cf4f78' },
  { id: 'cocoa', name: 'Cocoa', hex: '#5a3a24' },
  { id: 'snow', name: 'Snow white', hex: '#fbf7ee' },
];

export const DEFAULT_DESIGN = { card: 'classic', font: 'festive', color: 'berry', envelope: 'berry', seal: 'star' };

const LISTS = { card: CARDS, font: FONTS, color: COLORS, envelope: ENVELOPES, seal: SEALS };

// Returns a clean copy with only known keys and values, or null if anything is invalid.
export function cleanDesign(d) {
  if (!d || typeof d !== 'object') return null;
  const out = {};
  for (const [key, list] of Object.entries(LISTS)) {
    if (!list.some((x) => x.id === d[key])) return null;
    out[key] = d[key];
  }
  return out;
}

export const find = (key, id) => LISTS[key].find((x) => x.id === id) || LISTS[key][0];
