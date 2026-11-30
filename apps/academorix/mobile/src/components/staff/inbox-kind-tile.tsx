import type { ApprovalKind } from "@academorix/domain";
import { View } from "react-native";

import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";

/**
 * The brand pictogram for each kind of request in the Needs action list and on its sheet: money
 * kinds take the invoice or payment mark, people kinds the athlete mark, time kinds the schedule
 * mark. An expense (no approval kind) takes the invoice mark. Decorative: the kind's words sit
 * beside it.
 */
const KIND_PICTO: Record<ApprovalKind, PictoName> = {
  refund: "payment",
  transfer: "athlete",
  playing_up: "athlete",
  discount: "invoice",
  document: "report",
  leave: "schedule",
  schedule_conflict: "schedule",
  extra_session: "session",
};

export const kindPictogram = (kind: ApprovalKind | null): PictoName =>
  kind ? KIND_PICTO[kind] : "invoice";

/** A quiet tile with the kind's pictogram, the leading slot of a Needs action row. */
export function InboxKindTile({ kind, size = 40 }: { kind: ApprovalKind | null; size?: 40 | 48 }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={`items-center justify-center rounded-md bg-surface-secondary ${size === 48 ? "size-12" : "size-10"}`}
    >
      <Pictogram name={kindPictogram(kind)} size={size === 48 ? 32 : 24} color="foreground" />
    </View>
  );
}
