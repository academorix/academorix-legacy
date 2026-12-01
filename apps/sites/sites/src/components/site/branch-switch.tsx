import { fill } from "@/src/functions/words.function";

import type { SiteCtx } from "./ctx";
import { Ic } from "./icons";
import { hrefIn, SiteNavLink } from "./kit";
import { chosenBranch, siteBranches } from "./live/links";
import { filterHref } from "./live/model";
import { PopEnhance } from "./pop-enhance";

/*
 * The branch switcher (canvas SiteHome header "All branches · Change branch", SiteMenuPhone): only
 * when the site has two branches or more. Each choice is a plain link to this page with `?branch=`
 * (the programmes, timetable and trials read it; a home preview narrows to it), "All branches"
 * drops it. No cookie and nothing stored: the choice lives in the address.
 *
 *   desktop  a header button that opens a small menu 8 px below it, aligned to its end edge (the
 *            end half of the bar), at least the button's width (ui.md "Where a menu opens")
 *   phone    a row of the full-screen menu that opens its list in place
 */

interface Choice {
  key: string | null;
  label: string;
  href: string;
  on: boolean;
}

function choices(ctx: SiteCtx): { name: string; list: Choice[] } | null {
  const branches = siteBranches(ctx);
  if (branches.length < 2) return null;
  const chosen = chosenBranch(ctx);
  const all = ctx.words.content.allBranches;
  const base = hrefIn(ctx, ctx.missing ? "/" : ctx.path);
  const list = [{ key: null, label: all }, ...branches].map((b) => ({
    key: b.key,
    label: b.label,
    href: filterHref(base, ctx.query, { branch: b.key }),
    on: b.key === chosen,
  }));
  return { name: branches.find((b) => b.key === chosen)?.label ?? all, list };
}

export function BranchSwitch({ ctx }: { ctx: SiteCtx }) {
  const c = choices(ctx);
  if (!c) return null;
  return (
    <details className="st-branchpop">
      <summary
        className="st-branchsw"
        aria-label={fill(ctx.frame.branchIs, { name: c.name }, ctx.locale)}
      >
        <Ic name="pin" />
        {c.name}
        <Ic className="st-branchsw-v" name="chevronDown" />
      </summary>
      <ul className="pop menu st-branchmenu">
        {c.list.map((b) => (
          <li key={b.key ?? ""}>
            <SiteNavLink
              aria-current={b.on ? "true" : undefined}
              className="menu-i"
              ctx={ctx}
              href={b.href}
              rel="nofollow"
            >
              {b.label}
              {b.on ? <span aria-hidden="true" className="menu-dot" /> : null}
            </SiteNavLink>
          </li>
        ))}
      </ul>
      <PopEnhance />
    </details>
  );
}

/** The phone menu's row: the chosen branch, "Change branch", and the choices under it. */
export function BranchRow({ ctx }: { ctx: SiteCtx }) {
  const c = choices(ctx);
  if (!c) return null;
  return (
    <details className="st-menu-br">
      <summary
        className="st-menu-i"
        aria-label={fill(ctx.frame.branchIs, { name: c.name }, ctx.locale)}
      >
        <Ic name="pin" />
        <span>{c.name}</span>
        <span className="st-menu-end">{ctx.frame.changeBranch}</span>
        <Ic className="st-branchsw-v" name="chevronDown" />
      </summary>
      <ul className="st-menu-l">
        {c.list.map((b) => (
          <li key={b.key ?? ""}>
            <SiteNavLink
              aria-current={b.on ? "true" : undefined}
              ctx={ctx}
              href={b.href}
              rel="nofollow"
            >
              {b.label}
              {b.on ? <Ic className="st-menu-end" name="check" size={16} /> : null}
            </SiteNavLink>
          </li>
        ))}
      </ul>
    </details>
  );
}
