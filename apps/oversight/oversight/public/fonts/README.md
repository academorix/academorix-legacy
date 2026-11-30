# Fonts of Oversight

Everything here is served by the app itself (no outside host, see `public/_headers`). All files are
unmodified WOFF2 under the SIL Open Font License 1.1 (https://openfontlicense.org).

| File set | Used for | Source (npm tarball, copied as is) |
| --- | --- | --- |
| `kit-arabic.css` + `files/` (Changa, Tajawal, IBM Plex Sans Arabic) | Arabic (`ar`) | brand kit, Google Fonts |
| `noto-sans-arabic-arabic-wght-normal.woff2` | Urdu (`ur`) | `@fontsource-variable/noto-sans-arabic@5.3.0`, Noto Project Authors |
| `vazirmatn-arabic-wght-normal.woff2` | Persian (`fa`) | `@fontsource-variable/vazirmatn@5.3.0`, Vazirmatn Project Authors |
| `noto-sans-devanagari-devanagari-wght-normal.woff2` | Hindi (`hi`) | `@fontsource-variable/noto-sans-devanagari@5.3.0` |
| `noto-sans-bengali-bengali-wght-normal.woff2` | Bengali (`bn`) | `@fontsource-variable/noto-sans-bengali@5.3.0` |
| `noto-sans-malayalam-malayalam-wght-normal.woff2` | Malayalam (`ml`) | `@fontsource-variable/noto-sans-malayalam@5.3.0` |
| `noto-sans-sc-<n>-wght-normal.woff2` (101 slices, about 4.5 MB in all) | Chinese, Simplified (`zh-Hans`) | `@fontsource-variable/noto-sans-sc@5.3.0` |
| `roboto-cyrillic-*`, `roboto-condensed-cyrillic-*` | Russian (`ru`) | `@fontsource/roboto@5.3.0`, `@fontsource/roboto-condensed@5.3.0` (already in the lockfile) |

`kit-scripts.css` declares the faces (variable weight 100 to 900 for the Noto and Vazirmatn files, so
one file serves weights 400 to 900) with a `unicode-range` per file: a browser downloads a file only
when a glyph of its script is on the page, so a Latin page fetches none of them. Only the script's own
subset is kept (the Latin parts come from Barlow). `src/styles/styles-languages.css` picks the family of each
language through `:lang()`.

To add or refresh a script: `npm pack @fontsource-variable/<family>` into an empty folder, copy the
`<script>-wght-normal.woff2` of the script's subset here, add its `@font-face` to `kit-scripts.css`
(copy the block of the package's `wght.css`, family name without "Variable"), and name it in the table.
Nothing in `package.json` or the lockfile is needed.
