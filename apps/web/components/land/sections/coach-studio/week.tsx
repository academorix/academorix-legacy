import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { StudioWeekSection } from "@/lib/marketing/content";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Section } from "../../kit/base";
import { PhoneFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { MatchCard, PlanCard, ShotImage } from "./parts";

/**
 * `studioWeek` — the coach's week (LandCoachStudioP2): a bento of four days on 12 columns (7 + 5,
 * then 5 + 7). Each card names the day and the step, then shows its board, its session plan, the
 * athlete's app on a phone cut by the card, or match day on the touchline.
 */
export function StudioWeek({ section }: SectionProps<StudioWeekSection>) {
  return (
    <Section section={section} headSize="h1">
      <div className="cs-bento">
        {section.cells.map((c) => {
          const phone = c.shot?.frame === "phone";
          return (
            <article
              key={c.day + c.step}
              className={cn("cs-cell", phone && "pb-0")}
              style={{ "--cs-span": c.span ?? 6 } as CSSProperties}
            >
              <p className="cs-day">
                <b>{c.day}</b>
                {c.step}
              </p>
              <h3 className="ld-h3 m-0">{c.title}</h3>
              <p className="ld-small m-0 text-muted">{c.body}</p>
              {c.shot && phone ? (
                <div className="cs-cut">
                  <PhoneFrame
                    className="cs-cut-phone"
                    theme={c.shot.theme ?? SHOT_THEMES[c.shot.src]}
                  >
                    <ShotImage shot={c.shot} sizes="300px" />
                  </PhoneFrame>
                </div>
              ) : c.shot ? (
                <div className="cs-pic mt-auto">
                  <ShotImage shot={c.shot} sizes="(max-width: 899px) 92vw, 640px" />
                </div>
              ) : null}
              {c.plan ? <PlanCard full plan={c.plan} /> : null}
              {c.match ? <MatchCard match={c.match} /> : null}
            </article>
          );
        })}
      </div>
    </Section>
  );
}
