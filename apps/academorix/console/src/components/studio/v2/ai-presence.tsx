import type { ParticipantWire } from "@academorix/collaboration";
import { Tooltip } from "@heroui/react";

import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/components/i18n/i18n";

/*
 * Academorix AI in the Studio header (ADR 0039, plan §7): each AI participant in the Room —
 * "Academorix AI for <name>" — as a lime avatar with the AI mark, beside the people's avatars.
 * The words say whether it is working or idle (colour and motion are never the only signal).
 * Rendered only while `ai.studio.liveParticipant` is on (the caller decides).
 */
export function AiAvatars({ agents }: { agents: readonly ParticipantWire[] }) {
  const t = useT();
  if (!agents.length) return null;
  return (
    <ul
      aria-label={t("console.studio.ai.participants", { count: agents.length })}
      className="flex -space-x-2"
      data-slot="ai-avatars"
    >
      {agents.map((p) => {
        const label = t("console.studio.ai.participant", { name: p.name });
        const state = t(
          p.state === "editing"
            ? "console.studio.ai.participantWorking"
            : "console.studio.ai.participantIdle",
        );
        return (
          <li key={`${p.userId}:ai`}>
            <Tooltip delay={150}>
              <Tooltip.Trigger
                aria-label={`${label}, ${state}`}
                className="inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <span
                  aria-hidden
                  className="inline-flex size-8 items-center justify-center rounded-full bg-surface ring-2 ring-(--ai-ink)"
                >
                  <AiMark size={16} working={p.state === "editing"} />
                </span>
              </Tooltip.Trigger>
              <Tooltip.Content placement="bottom">
                {label} · {state}
              </Tooltip.Content>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}
