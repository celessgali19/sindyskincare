/**
 * Identidad visual de SindySkinCare: colores y tipografías.
 * Fuente única para el panel admin y la futura tienda. Si cambias un color aquí,
 * cámbialo también en brand.css (mismos nombres) para que coincidan.
 */
export const brandColors = {
  /** Rosa principal: botones y acentos. */
  rosa: '#FD9FBD',
  /** Rosa medio: hover y bordes. */
  rosaMedio: '#FDADC8',
  /** Rosa claro: secciones y tarjetas. */
  rosaClaro: '#FECCE0',
  /** Rosa muy claro: fondo suave. */
  rosaSuave: '#FFD8EA',
  blanco: '#FFFFFF',
  /** Malva gris: texto secundario grande, íconos y detalles. */
  malva: '#967678',
  /** Café oscuro: títulos y texto principal. */
  cafe: '#5D4A4D',

  // Derivados para legibilidad (contraste WCAG AA, 4.5:1 en texto pequeño).
  /** Fondo de página: blanco. */
  fondo: '#FFFFFF',
  /** Malva más oscuro para texto secundario pequeño (5.8:1 sobre blanco; el malva original da 4.1:1). */
  malvaTexto: '#7A5F62',
  /** Café más profundo para texto sobre el rosa principal (5.5:1; el café da 4.3:1). */
  cafeProfundo: '#4A3A3D',
} as const;

export const brandFonts = {
  /** Solo para el nombre "Sindy" (logotipo). */
  script: "'Great Vibes', cursive",
  /** Textos, títulos y botones. */
  sans: "'Montserrat', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
} as const;

/** Enlace de Google Fonts con los pesos usados. Va en el <head> de cada app. */
export const brandFontsHref =
  'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Montserrat:wght@300;400;500;600;700&display=swap';

/**
 * Escala de 10 tonos para librerías de componentes (Mantine, etc.), de más claro a más oscuro.
 * Índice 4 = rosa principal. Los tonos 7-9 van hacia el café para usarse en texto.
 */
export const brandScale = [
  '#FFF4F8', // 0 rosa casi blanco
  '#FFD8EA', // 1 rosa muy claro
  '#FECCE0', // 2 rosa claro
  '#FDADC8', // 3 rosa medio
  '#FD9FBD', // 4 rosa principal
  '#F58AAD', // 5
  '#E0789B', // 6
  '#967678', // 7 malva
  '#7A5F62', // 8 malva texto
  '#5D4A4D', // 9 café
] as const;
