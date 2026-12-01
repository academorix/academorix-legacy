import type { HomeThreadSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { MotionRuntime } from "#components/land/kit/motion";
import type { SectionProps } from "../types";
import { ThreadPlayer } from "./thread-client";

/**
 * `homeThread` — the day thread, 09:12 to 21:14 (board LandHomeV3P2; PAGE-TYPES 13): its own section
 * after "A day at the academy". The head is centred; the player under it (a client island) draws
 * the line, runs the runner stop by stop and says what happens at each stop. Every stop and every
 * sentence is in the HTML, so nothing a visitor reads depends on motion.
 */
export function HomeThread({ section }: SectionProps<HomeThreadSection>) {
  return (
    <Section headCenter headSize="h1" section={section} tight>
      <MotionRuntime />
      <ThreadPlayer groupLabel={section.groupLabel} labels={section.labels} stops={section.stops} />
    </Section>
  );
}
