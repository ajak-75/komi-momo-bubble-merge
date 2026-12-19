/**
 * Midnight Purple + Champagne Gold — the luxury palette shared by the canvas
 * renderer (src/render.ts) and the canvas UI (src/ui.ts).
 *
 * Deep velvety midnight-purple / indigo-plum for atmosphere, rich obsidian
 * violet glass for surfaces, crisp ivory-cream for labels and brushed
 * champagne-gold for numbers, hairlines and satin buttons. Rose-coral is a
 * single-purpose accent: it only appears when the ceiling row is critical
 * (<= 2 shots away) or to mark a game over.
 */
export const LUXE = {
  /* midnight velvets */
  bgAura: '#241645',
  bgMid: '#120B24',
  bgEdge: '#080412',

  /* ivory cream labels */
  ivory: '#FBF6EC',
  ivorySoft: 'rgba(251, 246, 236, 0.78)',
  ivoryMuted: 'rgba(251, 246, 236, 0.56)',

  /* brushed champagne gold */
  sheen: '#FBF0D2',
  goldLight: '#F3D58E',
  gold: '#E6C57E',
  goldMid: '#D8AE5F',
  goldDeep: '#C49B55',
  goldDark: '#8A6526',
  goldShadow: '#6B4B1E',
  plumInk: '#1F1133',

  /* glass surfaces */
  glass: 'rgba(22, 14, 42, 0.78)',
  glassDeep: 'rgba(14, 8, 30, 0.86)',
  velvet: 'rgba(30, 19, 60, 0.92)',

  /* the one warm accent */
  roseCoral: '#FF7B8E',
  roseSoft: '#FFB4BE',
} as const;
