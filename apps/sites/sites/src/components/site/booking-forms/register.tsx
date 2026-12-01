import { birthYears, type SiteFormView } from "@academorix/domain";
import { redirect } from "next/navigation";

import { isolateLatin } from "@/src/functions/locales.function";
import { wordsFor, type FormsStrings } from "@/src/functions/words.function";
import { localizeHref } from "@/src/functions/site-url.function";
import { daysLine } from "@/src/functions/v2-view.function";

import { bookingLocales, groupPicks, REGISTER_BASE } from "../booking/model";
import { renderRegister } from "../booking/register";
import { t, type SiteCtx } from "../ctx";
import type { GeneratedInput } from "../generated/types";
import { Ic } from "../icons";
import { SiteNavLink, sportName, Unavailable } from "../kit";
import { isKnownSport } from "../live/sport";
import { Illustration } from "../media";
import { generatedCtx } from "../page";
import { formsConfig, handleOf, viewForm } from "./api";
import { CodeForm } from "./code-form";
import {
  academyLinks,
  copiesLine,
  DoneHead,
  formDoneWords,
  NextSteps,
  postFields,
  Summary,
} from "./frame";
import { formStep } from "./model";
import { RegisterForm, type RegisterGroup } from "./register-form";
import { siteMoney } from "@/src/functions/intl.function";
import { AppBand } from "../app/band";
import { FormsFrame } from "./forms-frame";

/*
 * Registration on the academy's own site (canvas SiteRegisterP1 / P2; plan sites-builder Stage 4):
 * one form, then a code, then the request is with the academy (a lead in Enrolment marked
 * Website, the parent's details only; a full group is a waiting-list request). When the forms are
 * off, the page is the hand-off to the academy's own registration link (../booking/register.tsx).
 *
 *   /register              the form (`?group=<key>` picks a group)
 *   /register/confirm?h=   the code
 *   /register/done?h=      the request is with the academy
 */

