/*
 * One group of people in the emergency roll-call (needs help, not delivered, has not answered, is
 * safe, reached another way; ACA-2251 added the not delivered and reached groups): a face,
 * name, role, when and what they said, and an icon plus word for the state, so colour is never the
 * only signal. Staff show the approved official photo; guardians their drawn avatar; athletes their
 * character (the `Face` kit). Calm: no motion, the live poll just updates the rows.
 */
import { avatarRoleFor, type EmergencyRecipient } from "@academorix/domain";
import { BellOff, CircleCheck, Clock, LifeBuoy, PhoneCall } from "lucide-react-native";
import { Text, View } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { Icon } from "@/src/components/ui/icon";
import { Face } from "@/src/components/ui/staff-avatar";
import { time } from "@/src/functions/format.function";
import { memberText } from "@/src/functions/member-text.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const ROLE: Record<EmergencyRecipient["role"], AcademorixMessageKey> = {
  guardian: "mobile.safety.rollCall.role.guardian",
  staff: "mobile.safety.rollCall.role.staff",
  athlete: "mobile.safety.rollCall.role.athlete",
};

export type RollCallGroup = "help" | "pending" | "safe" | "undelivered" | "reached";

export function RollCallPeople({
  people,
  kind,
}: {
  people: readonly EmergencyRecipient[];
  kind: RollCallGroup;
}) {
  const { t } = useI18n();
  return (
    <View
      testID={`rollCall.group.${kind}`}
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      {people.map((p, i) => {
        const { firstName, lastName } = splitName(p.name);
        const status =
          kind === "undelivered"
            ? t("mobile.safety.rollCall.statusNotDelivered", {
                reason: t(
                  p.deliveryReason === "no_device"
                    ? "mobile.safety.rollCall.reasonNoDevice"
                    : "mobile.safety.rollCall.reasonFailed",
                ),
              })
            : t(
                kind === "help"
                  ? "mobile.safety.rollCall.statusHelp"
                  : kind === "safe"
                    ? "mobile.safety.rollCall.statusSafe"
                    : kind === "reached"
                      ? "mobile.safety.rollCall.statusReached"
                      : "mobile.safety.rollCall.statusPending",
              );
        const role = avatarRoleFor(p.role);
        return (
          <View
            key={p.userId}
            testID={`rollCall.person.${p.userId}`}
            accessible
            accessibilityLabel={t("mobile.safety.rollCall.personA11y", {
              name: p.name,
              role: t(ROLE[p.role]),
              status,
              hasTime: p.ack ? "yes" : "no",
              time: p.ack ? time(p.ack.at) : "",
              hasNote: p.ack?.note ? "yes" : "no",
              note: p.ack?.note ?? "",
            })}
            className={`min-h-14 flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""} ${kind === "help" ? "bg-danger-soft" : ""}`}
          >
            <Face
              kind={p.role === "staff" ? "staff" : p.role === "athlete" ? "athlete" : "guardian"}
              userId={p.userId}
              role={role}
              size="sm"
              firstName={firstName}
              lastName={lastName}
              seed={p.userId}
            />
            <View className="min-w-0 flex-1">
              <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
                {p.name}
              </Text>
              <Text className="font-body text-xs text-muted">
                {t(ROLE[p.role])}
                {kind === "undelivered" || kind === "reached" ? ` · ${status}` : ""}
                {p.ack ? ` · ${time(p.ack.at)}` : ""}
                {p.ack?.note ? ` · “${memberText(p.ack.note)}”` : ""}
              </Text>
            </View>
            <View className="items-center gap-0.5">
              <Icon
                as={
                  kind === "help"
                    ? LifeBuoy
                    : kind === "safe"
                      ? CircleCheck
                      : kind === "undelivered"
                        ? BellOff
                        : kind === "reached"
                          ? PhoneCall
                          : Clock
                }
                size={18}
                color={
                  kind === "help"
                    ? "danger-soft-foreground"
                    : kind === "safe"
                      ? "success-soft-foreground"
                      : kind === "undelivered"
                        ? "warning-soft-foreground"
                        : "muted"
                }
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}
