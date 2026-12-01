import art from "../content/outage/art.json" with { type: "json" };

/*
 * The Worker's own full-page state (apps/academorix/help/src/internal/standards/ui.md, "Full-page states always carry a brand
 * illustration"): the page a visitor gets when the app cannot draw one (the outage page,
 * src/functions/outage.function.ts) or when the host has no published academy site (src/functions/no-site.function.ts). The brand drawing, a
 * heading, one line, then the actions (the first one primary). Pure and import-free of Next, so the
 * Worker entry and a node test load it directly; no script, no cookie, no third-party file: it carries
 * its own small style.
 *
 * The drawing is the brand set's own markup (src/content/outage/art.json, written by scripts/gen-state-art.mjs),
 * decorative (`aria-hidden`, no pointer events), painted with the set's light or dark colours by the
 * visitor's colour scheme and mirrored in a right-to-left page. The words carry the meaning.
 */

/** A drawing the Worker's pages can show. */
export type StateArt = keyof typeof art.art;

export interface StatePageAction {
  href: string;
  label: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const vars = (theme: keyof typeof art.tokens) =>
  Object.entries(art.tokens[theme])
    .map(([tone, value]) => `--illustration-${tone}:${value}`)
    .join(";");

const STYLE = `:root{color-scheme:light dark;--bg:oklch(.985 .008 120);--fg:oklch(.2 .012 120);--mu:oklch(.46 .012 120);--card:#fff;--line:oklch(.9 .008 120);--accent:oklch(.5 .14 136);--on:#fff;${vars("light")}}
@media(prefers-color-scheme:dark){:root{--bg:oklch(.145 .006 125);--fg:oklch(.97 .002 125);--mu:oklch(.76 .005 125);--card:oklch(.215 .008 125);--line:oklch(.295 .008 125);--accent:oklch(.92 .209 130);--on:oklch(.145 .006 125);${vars("dark")}}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--fg);font:400 16px/1.5 system-ui,-apple-system,"Segoe UI",Tajawal,sans-serif}
main{width:100%;max-width:440px;padding:32px 24px;background:var(--card);border:1px solid var(--line);border-radius:16px;text-align:start}
.art{display:block;width:200px;max-width:60%;margin:0 0 16px;pointer-events:none;user-select:none}.art svg{display:block;width:100%;height:auto}
.mark{display:block;margin:0 0 16px;font-weight:700;color:var(--fg)}h1{margin:0 0 8px;font-size:22px;line-height:1.25}p{margin:0 0 24px;color:var(--mu);overflow-wrap:anywhere}
.acts{display:flex;flex-wrap:wrap;gap:8px}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:12px;background:var(--accent);color:var(--on);font-weight:600;text-decoration:none}
a.quiet{background:transparent;color:var(--fg);border:1px solid var(--line)}
@media(hover:hover){a:hover{opacity:.9}a.quiet:hover{background:var(--line);opacity:1}}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}a:active{transform:scale(.98)}`;

/**
 * The whole document of one Worker state page. `title` and `body` are plain text (escaped here).
 * `mark` is the brand's name above the drawing, for a page that belongs to no academy (src/functions/no-site.function.ts).
 */
export function statePageHtml(p: {
  lang: string;
  dir: "ltr" | "rtl";
  art: StateArt;
  mark?: string;
  title: string;
  body: string;
  actions: readonly StatePageAction[];
}): string {
  const drawing = art.art[p.art][p.dir];
  const mark = p.mark ? `<span class="mark" lang="en">${esc(p.mark)}</span>` : "";
  const actions = p.actions
    .map((a, i) => `<a${i === 0 ? "" : ' class="quiet"'} href="${esc(a.href)}">${esc(a.label)}</a>`)
    .join("");
  return `<!doctype html><html lang="${p.lang}" dir="${p.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(p.title)}</title><style>${STYLE}</style></head><body><main>${mark}<span class="art" aria-hidden="true">${drawing}</span><h1>${esc(p.title)}</h1><p>${esc(p.body)}</p><div class="acts">${actions}</div></main></body></html>`;
}
