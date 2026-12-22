/**
 * Design tokens (MOBILE §5). The only source of colour, spacing, radius and type in the app.
 * Palette: "frosted teal", matching the dashboard (dashboard/src/styles/index.css): a soft mint
 * canvas, white cards with a light edge and a very soft shadow, teal primary and accents,
 * pastel KPI tiles. Two palettes with the same keys: light and dark (P5 bonus, D-23).
 * Components read the active one through `useColors()` / `createStyles()` in `theme.ts`.
 */
export const lightColors = {
  background: '#EAF4F2',
  /** Gradient backdrop ends (top end → bottom start), dashboard `.app-backdrop`. */
  backdropFrom: '#D6D6F0',
  backdropTo: '#DDEFEA',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF6F5',
  border: '#DCE9E7',
  divider: '#E8F1F0',
  text: '#1C2B29',
  textMuted: '#5D6F6D',
  textInverse: '#FFFFFF',
  primary: '#167F7C',
  primaryPressed: '#126E6B',
  accent: '#1F7A78',
  accentSoft: '#E1F0EF',
  focus: '#1A8A87',
  overlay: 'rgba(11, 23, 22, 0.5)',
  scrim: 'rgba(0, 0, 0, 0.6)',
  /** Translucent white over the camera view. */
  onPrimarySoft: 'rgba(255, 255, 255, 0.16)',
  /** Behind the live camera view. */
  camera: '#000000',
  /** Text and icons over the camera view (white in both themes). */
  onCamera: '#FFFFFF',
  /** Card shadow tint (very soft, teal-tinted like the dashboard's --shadow-card). */
  shadow: '#1F5250',
  // Status colours are always paired with a word (never colour alone). Soft tints, dark text.
  due: '#9A5B06',
  dueSoft: '#FDF0E2',
  done: '#0D6E59',
  doneSoft: '#E3F3EF',
  overdue: '#B9342E',
  overdueSoft: '#FCE6E5',
  missed: '#5D6F6D',
  missedSoft: '#EEF2F1',
  pending: '#9A5B06',
  pendingSoft: '#FDF0E2',
  // The status chip's leading dot (the dashboard's solid status colours).
  doneDot: '#13896F',
  overdueDot: '#E0534C',
  pendingDot: '#D98A1F',
  missedDot: '#93A9A7',
  // Pastel KPI tiles (dashboard tiles: teal/mint, peach, lavender, sky). Soft fill + strong ink.
  tileMint: '#DDF0EE',
  tileMintInk: '#167F7C',
  tilePeach: '#FDEBDC',
  tilePeachInk: '#A8561A',
  tileLavender: '#ECE9FD',
  tileLavenderInk: '#5B4BD6',
  tileSky: '#E1EEFB',
  tileSkyInk: '#2A6CB0',
} as const;

export type ColorName = keyof typeof lightColors;
export type Palette = Readonly<Record<ColorName, string>>;

/** Dark palette: same keys, deep teal surfaces (dashboard `.dark`), teal primary with white text. */
export const darkColors: Palette = {
  background: '#0E1B1C',
  backdropFrom: '#241C44',
  backdropTo: '#0E2A2B',
  surface: '#162628',
  surfaceMuted: '#1C2E30',
  border: '#24393B',
  divider: '#1C2E30',
  text: '#E6F0EF',
  textMuted: '#93A9A7',
  textInverse: '#FFFFFF',
  primary: '#167F7C',
  primaryPressed: '#1A8A87',
  accent: '#4FC4BF',
  accentSoft: '#173B3B',
  focus: '#2BB3AE',
  overlay: 'rgba(0, 0, 0, 0.7)',
  scrim: 'rgba(0, 0, 0, 0.7)',
  onPrimarySoft: 'rgba(255, 255, 255, 0.16)',
  camera: '#000000',
  onCamera: '#FFFFFF',
  shadow: '#000000',
  due: '#F8C08B',
  dueSoft: '#3A2A1A',
  done: '#5ED8B3',
  doneSoft: '#143A31',
  overdue: '#F59A94',
  overdueSoft: '#3D1F1E',
  missed: '#93A9A7',
  missedSoft: '#1C2E30',
  pending: '#F8C08B',
  pendingSoft: '#3A2A1A',
  doneDot: '#2CC196',
  overdueDot: '#EA6A63',
  pendingDot: '#F4A259',
  missedDot: '#93A9A7',
  tileMint: '#153A39',
  tileMintInk: '#4FC4BF',
  tilePeach: '#3A2A1A',
  tilePeachInk: '#F8C08B',
  tileLavender: '#27234A',
  tileLavenderInk: '#B3A9F7',
  tileSky: '#172F45',
  tileSkyInk: '#8CC2F2',
};

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 20, xl: 24, xxl: 24, pill: 999 } as const;

export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2 },
  /** Centred titles of the screen headers ("History", "Cleaning Checklist"). */
  screenTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  /** Card titles (room names). */
  subheading: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
  button: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  caption: { fontSize: 13, lineHeight: 17, fontWeight: '400' },
  overline: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  /** The big numbers of the home summary card. */
  stat: { fontSize: 28, lineHeight: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
} as const;

/** Very soft card shadow (dashboard --shadow-card). Pair with `shadowColor: colors.shadow`. */
export const elevation = {
  card: { shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.08, shadowRadius: 18, elevation: 2 },
  raised: { shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 14, elevation: 6 },
} as const;

/** Sizes that recur across screens (thumbnails, icon tiles, avatar, scan frame). */
export const sizes = {
  iconTile: 40,
  thumbnail: 56,
  logo: 96,
  avatar: 48,
  checkbox: 20,
  scanButton: 52,
  scanFrame: 250,
  successCircle: 40,
  photoTile: 96,
} as const;

/** Minimum touch target (accessibility baseline, MOBILE §6). */
export const TOUCH_TARGET = 44;

/** Height of full-width buttons and inputs (reference design). */
export const CONTROL_HEIGHT = 44;

export type TypographyVariant = keyof typeof typography;
