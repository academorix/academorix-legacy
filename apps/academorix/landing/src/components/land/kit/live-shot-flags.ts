/**
 * Real flags inside a product screen (ACA-2321). A captured screen draws a country as
 * `<span class="flag ae">`, a CSS stand-in painted by gradients in the generated
 * `src/styles/land/live-shots.css` (the EU a plain blue box, the US seven stripes). Here, once per shot,
 * each stand-in gets the real flag from the site's one flag set (`country-flag-icons`, the same
 * artwork as `kit/country-flag.tsx`) as inline SVG, so no shot is grabbed again and the generated CSS
 * is never edited by hand. The span keeps its class (its size and corners) and its attributes; the
 * 1px ring is drawn over the flag so a white field keeps its edge in both themes. Decorative, like
 * the stand-in: the screen's words name the country.
 */
import { AE, BH, EU, IT, KW, OM, QA, SA, SE, US } from "country-flag-icons/string/3x2";

const SVG: Readonly<Record<string, string>> = {
  ae: AE,
  bh: BH,
  eu: EU,
  it: IT,
  kw: KW,
  om: OM,
  qa: QA,
  sa: SA,
  se: SE,
  us: US,
};

/** `<span class="flag xx" ...></span>`: an empty stand-in, its code, and its other attributes. */
const STAND_IN = /<span class="flag ([a-z]{2})"([^>]*)><\/span>/g;

const FILL = 'style="display:block;width:100%;height:100%" preserveAspectRatio="xMidYMid slice"';
const RING =
  '<i style="position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px var(--border)"></i>';

/** `html` with every flag stand-in it has artwork for drawn as the real flag. */
export function realFlags(html: string): string {
  if (!html.includes('class="flag ')) return html;
  return html.replace(STAND_IN, (whole, code: string, attrs: string) => {
    const svg = SVG[code];
    if (!svg) return whole;
    const box = "position:relative;overflow:hidden;background:none;";
    const rest = /\bstyle="/.test(attrs)
      ? attrs.replace(/\bstyle="/, `style="${box}`)
      : `${attrs} style="${box}"`;
    const art = svg.replace("<svg ", `<svg aria-hidden="true" focusable="false" ${FILL} `);
    return `<span class="flag ${code}" data-flag${rest}>${art}${RING}</span>`;
  });
}
