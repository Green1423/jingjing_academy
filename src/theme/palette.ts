/**
 * Fixed (non-theme-reactive) frontend palette.
 *
 * Theme-reactive colors stay on the `--md-sys-color-*` M3 variables and theme
 * seeds stay in `m3Theme.ts`. Everything here is intentionally fixed, including
 * slide themes, canvas exports/captures, ink swatches, and shadow utilities.
 *
 * Values are exact CSS/canvas strings. Do not normalize their casing or alpha
 * spacing: they are serialized directly into exported PNGs.
 */

/**
 * Shared base colors mirrored as `--color-jj-*` tokens for Tailwind classNames.
 * The `*Lower` names preserve the exact lowercase strings some canvas code uses.
 */
export const FIXED_COLORS = {
  white: '#FFFFFF',
  whiteLower: '#ffffff',
  ink: '#1C1B1F',
  inkLower: '#1c1b1f',
  paper: '#FAF9F6',
  paperLower: '#faf9f6',
  mistLower: '#e7e5e7',
  cobalt: '#365899',
  sky: '#8ab4f8',
  amber: '#f2b84b',
  gold: '#D99B26',
  blue: '#3b82f6',
  pink: '#f48fb1',
  slate: '#1f2124',
  ice: '#d3e3fd',
  brownInk: '#3B2600',
  slateText: '#575F72',
} as const;

/** Fixed colors for the three slide themes (combined with labels in slidePresets.tsx). */
export const SLIDE_THEME_COLORS = {
  paper: {
    bg: FIXED_COLORS.paper,
    text: FIXED_COLORS.ink,
    muted: '#5D6475',
    cardBg: 'rgba(255, 255, 255, 0.72)',
    cardBorder: 'rgba(28, 27, 31, 0.08)',
    tableHeadBg: '#E8EEF9',
    tableRowBg: FIXED_COLORS.white,
    tableAltBg: '#F6F8FC',
    tableBorder: 'rgba(28, 27, 31, 0.12)',
  },
  academic: {
    bg: '#F4F7FC',
    text: '#162033',
    muted: '#4E5D78',
    cardBg: 'rgba(255, 255, 255, 0.88)',
    cardBorder: 'rgba(54, 88, 153, 0.14)',
    tableHeadBg: '#DCE6F7',
    tableRowBg: FIXED_COLORS.white,
    tableAltBg: '#F1F5FB',
    tableBorder: 'rgba(54, 88, 153, 0.16)',
    accentBar: 'linear-gradient(90deg, #365899 0%, #5B8DEF 100%)',
  },
  dark: {
    bg: '#131722',
    text: '#EEF2FA',
    muted: '#9BA6BC',
    cardBg: 'rgba(255, 255, 255, 0.04)',
    cardBorder: 'rgba(255, 255, 255, 0.10)',
    tableHeadBg: '#222A3D',
    tableRowBg: '#192030',
    tableAltBg: '#1E2638',
    tableBorder: 'rgba(255, 255, 255, 0.12)',
    accentBar: 'linear-gradient(90deg, #6EA8FE 0%, #A78BFA 100%)',
  },
} as const;

/** Fixed colors for the four callout tones (combined with labels in slidePresets.tsx). */
export const CALLOUT_TONE_COLORS = {
  amber: {
    swatch: FIXED_COLORS.gold,
    light: {
      bg: '#FDF5E6',
      border: 'rgba(217,155,38,0.55)',
      title: '#805700',
      body: FIXED_COLORS.brownInk,
    },
    dark: {
      bg: 'rgba(217,155,38,0.14)',
      border: 'rgba(245,188,78,0.45)',
      title: '#F6C76B',
      body: '#F3E8D2',
    },
  },
  cobalt: {
    swatch: FIXED_COLORS.cobalt,
    light: {
      bg: '#EAF1FC',
      border: 'rgba(54,88,153,0.45)',
      title: '#1F3D7A',
      body: '#1A2942',
    },
    dark: {
      bg: 'rgba(91,141,239,0.15)',
      border: 'rgba(128,173,255,0.45)',
      title: '#9BC0FF',
      body: '#DCE8FF',
    },
  },
  emerald: {
    swatch: '#2E8B57',
    light: {
      bg: '#E9F7EF',
      border: 'rgba(46,139,87,0.45)',
      title: '#185A37',
      body: '#123925',
    },
    dark: {
      bg: 'rgba(52,211,153,0.14)',
      border: 'rgba(52,211,153,0.42)',
      title: '#6EE7B7',
      body: '#D9F7EA',
    },
  },
  rose: {
    swatch: '#D6455D',
    light: {
      bg: '#FDECEF',
      border: 'rgba(214,69,93,0.45)',
      title: '#8F1D32',
      body: '#47101B',
    },
    dark: {
      bg: 'rgba(244,114,132,0.15)',
      border: 'rgba(244,114,132,0.45)',
      title: '#FDA4AF',
      body: '#FFE4E8',
    },
  },
} as const;

