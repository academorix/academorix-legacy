import type { SiteLocale } from "@academorix/domain";

import { localizeHref } from "@/lib/site-url";
import { LANGUAGE_NAMES } from "@/lib/words";

import type { SiteCtx } from "./ctx";
import { Ic } from "./icons";
import { SiteNavLink } from "./kit";
import { PopEnhance } from "./pop-enhance";

/*
 * The language switcher when a site offers more than four languages (owner, 16 Nov 2026: fifteen
 * languages; no board draws it, so it follows ui.md "Where a menu opens" and the branch switcher's
 * pattern). Four languages or fewer stay as the frame draws them: a link to the other language in the
 * header, every language in the footer and side by side in the phone menu.
 *
 *   header   a button with the visited language written in itself (globe, name, chevron) that opens a
 *            small menu 8 px below it, aligned to its end edge (the end half of the bar; mirrored in
 *            Arabic, Urdu and Persian), at least the button's width; a plain <details>, so it opens
 *            without script, and `PopEnhance` adds Escape, arrow keys and focus return
 *   footer   the same menu, opening above the button (the footer is the bottom of the page)
 *   phone    a row of the full-screen menu that opens its list in place (`LangRow`)
 *
 * Every language is written in its own script, never a flag; the visited one carries a check and the
 * strong weight (`aria-current`), never colour alone. Each choice is a plain link to the same page in
 * that language, with `hreflang` and `lang`. No cookie, nothing stored: the choice lives in the address.
 * The sheet (public/v3/generated/lang.css, styles/v3/lang) is linked by the parts that draw it, so
 * the site's own sheet keeps its budget.
 */

/** More languages than this make a menu. */
export const INLINE_LANGUAGES = 4;

/** True when the site's languages are a menu rather than links. */
export const langsAreMenu = (ctx: Pick<SiteCtx, "languages">): boolean =>
  ctx.languages.length > INLINE_LANGUAGES;

/** The same page in `to` (the home page on the not-found view). */
export const langHref = (ctx: SiteCtx, to: SiteLocale): string =>
  localizeHref(ctx.missing ? "/" : ctx.page.path, to, ctx.fallback);

function LangSheet() {
  return <link href="/v3/generated/lang.css?v=1" precedence="default" rel="stylesheet" />;
}

function Items({ ctx }: { ctx: SiteCtx }) {
  return (
    <>
      {ctx.languages.map((l) => (
        <li key={l}>
          <SiteNavLink
            aria-current={l === ctx.locale ? "true" : undefined}
            className="menu-i"
            ctx={ctx}
            href={langHref(ctx, l)}
            hrefLang={l}
            lang={l}
          >
            {l === ctx.locale ? <Ic name="check" /> : null}
            {LANGUAGE_NAMES[l]}
          </SiteNavLink>
        </li>
      ))}
    </>
  );
}

/** The header's (and, with `up`, the footer's) language menu. */
export function LangMenu({ ctx, up }: { ctx: SiteCtx; up?: boolean }) {
  const name = LANGUAGE_NAMES[ctx.locale];
  return (
    <details className={up ? "st-branchpop st-langpop st-langpop-up" : "st-branchpop st-langpop"}>
      <LangSheet />
      <summary aria-label={`${ctx.frame.language}: ${name}`} className="st-lang st-langsw">
        <Ic name="globe" />
        <span lang={ctx.locale}>{name}</span>
        <Ic className="st-branchsw-v" name="chevronDown" />
      </summary>
      <ul aria-label={ctx.labels.languages} className="pop menu st-langmenu">
        <Items ctx={ctx} />
      </ul>
      <PopEnhance />
    </details>
  );
}

/** The phone menu's row: the visited language, and the choices under it. */
export function LangRow({ ctx }: { ctx: SiteCtx }) {
  const name = LANGUAGE_NAMES[ctx.locale];
  return (
    <details className="st-menu-br st-menu-lg">
      <LangSheet />
      <summary aria-label={`${ctx.frame.language}: ${name}`} className="st-menu-i">
        <Ic name="globe" />
        <span lang={ctx.locale}>{name}</span>
        <Ic className="st-menu-end st-branchsw-v" name="chevronDown" />
      </summary>
      <ul aria-label={ctx.labels.languages} className="st-menu-l">
        {ctx.languages.map((l) => (
          <li key={l}>
            <SiteNavLink
              aria-current={l === ctx.locale ? "true" : undefined}
              ctx={ctx}
              href={langHref(ctx, l)}
              hrefLang={l}
              lang={l}
            >
              {LANGUAGE_NAMES[l]}
              {l === ctx.locale ? <Ic className="st-menu-end" name="check" size={16} /> : null}
            </SiteNavLink>
          </li>
        ))}
      </ul>
    </details>
  );
}
