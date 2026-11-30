import type { ArrivalRow } from "@academorix/api";
import type { ArrivalState } from "@academorix/domain";
import { View } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { canCheckIn, deskRowPhoto, tileState } from "@/src/functions/desk-board.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf } from "@/src/functions/programme.function";

const TONE: Record<ArrivalState, Tone> = {
  expected: "neutral",
  not_coming: "neutral",
  arrived: "info",
  checked_in: "success",
  in_session: "success",
  done: "warning",
  picked_up: "neutral",
};

const STATE_LABEL: Record<ArrivalState, AcademorixMessageKey> = {
  expected: "mobile.frontDesk.state.expected",
  not_coming: "mobile.frontDesk.state.notComing",
  arrived: "mobile.frontDesk.state.arrived",
  checked_in: "mobile.frontDesk.state.checkedIn",
  in_session: "mobile.frontDesk.state.inSession",
  done: "mobile.frontDesk.state.done",
  picked_up: "mobile.frontDesk.state.pickedUp",
};

/**
 * One athlete on the desk board: the session's programme stripe, their drawn character on the kit
 * tile (a photo only with the photo consent the server states, kept in memory only), the name, and the state in a word. While the
 * athlete can still be checked in the whole row is the one target (88 pt at least, `DESK_TILE_MIN`); once checked
 * in, or while a check-in waits in the queue, it is a quiet row. A medical alert is a flag in a
 * word and an icon, never the detail. `width` sets the grid column.
 */
export function DeskArrivalRow({
  a,
  sportKey,
  width,
  queued,
  busy = false,
  offline = false,
  onPress,
}: {
  a: ArrivalRow;
  /** The session's sport, for the stripe and the kit the athlete wears. */
  sportKey: string;
  /** The grid column's width in points; omit for a full-width row. */
  width?: number;
  /** A check-in for this athlete is waiting in the offline queue. */
  queued: boolean;
  /** A check-in is being sent right now (the online roster). */
  busy?: boolean;
  /** No connection: a check-in that is not queued cannot be sent, so the row is not a target. */
  offline?: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const state = tileState(a.state, queued);
  const can = canCheckIn(a.state, queued) && !busy && !offline;
  const { firstName, lastName } = splitName(a.name);
  const label = [
    a.name,
    t(STATE_LABEL[state]),
    queued ? t("mobile.desk.board.queuedTile") : null,
    a.hasMedicalAlert ? t("mobile.desk.board.medicalFlag") : null,
  ]
    .filter(Boolean)
    .join(", ");
  const trailing = (
    <View className="items-end gap-1.5">
      <Pill label={t(STATE_LABEL[state])} tone={TONE[state]} />
      {queued ? <Pill label={t("mobile.desk.board.queuedTile")} tone="warning" /> : null}
      {a.hasMedicalAlert ? <Pill label={t("mobile.desk.board.medicalFlag")} tone="danger" /> : null}
    </View>
  );
  return (
    <View
      style={width ? { width } : undefined}
      // A row that cannot be tapped reads as one line: name, state, flags.
      {...(can ? {} : { accessible: true, accessibilityLabel: label })}
    >
      <StripeRow
        testID={`desk.tile.${a.athleteId}`}
        programme={programmeOf(sportKey)}
        title={a.name}
        leading={
          <Face
            kind="athlete"
            size="base"
            firstName={firstName}
            lastName={lastName}
            seed={a.athleteId}
            sportKey={sportKey}
            photoUrl={deskRowPhoto(a)}
            photoCachePolicy="memory"
          />
        }
        trailing={trailing}
        className="min-h-[88px] justify-center"
        {...(can
          ? {
              onPress,
              accessibilityLabel: t("mobile.frontDesk.checkInLabel", { name: a.name }),
              accessibilityHint: label,
            }
          : {})}
      />
    </View>
  );
}
