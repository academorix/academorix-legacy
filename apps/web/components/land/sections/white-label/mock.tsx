/**
 * The fictional academy the white-label page shows: its website, an email to a family, an invoice
 * PDF and the family app, each in the standard look (`own={false}`: a plain crest and Powered by
 * Academorix) or in the academy's own brand. Drawn from tokens with plain elements inside the kit's
 * frames; the academy's colour is `--wl-c` (styles/land/white-label.css), set by a `wl-c-*` class on
 * an ancestor. Pictures, not interface: the caller wraps each in `role="img"` with its words, and the
 * drawing itself is `aria-hidden`. No hooks, so server and client sections both use it.
 */
import { CircleCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { Locale } from "@/lib/i18n/locale";
import type { WlMockApp, WlMockEmail, WlMockInvoice, WlMockSite } from "@/lib/marketing/content";

import { Wordmark } from "../../brand/wordmark";
import { Bars } from "../../kit/base";
import { EmailFrame, Stage } from "../../kit/frames";

export type WlLook = "bold" | "clean" | "night";

/** The academy's crest: a shield with its initial. */
export function Crest({
  initial,
  size,
  inverse,
  className,
}: {
  initial: string;
  size?: "lg";
  /** The colour on the crest swapped (a crest on a band of the academy's colour). */
  inverse?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("wl-crest", size === "lg" && "lg", inverse && "inv", className)}
    >
      {initial}
    </span>
  );
}

/** The academy's public website: header, hero band in one of three looks, programme cards. */
export function MiniSite({
  site,
  look = "bold",
  own = true,
}: {
  site: WlMockSite;
  look?: WlLook;
  /** The academy's own brand; `false` draws the standard look with Powered by Academorix. */
  own?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn("wl-site", `wl-${look}`, look === "night" && "dark", own ? "wl-own" : "wl-gen")}
    >
      <div className="wl-sh">
        <Crest initial={site.initial} />
        <b>{site.name}</b>
        <span className="wl-nav">
          {site.nav.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </span>
        <span className="flex-1" />
        <span className="wl-btn">{site.action}</span>
      </div>
      <div className="wl-shero">
        <Bars />
        <span className="wl-ey">{site.sports}</span>
        <span className="wl-st">{site.title}</span>
        <p>{site.body}</p>
        <span className="flex flex-wrap gap-2">
          <span className="wl-btn">{site.action}</span>
          <span className="wl-btn gh">{site.secondary}</span>
        </span>
      </div>
      <div className="wl-cards">
        {site.programmes.map((p) => (
          <div key={p.title} className="wl-card">
            <span>{p.sport}</span>
            <b>{p.title}</b>
            <span>{p.meta}</span>
            <span className="pr">
              {p.price} <span className="font-normal text-muted">{p.per}</span>
            </span>
            <span className="lk">{p.link}</span>
          </div>
        ))}
      </div>
      <p className="wl-pnote">{site.priceNote}</p>
      <div className="wl-sfoot">{own ? site.footer : site.powered}</div>
    </div>
  );
}

/** An invoice email to a family: via Academorix, or from the academy's own address. */
export function MiniEmail({
  email,
  site,
  own = true,
  locale,
  className,
}: {
  email: WlMockEmail;
  site?: WlMockSite;
  own?: boolean;
  locale: Locale;
  className?: string;
}) {
  return (
    <EmailFrame
      className={cn("h-full", own ? "wl-own" : "wl-gen", className)}
      from={
        own ? `${email.from} · ${email.address}` : `${email.sharedFrom} · ${email.sharedAddress}`
      }
      subject={email.subject}
    >
      <div aria-hidden="true" className="flex flex-col gap-3 p-4 text-start">
        <div className="overflow-hidden rounded-(--radius) bg-background shadow-(--surface-shadow)">
          <div className="wl-mail-band">
            {own ? (
              <>
                <Crest initial={site?.initial ?? ""} />
                {email.from}
              </>
            ) : (
              <Wordmark className="h-4 w-auto" locale={locale} />
            )}
          </div>
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="text-sm text-muted">{email.body}</p>
            <span className="wl-btn">{email.action}</span>
          </div>
        </div>
        <p className="ld-fine">{own ? email.footer : (site?.powered ?? "")}</p>
      </div>
    </EmailFrame>
  );
}

