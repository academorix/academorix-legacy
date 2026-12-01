import type { HomeLanguagesSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { MotionRuntime } from "#components/land/kit/motion";
import type { SectionProps } from "../types";
import { LanguagesDemo } from "./languages-client";

/**
 * `homeLanguages` — "One academy, every family's language" (PAGE-TYPES 24, board LandHomeV3P3). A
 * notice leaves a console frame and lands on three phones at once, a three-way switch (each language
 * in its own script, never a flag) turns the console frame to that language in place, and four proofs
 * play as small demos. It replaces "Right to left, done properly". Claims only for the languages that
 * ship; the fifteen-language wall waits for the product.
 */
export function HomeLanguages({ section, site }: SectionProps<HomeLanguagesSection>) {
  return (
    <Section headCenter headSize="h1" section={section}>
      <MotionRuntime />
      <LanguagesDemo
        demo={section.demo}
        labels={section.labels}
        languages={section.languages}
        locale={site.locale}
        proofs={section.proofs}
      />
    </Section>
  );
}
