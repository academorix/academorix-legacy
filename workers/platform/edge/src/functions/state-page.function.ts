// The edge's own full-page state (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a brand
// illustration"): the page a visitor gets for a host nobody serves (an unknown host, a reserved one,
// one that stays out of the edge) and, while maintenance is on, the outage page. Never the console.
// The brand drawing, a heading, one line, then the action (the status link too on an outage). Pure and
// import-free at runtime (no framework, no script, no cookie, no third-party file).
//
// Nothing here is written by hand: the words are the `edge.page.*` keys of @academorix/i18n in all
// fifteen languages, the look is the brand tokens (light and dark, the surface ladder, one lime action),
// and the drawing is the brand illustration set, mirrored in a right-to-left page; all of it generated
// into src/functions/edge-pages.generated.ts by scripts/gen-edge-pages.mjs. The layout below names only
// token variables (src/__tests__/edge-pages.test.ts fails on a colour literal in this file).
import {
  EDGE_ART,
  EDGE_STATE_ART,
  EDGE_TOKENS_CSS,
  EDGE_WORDMARK,
  type EdgeLang,
} from "./edge-pages.generated.ts";
import { edgeDir, word } from "./language.function.ts";

const STYLE = `${EDGE_TOKENS_CSS}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:var(--space-4);background:var(--background);color:var(--foreground);font:400 16px/1.5 var(--font-sans)}
html[dir=rtl] body{font-family:var(--font-arabic)}
main{width:100%;max-width:440px;padding:var(--space-8) var(--space-6);background:var(--surface);color:var(--surface-foreground);border:1px solid var(--border);border-radius:var(--radius-lg);text-align:start}
.mark{display:block;height:20px;margin:0 0 var(--space-4)}.mark svg{display:block;height:100%;width:auto}.mark-dark{display:none}
@media(prefers-color-scheme:dark){.mark-light{display:none}.mark-dark{display:block}}
.art{display:block;width:200px;max-width:60%;margin:0 0 var(--space-4);pointer-events:none;user-select:none}.art svg{display:block;width:100%;height:auto}
h1{margin:0 0 var(--space-2);font-size:22px;line-height:1.25}p{margin:0 0 var(--space-6);color:var(--muted);overflow-wrap:anywhere}
.acts{display:flex;flex-wrap:wrap;gap:var(--space-2)}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 var(--space-4);border-radius:var(--radius);background:var(--accent);color:var(--accent-foreground);font-weight:600;text-decoration:none}
a.quiet{background:transparent;color:var(--foreground);border:1px solid var(--border)}
@media(hover:hover){a:hover{opacity:.9}a.quiet:hover{background:var(--border);opacity:1}}
a:focus-visible{outline:2px solid var(--focus);outline-offset:2px}`;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One action of a state page: a link. `plain` text (an address, not a phrase) is read as `lang`, left to right. */
export interface StateAction {
  readonly href: string;
  readonly label: string;
  /** The quiet second action: the same shape, no fill. */
  readonly quiet?: boolean;
  /** An address or a host name: it reads the same in every language and is set left to right. */
  readonly address?: boolean;
}

/** The whole document of a state page: the drawing, the heading, one line, then the actions. */
export function statePageHtml(p: {
  lang: EdgeLang;
  art: keyof typeof EDGE_ART;
  title: string;
  body: string;
  actions: readonly StateAction[];
}): string {
  const dir = edgeDir(p.lang);
  const drawing = EDGE_ART[p.art][dir];
  const links = p.actions
    .map(
      (a) =>
        `<a${a.quiet ? ' class="quiet"' : ""} href="${esc(a.href)}"${a.address ? ' dir="ltr" lang="en"' : ""}>${esc(a.label)}</a>`,
    )
    .join("");
  const actions = p.actions.length > 1 ? `<div class="acts">${links}</div>` : links;
  return `<!doctype html><html lang="${p.lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(p.title)}</title><style>${STYLE}</style></head><body><main><span class="mark mark-light">${EDGE_WORDMARK.light}</span><span class="mark mark-dark">${EDGE_WORDMARK.dark}</span><span class="art" aria-hidden="true">${drawing}</span><h1>${esc(p.title)}</h1><p>${esc(p.body)}</p>${actions}</main></body></html>`;
}

/** The brand's public site: the one place a lost visitor is sent. No host of the request is echoed. */
export const HOME = "https://academorix.com";

/** The whole document of the edge's not-found page (an unknown, reserved or excluded host). */
export function notFoundHtml(lang: EdgeLang): string {
  return statePageHtml({
    lang,
    art: EDGE_STATE_ART.notFound,
    title: word(lang, "edge.page.notFound.title"),
    body: word(lang, "edge.page.notFound.body"),
    actions: [{ href: HOME, label: word(lang, "edge.page.notFound.link") }],
  });
}

/**
 * The outage page (ACA-2928, src/functions/outage.ts): the same page with two actions, "Try again" (this address)
 * and the status page, named by its address (a host name, not a phrase: it reads the same in every
 * language and is set left to right inside a right-to-left page).
 */
export function outageHtml(p: { lang: EdgeLang; retryHref: string; status: string }): string {
  return statePageHtml({
    lang: p.lang,
    art: EDGE_STATE_ART.outage,
    title: word(p.lang, "edge.page.outage.title"),
    body: word(p.lang, "edge.page.outage.body"),
    actions: [
      { href: p.retryHref, label: word(p.lang, "edge.page.outage.retry") },
      { href: p.status, label: p.status.replace(/^https:\/\//, ""), quiet: true, address: true },
    ],
  });
}
