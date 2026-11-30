import type { ReceptionSession } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { Text, useWindowDimensions, View } from "react-native";

import { DeskArrivalRow } from "@/src/components/front-desk/desk-arrival-row";
import { Empty } from "@/src/components/ui/empty";
import { Section } from "@/src/components/ui/section";
import { deskColumns } from "@/src/functions/desk-board.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Today's athletes for one session as a grid of rows (3 columns on a tablet, 2 on a large phone,
 * 1 on a phone; each at least 88 pt). A tap checks the athlete in through the offline queue, so
 * the row turns "checked in" at once; `queued` says which are waiting to be sent.
 */
export function DeskSessionGrid({
  session: s,
  queued,
  onCheckIn,
}: {
  session: ReceptionSession;
  queued: ReadonlySet<string>;
  onCheckIn: (athleteIds: Id<"athlete">[]) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const gap = 12;
  const columns = deskColumns(width);
  // The screen's own padding is 16 on each side.
  const tileWidth = Math.floor((width - 32 - gap * (columns - 1)) / columns);
  return (
    <Section title={`${s.title} · ${s.teamName}`}>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.frontDesk.counts", {
          here: s.counts.here,
          expected: s.counts.expected,
          notComing: s.counts.notComing,
        })}
      </Text>
      {s.arrivals.length === 0 ? (
        <Empty
          compact
          pictogram="athlete"
          testID="desk.grid.empty"
          title={t("mobile.desk.state.noArrivalsTitle")}
          description={t("mobile.desk.state.noArrivalsDescription")}
        />
      ) : null}
      <View className="flex-row flex-wrap" style={{ gap }} testID="desk.grid">
        {s.arrivals.map((a) => (
          <DeskArrivalRow
            key={a.athleteId}
            a={a}
            sportKey={s.sportKey}
            width={tileWidth}
            queued={queued.has(a.athleteId)}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              void onCheckIn([a.athleteId]);
            }}
          />
        ))}
      </View>
    </Section>
  );
}
