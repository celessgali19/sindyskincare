# Marca SindySkinCare

Colores y tipografías compartidos por el panel (`admin/`) y la futura tienda.

| Token | Color | Uso |
|---|---|---|
| `rosa` / `--ssc-rosa` | `#FD9FBD` | Botones y acentos |
| `rosaMedio` / `--ssc-rosa-medio` | `#FDADC8` | Hover y bordes |
| `rosaClaro` / `--ssc-rosa-claro` | `#FECCE0` | Secciones y tarjetas |
| `rosaSuave` / `--ssc-rosa-suave` | `#FFD8EA` | Fondo suave |
| `blanco` / `--ssc-blanco` | `#FFFFFF` | Fondos de tarjetas |
| `malva` / `--ssc-malva` | `#967678` | Texto secundario grande, íconos, detalles |
| `cafe` / `--ssc-cafe` | `#5D4A4D` | Títulos y texto principal |

Derivados para que el texto se lea bien (contraste AA):

| Token | Color | Por qué |
|---|---|---|
| `fondo` / `--ssc-fondo` | `#FFFFFF` | Fondo de página: blanco. Las tarjetas se distinguen con borde rosa medio |
| `malvaTexto` / `--ssc-malva-texto` | `#7A5F62` | El malva sobre blanco da 4.1:1; este da 5.8:1 para texto pequeño |
| `cafeProfundo` / `--ssc-cafe-profundo` | `#4A3A3D` | Texto sobre el rosa principal: 5.5:1 (el café da 4.3:1) |

**Nunca uses texto blanco sobre los rosas**: da menos de 2:1 y no se lee.

## Tipografía

- **Great Vibes**: solo para el nombre "Sindy" (clase `.ssc-logo__sindy`).
- **Montserrat**: todo lo demás. Light (300) para textos grandes y frases de marca; en tablas y formularios se usa 400 para que se lea bien en tamaños pequeños.

Agrega esto al `<head>` de cada app:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Great+Vibes&family=Montserrat:wght@300;400;500;600;700&display=swap" />
```

## Cómo usarlo

- **CSS / Tailwind**: importa `brand/brand.css` y usa `var(--ssc-rosa)`. Con Tailwind, mapea los colores en `theme.extend.colors` desde `tokens.ts`.
- **TypeScript / React**: `import { brandColors, brandFonts } from '../brand/tokens'`.
- **Mantine** (panel): ver `admin/src/theme.ts`.

## Logo

`brand/logo/` tiene el logo oficial **sin fondo** (PNG transparente, 800 px de ancho), sacado del original blanco sobre negro:

- `logo-color.png`: rostro en rosa y texto en café. Es el que usan la tienda y el panel sobre fondos claros (blanco o beige).
- `logo-dark.png`: todo en carbón, para impresiones a una tinta.
- `logo-white.png`: todo en blanco, para fondos oscuros o fotos.

La tienda los sirve desde `store/public/marca/` y el panel desde `admin/public/marca/`. El favicon (`favicon.png` en ambos) es solo el rostro en rosa.