export async function RegisterForms({ input }: { input: GeneratedInput }) {
  const step = formStep(input.path, REGISTER_BASE);
  const cfg = step ? await formsConfig("register") : null;
  if (!step || !cfg?.on) return renderRegister({ ...input, path: REGISTER_BASE });
  const doc = input.found.v2;
  const s = wordsFor(input.found.words, input.locale).forms;
  const ctx = generatedCtx({
    found: input.found,
    path: input.path,
    title: Object.fromEntries(
      bookingLocales(doc).map((l) => [l, wordsFor(input.found.words, l).forms.regTitle]),
    ),
    locale: input.locale,
    fallback: input.fallback,
    languages: bookingLocales(doc),
    live: input.live,
    now: input.now,
    query: input.query,
  });
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  const links = academyLinks(ctx);
  const page = (body: React.ReactNode) => <FormsFrame ctx={ctx}>{body}</FormsFrame>;
  const picks = groupPicks(doc, input.live);
  const groupOf = (key: string | null) => picks?.find((p) => p.item.key === key) ?? null;
  const price = (key: string | null) => {
    const g = groupOf(key);
    const fee = g?.showFee ? g.item.fee : null;
    if (!fee) return null;
    const cadence = fee.cadence ? ctx.v2.cadence[fee.cadence as keyof typeof ctx.v2.cadence] : "";
    return `${siteMoney({ amountMinor: fee.amountMinor, currency: fee.currency })}${cadence ? ` ${cadence}` : ""}`;
  };

  if (step === "confirm" || step === "done") {
    const handle = handleOf(input.query?.h);
    const res = handle ? await viewForm(handle) : null;
    const v = res?.view ?? null;
    if (step === "confirm" && v?.status === "sent")
      redirect(at(`${REGISTER_BASE}/done?h=${handle}`));
    if (step === "done" && v && v.status !== "sent")
      redirect(at(`${REGISTER_BASE}/confirm?h=${handle}`));
    if (handle && res === null) return page(<Unavailable ctx={ctx} />);
    if (step === "confirm" || !v)
      return page(
        <CodeForm
          again={at(REGISTER_BASE)}
          againWord={s.registerAgain}
          back={at(REGISTER_BASE)}
          callHref={links.callHref}
          confirmNote={s.regConfirmNote.replace(
            "{name}",
            isolateLatin(ctx.academy.name, ctx.locale),
          )}
          expiredArt={<Illustration className="st-state-art" name="error" />}
          handle={handle ?? "x".repeat(32)}
          hidden={postFields(ctx, REGISTER_BASE)}
          locale={ctx.locale}
          phone={links.phone}
          programmes={links.programmes ? at(links.programmes) : null}
          register
          s={s}
          timeZone={ctx.live?.timeZone ?? "UTC"}
          view={v ?? expiredView}
        />,
      );
    return page(<RegisterDone ctx={ctx} price={price(v.choice.programme)} v={v} />);
  }

  if (!picks) return page(<Unavailable ctx={ctx} />);
  const allowed = cfg.programmes ? new Set(cfg.programmes) : null;
  const groups: RegisterGroup[] = picks
    .filter((p) => !allowed || allowed.has(p.item.key))
    .map((p) => ({
      key: p.item.key,
      label: t(ctx, p.item.label),
      meta: [
        agesOf(p.item.minAge, p.item.maxAge, s),
        daysLine(p.item.slots ?? [], ctx.locale),
        price(p.item.key),
      ]
        .filter(Boolean)
        .join(" · "),
      sports: (p.item.sports ?? []).filter(isKnownSport),
      branch: p.item.branch ?? null,
      availability: p.item.availability ?? null,
      availWord: p.item.availability ? ctx.v2.availability[p.item.availability] : null,
      price: price(p.item.key),
    }));
  const sports = [...new Set(groups.flatMap((g) => g.sports))].map((key) => ({
    key,
    name: sportName(ctx, key) ?? key,
  }));
  const branchItems = (input.live?.sections ?? [])
    .filter((x) => x.kind === "branches")
    .flatMap((x) => x.items);
  const branches = [
    ...new Set(groups.map((g) => g.branch).filter((b): b is string => !!b)),
  ].flatMap((key) => {
    const b = branchItems.find((i) => i.key === key);
    return b ? [{ key, label: t(ctx, b.label) }] : [];
  });
  const questions = cfg.questions
    ? {
        key: cfg.questions.key,
        version: cfg.questions.version,
        fields: cfg.questions.fields.map((q) => ({
          id: q.id,
          kind: q.kind,
          label: q.label[ctx.locale] ?? q.label[ctx.fallback] ?? Object.values(q.label)[0] ?? "",
          required: q.required,
          options: q.options.map((o) => ({
            id: o.id,
            label: o.label[ctx.locale] ?? o.label[ctx.fallback] ?? Object.values(o.label)[0] ?? "",
          })),
          maxLength: q.maxLength,
        })),
      }
    : null;
  const group =
    input.query?.group && groups.some((g) => g.key === input.query?.group)
      ? input.query.group
      : null;
  return page(
    <div className="bf-main">
      <div className="st-stack">
        <nav aria-label={s.breadcrumb} className="st-crumbs">
          <SiteNavLink ctx={ctx} href={at("/")}>
            {ctx.labels.home}
          </SiteNavLink>
          <Ic className="dir" name="chevronEnd" size={14} />
          <span aria-current="page">{s.regEyebrow}</span>
        </nav>
        <span className="st-eyebrow">{s.regEyebrow}</span>
        <h1 className="st-h1">{s.regTitle}</h1>
        <p className="st-body st-muted">{s.regLead}</p>
      </div>
      <RegisterForm
        branches={branches}
        callHref={links.callHref}
        challengeKey={cfg.challengeKey}
        channels={cfg.channels}
        childYears={birthYears(ctx.now, "child")}
        group={group}
        groups={groups}
        hidden={{ ...postFields(ctx, REGISTER_BASE), kind: "register" }}
        locale={ctx.locale}
        name={ctx.academy.name}
        phone={links.phone}
        privacyHref={links.privacy}
        questions={questions}
        refundsHref={links.refunds}
        s={s}
        selfYears={birthYears(ctx.now, "self")}
        sports={sports}
        stamp={cfg.stamp}
        termsHref={links.terms}
      />
    </div>,
  );
}

