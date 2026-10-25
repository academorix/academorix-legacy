import { useFamilyEnrollment } from "@academorix/api/react";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { AlertTriangle, ChevronRight, ClipboardList } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Eyebrow } from "@/components/ui/typography";
import { useT } from "@/lib/i18n";

import { countdownLabel } from "./offer-card";

/**
 * Family home entry to "Places & waitlists": loud when an offer waits for an answer (with the
 * time left), quiet with the waitlist position otherwise, and a plain "Request a place" link
 * when nothing is pending.
 */
export function EnrollmentEntry() {
  const t = useT();
  const q = useFamilyEnrollment();
  const d = q.data;
  if (!d) return null;
  const open = d.offers.filter((o) => o.state === "sent" && o.can.respond);
  const waiting = d.waitlist.filter((w) => w.status === "waiting");
  const first = open[0];
  const title = first
    ? t("mobile.enrollment.entry.offerTitle", { name: first.child.firstName })
    : waiting[0]
      ? t("mobile.enrollment.entry.waitlistTitle", {
          name: waiting[0].childName.split(" ")[0] ?? waiting[0].childName,
          position: waiting[0].position,
          team: waiting[0].teamName,
        })
      : t("mobile.enrollment.entry.requestTitle");
  const detail = first
    ? t("mobile.enrollment.entry.offerDetail", {
        team: first.teamName,
        left: first.countdown ? countdownLabel(t, first.countdown) : "",
      })
    : waiting.length
      ? t("mobile.enrollment.entry.waitingDetail")
      : t("mobile.enrollment.entry.requestDetail");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={() => router.push(first ? `/enrollment/offer/${first.id}` : "/enrollment")}
      className={`flex-row items-center gap-3 rounded-md border p-4 ${first ? "border-warning bg-warning-soft" : "border-border bg-surface"}`}
    >
      <View className="size-11 items-center justify-center rounded-md bg-surface-secondary">
        <Icon
          as={first ? AlertTriangle : ClipboardList}
          size={20}
          color={first ? "warning-soft-foreground" : "foreground"}
        />
      </View>
      <View className="flex-1 gap-0.5">
        <Eyebrow>
          {first ? t("mobile.enrollment.entry.answerNeeded") : t("mobile.enrollment.entry.eyebrow")}
        </Eyebrow>
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        <Text className="font-body text-sm text-muted">{detail}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={20} color="muted" />
    </PressableFeedback>
  );
}
