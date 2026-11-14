import { ArrowDownToLine } from "@gravity-ui/icons";

import type { AppShowcaseSection, HomeAppsSection, ProductShot } from "@/lib/marketing/content";

import { Eyebrow, Picto, Section, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";

/** Two or three app screens side by side; a row to swipe through on a phone. */
function Phones({
  shots,
  words,
}: {
  shots: readonly ProductShot[];
  words: SectionProps<HomeAppsSection>["site"]["settings"]["land"]["status"];
}) {
  return (
    <ul className="home-phones" tabIndex={0}>
      {shots.map((s) => (
        <li key={s.src} className="min-w-0">
          <Shot shot={s} sizes="(max-width: 767px) 72vw, 300px" words={words} />
        </li>
      ))}
    </ul>
  );
}

/**
 * `homeApps` — where Academorix runs: the words and the three places (the app, the console, the
 * desktop app) on one side, two app screens on the other, and the way to the downloads page.
 */
export function HomeApps({ section, site }: SectionProps<HomeAppsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone} tight>
      <div className="ld-frow items-start!">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          <ul className="flex w-full flex-col gap-3">
            {section.platforms.map((p) => (
              <li
                key={p.title}
                className="flex items-start gap-4 rounded-(--radius-lg) bg-surface p-5 shadow-(--surface-shadow)"
              >
                {p.icon ? <Picto icon={p.icon} size="sm" /> : null}
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="ld-h4">{p.title}</span>
                    <ShipChip settings={site.settings} status={p.status} />
                  </span>
                  <span className="ld-small text-muted">{p.body}</span>
                </span>
              </li>
            ))}
          </ul>
          {section.link ? (
            <Cta href={section.link.href} track="cta.home.apps.download" variant="outline">
              <ArrowDownToLine aria-hidden="true" className="size-4" />
              {section.link.label}
            </Cta>
          ) : null}
        </div>
        <Phones shots={section.shots} words={site.settings.land.status} />
      </div>
    </Section>
  );
}

/** The app screens that stand for each persona of the earlier `appShowcase` slides. */
const SLIDE_SHOT: Record<
  AppShowcaseSection["slides"][number]["persona"],
  Omit<ProductShot, "alt">
> = {
  coach: { frame: "phone", src: "/shots/home/app-coach-register.webp", width: 602, height: 1338 },
  family: { frame: "phone", src: "/shots/home/app-family-card.webp", width: 602, height: 1356 },
  athlete: { frame: "detail", src: "/shots/home/persona-athlete.webp", width: 680, height: 518 },
};

/**
 * `appShowcase` — the earlier app section (no page uses it after the 2026-11 home): its head and
 * one screen per slide, the slide's `screenLabel` as the alt text and its caption under it.
 */
export function AppShowcase({ section, site }: SectionProps<AppShowcaseSection>) {
  const shots = section.slides.map((s) => ({
    ...SLIDE_SHOT[s.persona],
    alt: s.screenLabel,
    caption: `${s.title}: ${s.caption}`,
  }));
  return (
    <Section section={section} tone={section.tone} tight>
      <div aria-label={section.carouselLabel} role="group">
        <Phones shots={shots} words={site.settings.land.status} />
      </div>
    </Section>
  );
}
