import type { SiteFormView } from "@academorix/domain";
import type { ReactNode } from "react";

import type { FormsStrings } from "@/lib/strings/forms";
import { localizeHref } from "@/lib/site-url";

import type { SiteCtx } from "../ctx";
import { hasPage, telHref, contactWays } from "../booking/model";
import { Ic } from "../icons";
import { AcademyShell } from "../page";

/*
 * The frame and the server-drawn parts of the form pages (canvas SiteTrialBook, SiteTrialDone,
 * SiteRegister): the academy's shell around one section, the picked line, the summary list, the
 * done head and "What happens next".
 */

export function FormsFrame({
  ctx,
  children,
  crumbs,
}: {
  ctx: SiteCtx;
  children: ReactNode;
  crumbs?: ReactNode;
}) {
  return (
    <AcademyShell ctx={ctx} ld={[]}>
      <section className="st-sec bf" aria-label={ctx.page.title[ctx.locale] ?? undefined}>
        <div className="st-wrap">
          {crumbs}
          {children}
        </div>
      </section>
    </AcademyShell>
  );
}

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
        <a className="st-link" href={change}>
          {s.change}
        </a>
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

export function DoneHead({ title, lead, big }: { title: string; lead: ReactNode; big?: boolean }) {
  return (
    <div className="st-done">
      <span className="st-done-ic">
        <Ic name="check" size={24} />
      </span>
      <h1 className="st-h1">{title}</h1>
      <p className={big ? "st-lead st-muted" : "st-body st-muted"}>{lead}</p>
    </div>
  );
}

export function NextSteps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <>
      <h2 className="st-h2">{title}</h2>
      <ol className="st-next">
        {steps.map((t, i) => (
          <li key={t}>
            <span aria-hidden="true" className="st-pinnum">
              {i + 1}
            </span>
            <span>{t}</span>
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
