import {
  AI_STATE_SPEC,
  aiStateMotion,
  type AiState,
  type AiStateIcon,
} from "@academorix/brand/ai-states";
import { CircleCheck, CirclePause, Hand, Lock, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

import { AiMark } from "./ai-mark";
import { Pill, type Tone } from "./pill";

export type { AiState };

const ICONS: Record<Exclude<AiStateIcon, "mark">, LucideIcon> = {
  check: CircleCheck,
  approval: Hand,
  pause: CirclePause,
  lock: Lock,
};

const TONE: Record<(typeof AI_STATE_SPEC)[AiState]["tone"], Tone> = {
  default: "neutral",
  success: "success",
  warning: "warning",
  danger: "danger",
};

/**
 * The state of an Academorix AI request (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", point 6), as a
 * soft status chip: "Working · 6s" (the mark's bars sprint), "Done", "Needs your approval",
 * "Paused · 150 credits used", "Not allowed for this child". Words and an icon on every state, so
 * colour is never the only signal; only "working" moves, never under reduced motion. Same states,
 * tones and icons as the console (`AI_STATE_SPEC` in `@academorix/brand/ai-states`).
 */
export function AiStatus({
  state,
  seconds = 0,
  credits = 0,
}: {
  state: AiState;
  /** "Working": whole seconds since the request started (`aiWorkingSeconds`). */
  seconds?: number;
  /** "Paused": credits used this month. */
  credits?: number;
}) {
  const { t } = useI18n();
  const spec = AI_STATE_SPEC[state];
  const motion = aiStateMotion(state, useReducedMotion());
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
  if (spec.icon === "mark")
    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={label}
        className="flex-row items-center gap-1 self-start rounded-full bg-surface-secondary px-2.5 py-1"
        testID="ai-status-working"
      >
        <AiMark size={12} working={motion === "sprint"} />
        <Text className="font-body-semibold text-xs text-foreground">{label}</Text>
      </View>
    );
  return <Pill label={label} tone={TONE[spec.tone]} icon={ICONS[spec.icon]} />;
}
