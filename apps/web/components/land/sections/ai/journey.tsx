/**
 * `aiJourney` — Academorix AI at work, as six cases over one large stage (`CasePlayer`). The words
 * are prepared here on the server (numbers filled from the price book); each case's bars take the
 * shape of a brand illustration before they become its picture.
 */
import { ILLUSTRATION_ART, type BrandIllustrationName } from "@academorix/brand/illustrations";

import type { AiJourneySection } from "@/lib/marketing/content/schema/land/ai";

import { Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { CasePlayer, type CaseData } from "./case-player";
import { aiFigures, fillAi } from "./tokens";

/** The match video the vision case reads (a library photo of the fictional cast). */
const MATCH_PHOTO = "/photos/img-008.webp";

/**
 * The shape each case's bars take, by the case's first scene: a sport, the Sidekick mark, a gauge,
 * a camera, the credits meter, the shield.
 */
const SHAPE: Record<string, BrandIllustrationName> = {
  engine: "sport-football",
  assistant: "ai-sidekick",
  agents: "perf-speed",
  vision: "perf-video",
  controls: "ai-credits",
  safety: "security",
};

export function AiJourney({ section, site }: SectionProps<AiJourneySection>) {
  const figures = aiFigures();
  const fill = (s: string) => fillAi(s, figures, site.locale);
  const stageText = Object.fromEntries(section.stage.map((s) => [s.key, fill(s.text)]));
  const cases: CaseData[] = section.chapters.map((ch) => ({
    anchor: ch.anchor,
    number: ch.number,
    label: ch.label,
    time: ch.time,
    title: ch.title,
    titleMark: ch.titleMark,
    lede: fill(ch.lede),
    steps: ch.steps.map((st) => ({
      label: st.label,
      title: st.title,
      body: fill(st.body),
      specs: (st.specs ?? []).map(fill),
      scene: st.scene,
    })),
  }));
  const shapes = section.chapters.map((ch) => {
    const name = SHAPE[ch.steps[0]?.scene.split("-")[0] ?? ""];
    return name ? ILLUSTRATION_ART[name].shapes : [];
  });

  return (
    <Section className="aj" section={section}>
      {/* Every case has its own address (`/ai#vision`); the player opens the case it names. */}
      <div aria-hidden="true" className="aj-anchors">
        {section.chapters.map((ch) => (
          <span key={ch.anchor} id={ch.anchor} />
        ))}
      </div>
      <CasePlayer
        cases={cases}
        credits={figures.credits}
        pauseLabel={section.pauseLabel}
        photoSrc={MATCH_PHOTO}
        playLabel={section.playLabel}
        shapes={shapes}
        specsLabel={section.specsLabel}
        stageText={stageText}
        stepLabel={section.stepLabel}
        tabsLabel={section.railLabel}
      />
    </Section>
  );
}
