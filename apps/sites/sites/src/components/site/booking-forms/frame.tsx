import type { SiteFormView } from "@academorix/domain";
import type { ReactNode } from "react";

import type { FormsStrings } from "@/src/functions/words.function";
import { localizeHref } from "@/src/functions/site-url.function";

import { t, type SiteCtx } from "../ctx";
import { hasPage, telHref, contactWays } from "../booking/model";
import { Ic } from "../icons";
import { Illustration } from "../media";
import { SiteNavLink } from "../nav-link";

/*
 * The server-drawn parts of the form pages (canvas SiteTrialBook, SiteTrialDone, SiteRegister):
 * the picked line, the summary list, the done head and "What happens next" (the academy's shell
 * around them is `FormsFrame`, ./forms-frame.tsx, so a form placed as a section can use these
 * without importing the page).
 */

/** The academy's phone, its `tel:` link and its privacy page (only what it published). */
export function academyLinks(ctx: SiteCtx) {
  const ways = contactWays(ctx.doc);
  const phone = ways?.phone ?? null;
  const at = (path: string) =>
    hasPage(ctx.doc, path) ? localizeHref(path, ctx.locale, ctx.fallback) : null;
  return {
    phone,
    callHref: phone ? telHref(phone) : null,
    privacy: at("/privacy"),
    terms: at("/terms"),
    refunds: at("/refunds"),
    programmes:
      ctx.doc.pages.find((p) => p.sections.some((s) => s.kind === "programmes"))?.path ?? null,
  };
}

export function Picked({
  icon,
  tag,
  change,
  s,
  children,
}: {
  icon?: boolean;
  tag?: ReactNode;
  change?: string | null;
  s: FormsStrings;
  children: ReactNode;
}) {
  return (
    <div className="st-picked">
      {icon ? <Ic name="calendar" size={16} /> : null}
      {tag}
      <span className="grow">{children}</span>
      {change ? (
        <SiteNavLink className="st-link" href={change}>
          {s.change}
        </SiteNavLink>
      ) : null}
    </div>
  );
}

export function Summary({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="st-sum">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DoneHead({
  title,
  lead,
  big,
  words,
}: {
  title: string;
  lead: ReactNode;
  big?: boolean;
  /** The academy's own words after sending (a form section's "Words after sending"), when it wrote some. */
  words?: string;
}) {
  return (
    // The booking is with the academy: the flow's end replaces its page, so it carries the brand
    // drawing (ui.md, "Full-page states always carry a brand illustration"), decorative.
    <div className="st-done">
      <Illustration className="st-state-art" name="pennant-win" />
      <h1 className="st-h1">{title}</h1>
      {words ? <p className={big ? "st-lead" : "st-body"}>{words}</p> : null}
      <p className={big ? "st-lead st-muted" : "st-body st-muted"}>{lead}</p>
    </div>
  );
}

/**
 * What the academy wrote under "Words after sending" in its form section for this form (the first
 * such section of the site, in the visitor's language), or "" when it wrote none. Only the section's
 * own words: the done page's other lines are the catalogue's.
 */
export function formDoneWords(ctx: SiteCtx, variant: "trial" | "register"): string {
  for (const page of ctx.doc.pages)
    for (const sec of page.sections) {
      if (sec.kind !== "form" || sec.variant !== variant) continue;
      const words = t(ctx, sec.doneText);
      if (words) return words;
    }
  return "";
}

export function NextSteps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <>
      <h2 className="st-h2">{title}</h2>
      <ol className="st-next">
        {steps.map((step, i) => (
          <li key={step}>
            <span aria-hidden="true" className="st-pinnum">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

const ltr = (v: string) => `⁨${v}⁩`;

/** "We sent a copy by text message to … and by email to …": the masked copies only. */
export function copiesLine(s: FormsStrings, v: SiteFormView): string {
  const sms = v.copies.find((c) => c.channel === "sms")?.to;
  const email = v.copies.find((c) => c.channel === "email")?.to;
  if (sms && email) return s.copiesBoth.replace("{sms}", ltr(sms)).replace("{email}", ltr(email));
  if (sms) return s.copySms.replace("{sms}", ltr(sms));
  return s.copyEmail.replace("{email}", ltr(email ?? v.to));
}

/**
 * The hidden fields every post carries: where to go next and in which language; in a widget frame
 * also its publishable key and the embedding page's origin (`ek`, `ep`), so the form's steps are
 * counted on that site (EmbedUsage "N started · N sent"). Both are public; the server checks them.
 */
export const postFields = (
  ctx: SiteCtx & { embed?: { key: string | null; parent: string | null } | null },
  base: string,
) => ({
  base,
  locale: ctx.locale,
  fallback: ctx.fallback,
  ...(ctx.embed?.key && ctx.embed.parent ? { ek: ctx.embed.key, ep: ctx.embed.parent } : {}),
});
