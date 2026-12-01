import { createTheme, defaultVariantColorsResolver, rem, type CSSVariablesResolver, type MantineColorsTuple, type VariantColorsResolver } from '@mantine/core';
import { brandColors as c, brandFonts, brandScale } from '../../brand/tokens';

// Grises con un toque malva para que bordes, tablas y textos neutros combinen con la marca.
const warmGray: MantineColorsTuple = ['#FBF7F8', '#F5EEF0', '#ECE1E4', '#DFD0D4', '#CBB8BC', '#AE979B', '#86696C', '#7A5F62', '#5D4A4D', '#4A3A3D'];

const isBrand = (color?: string) => !color || color === 'brand' || color.startsWith('brand.');

/** Variantes de la marca: nunca texto blanco sobre rosa, siempre café. */
const variantColorResolver: VariantColorsResolver = (input) => {
  const base = defaultVariantColorsResolver(input);
  if (!isBrand(input.color)) return base;
  const border = `${rem(1)} solid ${c.rosa}`;
  switch (input.variant) {
    case 'filled':
      return { background: c.rosa, hover: c.rosaMedio, color: c.cafeProfundo, border: `${rem(1)} solid transparent` };
    case 'light':
      return { background: c.rosaSuave, hover: c.rosaClaro, color: c.cafe, border: `${rem(1)} solid transparent` };
    case 'outline':
      return { background: 'transparent', hover: c.rosaSuave, color: c.cafe, border };
    case 'subtle':
      return { background: 'transparent', hover: c.rosaSuave, color: c.cafe, border: `${rem(1)} solid transparent` };
    default:
      return base;
  }
};

export const theme = createTheme({
  colors: { brand: [...brandScale] as unknown as MantineColorsTuple, gray: warmGray },
  primaryColor: 'brand',
  primaryShade: 4,
  black: c.cafe,
  white: c.blanco,
  // Con fondos claros (rosas, verde, amarillo) los componentes usan texto café en vez de blanco.
  autoContrast: true,
  luminanceThreshold: 0.3,
  variantColorResolver,
  defaultRadius: 'md',
  fontFamily: brandFonts.sans,
  headings: { fontFamily: brandFonts.sans, fontWeight: '600' },
  components: {
    Title: { defaultProps: { c: c.cafe } },
    Paper: { defaultProps: { radius: 'lg' } },
    Card: { defaultProps: { radius: 'lg' } },
    Button: { styles: { root: { fontWeight: 600 } } },
    NavLink: { styles: { root: { borderRadius: 'var(--mantine-radius-md)' }, label: { fontWeight: 500 } } },
  },
});

// En insignias y alertas "light" el texto por defecto es el tono 6, que casi no se lee sobre su fondo.
// Se usa el tono 8 (o 9) para que los estados (verde, rojo, naranja…) sean legibles.
const readableLight = Object.fromEntries(
  ['red', 'pink', 'orange', 'yellow', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'grape', 'lime'].map((k) => [`--mantine-color-${k}-light-color`, `var(--mantine-color-${k}-${k === 'yellow' || k === 'lime' ? 9 : 8})`]),
);

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: { '--ssc-fondo': c.fondo },
  light: {
    ...readableLight,
    '--mantine-color-gray-light-color': warmGray[7],
    '--mantine-color-text': c.cafe,
    '--mantine-color-dimmed': c.malvaTexto,
    '--mantine-color-anchor': c.cafe,
    '--mantine-color-placeholder': c.malva,
    '--mantine-color-default-border': c.rosaMedio,
    '--mantine-color-default-hover': c.rosaSuave,
    '--mantine-color-brand-filled': c.rosa,
    '--mantine-color-brand-filled-hover': c.rosaMedio,
    '--mantine-color-brand-light': c.rosaSuave,
    '--mantine-color-brand-light-hover': c.rosaClaro,
    '--mantine-color-brand-light-color': c.cafe,
    '--mantine-color-brand-outline': c.rosa,
    '--mantine-color-brand-outline-hover': c.rosaSuave,
    '--mantine-color-brand-text': c.cafe,
    '--mantine-primary-color-contrast': c.cafeProfundo,
  },
  dark: {},
});
