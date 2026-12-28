'use client';

import { createTheme, type Theme } from '@mui/material/styles';
import type {} from '@mui/x-date-pickers/themeAugmentation';

/**
 * AttendEASE365 theme: a printed-journal look. Parchment page, ink text,
 * oxblood accent, square corners, hairline rules, no card shadows.
 *
 * The single source of colour. MUI writes the palette to :root as
 * --mui-palette-* and globals.css reads those for the Tailwind brand-/
 * emerald-/rose- classes. To recolour the app, change TOKENS here.
 *
 * The accent is a red, and red also means "absent" or "failed" here. So accent
 * surfaces are parchment (accentTint) and only `bad*` gets a rosy tint.
 */
export const TOKENS = {
  page: '#F3EBD9',
  paper: '#FAF3E2',
  ink: '#1C1813',
  inkSoft: '#4A4338',
  /** Rules, icons and disabled text only: too light for text people must read. */
  steel: '#847A64',
  rule: '#C9BE9F',
  fill: '#EFE5CC',
  /** Unfilled part of bars and rings. */
  track: '#E2D6B8',
  accent: '#8A2317',
  accentTint: '#E9DEC3',
  accentInk: '#6B1C12',
  good: '#4A7C3C',
  goodTint: '#E3E9CC',
  goodInk: '#365C2B',
  bad: '#B03A2E',
  badTint: '#F7DCD0',
  badInk: '#8F2C22',
  warn: '#8F6410',
  warnTint: '#F5E4B3',
  warnInk: '#6E4C0A',
  info: '#3F5F7D',
  infoTint: '#DCE4E4',
  infoInk: '#2F4860',
  violet: '#6F4A72',
  violetTint: '#EBDDE2',
  violetInk: '#573A5A',
  sky: '#2F6F6C',
  skyTint: '#D6E6DA',
  skyInk: '#235553',
  /** Menus and popovers only; cards sit flat on the page. */
  shadowLift: '0 8px 24px rgba(28,24,19,.12)',
} as const;

const DISPLAY = 'var(--font-fraunces), Georgia, serif';

