import {
  AI_STATE_SPEC,
  aiStateMotion,
  type AiState,
  type AiStateIcon,
} from "@academorix/brand/ai-states";
import { CircleCheck, CirclePause, Hand, Lock } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import type { ComponentType, SVGProps } from "react";

import { useT } from "@/components/i18n/i18n";

import { AiMark } from "./ai-mark";
import { useAiReducedMotion } from "./ai-motion";

export type { AiState };

const ICONS: Record<Exclude<AiStateIcon, "mark">, ComponentType<SVGProps<SVGSVGElement>>> = {
  check: CircleCheck,
  approval: Hand,
  pause: CirclePause,
  lock: Lock,
};

/**
 * The state of an Academorix AI request (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", point 6), as a
 * status chip: "Working · 6s" (the mark's bars sprint), "Done", "Needs your approval", "Paused ·
 * 150 credits used", "Not allowed for this child". Every state has words and an icon, so colour
 * is never the only signal; only "working" moves, and never under reduced motion. The states,
 * tones and icons are `AI_STATE_SPEC` in `@academorix/brand/ai-states` (the same on mobile); the
 * colour pairs are `aiStatusPair` (status-contrast test).
 */
export function AiStatus({
  state,
  seconds = 0,
  credits = 0,
  className,
}: {
  state: AiState;
  /** "Working": whole seconds since the request started (`aiWorkingSeconds`). */
  seconds?: number;
  /** "Paused": credits used this month. */
  credits?: number;
  className?: string;
}) {
  const t = useT();
  const spec = AI_STATE_SPEC[state];
  const motion = aiStateMotion(state, useAiReducedMotion());
  const label =
    state === "working"
      ? t("ai.status.working", { seconds })
      : state === "paused"
        ? t("ai.status.paused", { credits })
        : state === "done"
          ? t("ai.status.done")
          : state === "needsApproval"
            ? t("ai.status.needsApproval")
            : t("ai.status.notAllowed");
  const Icon = spec.icon === "mark" ? null : ICONS[spec.icon];
  return (
    <Chip
      className={className}
      color={spec.tone}
      data-ai-state={state}
      data-motion={motion}
      data-slot="ai-status"
      size="sm"
      variant="soft"
    >
      {Icon ? (
        <Icon aria-hidden className="size-3" />
      ) : (
        <AiMark size={12} working={motion === "sprint"} />
      )}
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}