/** "Ages 8 to 11", "18 and over". */
function agesOf(
  min: number | null | undefined,
  max: number | null | undefined,
  s: FormsStrings,
): string {
  const lo = typeof min === "number" ? min : null;
  const hi = typeof max === "number" ? max : null;
  if (lo == null && hi == null) return "";
  const words =
    lo != null && hi != null
      ? s.agesRange.replace("{min}", String(lo)).replace("{max}", String(hi))
      : lo != null
        ? s.agesFrom.replace("{min}", String(lo))
        : s.agesTo.replace("{max}", String(hi));
  return s.agesLine.replace("{ages}", words);
}

const expiredView: SiteFormView = {
  kind: "register",
  status: "expired",
  channel: "email",
  to: "",
  other: null,
  resendAt: null,
  pausedUntil: null,
  codeExpiresAt: null,
  triesLeft: 0,
  outcome: null,
  reference: null,
  sentAt: null,
  copies: [],
  choice: { trial: null, programme: null, branch: null, sport: null },
  ageBand: null,
  duplicate: false,
};

function RegisterDone({ ctx, v, price }: { ctx: SiteCtx; v: SiteFormView; price: string | null }) {
  const s = ctx.words.forms;
  const at = (path: string) => localizeHref(path, ctx.locale, ctx.fallback);
  const picks = groupPicks(ctx.doc, ctx.live);
  const g = picks?.find((p) => p.item.key === v.choice.programme) ?? null;
  const label = g ? t(ctx, g.item.label) : null;
  const branch = (ctx.live?.sections ?? [])
    .filter((x) => x.kind === "branches")
    .flatMap((x) => x.items)
    .find((i) => i.key === (v.choice.branch ?? g?.item.branch));
  const rows: [string, React.ReactNode][] = [
    ...(label ? ([[s.group, label]] as [string, string][]) : []),
    ...(branch ? ([[s.branch, t(ctx, branch.label)]] as [string, string][]) : []),
    ...(price ? ([[s.fee, s.feeFrom.replace("{price}", price)]] as [string, string][]) : []),
    ...(v.reference
      ? ([
          [
            s.reference,
            <span className="st-tnum" key="ref">
              {v.reference}
            </span>,
          ],
        ] as [string, React.ReactNode][])
      : []),
  ];
  const trials = ctx.doc.pages.find((p) => p.sections.some((x) => x.kind === "trials"));
  return (
    <div className="bf-main">
      <DoneHead
        lead={copiesLine(s, v)}
        title={s.doneTitle.replace("{name}", isolateLatin(ctx.academy.name, ctx.locale))}
        words={formDoneWords(ctx, "register")}
      />
      <AppBand ctx={ctx} kind="register" view={v} />
      <div className="st-stack">
        <NextSteps
          steps={[
            s.regNext1,
            label ? s.regNext2.replace("{group}", isolateLatin(label, ctx.locale)) : s.regNext2Any,
            s.regNext3,
          ]}
          title={s.next}
        />
        {rows.length ? (
          <article className="st-card">
            <Summary rows={rows} />
          </article>
        ) : null}
        <div className="st-actions">
          <SiteNavLink ctx={ctx} className="st-btn st-btn-ghost" href={at("/")}>
            {s.home}
          </SiteNavLink>
          {trials ? (
            <SiteNavLink ctx={ctx} className="st-link" href={at("/trial")}>
              {s.trialDates}
              <Ic className="dir" name="chevronEnd" size={16} />
            </SiteNavLink>
          ) : null}
        </div>
      </div>
    </div>
  );
}
