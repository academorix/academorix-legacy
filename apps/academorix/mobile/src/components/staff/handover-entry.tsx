import { useFlag, useHandoverDraft, useHandovers } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight, ClipboardCheck } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";

import { waitingHandovers } from "./handover-model";

/**
 * Staff Today › Handover (ACA-1507; board console-recognition IdeaShiftHandoverPhone frames 1 and
 * 2): the handovers waiting for this person ("Omar handed over Pitch 1 at 17:30. Read it before
 * your first session.") and, while one of their shifts can be handed over, the row into the
 * hand-over screen. Shown only while the academy has the `workforce` module and the
 * `workforce.handover` flag on; the server decides everything else (whose shift, who reads).
 */
export function HandoverEntry({ index = 0 }: { index?: number }) {
  const on = useFlag("workforce.handover") === true;
  const moduleOn = useModuleOn("workforce");
  if (!on || !moduleOn) return null;
  return <HandoverEntryOn index={index} />;
}

function HandoverEntryOn({ index }: { index: number }) {
  const { t } = useI18n();
  const inbox = useHandovers({ box: "inbox" });
  const draft = useHandoverDraft();
  const waiting = waitingHandovers(inbox.data?.items ?? []);
  const shift = draft.data?.shift ?? null;
  if (waiting.length === 0 && !shift) return null;
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.handover.section")}>
        <View className="gap-2" testID="staffToday.handover">
          {waiting.map((h) => {
            const place = h.venueName ?? t("mobile.staff.handover.theVenue");
            const at = time(h.createdAt);
            const title = h.fromName
              ? t("mobile.staff.handover.waitingTitle", { name: h.fromName, place, time: at })
              : t("mobile.staff.handover.waitingTitleNoName", { place, time: at });
            return (
              <StripeRow
                key={h.id}
                testID={`staffToday.handover.waiting.${h.id}`}
                stripe={false}
                leading={<Icon as={ClipboardCheck} size={20} color="foreground" />}
                title={title}
                subtitle={t("mobile.staff.handover.readFirst")}
                subtitleLines={2}
                titleBold
                trailing={<Pill label={t("mobile.staff.handover.toRead")} tone="warning" />}
                onPress={() =>
                  router.push({ pathname: "/staff/handover-read/[id]", params: { id: h.id } })
                }
                accessibilityHint={t("mobile.staff.handover.openHint")}
              />
            );
          })}
          {shift ? (
            <StripeRow
              testID="staffToday.handover.handOver"
              stripe={false}
              leading={<Icon as={ClipboardCheck} size={20} color="muted" />}
              title={t("mobile.staff.handover.handOverRow", {
                place: shift.venueName ?? t("mobile.staff.handover.theVenue"),
              })}
              subtitle={t("mobile.staff.handover.endsAt", { time: time(shift.endsAt) })}
              trailing={<Icon as={ChevronRight} size={18} color="muted" mirror />}
              onPress={() => router.push("/staff/handover")}
              accessibilityHint={t("mobile.staff.handover.handOverHint")}
            />
          ) : null}
        </View>
      </Section>
    </Rise>
  );
}
