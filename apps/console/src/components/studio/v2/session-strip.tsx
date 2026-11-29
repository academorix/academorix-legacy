import { PLAN_PHASES, type BoardContent, type PlanPhase } from "@academorix/domain";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";

import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/components/i18n/i18n";

import { phaseWord } from "../studio-words";
import type { DraftBlock } from "./use-ai-drafts";

const isPlanPhase = (v: string): v is PlanPhase => (PLAN_PHASES as readonly string[]).includes(v);

/*
 * Coach Studio v2 session strip (plan §13), under the board: the warm-up and drills of the
 * latest AI session draft as steps (a drill with a board draft previews it on the board), then
 * the board's own steps with play-through — the existing Timeline, unchanged, so every step
 * tool (add, reorder, durations, scrub, play) stays reachable.
 */
export function SessionStrip({
  blocks,
  timeline,
  onPreview,
}: {
  blocks: readonly DraftBlock[];
  /** The board's step timeline (play, scrub, add / reorder steps). */
  timeline: ReactNode;
  onPreview(board: BoardContent | null): void;
}) {
  const t = useT();
  const shown = blocks.filter((b) => b.status !== "discarded");
  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      {shown.length ? (
        <ol
          aria-label={t("console.studio.v2.strip.session")}
          className="flex gap-2 overflow-x-auto pb-1"
          data-slot="session-blocks"
        >
          {shown.map((b, i) => {
            const phase = isPlanPhase(b.phase) ? phaseWord(t, b.phase) : b.phase;
            const kept = b.status === "kept";
            return (
              <li key={b.id} className="shrink-0">
                <Button
                  aria-label={t("console.studio.v2.strip.block", {
                    n: i + 1,
                    phase,
                    title: b.title,
                    minutes: b.durationMin,
                  })}
                  className="h-auto flex-col items-start gap-0.5 px-2.5 py-1.5"
                  isDisabled={!b.preview}
                  size="sm"
                  variant={kept ? "secondary" : "ghost"}
                  onBlur={() => onPreview(null)}
                  onFocus={() => b.preview && onPreview(b.preview)}
                  onHoverEnd={() => onPreview(null)}
                  onHoverStart={() => b.preview && onPreview(b.preview)}
                  onPress={() => b.preview && onPreview(b.preview)}
                >
                  <span className="type-caption flex items-center gap-1 text-muted">
                    {kept ? null : <AiMark size={12} />}
                    {phase} · {t("console.studio.ai.v2.minutes", { n: b.durationMin })}
                  </span>
                  <span className="type-small max-w-48 truncate font-medium">{b.title}</span>
                </Button>
              </li>
            );
          })}
        </ol>
      ) : null}
      {timeline}
    </div>
  );
}