/** Slide image-block surfaces (light paper + dark theme placeholder). */
export const SLIDE_IMAGE_SURFACES = {
  light: '#EEF2F9',
  dark: 'rgba(255,255,255,0.05)',
} as const;

/** Callout colors used by the canvas-based slide preview/inspection renderer. */
export const VISUAL_EXPORT_CALLOUT_TONES: Record<
  string,
  { bg: string; border: string; title: string; body: string }
> = {
  amber: {
    bg: CALLOUT_TONE_COLORS.amber.light.bg,
    border: CALLOUT_TONE_COLORS.amber.swatch,
    title: CALLOUT_TONE_COLORS.amber.light.title,
    body: CALLOUT_TONE_COLORS.amber.light.body,
  },
  cobalt: {
    bg: CALLOUT_TONE_COLORS.cobalt.light.bg,
    border: CALLOUT_TONE_COLORS.cobalt.swatch,
    title: CALLOUT_TONE_COLORS.cobalt.light.title,
    body: CALLOUT_TONE_COLORS.cobalt.light.body,
  },
  emerald: {
    bg: CALLOUT_TONE_COLORS.emerald.light.bg,
    border: CALLOUT_TONE_COLORS.emerald.swatch,
    title: CALLOUT_TONE_COLORS.emerald.light.title,
    body: CALLOUT_TONE_COLORS.emerald.light.body,
  },
  rose: {
    bg: CALLOUT_TONE_COLORS.rose.light.bg,
    border: CALLOUT_TONE_COLORS.rose.swatch,
    title: CALLOUT_TONE_COLORS.rose.light.title,
    body: CALLOUT_TONE_COLORS.rose.light.body,
  },
};

/** Canvas renderer colors for slide/mindmap visual inspection exports. */
export const VISUAL_INSPECT_COLORS = {
  slideBackground: FIXED_COLORS.paper,
  slideAccent: FIXED_COLORS.cobalt,
  imageBackground: SLIDE_IMAGE_SURFACES.light,
  imageBorder: 'rgba(54,88,153,0.22)',
  blockBackground: FIXED_COLORS.white,
  blockBorder: 'rgba(28,27,31,0.12)',
  text: FIXED_COLORS.ink,
  mutedText: '#4E5D78',
  tableHeaderBg: '#E8EEF9',
  tableHeaderBorder: 'rgba(28,27,31,0.14)',
  tableHeaderText: '#162033',
  tableRowBg: FIXED_COLORS.white,
  tableAltRowBg: '#F6F8FC',
  tableCellBorder: 'rgba(28,27,31,0.1)',
  tableCellText: FIXED_COLORS.ink,
  overflowBorder: '#E53935',
  overflowBadgeBg: '#E53935',
  overflowBadgeText: FIXED_COLORS.white,
  overlapBorder: '#F59E0B',
  pageStamp: '#5D6475',
  mindmapBackground: '#131314',
  mindmapEdge: 'rgba(138,180,248,0.6)',
  mindmapRootBg: '#A8C7FA',
  mindmapNodeBg: '#1E1F20',
  mindmapNodeBorder: 'rgba(255,255,255,0.16)',
  mindmapRootText: '#062E6F',
  mindmapNodeText: '#E3E3E3',
  mindmapRootNote: '#0D3B86',
  mindmapNodeNote: '#C4C7C5',
} as const;

/** Canvas renderer colors for region captures (canvas, mindmap, slide). */
export const STAGE_CAPTURE_COLORS = {
  paperBackground: FIXED_COLORS.paperLower,
  darkBackground: '#131314',
  paperDots: 'rgba(0,0,0,0.08)',
  darkDots: 'rgba(255,255,255,0.08)',
  frameBorder: FIXED_COLORS.sky,
  cardBackgroundLight: FIXED_COLORS.whiteLower,
  cardBackgroundDark: FIXED_COLORS.slate,
  cardBorderLight: 'rgba(0,0,0,0.14)',
  cardBorderDark: 'rgba(138,180,248,0.38)',
  masteredAccent: '#81c995',
  draftAccent: '#fdd663',
  cardTitleLight: FIXED_COLORS.inkLower,
  cardTitleDark: FIXED_COLORS.mistLower,
  cardBodyLight: '#44474e',
  cardBodyDark: '#c4c7c5',
  emptyLight: '#5f6368',
  emptyDark: '#9aa0a6',
  mindmapEdge: VISUAL_INSPECT_COLORS.mindmapEdge,
  mindmapNodeBgLight: FIXED_COLORS.whiteLower,
  mindmapNodeBgDark: '#222427',
  mindmapNodeBorderLight: 'rgba(0,0,0,0.16)',
  mindmapNodeBorderDark: 'rgba(138,180,248,0.45)',
  mindmapTitleLight: FIXED_COLORS.inkLower,
  mindmapTitleDark: FIXED_COLORS.mistLower,
  mindmapNoteLight: '#575f72',
  mindmapNoteDark: '#9e9ea3',
  slideCalloutBg: CALLOUT_TONE_COLORS.amber.light.bg,
  slideBlockBg: FIXED_COLORS.white,
  slideBlockBorder: 'rgba(54, 88, 153, 0.35)',
  slideText: FIXED_COLORS.ink,
  slideCalloutTitle: CALLOUT_TONE_COLORS.amber.light.title,
  slideCalloutBody: FIXED_COLORS.brownInk,
  slideMutedText: FIXED_COLORS.slateText,
} as const;

