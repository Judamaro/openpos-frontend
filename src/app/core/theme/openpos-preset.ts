// SPDX-License-Identifier: AGPL-3.0-or-later
import Aura from '@primeuix/themes/aura';
import { definePreset } from '@primeuix/themes';

const sev = (hue: string) => ({
  background: `light-dark({${hue}.700}, {${hue}.400})`,
  hoverBackground: `light-dark({${hue}.800}, {${hue}.300})`,
  activeBackground: `light-dark({${hue}.900}, {${hue}.200})`,
  borderColor: `light-dark({${hue}.700}, {${hue}.400})`,
  hoverBorderColor: `light-dark({${hue}.800}, {${hue}.300})`,
  activeBorderColor: `light-dark({${hue}.900}, {${hue}.200})`,
});
const sevText = (hue: string) => ({ color: `light-dark({${hue}.700}, {${hue}.400})` });
const msg = (hue: string) => ({
  color: `light-dark({${hue}.700}, {${hue}.400})`,
  outlined: { color: `light-dark({${hue}.700}, {${hue}.400})` },
  simple: { color: `light-dark({${hue}.700}, {${hue}.400})` },
});

/** Titles and icons of the toasts: Aura's 600 shades give 2.8:1 (yellow) and 4.4:1 (red) over their tints. */
const toast = (hue: string) => ({ color: `light-dark({${hue}.700}, {${hue}.400})` });

/** Edge of fields, checkboxes and switches: at least 3:1 (WCAG 1.4.11) over the page and over panels. */
const FIELD_EDGE =
  'light-dark(color-mix(in srgb, {surface.400}, {surface.500} 40%), {surface.500})';
const FIELD_EDGE_HOVER = 'light-dark({surface.500}, {surface.400})';

/**
 * Accessible severity colors: Aura's 500 shades give 2.3-3.8:1 against white text/background in the light theme;
 * the 700 shades reach >= 4.5:1 (WCAG AA). Dark theme values are untouched in spirit (400 over dark surfaces).
 */
export const A11yOverrides = {
  components: {
    button: {
      root: { danger: sev('red'), success: sev('green'), warn: sev('orange'), info: sev('sky') },
      outlined: {
        danger: sevText('red'),
        success: sevText('green'),
        warn: sevText('orange'),
        info: sevText('sky'),
      },
      text: {
        danger: sevText('red'),
        success: sevText('green'),
        warn: sevText('orange'),
        info: sevText('sky'),
      },
    },
    // Unselected SelectButton/ToggleButton labels: Aura's surface.500 on surface.100 is 4.3:1; 600 reaches AA.
    togglebutton: {
      root: { color: 'light-dark({surface.600}, {surface.400})' },
      icon: { color: 'light-dark({surface.600}, {surface.400})' },
    },
    message: {
      info: msg('blue'),
      success: msg('green'),
      warn: msg('yellow'),
      error: msg('red'),
    },
    toast: {
      info: toast('blue'),
      success: toast('green'),
      warn: toast('yellow'),
      error: toast('red'),
    },
    // A switch that is off is told from the page by its track alone.
    toggleswitch: {
      root: { background: FIELD_EDGE, hoverBackground: FIELD_EDGE_HOVER },
      handle: { background: '{surface.0}', hoverBackground: '{surface.0}' },
    },
  },
};

/** Aura with an emerald primary and neutral (slate) surfaces. */
export const OpenPosPreset = definePreset(Aura, {
  components: A11yOverrides.components,
  semantic: {
    primary: {
      50: '{emerald.50}',
      100: '{emerald.100}',
      200: '{emerald.200}',
      300: '{emerald.300}',
      400: '{emerald.400}',
      500: '{emerald.500}',
      600: '{emerald.600}',
      700: '{emerald.700}',
      800: '{emerald.800}',
      900: '{emerald.900}',
      950: '{emerald.950}',
      // WCAG AA: white text on emerald-500 is only 2.5:1, so the light theme uses the 700 shade for the
      // primary action color (5.5:1); the dark theme keeps the light 400 shade over dark surfaces.
      color: 'light-dark({primary.700}, {primary.400})',
      hoverColor: 'light-dark({primary.800}, {primary.300})',
      activeColor: 'light-dark({primary.900}, {primary.200})',
    },
    formField: {
      borderColor: FIELD_EDGE,
      hoverBorderColor: FIELD_EDGE_HOVER,
      invalidBorderColor: 'light-dark({red.600}, {red.300})',
      iconColor: 'light-dark({surface.500}, {surface.400})',
    },
    colorScheme: {
      light: {
        surface: {
          0: '#ffffff',
          50: '{slate.50}',
          100: '{slate.100}',
          200: '{slate.200}',
          300: '{slate.300}',
          400: '{slate.400}',
          500: '{slate.500}',
          600: '{slate.600}',
          700: '{slate.700}',
          800: '{slate.800}',
          900: '{slate.900}',
          950: '{slate.950}',
        },
      },
      dark: {
        surface: {
          0: '#ffffff',
          50: '{slate.50}',
          100: '{slate.100}',
          200: '{slate.200}',
          300: '{slate.300}',
          400: '{slate.400}',
          500: '{slate.500}',
          600: '{slate.600}',
          700: '{slate.700}',
          800: '{slate.800}',
          900: '{slate.900}',
          950: '{slate.950}',
        },
      },
    },
  },
});

export const DARK_MODE_CLASS = 'app-dark';
