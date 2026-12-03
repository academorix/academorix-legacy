/**
 * Product screens retaken with the hosting the console shows today (ACA-2137, after ACA-2125):
 * academy data is hosted on Amazon Web Services in Milan, Italy (me-central1; DPA v1.0 §8), and the
 * console's data settings read "Data hosted in: Amazon Web Services in Milan, Italy" and "outside Qatar".
 *
 * These screens were grabbed from design boards that still drew the UAE as the place academy data
 * is stored ("UAE · stored", "Your region: United Arab Emirates", "Backups: UAE", "Outside the UAE").
 * The boards are not on this machine or the build box any more, so a board re-grab cannot correct
 * them (the same reason as `./live-shot-variants`). Here each screen gets the corrected console's
 * words over the same capture, once per shot, before the anchors and flags are drawn: the layout is
 * the board's own, only the hosting words, the flag (`flag ae` → `flag qa`, drawn by
 * `./live-shot-flags`) and the Doha pin on the map change.
 *
 * Every pair must match its screen (scripts/__tests__/hosting-claims.test.mjs holds it), so a later re-grab
 * that already says Doha makes its entry fail loudly and the entry is removed, never left stale.
 * Dependency-free (tested directly).
 */

/** One correction: the exact markup the capture holds, and what the corrected console shows. */
type Swap = readonly [from: string, to: string];

const UAE_FLAG = '<span class="flag ae" aria-hidden="true"></span>UAE';
const QA_FLAG = '<span class="flag it" aria-hidden="true"></span>Italy';

/**
 * Doha sits about 3.8 degrees of longitude west of Dubai, where the board put its pin: 18.5 units
 * of the map's view box, 11 px on the 520 px screen. The two AI arcs start at the moved pin.
 */
const MAP_SWAPS: readonly Swap[] = [
  [
    "Map: your academy's data is stored in the UAE;",
    "Map: your academy's data is hosted on Amazon Web Services in Milan, Italy;",
  ],
  ['d="M874 345Q770 190 691 122"', 'd="M856 345Q760 190 691 122"'],
  ['d="M874 345Q540 -40 142 262"', 'd="M856 345Q530 -40 142 262"'],
  ['style="left: 469px; top: 168px"', 'style="left: 458px; top: 168px"'],
  [
    '<span class="db-lab uae w" style="left: 485px; top: 186px">UAE · stored</span>',
    '<span class="db-lab uae w" style="left: 474px; top: 186px">Milan · hosted</span>',
  ],
];

/** The corrections per live shot ("<area>/<name>"), applied in order, every occurrence. */
export const HOSTING_SWAPS: Readonly<Record<string, readonly Swap[]>> = {
  "home/data-map": MAP_SWAPS,
  "orgs/level-residency": [[UAE_FLAG, QA_FLAG]],
  "trust/residency-data-where": [
    [UAE_FLAG, QA_FLAG],
    [
      "Turning it off stops all processing outside the UAE.",
      "Turning it off stops all processing outside Italy.",
    ],
  ],
  "trust/residency-data-region": [
    [
      '<span class="label muted">Your region</span>',
      '<span class="label muted">Data hosted in</span>',
    ],
    [
      '<span class="flag ae" aria-hidden="true"></span>United Arab Emirates',
      '<span class="flag it" aria-hidden="true"></span>Amazon Web Services in Milan, Italy',
    ],
  ],
  "trust/security-data-settings": [
    ["Databases and files, in the UAE", "Databases and files, in Milan, Italy"],
    [UAE_FLAG, QA_FLAG],
  ],
  "tours-grow/apps-governance": [
    ["the switch that allows apps outside the UAE", "the switch that allows apps outside Italy"],
    [">Outside the UAE<", ">Outside Italy<"],
    [">Outside-UAE apps allowed<", ">Outside-Italy apps allowed<"],
    [">Allow apps outside the UAE<", ">Allow apps outside Italy<"],
  ],
  "tours-run/fin-books-2": [
    [
      "An app that processes data outside the UAE needs",
      "An app that processes data outside Italy needs",
    ],
    [
      "An owner allows any processing outside the UAE first.",
      "An owner allows any processing outside Italy first.",
    ],
  ],
};

/** `html` of live shot `name` with the hosting the corrected console shows. */
export function hostedHere(name: string, html: string): string {
  const swaps = Object.hasOwn(HOSTING_SWAPS, name) ? HOSTING_SWAPS[name] : undefined;
  if (!swaps) return html;
  return swaps.reduce((out, [from, to]) => out.split(from).join(to), html);
}
