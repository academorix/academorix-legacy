/**
 * `certificateCheck` — the public certificate check (board CertificateVerify): the form, the five
 * states of the board and "not available". Every word is the section's (content model); the page
 * only fills `{academy}`, `{date}` and `{number}` and prints what the service answered as plain text
 * (React escapes it: no server string is ever markup).
 *
 * The routes (`src/components/land/routes/certificate-route.tsx`) read the service and pass the `view`;
 * registered in the page builder it draws the form on its own (`CertificateCheckSection`).
 *
 * Privacy: the name shows only for `via: "token"` (the QR link) and only as the service printed it;
 * a typed number shows the certificate's award, academy and dates, never a person.
 */
import { Check, Clock, Magnifier, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, ReactNode, SVGProps } from "react";

import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { LOCALE_META, localePath, type Locale } from "@/src/functions/i18n/locale.function";
import type { CertificateCheckSection } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import type { CertificateAnswer } from "@/src/functions/recognition/client.function";
import { formatDay, formatMoment } from "@/src/functions/recognition/format.function";

import { PlainShell } from "#components/land/shell/plain-shell";
import { Eyebrow, More, Status, Title } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { SiteLink } from "#components/land/kit/link";
import type { SectionProps } from "../types";
import { CertificateForm } from "./certificate-form";

/** What the page is showing. The routes build it from the service's answer. */
export type CertificateView =
  | { kind: "form" }
  | {
      kind: "answer";
      /** `number`: a typed number (never a name). `token`: the QR link (the name as printed). */
      via: "number" | "token";
      /** The number the visitor typed, normalised. */
      number?: string;
      answer: CertificateAnswer;
      checkedAt: Date;
    }
  | { kind: "limited"; seconds: number; number?: string }
  | { kind: "unavailable"; number?: string };

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** The brand drawing beside an answer's rows (the board's medal): a pennant, or a document. */
const ART: Record<"valid" | "revoked", BrandIllustrationName> = {
  valid: "pennant-win",
  revoked: "signed-document",
};

