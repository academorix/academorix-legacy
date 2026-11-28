import type { StudioScrollStatesSection } from "@/lib/marketing/content";

import { Eyebrow, Section } from "../../kit/base";
import { LiveMoment } from "../../kit/motion";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { sportOf } from "./row";
import { Stack, type Pose } from "./stack";

/** The two stack states (board LandCoachStudioLayersP1): 384 × 300 each. */
const W = 384;
const H = 300;
const APART: Pose = { w: W, h: H, cx: 192, cy: 214, rx: 55, rz: -40, s: 0.431, gap: 60 };
const TOGETHER: Pose = { w: W, h: H, cx: 192, cy: 167, rx: 30, rz: -16, s: 0.56, gap: 20 };

/**
 * The two stacks of the story: "Apart" stands still; "Together" starts apart and closes up into its
 * own pose as it crosses the screen (`to`, driven by the scroll in CSS).
 */
const STACKS = [
  { pose: APART, to: undefined },
  { pose: APART, to: TOGETHER },
] as const;

/**
 * `studioScrollStates` — "From layers to the board you use" (board LandCoachStudioLayersP1): the
 * stack apart, the layers closed up, and the drill as one flat board in Coach Studio (a light
 * cropped frame in its tray); a state marked `phone: false` is left out on a phone, and the numbers
 * follow what is shown.
 *
 * Motion (ui.md 5g.11 "Entrances and scroll-linked moves", owner round 2): as the row crosses the
 * screen the "Together" stack closes from apart into its pose and the board settles in, on the
 * page's scroll (`animation-timeline: view()`, styles/land/coach-studio.css), no script. Without
 * scroll timelines or under reduced motion every state is drawn finished.
 */
export function StudioScrollStates({ section, doc }: SectionProps<StudioScrollStatesSection>) {
  const id = section.anchor ?? section._key;
  const sport = sportOf(doc, section.sport);

  return (
    <Section
      bare
      className="csl-states-sec"
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      tight
      wrapClassName="flex flex-col gap-10 max-[899px]:gap-6"
    >
      <div className="csl-states-head">
        <div className="flex max-w-[640px] flex-col gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <h2 className="ld-h2 m-0" id={`${id}-heading`}>
            {section.title}
          </h2>
        </div>
        {section.lede ? (
          <p className={"ld-lead m-0 max-w-[470px] text-muted"}>{section.lede}</p>
        ) : null}
      </div>
      <ol className="csl-states">
        {section.states.map((s, i) => (
          <li key={s.title}>
            <figure className="csl-state">
              {sport && STACKS[i] ? (
                <Stack
                  board={sport.board}
                  className={STACKS[i].to ? "csl-close" : undefined}
                  label={s.label}
                  layers={sport.layers}
                  pose={STACKS[i].pose}
                  to={STACKS[i].to}
                  uid={`${id}-${i}`}
                />
              ) : (
                <LiveMoment className="csl-flatfr csl-settle">
                  <Shot caption={false} shot={section.shot} sizes="384px" tray />
                </LiveMoment>
              )}
              <figcaption className="flex flex-col gap-2">
                <span className="csl-sn">
                  <b aria-hidden="true" />
                  <span>{s.title}</span>
                </span>
                <span className="ld-small text-muted">{s.body}</span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ol>
    </Section>
  );
}
