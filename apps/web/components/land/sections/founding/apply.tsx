/**
 * `foundingApply` — the application: what happens next on the reading-start side, the form beside
 * it. Drawn only while the offer is open (`OfferGate` removes it at the closing instant; the hero
 * then says why).
 */
import { CircleInfo } from "@gravity-ui/icons";

import type { FoundingApplySection, FoundingHeroSection } from "@/lib/marketing/content";
import { hostingFlagLabel } from "@/lib/marketing/hosting-flag";

import { Eyebrow, More, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { FoundingApplyForm } from "./apply-form";
import { OfferGate } from "./gate";
import { WHY_NOW_MAX } from "./limits";
import {
  CLOSES_AT,
  OFFER,
  OFFER_KEY,
  foundingPlacesLeft,
  offerState,
  offerText,
  offerValuesNow,
} from "./offer";

/**
 * The first line of an application's message: tells the team, in their inbox and in the CRM, that
 * this demo request is a founding application and for which offer. Not shown to the visitor.
 */
const MARKER = `Founding academy application (${OFFER_KEY})`;

export async function FoundingApply({ section, site, doc }: SectionProps<FoundingApplySection>) {
  const id = section.anchor ?? section._key;
  const values = await offerValuesNow(site.locale);
  const left = await foundingPlacesLeft();
  const hero = doc.sections.find((s): s is FoundingHeroSection => s._type === "foundingHero");
  if (offerState(hero?.placesTaken, left) !== "open") return null;
  const t = (s: string) => offerText(s, values, left);
  const sports = [
    ...section.form.sports
      .filter((k) => site.sportNames[k])
      .map((k) => ({ id: k, label: site.sportNames[k]! })),
    { id: "other", label: site.settings.forms.demo.otherSport },
  ];
  const form = { ...section.form, whyNowHint: fillMax(section.form.whyNowHint, site.locale) };
  const success = {
    ...section.success,
    next: section.success.next.map(t),
  };
  return (
    <OfferGate
      closesAt={CLOSES_AT}
      open={
        <section aria-labelledby={`${id}-heading`} className="ld-sec" id={id}>
          <div className="ld-wrap grid items-start gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div className="flex min-w-0 flex-col items-start gap-6 min-[1000px]:pt-6">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
                {section.title}
              </Title>
              {section.lede ? <p className="ld-lead text-muted">{t(section.lede)}</p> : null}
              <div className="flex flex-col gap-4">
                <h3 className="ld-h4">{section.nextTitle}</h3>
                <ol className="ld-next">
                  {section.next.map((s) => (
                    <li key={s}>
                      <span>{t(s)}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <p className="flex items-start gap-3 rounded-(--radius) bg-surface-secondary p-4 text-[14px] leading-normal">
                <CircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-mark" />
                <span>
                  {left != null ? <b>{t(section.noticePlaces)} </b> : null}
                  {t(section.notice)}
                </span>
              </p>
              <p className="ld-small flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
                {section.trialPrompt}
                <More href={section.trial.href} track="founding.apply.trial">
                  {section.trial.label}
                </More>
              </p>
            </div>
            <FoundingApplyForm
              copy={site.settings.forms}
              form={form}
              formId={`${id}-form`}
              marker={MARKER}
              plan={OFFER.plan}
              sports={sports}
              success={success}
              hostingFlag={hostingFlagLabel(site.settings.land, site.locale)}
            />
          </div>
        </section>
      }
    />
  );
}

/** Fills the form hint's `{max}` with the longest answer, in the page's digits. */
function fillMax(template: string, locale: string): string {
  const n = new Intl.NumberFormat(locale === "en" ? "en-GB" : `${locale}-u-nu-latn`).format(
    WHY_NOW_MAX,
  );
  return template.replace("{max}", n);
}