const theme = createTheme({
  cssVariables: true,
  palette: {
    mode: 'light',
    primary: { main: TOKENS.accent, light: TOKENS.accentTint, dark: TOKENS.accentInk, contrastText: TOKENS.paper },
    success: { main: TOKENS.good, light: TOKENS.goodTint, dark: TOKENS.goodInk, contrastText: '#fff' },
    error: { main: TOKENS.bad, light: TOKENS.badTint, dark: TOKENS.badInk, contrastText: '#fff' },
    warning: { main: TOKENS.warn, light: TOKENS.warnTint, dark: TOKENS.warnInk, contrastText: '#fff' },
    info: { main: TOKENS.info, light: TOKENS.infoTint, dark: TOKENS.infoInk, contrastText: '#fff' },
    text: { primary: TOKENS.ink, secondary: TOKENS.inkSoft, disabled: TOKENS.steel },
    divider: TOKENS.rule,
    background: { default: TOKENS.page, paper: TOKENS.paper },
  },
  // Square everywhere: sx={{ borderRadius: n }} multiplies this, so it stays 0 too.
  shape: { borderRadius: 0 },
  typography: {
    fontFamily: 'var(--font-newsreader), Georgia, serif',
    fontWeightBold: 700,
    h1: { fontFamily: DISPLAY, fontSize: 'clamp(1.75rem, 1.4rem + 1.4vw, 2.375rem)', fontWeight: 500, lineHeight: 1.1, letterSpacing: '-0.02em' },
    h2: { fontFamily: DISPLAY, fontSize: '1.375rem', fontWeight: 500, lineHeight: 1.2, letterSpacing: '-0.015em' },
    h3: { fontFamily: DISPLAY, fontSize: '1.125rem', fontWeight: 500, lineHeight: 1.3, letterSpacing: '-0.01em' },
    // Newsreader runs small, so each step is a touch larger than MUI's.
    body1: { fontSize: '1.0625rem' },
    body2: { fontSize: '0.9375rem' },
    caption: { fontSize: '0.8125rem' },
    button: { textTransform: 'none', fontWeight: 500 },
  },
  components: {
    MuiButtonBase: { defaultProps: { disableRipple: false } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          whiteSpace: 'nowrap',
          // Main action is ink, turning accent on hover: a red button would read as "delete".
          variants: [
            {
              props: { variant: 'contained', color: 'primary' },
              style: { backgroundColor: TOKENS.ink, color: TOKENS.page, '&:hover': { backgroundColor: TOKENS.accent } },
            },
            {
              props: { variant: 'outlined', color: 'primary' },
              style: { borderColor: TOKENS.steel, color: TOKENS.ink, '&:hover': { borderColor: TOKENS.accent, color: TOKENS.accent } },
            },
          ],
        },
        sizeMedium: { minHeight: 40, paddingInline: 16 },
        sizeSmall: { minHeight: 32, paddingInline: 12, fontSize: '0.875rem' },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 0 } } },
    MuiAvatar: { defaultProps: { variant: 'square' } },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderColor: TOKENS.rule } },
    },
    MuiDialog: { styleOverrides: { paper: { border: `1px solid ${TOKENS.rule}`, boxShadow: TOKENS.shadowLift } } },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 0, fontWeight: 500 },
        sizeSmall: { height: 22, fontSize: '0.8125rem' },
      },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: TOKENS.paper,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: TOKENS.rule },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: TOKENS.steel },
        },
      },
    },
    MuiInputLabel: { styleOverrides: { root: { fontWeight: 500 } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: TOKENS.rule, fontSize: '0.9375rem' },
        head: { fontWeight: 500, fontSize: '0.9375rem', fontVariantCaps: 'small-caps', letterSpacing: '0.04em', color: TOKENS.inkSoft, backgroundColor: TOKENS.page, whiteSpace: 'nowrap' },
      },
    },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 500, minHeight: 44, minWidth: 0, paddingInline: 0, marginRight: 24 } } },
    MuiTabs: { styleOverrides: { root: { minHeight: 44 }, indicator: { height: 2 } } },
    // Standard alerts: status tint, matching hairline and a heavier left rule.
    MuiAlert: {
      styleOverrides: {
        root: {
          alignItems: 'flex-start',
          variants: (['success', 'error', 'warning', 'info'] as const).map((severity) => ({
            props: { severity, variant: 'standard' as const },
            style: ({ theme: t }: { theme: Theme }) => ({
              backgroundColor: t.palette[severity].light,
              color: t.palette[severity].dark,
              border: `1px solid ${t.palette[severity].main}55`,
              borderLeft: `3px solid ${t.palette[severity].main}`,
              '& .MuiAlert-icon': { color: t.palette[severity].main },
            }),
          })),
        },
      },
    },
    MuiToggleButton: { styleOverrides: { root: { textTransform: 'none', fontWeight: 500 } } },
    MuiLinearProgress: { styleOverrides: { root: { height: 6, backgroundColor: TOKENS.track } } },
    MuiMenu: { styleOverrides: { paper: { border: `1px solid ${TOKENS.rule}`, boxShadow: TOKENS.shadowLift } } },
    // Sidebar sections and other selectable rows: accent text and a left rule when selected.
    MuiListItemButton: {
      styleOverrides: {
        root: {
          marginBlock: 1,
          paddingBlock: 7,
          color: TOKENS.inkSoft,
          '&:hover': { backgroundColor: TOKENS.fill, color: TOKENS.ink },
          '&.Mui-selected, &.Mui-selected:hover': {
            backgroundColor: TOKENS.accentTint,
            color: TOKENS.accent,
            boxShadow: `inset 2px 0 0 ${TOKENS.accent}`,
          },
          '&.Mui-selected .MuiListItemIcon-root': { color: TOKENS.accent },
          '&.Mui-focusVisible': { backgroundColor: TOKENS.fill },
        },
      },
    },
    MuiListItemIcon: { styleOverrides: { root: { minWidth: 34, color: 'inherit' } } },
    MuiListItemText: { styleOverrides: { primary: { fontSize: '0.9375rem', fontWeight: 500 } } },
    // Date & time pickers: same look as menus, square cells, sentence-case headings.
    MuiPickerPopper: { styleOverrides: { paper: { boxShadow: TOKENS.shadowLift, border: `1px solid ${TOKENS.rule}` } } },
    MuiMultiSectionDigitalClockSection: { styleOverrides: { item: { borderRadius: 0, marginInline: 4, width: 'auto' } } },
    MuiPickerDay: { styleOverrides: { root: { borderRadius: 0 } } },
    MuiPickersToolbar: { styleOverrides: { root: { '& .MuiTypography-overline': { textTransform: 'none', letterSpacing: 0, fontSize: '.8125rem' } }, title: { fontWeight: 600 } } },
    MuiPickersCalendarHeader: { styleOverrides: { label: { fontWeight: 600 } } },
  },
});

export default theme;
