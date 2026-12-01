// The edge's own full-page state (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a brand
// illustration"): the page a visitor gets for a host nobody serves (an unknown host, a reserved one,
// one that stays out of the edge). Never the console. The brand drawing, a heading, one line, then one
// action. Pure and import-free (no framework, no script, no cookie, no third-party file): it carries
// its own small style, the same tokens and layout as the academy-sites Worker's own pages
// (apps/sites/sites/src/functions/state-page.function.ts, the pattern this follows).
//
// The drawing is the brand set's own markup (src/functions/state-art.function.ts), decorative (`aria-hidden`, no pointer
// events), painted with the set's light or dark colours by the visitor's colour scheme and mirrored in
// a right-to-left page. The words carry the meaning; colour and drawing never do.
import { STATE_ERROR_ART, STATE_TOKENS } from "./state-art.function.ts";

export type PageLang = "en" | "ar";

interface Words {
  readonly dir: "ltr" | "rtl";
  readonly title: string;
  readonly body: string;
  readonly link: string;
}

/** English and Arabic: the platform's launch languages. The other languages wait for the edge's reader. */
export const WORDS: Readonly<Record<PageLang, Words>> = {
  en: {
    dir: "ltr",
    title: "Page not found",
    body: "There is no Academorix page at this address. Check the address and try again.",
    link: "Go to Academorix",
  },
  ar: {
    dir: "rtl",
    title: "الصفحة غير موجودة",
    body: "لا توجد صفحة على هذا العنوان. تحقق من العنوان وحاول مرة أخرى.",
    link: "الانتقال إلى أكاديموريكس",
  },
};

/** Arabic when the visitor's first language is Arabic, else English. */
export function pageLang(acceptLanguage: string | null): PageLang {
  const first = (acceptLanguage ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  return first === "ar" || first.startsWith("ar-") ? "ar" : "en";
}

const vars = (theme: "light" | "dark"): string =>
  Object.entries(STATE_TOKENS[theme])
    .map(([tone, value]) => `--illustration-${tone}:${value}`)
    .join(";");

const STYLE = `:root{color-scheme:light dark;--bg:oklch(.985 .008 120);--fg:oklch(.2 .012 120);--mu:oklch(.46 .012 120);--card:#fff;--line:oklch(.9 .008 120);--accent:oklch(.5 .14 136);--on:#fff;${vars("light")}}
@media(prefers-color-scheme:dark){:root{--bg:oklch(.145 .006 125);--fg:oklch(.97 .002 125);--mu:oklch(.76 .005 125);--card:oklch(.215 .008 125);--line:oklch(.295 .008 125);--accent:oklch(.92 .209 130);--on:oklch(.145 .006 125);${vars("dark")}}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--fg);font:400 16px/1.5 system-ui,-apple-system,"Segoe UI",Tajawal,sans-serif}
main{width:100%;max-width:440px;padding:32px 24px;background:var(--card);border:1px solid var(--line);border-radius:16px;text-align:start}
.art{display:block;width:200px;max-width:60%;margin:0 0 16px;pointer-events:none;user-select:none}.art svg{display:block;width:100%;height:auto}
.mark{display:block;margin:0 0 16px;font-weight:700;color:var(--fg)}h1{margin:0 0 8px;font-size:22px;line-height:1.25}p{margin:0 0 24px;color:var(--mu);overflow-wrap:anywhere}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:12px;background:var(--accent);color:var(--on);font-weight:600;text-decoration:none}
@media(hover:hover){a:hover{opacity:.9}}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}a:active{transform:scale(.98)}`;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The brand's public site: the one place a lost visitor is sent. No host of the request is echoed. */
export const HOME = "https://academorix.com";

/** The whole document of the edge's not-found page. */
export function notFoundHtml(lang: PageLang): string {
  const w = WORDS[lang];
  const drawing = STATE_ERROR_ART[w.dir];
  return `<!doctype html><html lang="${lang}" dir="${w.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(w.title)}</title><style>${STYLE}</style></head><body><main><span class="mark" lang="en">Academorix</span><span class="art" aria-hidden="true">${drawing}</span><h1>${esc(w.title)}</h1><p>${esc(w.body)}</p><a href="${HOME}">${esc(w.link)}</a></main></body></html>`;
}

/*
 * The outage page (ACA-2928, src/outage.ts): the academy-sites Worker's outage page
 * (apps/sites/sites/src/functions/state-page.function.ts `statePageHtml` with its `.acts` row and quiet second action), with
 * the edge's own brand mark above the drawing. Two actions: "Try again" (this address) and the status
 * page, named by its address (a host name, not a phrase: it reads the same in every language and is
 * set left to right inside a right-to-left page).
 */
const OUTAGE_STYLE = `${STYLE}
.acts{display:flex;flex-wrap:wrap;gap:8px}
a.quiet{background:transparent;color:var(--fg);border:1px solid var(--line)}
@media(hover:hover){a.quiet:hover{background:var(--line);opacity:1}}`;

/** The whole document of the edge's outage page. `title`, `body` and the labels are plain text. */
export function outageHtml(p: {
  lang: string;
  dir: "ltr" | "rtl";
  title: string;
  body: string;
  retry: { href: string; label: string };
  status: string;
}): string {
  const drawing = STATE_ERROR_ART[p.dir];
  const statusLabel = p.status.replace(/^https:\/\//, "");
  return `<!doctype html><html lang="${esc(p.lang)}" dir="${p.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(p.title)}</title><style>${OUTAGE_STYLE}</style></head><body><main><span class="mark" lang="en">Academorix</span><span class="art" aria-hidden="true">${drawing}</span><h1>${esc(p.title)}</h1><p>${esc(p.body)}</p><div class="acts"><a href="${esc(p.retry.href)}">${esc(p.retry.label)}</a><a class="quiet" href="${esc(p.status)}" dir="ltr" lang="en">${esc(statusLabel)}</a></div></main></body></html>`;
}
