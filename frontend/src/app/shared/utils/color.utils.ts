/** The relative luminance of a #rrggbb color (WCAG 2), from 0 (black) to 1 (white). */
export const luminance = (hex: string): number => {
  const [r, g, b] = (hex.replace('#', '').match(/../g) ?? ['00', '00', '00'])
    .map((part) => parseInt(part, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The contrast ratio between two colors (WCAG 2), from 1 to 21. */
export const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/**
 * The text color for a background: white wherever it reaches 4.5:1 (WCAG AA), black elsewhere, which then reaches
 * more than that. Labels take any color their users choose, so their chips cannot assume white text.
 */
export const textOn = (background: string): string =>
  !/^#[0-9a-f]{6}$/i.test(background) || contrast('#ffffff', background) >= 4.5 ? '#ffffff' : '#000000';

/** The colors offered for labels, each of which reaches 4.5:1 with white text; the names are what a screen reader says. */
export const LABEL_COLORS = [
  { value: '#dc2626', name: 'Rojo' },
  { value: '#c2410c', name: 'Naranja' },
  { value: '#a16207', name: 'Mostaza' },
  { value: '#15803d', name: 'Verde' },
  { value: '#2563eb', name: 'Azul' },
  { value: '#7c3aed', name: 'Violeta' },
  { value: '#db2777', name: 'Rosa' },
];