/** Fixed colors for canvas edges and the React Flow minimap. */
export const CANVAS_FLOW_COLORS = {
  edgeSelected: FIXED_COLORS.amber,
  edgeHighlighted: FIXED_COLORS.sky,
  edgeDefault: 'rgba(138,180,248,0.48)',
  labelLight: FIXED_COLORS.cobalt,
  labelDark: FIXED_COLORS.ice,
  labelBgLight: FIXED_COLORS.paperLower,
  labelBgDark: '#1e1f20',
  minimapNode: FIXED_COLORS.sky,
  minimapMask: 'rgba(0,0,0,0.45)',
  minimapMaskLight: 'rgba(255,255,255,0.52)',
} as const;

/** Fixed colors for the mindmap graph edge and progress rings. */
export const MINDMAP_EDGE_COLOR = 'rgba(138,180,248,0.55)';

export const PROGRESS_COLORS = {
  track: 'rgba(255,255,255,0.12)',
  strong: FIXED_COLORS.blue,
  needsWork: FIXED_COLORS.pink,
} as const;

/** Ink tool defaults and swatch rows. */
export const INK_DEFAULTS = {
  ballpoint: FIXED_COLORS.sky,
  highlighter: '#facc15',
  shape: FIXED_COLORS.amber,
} as const;

export const INK_PALETTES = {
  ballpoint: [
    FIXED_COLORS.inkLower,
    FIXED_COLORS.mistLower,
    '#ef4444',
    FIXED_COLORS.blue,
    FIXED_COLORS.sky,
    '#22c55e',
  ],
  highlighter: [INK_DEFAULTS.highlighter, '#f9a8d4', '#86efac', '#7dd3fc', '#fb923c'],
  shape: [
    INK_DEFAULTS.shape,
    FIXED_COLORS.sky,
    '#6dd58c',
    '#f472b6',
    FIXED_COLORS.mistLower,
    FIXED_COLORS.inkLower,
  ],
} as const;

export const INK_PAPER_BG = {
  light: FIXED_COLORS.paperLower,
  dark: '#1e1f22',
} as const;

/** Fallback flashcard illustration colors (the gradient hue itself stays data-driven). */
export const FLASHCARD_VISUAL_COLORS = {
  bubbleStrong: 'rgba(255,255,255,0.06)',
  bubbleSoft: 'rgba(255,255,255,0.05)',
  textPrimary: 'rgba(255,255,255,0.92)',
  textSecondary: 'rgba(255,255,255,0.72)',
} as const;

/** Deterministic hue-based gradient stops for fallback flashcard artwork. */
export function flashcardGradientStops(hue: number): readonly [string, string] {
  return [
    `hsl(${hue}, 52%, 28%)`,
    `hsl(${(hue + 45) % 360}, 48%, 16%)`,
  ];
}

/** Non-theme status color for the composer context-usage ring. */
export const STATUS_COLORS = {
  usageWarning: '#f59e0b',
} as const;

/**
 * Complete arbitrary-shadow utilities. Kept as full Tailwind candidates so the
 * scanner still emits their CSS while the color literals live only here.
 */
export const SHADOW_CLASSES = {
  cardLight: 'shadow-[0_6px_20px_rgba(0,0,0,0.06)]',
  cardDark: 'shadow-[0_10px_28px_rgba(0,0,0,0.42)]',
  searchAmber: 'shadow-[0_0_28px_rgba(245,158,11,0.35)]',
  selectedAmber: 'shadow-[0_0_26px_rgba(245,180,90,0.28)]',
  focusBlue: 'shadow-[0_0_32px_rgba(138,180,248,0.28)]',
  mindmapSearch: 'shadow-[0_0_24px_rgba(245,158,11,0.38)]',
  mindmapFocus: 'shadow-[0_0_26px_rgba(138,180,248,0.32)]',
  ruler: 'shadow-[0_8px_28px_rgba(0,0,0,0.38)]',
  avatar: 'drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]',
  idleCompanion: 'drop-shadow-[0_10px_20px_rgba(0,0,0,0.4)]',
  slideSprite: 'drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)]',
  marquee: 'shadow-[0_0_0_1px_rgba(138,180,248,0.2)]',
} as const;
