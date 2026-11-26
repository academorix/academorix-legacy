/*
 * One group of people in the emergency roll-call (needs help, has not answered, is safe): a face,
 * name, role, when and what they said, and an icon plus word for the state, so colour is never the
 * only signal. Staff show the approved official photo; guardians their drawn avatar; athletes their
 * character (the `Face` kit). Calm: no motion, the live poll just updates the rows.
 */
import { avatarRoleFor, type EmergencyRecipient } from "@academorix/domain";
import { CircleCheck, Clock, LifeBuoy } from "lucide-react-native";
import { Text, View } from "react-native";

import { splitName } from "@/components/safety/labels";
import { Icon } from "@/components/ui/icon";
import { Face } from "@/components/ui/staff-avatar";
import { time } from "@/lib/format";
import { memberText } from "@/lib/member-text";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const ROLE: Record<EmergencyRecipient["role"], AcademorixMessageKey> = {
  guardian: "mobile.safety.rollCall.role.guardian",
  staff: "mobile.safety.rollCall.role.staff",
  athlete: "mobile.safety.rollCall.role.athlete",
};

export type RollCallGroup = "help" | "pending" | "safe";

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
        const status = t(
          kind === "help"
            ? "mobile.safety.rollCall.statusHelp"
            : kind === "safe"
              ? "mobile.safety.rollCall.statusSafe"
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
                {p.ack ? ` · ${time(p.ack.at)}` : ""}
                {p.ack?.note ? ` · “${memberText(p.ack.note)}”` : ""}
              </Text>
            </View>
            <View className="items-center gap-0.5">
              <Icon
                as={kind === "help" ? LifeBuoy : kind === "safe" ? CircleCheck : Clock}
                size={18}
                color={
                  kind === "help"
                    ? "danger-soft-foreground"
                    : kind === "safe"
                      ? "success-soft-foreground"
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