/** The round mark before a state's title: an icon and a tint, with the title carrying the meaning. */
function StateMark({ tone, icon: I }: { tone: "ok" | "bad" | "quiet" | "warn"; icon: Icon }) {
  return (
    <span aria-hidden="true" className={cn("ld-cert-mark", `is-${tone}`)}>
      <I />
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ld-cert-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function CertificateCheck({
  section,
  locale,
  view,
}: {
  section: CertificateCheckSection;
  locale: Locale;
  view: CertificateView;
}) {
  const htmlLang = LOCALE_META[locale].htmlLang;
  const action = localePath("/check", locale);
  const f = section.form;
  const id = `${section.anchor ?? section._key}-title`;

  let mark: ReactNode = null;
  let title = section.title ?? "";
  let lede: string | undefined = section.lede;
  let art: BrandIllustrationName | null = null;
  let body: ReactNode = null;

  if (view.kind === "answer") {
    const { answer, via, number, checkedAt } = view;
    const shown = number ?? answer.number;
    const moment = formatMoment(checkedAt, htmlLang);
    const academy = answer.academy?.name ?? "";
    const rows = (
      <dl className="ld-cert-rows">
        {answer.status === "valid" && via === "token" && answer.holder ? (
          <Row label={section.rows.awardedTo}>
            <strong className="ld-cert-holder">{answer.holder.name}</strong>
          </Row>
        ) : null}
        <Row label={section.rows.award}>{answer.award?.title}</Row>
        <Row label={section.rows.academy}>
          <span className="ld-cert-academy">
            {academy}
            {answer.academy?.verified !== false ? (
              <SiteLink
                aria-label={section.verified.label}
                className="ld-cert-verified"
                href={section.verified.href}
                mark={false}
              >
                <Status kind="ok">{section.verified.chip}</Status>
              </SiteLink>
            ) : null}
          </span>
        </Row>
        {answer.issuedOn ? (
          <Row label={section.rows.issued}>
            <time dateTime={answer.issuedOn}>{formatDay(answer.issuedOn, htmlLang)}</time>
          </Row>
        ) : null}
        {answer.status === "revoked" && answer.revokedOn ? (
          <Row label={section.rows.revoked}>
            <time dateTime={answer.revokedOn}>{formatDay(answer.revokedOn, htmlLang)}</time>
          </Row>
        ) : null}
        {shown ? (
          <Row label={section.rows.number}>
            <span dir="ltr">{shown}</span>
          </Row>
        ) : null}
      </dl>
    );

    if (answer.status === "valid") {
      mark = <StateMark icon={Check} tone="ok" />;
      title = section.valid.title;
      lede = fill(section.checked, { date: moment });
      art = ART.valid;
      body = (
        <>
          <div className="ld-cert-panel">
            {art ? (
              <div aria-hidden="true" className="ld-cert-art">
                <BrandIllustration name={art} />
              </div>
            ) : null}
            {rows}
          </div>
          <p className="ld-small text-muted">
            {via === "token" ? section.valid.qrNote : section.valid.numberNote}
          </p>
          {via === "token" ? (
            <div className="ld-cert-another">
              <h2 className="ld-h4">{f.another}</h2>
              <CertificateForm action={action} hideLabel words={f} />
            </div>
          ) : (
            <Cta href={action} variant="secondary">
              {f.another}
            </Cta>
          )}
        </>
      );
    } else if (answer.status === "revoked") {
      mark = <StateMark icon={Xmark} tone="bad" />;
      title = section.revoked.title;
      lede = fill(section.revoked.line, {
        academy,
        date: answer.revokedOn ? formatDay(answer.revokedOn, htmlLang) : "",
      });
      art = ART.revoked;
      body = (
        <>
          <div className="ld-cert-panel is-soft">
            {art ? (
              <div aria-hidden="true" className="ld-cert-art">
                <BrandIllustration name={art} />
              </div>
            ) : null}
            {rows}
          </div>
          <Cta href={action} variant="secondary">
            {f.another}
          </Cta>
        </>
      );
    } else {
      mark = <StateMark icon={Magnifier} tone="quiet" />;
      title = section.notFound.title;
      lede = number ? fill(section.notFound.line, { number }) : section.notFound.lineAny;
      body = (
        <CertificateForm
          action={action}
          words={{ ...f, button: f.again }}
          value={number}
          autoFocus={Boolean(number)}
        />
      );
    }
  } else if (view.kind === "limited") {
    mark = <StateMark icon={Clock} tone="quiet" />;
    title = section.limited.title;
    lede = section.limited.line;
    body = (
      <CertificateForm
        action={action}
        value={view.number}
        wait={view.seconds}
        words={{
          ...f,
          button: f.again,
          hint: section.limited.hint,
          countdown: section.limited.countdown,
        }}
      />
    );
  } else if (view.kind === "unavailable") {
    // The check can't answer, so the state takes the page's place: it carries the brand drawing
    // (ui.md, "Full-page states always carry a brand illustration"), decorative; the title says it.
    mark = (
      <div aria-hidden="true" className="pointer-events-none w-full max-w-[200px] select-none">
        <BrandIllustration name="signed-document" />
      </div>
    );
    title = section.unavailable.title;
    lede = section.unavailable.line;
    body = (
      <CertificateForm action={action} value={view.number} words={{ ...f, button: f.again }} />
    );
  } else {
    body = <CertificateForm action={action} words={f} />;
  }

  return (
    <section aria-labelledby={id} className="ld-cert" id={section.anchor}>
      <PlainShell />
      <div className="ld-cert-col">
        {view.kind === "form" && section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        {mark}
        <div className="flex flex-col gap-2">
          <Title as="h1" className="ld-flow-t" id={id} size="h1">
            {title}
          </Title>
          {lede ? (
            // The line after a check is a status the visitor should hear once.
            <p
              aria-live={view.kind === "form" ? undefined : "polite"}
              className="ld-lead text-muted"
            >
              {lede}
            </p>
          ) : null}
        </div>
        {body}
        <More className="ld-cert-learn" href={section.explainer.href}>
          {section.explainer.label}
        </More>
      </div>
    </section>
  );
}

/** The page builder's entry: the form, with no answer (`/check`). */
export function CertificateCheckSection({ section, site }: SectionProps<CertificateCheckSection>) {
  return <CertificateCheck locale={site.locale} section={section} view={{ kind: "form" }} />;
}
