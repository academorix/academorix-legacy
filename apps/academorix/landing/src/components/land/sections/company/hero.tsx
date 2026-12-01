/**
 * `companyHero` — the hero of a company page (boards LandAboutP1, LandContact, LandCareers,
 * LandPressKitP1, canvas v43): the eyebrow, title, lede and actions on the start side, and the
 * page's own card on the end side (no shared hero, no slanted panel):
 *
 * - `mission` (About): the line in display type and the team by role, with two tags;
 * - `values` (Careers): what we value, four rows;
 * - `kit` (Press): the stage, the wordmark on paper and night on the slash field.
 *
 * Server component; every word is content.
 */
import { ArrowDownToLine, Envelope } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, SVGProps } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { CompanyHeroAction, CompanyHeroSection } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { pressValues } from "@/src/functions/marketing/press-kit.function";

import { Wordmark } from "#components/land/brand/wordmark";
import { Bars, Eyebrow, More, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { Wipe } from "#components/land/kit/motion";
import { Photo } from "#components/land/kit/photo";
import type { SectionProps } from "../types";
import { CompanyIcon, CompanyPicto } from "./parts";

const ACTION_ICON: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  download: ArrowDownToLine,
  mail: Envelope,
};

function HeroAction({ action }: { action: CompanyHeroAction }) {
  if (action.variant === "link") return <More href={action.href}>{action.label}</More>;
  const I = action.icon ? ACTION_ICON[action.icon] : undefined;
  const label = (
    <>
      {I ? <I aria-hidden="true" className="size-4 flex-none" /> : null}
      {action.label}
    </>
  );
  const variant =
    action.variant === "tertiary"
      ? "ghost"
      : action.variant === "secondary"
        ? "secondary"
        : "primary";
  if (action.download) {
    // A file to save: the same look as the kit's secondary button, with the download attribute.
    return (
      <Cta download href={action.href} size="lg" variant="secondary">
        {label}
      </Cta>
    );
  }
  return (
    <Cta className="gap-2" href={action.href} size="lg" variant={variant}>
      {label}
    </Cta>
  );
}

/**
 * The About story's mission card (ACA-2336): the line and the page's chapters as numbered anchor
 * links (a `nav` named by `label`), with the two tags.
 */
function MissionIndex({
  mission,
  index,
}: {
  mission: NonNullable<CompanyHeroSection["mission"]>;
  index: NonNullable<NonNullable<CompanyHeroSection["mission"]>["index"]>;
}) {
  return (
    <nav aria-label={mission.label} className="co-hx-card co-hx-pad relative flex flex-col gap-5">
      <Bars className="co-ab-hero-bars max-[639px]:hidden" />
      <Eyebrow>{mission.eyebrow}</Eyebrow>
      <b className="co-hx-quote">{mission.quote}</b>
      <ol className="co-ab-index">
        {index.map((c, n) => (
          <li key={c.href}>
            <a className="co-ab-link" href={c.href}>
              <b aria-hidden="true">{String(n + 1).padStart(2, "0")}</b>
              <span className="min-w-0 flex-1">{c.label}</span>
              {c.icon ? <CompanyIcon name={c.icon} /> : null}
            </a>
          </li>
        ))}
      </ol>
      <span className="flex flex-wrap gap-2">
        {mission.tags.map((t) => (
          <span key={t} className="co-hx-tag">
            {t}
          </span>
        ))}
      </span>
    </nav>
  );
}

function MissionCard({
  mission,
  locale,
}: {
  mission: NonNullable<CompanyHeroSection["mission"]>;
  locale: Locale;
}) {
  if (mission.index?.length) return <MissionIndex index={mission.index} mission={mission} />;
  return (
    <div aria-label={mission.label} className="co-hx-card co-hx-pad flex flex-col gap-5" role="img">
      <Eyebrow>{mission.eyebrow}</Eyebrow>
      <b className="co-hx-quote">{mission.quote}</b>
      <ul className="co-hx-faces">
        {(mission.people ?? []).map((p) => (
          <li key={p.role} className="flex min-w-0 flex-col items-start gap-2">
            {p.photo ? (
              <Photo
                className="aspect-square w-full overflow-hidden rounded-[14px]"
                id={p.photo}
                locale={locale}
                ratio="1 / 1"
                sizes="110px"
              />
            ) : (
              <span className="co-hx-face" aria-hidden="true">
                {p.icon ? <CompanyIcon name={p.icon} /> : null}
              </span>
            )}
            <b className="text-sm leading-tight font-semibold">{p.role}</b>
          </li>
        ))}
      </ul>
      <span className="flex flex-wrap gap-2">
        {mission.tags.map((t) => (
          <span key={t} className="co-hx-tag">
            {t}
          </span>
        ))}
      </span>
    </div>
  );
}

function ValuesCard({ values }: { values: NonNullable<CompanyHeroSection["values"]> }) {
  return (
    <div aria-label={values.label} className="co-hx-card co-hx-pad flex flex-col" role="img">
      <Eyebrow className="mb-3">{values.eyebrow}</Eyebrow>
      {values.items.map((v) => (
        <div key={v.title} className="co-hx-row">
          <CompanyPicto icon={v.icon} />
          <span className="min-w-0">
            <b className="block text-base leading-snug font-semibold">{v.title}</b>
            <span className="mt-0.5 block text-sm leading-normal text-muted">{v.body}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The press kit's stage: the wordmark on paper and on night side by side, the slash field faded
 * behind it (a stage: the one place the slash field belongs), each ground named in its corner.
 * The speed bars wipe across it once when it comes into view; reduced motion shows it still.
 */
function KitStage({
  kit,
  locale,
}: {
  kit: NonNullable<CompanyHeroSection["kit"]>;
  locale: Locale;
}) {
  return (
    <Wipe bg="var(--background)" className="co-kit">
      <div aria-label={kit.label} className="co-kit-grounds" role="img">
        {kit.grounds.map((g) => (
          <span key={g.ground} className={cn("co-kit-ground", g.ground)} data-theme={g.ground}>
            <span aria-hidden="true" className="co-kit-field brand-pattern-slash-field" />
            <Wordmark className="co-kit-mark" locale={locale} />
            <span aria-hidden="true" className="co-kit-cap">
              {g.caption}
            </span>
          </span>
        ))}
      </div>
    </Wipe>
  );
}

export function CompanyHero({ section, site }: SectionProps<CompanyHeroSection>) {
  const id = section.anchor ?? section._key;
  const art = section.mission ? (
    <MissionCard locale={site.locale} mission={section.mission} />
  ) : section.values ? (
    <ValuesCard values={section.values} />
  ) : section.kit ? (
    <KitStage kit={section.kit} locale={site.locale} />
  ) : null;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "ld-hero co-hx",
        section.bottom === "tight" && "co-hx-tight",
        section.bottom === "short" && "co-hx-short",
      )}
      id={id}
    >
      <div className={cn("ld-wrap co-hx-grid", art && "co-hx-two")}>
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.actions?.length ? (
            <Actions>
              {section.actions.map((a) => (
                <HeroAction key={a.href + a.label} action={a} />
              ))}
            </Actions>
          ) : null}
          {section.note ? (
            <p className="ld-fine">
              {fill(section.note, pressValues(site.locale, section.noteFile))}
            </p>
          ) : null}
        </div>
        {art ? <div className="co-hx-art">{art}</div> : null}
      </div>
    </section>
  );
}
