import { isolateLatin } from "@/src/functions/locales.function";
import { localizeHref } from "@/src/functions/site-url.function";

import { formsConfig, handleOf, viewForm } from "../booking-forms/api";
import { CodeForm } from "../booking-forms/code-form";
import { EnquiryForm } from "../booking-forms/enquiry-form";
import { academyLinks, postFields } from "../booking-forms/frame";
import { Ic } from "../icons";
import { Illustration } from "../media";
import type { WidgetCtx } from "./common";
import { SiteNavLink } from "../nav-link";

/*
 * The question widget (canvas EmbedForms "Ask us a question", "Question sent", in Arabic, on a
 * dark host page): the same sealed frame as the other widgets, the question form, its code and
 * "We have your question". Requests land with the academy's enquiries (a lead marked Website).
 * Drawn inside `WidgetShell` by the embed route (`/~embed/enquiry`, `?step=confirm|done&h=`).
 * Off (the academy has no contact section or turned forms off): null, and the embed answers its
 * "isn't set up for this site" fallback.
 */
export async function EnquiryWidgetBody({
  ctx,
  query,
  base = "/~embed/enquiry",
  section,
}: {
  ctx: WidgetCtx;
  query: Readonly<Record<string, string>>;
  /**
   * Where the form lives: the widget frame, or a page that places it as a section (the contact
   * page's question form, the registration page): the post comes back there.
   */
  base?: string;
  /**
   * A form section placed on a page (board EditorSectionForm): the section's own look, the branch
   * and the programmes it names (from the live data's `forms`, else every programme the site
   * shows) and the words families read after sending.
   */
  section?: { id: string; doneText: string };
}) {
  const cfg = await formsConfig("enquiry");
  if (!cfg?.on) return null;
  const s = ctx.words.forms;
  const links = academyLinks(ctx);
  const handle = handleOf(query.h);
  if (handle && (query.step === "confirm" || query.step === "done")) {
    const res = await viewForm(handle);
    const v = res?.view;
    if (v?.status === "sent")
      return (
        <div className="col g12">
          <span className="ap-eic ok">
            <Ic name="check" size={24} />
          </span>
          <h2 className="st-h3">{s.eqDoneTitle}</h2>
          <p className="st-small">
            {section?.doneText ||
              s.eqDoneBody
                .replace("{name}", isolateLatin(ctx.academy.name, ctx.locale))
                .replace("{ref}", v.reference ?? "")}
          </p>
          <SiteNavLink
            plain
            className="st-link"
            href={localizeHref(base, ctx.locale, ctx.fallback)}
          >
            {s.askAnother}
          </SiteNavLink>
        </div>
      );
    if (v)
      return (
        <CodeForm
          again={localizeHref(base, ctx.locale, ctx.fallback)}
          againWord={s.askAnother}
          back={localizeHref(base, ctx.locale, ctx.fallback)}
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
  const branches = (ctx.live?.sections ?? [])
    .filter((x) => x.kind === "branches")
    .flatMap((x) => x.items)
    .map((b) => ({ key: b.key, label: b.label[ctx.locale] ?? b.label[ctx.fallback] ?? "" }))
    // Each branch once: the live data carries one branches list per branches section.
    .filter((b, i, all) => b.label && all.findIndex((x) => x.key === b.key) === i);
  const named = section ? ctx.live?.forms?.find((f) => f.sectionId === section.id) : undefined;
  const label = (it: { label: Record<string, string | undefined> }) =>
    it.label[ctx.locale] ?? it.label[ctx.fallback] ?? "";
  const programmes = section
    ? (
        named?.programmes ??
        (ctx.live?.sections ?? []).filter((x) => x.kind === "programmes").flatMap((x) => x.items)
      )
        .map((g) => ({ key: g.key, label: label(g) }))
        .filter((g, i, all) => g.label && all.findIndex((x) => x.key === g.key) === i)
    : undefined;
  return (
    <EnquiryForm
      branch={named?.branch?.key ?? null}
      branches={branches}
      callHref={links.callHref}
      challengeKey={cfg.challengeKey}
      channels={cfg.channels}
      hidden={{ ...postFields(ctx, base), kind: "enquiry" }}
      locale={ctx.locale}
      look={section ? "section" : "widget"}
      note={(section ? s.sectionNote : s.formNoteSelf).replace(
        "{name}",
        isolateLatin(ctx.academy.name, ctx.locale),
      )}
      programmes={programmes}
      phone={links.phone}
      privacyHref={links.privacy}
      s={s}
      stamp={cfg.stamp}
    />
  );
}
