// Shared layout tokens so every screen uses the same spacing, corners and text sizes.
// Colours live in ./colors (they change with light/dark mode); these values do not.

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const radius = {
  sm: 6, // chips, badges, small tags
  md: 10, // inputs, buttons
  lg: 14, // cards
  xl: 20, // sheets, hero panels
  pill: 999,
} as const;

// Nothing smaller than `caption` so text stays readable on phones.
export const type = {
  caption: 11,
  small: 12,
  body: 14,
  bodyLarge: 15,
  title: 16,
  heading: 18,
  display: 22,
} as const;

export const hitTarget = 44;

// Round a font size up to the readable minimum, keeping the order of sizes.
export const readableFontSize = (n: number): number => {
  if (n < type.caption) return type.caption;
  if (n < type.small) return type.small;
  return n;
};
