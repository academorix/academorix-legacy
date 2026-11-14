import { ArrowRight, Flag } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { StudioLineSection } from "@/lib/marketing/content";

import { Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { MatchCard, PlanCard, ShotImage } from "./parts";

/**
 * `studioLine` — one line through the week (LandCoachStudioP3): four numbered stops on a lime line,
 * from the board to match day. Each stop shows what it holds (the board, the plan, the player's
 * app, the match) and, under it, what it hands to the next. Across on a wide screen, down the
 * reading-start side on a phone.
 */
export function StudioLine({ section }: SectionProps<StudioLineSection>) {
  const last = section.stops.length - 1;
  return (
    <Section section={section} headSize="h1">
      <ol className="cs-line">
        {section.stops.map((s, i) => (
          <li key={s.title} className="cs-stop">
            <span aria-hidden="true" className="cs-node">
              {i + 1}
            </span>
            <h3 className="ld-h3 m-0">{s.title}</h3>
            <p className="ld-small m-0 text-muted">{s.body}</p>
            <div className={cn("cs-scr", s.shot && "pic")}>
              {s.shot ? <ShotImage shot={s.shot} sizes="(max-width: 767px) 92vw, 290px" /> : null}
              {s.plan ? <PlanCard plan={s.plan} /> : null}
              {s.match ? <MatchCard compact match={s.match} /> : null}
            </div>
            <p className="cs-hand">
              {i === last ? (
                <Flag aria-hidden="true" />
              ) : (
                <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
              )}
              {s.hand}
            </p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
