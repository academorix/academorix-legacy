import type { StudioSandboxSection } from "@/lib/marketing/content";

import { Checks, Eyebrow, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { SandboxBoard } from "./sandbox-board";

/**
 * `studioSandbox` — "Try it here" (LandCoachStudioP3): the words and checks on the reading-start
 * side, a demo board to play with on the far side (a client island), and the line that says
 * nothing here is saved.
 */
export function StudioSandbox({ section }: SectionProps<StudioSandboxSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className="ld-frow cs-frow">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.checks?.length ? <Checks items={section.checks} /> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <SandboxBoard
            pitch={section.pitch}
            words={{
              boardLabel: section.boardLabel,
              toolsLabel: section.toolsLabel,
              tools: section.tools,
              hint: section.hint,
              player: section.player,
              opponent: section.opponent,
              moveHelp: section.moveHelp,
              arrowEnd: section.arrowEnd,
            }}
          />
          {section.note ? <p className="ld-fine m-0 text-muted">{section.note}</p> : null}
        </div>
      </div>
    </Section>
  );
}
