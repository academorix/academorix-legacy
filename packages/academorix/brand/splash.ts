/*
 * The one loading screen (backlog W1). A page's own boot markup (`index.html`, painted before any
 * script runs) and the React fallback that replaces it draw the same thing with the same classes,
 * so the screen never changes mid-load: the Academorix mark and one thin loader. Inside an academy
 * workspace the academy's crest and name lead, with "by Academorix" beneath.
 *
 * `index.html` carries SPLASH_CSS, splashHtml() and SPLASH_SCRIPT verbatim; each app's
 * `boot-splash.test.mjs` fails when a copy drifts. The React side (`BootSplash` in each app) writes
 * the same elements in JSX. Colours read the theme variables when the stylesheet is in, and fall
 * back to the brand grounds (paper / night, grass volt / volt) before it is.
 */

/** The A mark's four strokes (assets/logos/symbol-*.svg), on a 64 × 64 box. */
export const SPLASH_MARK_PATHS = [
  "M4 56 L26 8 H38 L16 56 Z",
  "M26 8 H38 L50 56 H38 Z",
  "M0 42 L3.21 35 H40 V42 Z",
  "M44 18 L46.75 12 H62 L59.25 18 Z",
] as const;

/** One sweep of the loader, in milliseconds. Both copies start in phase with the page clock. */
export const SPLASH_PERIOD_MS = 1200;

/** Where the console keeps the last Bootstrap Config (apps/academorix/console/src/functions/remote-config.function.ts). */
export const SPLASH_BOOTSTRAP_KEY = "academorix.config.bootstrap";

export const SPLASH_CSS = [
  // Before the stylesheet arrives the document itself is already the theme surface and has no
  // margin, so nothing lighter than the splash can show around it (`:where` keeps these at zero
  // specificity: the app's own tokens and an academy theme win as soon as they load).
  ":where(html){background:#f9fbf5;color-scheme:light}",
  ":where(html.dark){background:#090b08;color-scheme:dark}",
  ":where(body){margin:0}",
  // The backdrop is fixed to the viewport and never moves or scales; only the track animates.
  ".boot-splash{position:fixed;inset:0;display:grid;place-items:center;background:var(--background,#f9fbf5);color:var(--foreground,#090b08);font:600 14px/1.2 system-ui,sans-serif;--boot-mark:var(--brand-mark,#3a7411)}",
  "html.dark .boot-splash{background:var(--background,#090b08);color:var(--foreground,#f9fbf5);--boot-mark:var(--brand-mark,#b5ff56)}",
  ".boot-stack{position:relative;display:flex;flex-direction:column;align-items:center;gap:14px}",
  ".boot-mark{display:block;width:44px;height:44px;fill:var(--boot-mark)}",
  ".boot-crest{display:block;width:56px;height:56px;border-radius:12px;object-fit:contain;box-sizing:border-box}",
  ".boot-crest[hidden],.boot-name,.boot-by{display:none}",
  "html.dark .boot-crest-light,html:not(.dark) .boot-crest-dark{display:none}",
  ".boot-crest-light.boot-tile{background:#18181b;padding:4px}",
  ".boot-crest-dark.boot-tile{background:#fff;padding:4px}",
  ".boot-splash[data-academy] .boot-stack>.boot-mark{display:none}",
  ".boot-splash[data-academy] .boot-name{display:block;max-width:80vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
  ".boot-splash[data-academy] .boot-by{display:inline-flex;align-items:center;gap:5px;margin-top:-8px;font-size:11px;font-weight:500;opacity:.7}",
  ".boot-by .boot-mark{width:12px;height:12px}",
  ".boot-track{display:block;width:160px;height:2px;overflow:hidden;border-radius:2px;background:rgba(127,127,127,.25)}",
  ".boot-track b{display:block;width:33%;height:100%;border-radius:2px;background:var(--boot-mark);animation:boot-sweep 1.2s ease-in-out infinite}",
  ".boot-splash[data-academy] .boot-track b{background:currentColor}",
  ".boot-note{position:absolute;top:100%;margin-top:16px;font-weight:500;opacity:.7;white-space:nowrap}",
  "@keyframes boot-sweep{from{transform:translateX(-100%)}to{transform:translateX(300%)}}",
  "[dir=rtl] .boot-track b{animation-direction:reverse}",
  "@media (prefers-reduced-motion:reduce){.boot-track b{animation:none;width:100%;opacity:.45}}",
].join("");

const mark = `<svg class="boot-mark" viewBox="0 0 64 64" aria-hidden="true">${SPLASH_MARK_PATHS.map(
  (d) => `<path d="${d}"/>`,
).join("")}</svg>`;

/** The boot markup as it sits in `index.html`: the Academorix state; SPLASH_SCRIPT fills an academy in. */
export function splashHtml(): string {
  return (
    `<div class="boot-splash" role="status" aria-label="Academorix"><div class="boot-stack">` +
    `<img class="boot-crest boot-crest-light" alt="" hidden><img class="boot-crest boot-crest-dark" alt="" hidden>` +
    mark +
    `<span class="boot-name"></span>` +
    `<span class="boot-by"><span>by</span>${mark}<span>Academorix</span></span>` +
    `<i class="boot-track"><b></b></i>` +
    `</div></div>`
  );
}

/**
 * Before first paint: when this browser last loaded an academy's workspace, show its crest and
 * name. Reads only the stored public Bootstrap Config; `https` logos only; any failure leaves the
 * Academorix state.
 */
export const SPLASH_SCRIPT =
  `(function(){try{var c=JSON.parse(window.localStorage.getItem("${SPLASH_BOOTSTRAP_KEY}")||"null"),a=c&&c.payload&&c.payload.academy;if(!a||!a.name)return;` +
  `var s=document.querySelector(".boot-splash");if(!s)return;` +
  `var ok=function(v){return typeof v==="string"&&v.indexOf("https://")===0?v:null},g=a.logo||{},l=ok(g.light),d=ok(g.dark),` +
  `put=function(q,src,tile){var i=s.querySelector(q);if(!i||!src)return;i.src=src;i.hidden=false;if(tile)i.classList.add("boot-tile")};` +
  `put(".boot-crest-light",l||d,!l&&!!d);put(".boot-crest-dark",d||l,!d&&!!l);` +
  `s.querySelector(".boot-name").textContent=a.name;s.setAttribute("data-academy","");s.setAttribute("aria-label",a.name)}catch(e){}})();`;

/** The loader's phase for an element inserted now, so a replaced copy carries on mid-sweep. */
export function splashPhase(nowMs: number): string {
  return `-${Math.round(nowMs % SPLASH_PERIOD_MS)}ms`;
}
