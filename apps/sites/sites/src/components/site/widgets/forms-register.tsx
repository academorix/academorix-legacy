import { birthYears } from "@academorix/domain";

import { isolateLatin } from "@/src/functions/locales.function";
import { localizeHref } from "@/src/functions/site-url.function";

import { groupPicks } from "../booking/model";
import { formsConfig, handleOf, viewForm } from "../booking-forms/api";
import { CodeForm } from "../booking-forms/code-form";
import { academyLinks, postFields, Summary } from "../booking-forms/frame";
import { RegisterForm } from "../booking-forms/register-form";
import { Ic } from "../icons";
import { Illustration } from "../media";
import { sportName } from "../kit";
import { isKnownSport } from "../live/sport";
import type { WidgetCtx } from "./common";

/*
 * The registration widget (canvas EmbedForms "Registration start", "Your request is with …",
 * "Group full while registering"): the website's registration form in the sealed frame, its code
 * and the done state with the reference. Drawn inside `WidgetShell` by the embed route
 * (`/~embed/register`, `?step=confirm|done&h=`). Off: null (the embed answers its fallback).
 */
export async function RegisterWidgetBody({
  ctx,
  query,
  base = "/~embed/register",
}: {
  ctx: WidgetCtx;
  query: Readonly<Record<string, string>>;
  /**
   * Where the form lives: the widget frame, or a page that places it as a section (the contact
   * page's question form, the registration page): the post comes back there.
   */
  base?: string;
}) {
  const cfg = await formsConfig("register");
  if (!cfg?.on) return null;
  const s = ctx.words.forms;
  const links = academyLinks(ctx);
  const at = (p: string) => localizeHref(p, ctx.locale, ctx.fallback);
  const picks = groupPicks(ctx.doc, ctx.live) ?? [];
  const handle = handleOf(query.h);
  if (handle && (query.step === "confirm" || query.step === "done")) {
    const v = (await viewForm(handle))?.view;
    if (v?.status === "sent") {
      const g = picks.find((p) => p.item.key === v.choice.programme);
      return (
        <div className="col g12">
          <span className="ap-eic ok">
            <Ic name="check" size={24} />
          </span>
          <h2 className="st-h3">
            {s.doneTitle.replace("{name}", isolateLatin(ctx.academy.name, ctx.locale))}
          </h2>
          <p className="st-small">{s.regNext1}</p>
          <Summary
            rows={[
              ...(g
                ? ([[s.group, g.item.label[ctx.locale] ?? g.item.label[ctx.fallback] ?? ""]] as [
                    string,
                    string,
                  ][])
                : []),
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
            ]}
          />
        </div>
      );
    }
    if (v)
      return (
        <CodeForm
          again={at(base)}
          againWord={s.registerAgain}
          back={at(base)}
          callHref={links.callHref}
          compact
          confirmNote={s.regConfirmNote.replace(
            "{name}",
            isolateLatin(ctx.academy.name, ctx.locale),
          )}
          expiredArt={<Illustration className="st-state-art" name="error" />}
          handle={handle}
          hidden={postFields(ctx, base)}
          locale={ctx.locale}
          phone={links.phone}
          programmes={null}
          register
          s={s}
          timeZone={ctx.live?.timeZone ?? "UTC"}
          view={v}
        />
      );
  }
  const allowed = cfg.programmes ? new Set(cfg.programmes) : null;
  const groups = picks
    .filter((p) => !allowed || allowed.has(p.item.key))
    .map((p) => ({
      key: p.item.key,
      label: p.item.label[ctx.locale] ?? p.item.label[ctx.fallback] ?? "",
      meta: "",
      sports: (p.item.sports ?? []).filter(isKnownSport),
      branch: p.item.branch ?? null,
      availability: p.item.availability ?? null,
      availWord: p.item.availability ? ctx.v2.availability[p.item.availability] : null,
      price: null,
    }));
  return (
    <RegisterForm
      branches={[]}
      callHref={links.callHref}
      challengeKey={cfg.challengeKey}
      channels={cfg.channels}
      childYears={birthYears(ctx.now, "child")}
      group={null}
      groups={groups}
      hidden={{ ...postFields(ctx, base), kind: "register" }}
      locale={ctx.locale}
      name={ctx.academy.name}
      phone={links.phone}
      plain
      privacyHref={links.privacy}
      questions={
        cfg.questions
          ? {
              key: cfg.questions.key,
              version: cfg.questions.version,
              fields: cfg.questions.fields.map((q) => ({
                id: q.id,
                kind: q.kind,
                label:
                  q.label[ctx.locale] ?? q.label[ctx.fallback] ?? Object.values(q.label)[0] ?? "",
                required: q.required,
                options: q.options.map((o) => ({
                  id: o.id,
                  label: o.label[ctx.locale] ?? o.label[ctx.fallback] ?? "",
                })),
                maxLength: q.maxLength,
              })),
            }
          : null
      }
      refundsHref={links.refunds}
      s={s}
      selfYears={birthYears(ctx.now, "self")}
      sports={[...new Set(groups.flatMap((g) => g.sports))].map((key) => ({
        key,
        name: sportName(ctx, key) ?? key,
      }))}
      stamp={cfg.stamp}
      termsHref={links.terms}
    />
  );
}
