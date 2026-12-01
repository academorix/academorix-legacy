import { ArrowDownToLine, ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  AppShowcaseSection,
  HomeAppsSection,
  ProductShot,
} from "@/src/constants/marketing/content";

import { More, Picto, Section } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { Lift, PhoneCrop } from "#components/land/kit/frames";
import { MotionRuntime, Stagger, Wipe, motion } from "#components/land/kit/motion";
import { Shot } from "#components/land/kit/shot";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { ShotScreen } from "./shot-parts";

/** Two or three app screens side by side; a row to swipe through on a phone. */
function Phones({
  shots,
  words,
}: {
  shots: readonly ProductShot[];
  words: SectionProps<AppShowcaseSection>["site"]["settings"]["land"]["status"];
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

/** Where the lifted part sits over each role's phone (board LandHome, "The academy in their pocket"). */
const LIFT_CLASS = ["ha-lift-a", "ha-lift-b", "ha-lift-c"] as const;

/**
 * `homeApps` — the academy in their pocket (board LandHome): one card per person (coaches,
 * families, athletes) with its words and the way to its page above the zoomed phone, cut by the
 * card's bottom edge, with one part of the screen lifted out in front at full size; then the other
 * people at the academy as link cards, and the way to the downloads page as the secondary action.
 * Motion (PAGE-TYPES 13): the phones rise 60 ms apart and the lifted part of each pops once
 * (src/styles/land/home.css, `.ha-lift`).
 */
export function HomeApps({ section }: SectionProps<HomeAppsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section headCenter id={id} section={section} tone={section.tone} tight>
      <MotionRuntime />
      <Stagger as="ul" className="ha-roles">
        {section.roles.map((r, i) => (
          <li key={r.title} className="ha-role" {...motion("moment")}>
            <div className="ha-rt">
              <h3 className="ld-h3 flex items-center gap-3">
                {r.icon ? <Picto icon={r.icon} size="sm" /> : null}
                {r.title}
              </h3>
              <p className="ld-small text-muted">{r.body}</p>
              <More href={r.link.href}>{r.link.label}</More>
            </div>
            <div className="ha-pic">
              <PhoneCrop show={0.62} theme={r.shot.theme} width={300}>
                <ShotScreen shot={r.shot} sizes="300px" />
              </PhoneCrop>
              {r.lift ? (
                <Lift className={cn("ha-lift", LIFT_CLASS[i % LIFT_CLASS.length])}>
                  <ShotScreen shot={r.lift} sizes="352px" />
                </Lift>
              ) : null}
            </div>
          </li>
        ))}
      </Stagger>
      {section.also?.length ? (
        <>
          {section.alsoTitle ? (
            <h3 className="ld-label mt-10 mb-3 text-muted">{section.alsoTitle}</h3>
          ) : null}
          <ul className="ha-also">
            {section.also.map((a) => (
              <li key={a.href}>
                <SmartLink className="ha-also-a" href={a.href}>
                  {a.icon ? <Picto icon={a.icon} size="sm" /> : null}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <b className="ld-h4">{a.title}</b>
                    <span className="ld-small text-muted">{a.line}</span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-mark rtl:-scale-x-100"
                  />
                </SmartLink>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {section.link ? (
        // The way to the downloads moves in like the rest (owner, 16 Nov, H5): the brand's speed bars
        // cross the row, then the button and its note rise 60 ms apart.
        <Wipe
          bg={section.tone === "muted" ? "var(--surface-secondary)" : "var(--background)"}
          className="mt-10 flex flex-wrap items-center justify-center gap-3"
          also={["stagger"]}
        >
          <Cta
            href={section.link.href}
            size="lg"
            track="cta.home.apps.download"
            variant="secondary"
          >
            <ArrowDownToLine aria-hidden="true" className="size-4" />
            {section.link.label}
          </Cta>
          {section.linkNote ? <span className="ld-fine">{section.linkNote}</span> : null}
        </Wipe>
      ) : null}
    </Section>
  );
}

/** The app screens that stand for each persona of the earlier `appShowcase` slides. */
const SLIDE_SHOT: Record<
  AppShowcaseSection["slides"][number]["persona"],
  Omit<ProductShot, "alt">
> = {
  coach: { frame: "phone", src: "/shots/home/app-coach.webp", width: 1020, height: 2208 },
  family: { frame: "phone", src: "/shots/home/app-family.webp", width: 1020, height: 2208 },
  athlete: { frame: "phone", src: "/shots/home/app-athlete.webp", width: 1020, height: 2208 },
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