/** An invoice PDF on the stage: the paper stays white in both themes. */
export function MiniInvoice({
  invoice,
  site,
  own = true,
  className,
}: {
  invoice: WlMockInvoice;
  site: WlMockSite;
  own?: boolean;
  className?: string;
}) {
  return (
    <Stage className={cn("grid h-full place-items-center", own ? "wl-own" : "wl-gen", className)}>
      <div aria-hidden="true" className="wl-pdf">
        <span className="flex items-center gap-1.5">
          <Crest initial={site.initial} />
          <b>{site.name}</b>
        </span>
        <span className="rule" />
        <span className="t">{invoice.title}</span>
        <span className="flex justify-between gap-2">
          <span>{invoice.number}</span>
          <span>{invoice.due}</span>
        </span>
        {invoice.lines.map((line) => (
          <span key={line.label} className="ln">
            <span>{line.label}</span>
            <span>{line.amount}</span>
          </span>
        ))}
        <span className="tot">
          <span>{invoice.totalLabel}</span>
          <span>{invoice.total}</span>
        </span>
        <span className="pw">{own ? invoice.footer : site.powered}</span>
      </div>
    </Stage>
  );
}

/**
 * The family app's screen (inside the kit's `PhoneFrame`): the shared Academorix app's "find your
 * academy" step, or the academy's own home once the family is in.
 */
export function MiniApp({
  app,
  site,
  own = true,
  locale,
}: {
  app: WlMockApp;
  site: WlMockSite;
  own?: boolean;
  locale: Locale;
}) {
  if (!own) {
    return (
      <div aria-hidden="true" className="wl-app wl-gen wl-c-base">
        <span className="flex justify-center pt-4 pb-2">
          <Wordmark className="h-5 w-auto" locale={locale} />
        </span>
        <b className="text-lg font-semibold">{app.findTitle}</b>
        <span className="text-xs text-muted">{app.findBody}</span>
        <span className="flex flex-col gap-1.5">
          <span className="text-xs">{app.fieldLabel}</span>
          <span className="wl-app-field" dir="ltr">
            {app.fieldValue}
          </span>
        </span>
        <span className="wl-app-card flex-row! items-center gap-2.5!">
          <Crest initial={site.initial} />
          <span className="flex flex-col">
            <b className="text-xs font-semibold">{site.name}</b>
            <span className="text-[11px] text-muted">{site.powered}</span>
          </span>
        </span>
        <span className="wl-app-btn">{app.findAction}</span>
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="wl-app wl-own">
      <div className="wl-app-band">
        <Crest inverse initial={site.initial} size="lg" />
        <span className="flex flex-col gap-0.5">
          <b className="text-base leading-tight font-semibold">{site.name}</b>
          <span className="text-[11px] opacity-80">{app.place}</span>
        </span>
      </div>
      <b className="text-lg font-semibold">{app.greeting}</b>
      <div className="wl-app-card">
        <span className="ld-label text-muted">{app.nextLabel}</span>
        <b className="text-sm font-semibold">{app.session}</b>
        <span className="text-[11px] text-muted">{app.where}</span>
        <span className="ld-st ok self-start">
          <CircleCheck aria-hidden="true" />
          {app.going}
        </span>
      </div>
      <div className="wl-app-card">
        <span className="ld-label text-muted">{app.payLabel}</span>
        <span className="flex justify-between gap-2 text-sm font-semibold">
          <b>{app.bill}</b>
          <b className="tabular-nums">{app.amount}</b>
        </span>
        <span className="text-[11px] text-muted">{app.billNote}</span>
        <span className="wl-app-btn mt-1">{app.payAction}</span>
      </div>
    </div>
  );
}
