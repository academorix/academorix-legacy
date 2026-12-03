/**
 * `aiJourney` — Academorix AI at work, as one scroll over a pinned stage (`ScrollJourney`). The
 * words are prepared here on the server (numbers filled from the price book); each chapter's bars
 * take the shape of a brand illustration before they become its pictures. The section is the page's
 * one inverse stage: a Night panel on a light page (land.css 0d), the Night ground itself in dark.
 */
import { ILLUSTRATION_ART, type BrandIllustrationName } from "@academorix/brand/illustrations";

import { LOCALE_META } from "@/src/functions/i18n/locale.function";
import type { AiJourneySection } from "@/src/constants/marketing/content/schema/land/ai.constant";

import type { SectionProps } from "../types";
import { ScrollJourney, type JourneyChapterData } from "./scroll-journey";
import { aiFigures, fillAi } from "./tokens";

/**
 * The match video the vision case reads: the session on the venue's pitch (`img-175`), shown as a
 * close crop (scenes.tsx `ZOOM`). The players are far off, no face readable (ACA-3126: no realistic
 * child face on a public page).
 */
const MATCH_PHOTO = "/photos/img-175.webp";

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
  const words = site.settings.land.status;
  const cases: JourneyChapterData[] = section.chapters.map((ch) => ({
    anchor: ch.anchor,
    number: ch.number,
    label: ch.label,
    time: ch.time,
    title: ch.title,
    titleMark: ch.titleMark,
    lede: fill(ch.lede),
    // A chapter not on sale yet (Vision while video analysis is Coming, ACA-3144) carries its chip.
    ...(ch.status && ch.status !== "shipped"
      ? { status: { kind: ch.status, label: words[ch.status] } }
      : {}),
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

  const id = section.anchor ?? section._key;

  return (
    <section aria-labelledby={`${id}-heading`} className="aj sj-section dark ld-band" id={id}>
      <ScrollJourney
        chapterLabel={section.chapterLabel}
        chapters={cases}
        credits={figures.credits}
        intro={{
          id,
          eyebrow: section.eyebrow,
          title: section.title,
          titleMark: section.titleMark,
          lede: section.lede ? fill(section.lede) : undefined,
        }}
        photoSrc={MATCH_PHOTO}
        railLabel={section.railLabel}
        rtl={LOCALE_META[site.locale].dir === "rtl"}
        shapes={shapes}
        specsLabel={section.specsLabel}
        stageText={stageText}
        stepLabel={section.stepLabel}
      />
    </section>
  );
}
