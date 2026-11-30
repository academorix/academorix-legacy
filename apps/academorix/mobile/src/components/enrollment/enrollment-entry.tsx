import { isApiError, isNotAvailable } from "@academorix/api";
import { useFamilyEnrollment } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { AlertTriangle, ChevronRight, ClipboardList, CloudOff } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";

/**
 * Family home entry to "Places & waitlists": loud when an offer waits for an answer (with the
 * time left), quiet with the waitlist position otherwise, and a plain "Request a place" link
 * when nothing is pending. Words from the catalogue; the card gives the same press feedback as
 * every other pressable card. Nothing while the `enrollment` module is off: the server refuses
 * the read then (ACA-2583).
 */
export function EnrollmentEntry() {
  return useModuleOn("enrollment") ? <Entry /> : null;
}

function Entry() {
  const { t } = useI18n();
  const q = useFamilyEnrollment();
  const d = q.data;
  // A failed read gets one quiet line with Try again (a switched-off module or a refusal stays hidden).
  if (!d && q.isError && !isNotAvailable(q.error) && !isApiError(q.error, "permission_denied"))
    return (
      <PressableScale
        testID="enrollment.entry.retry"
        accessibilityRole="button"
        accessibilityLabel={`${t("mobile.queryState.title.enrollment")}. ${t("mobile.queryState.retry")}`}
        onPress={() => void q.refetch()}
        className="min-h-11 flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
      >
        <Icon as={CloudOff} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          {t("mobile.queryState.title.enrollment")}
        </Text>
        <Text className="font-body-semibold text-sm text-link">{t("mobile.queryState.retry")}</Text>
      </PressableScale>
    );
  if (!d) return null;
  const open = d.offers.filter((o) => o.state === "sent" && o.can.respond);
  const waiting = d.waitlist.filter((w) => w.status === "waiting");
  const first = open[0];
  const firstWaiting = waiting[0];
  const title = first
    ? t("mobile.enrollment.entry.offerTitle", { name: first.child.firstName })
    : firstWaiting
      ? t("mobile.enrollment.entry.waitlistTitle", {
          name: firstWaiting.childName.split(" ")[0] ?? firstWaiting.childName,
          position: firstWaiting.position ?? 0,
          team: firstWaiting.teamName,
        })
      : t("mobile.enrollment.requestPlace");
  const detail = first
    ? t("mobile.enrollment.entry.offerDetail", {
        team: first.teamName,
        left: first.countdown?.label ?? "",
      })
    : waiting.length
      ? t("mobile.enrollment.entry.waitlistDetail")
      : t("mobile.enrollment.entry.requestDetail");
  return (
    <PressableScale
      testID="enrollment.entry"
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={() => {
        void Haptics.selectionAsync();
        router.push(first ? `/enrollment/offer/${first.id}` : "/enrollment");
      }}
      className={`min-h-11 flex-row items-center gap-3 rounded-md border p-4 ${first ? "border-warning bg-warning-soft" : "border-border bg-surface"}`}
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
          {first ? t("mobile.enrollment.entry.answerNeeded") : t("mobile.header.enrollment")}
        </Eyebrow>
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        <Text className="font-body text-sm text-muted">{detail}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={20} color="muted" />
    </PressableScale>
  );
}
