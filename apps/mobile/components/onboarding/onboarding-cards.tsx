import { useOnboardingSummary, useSampleData } from "@academorix/api/react";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { Button, ListGroup } from "heroui-native";
import { FlaskConical, Monitor, ShieldCheck } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { consoleUrl } from "@/lib/console-url";
import { useI18n } from "@/lib/i18n";

/*
 * Onboarding entries on the app (spec 045):
 *   SampleDataBanner         "You're looking at sample data" while the academy has some (11.4);
 *                            removal is an owner action in the console.
 *   AcademySetupCard         an owner: the academy setup's progress, read-only, "Continue in the
 *                            console" (4.7, 5.7) — the essentials wizard never runs on the app.
 *   PersonalSetupRow         the personal journey's resume entry and the security reminder (2.7,
 *                            3.6), for the Settings screen.
 */

export function SampleDataBanner() {
  const { t } = useI18n();
  const sample = useSampleData();
  if (sample.data?.status !== "loaded") return null;
  return (
    <View
      className="flex-row items-center gap-3 rounded-lg bg-warning-soft px-4 py-3"
      accessible
      accessibilityRole="text"
      accessibilityLabel={t("mobile.onb.banner.text")}
    >
      <Icon as={FlaskConical} size={18} color="warning" />
      <View className="flex-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.onb.banner.text")}
        </Text>
        <Text className="font-body text-xs text-muted">{t("mobile.onb.banner.hint")}</Text>
      </View>
    </View>
  );
}

export function AcademySetupCard() {
  const { t } = useI18n();
  const summary = useOnboardingSummary();
  const a = summary.data?.academy;
  if (!a || a.status === "complete") return null;
  const url = consoleUrl("/onboarding/academy");
  return (
    <View className="gap-3 rounded-lg border border-separator bg-surface p-4">
      <View className="flex-row items-center gap-2">
        <Icon as={Monitor} size={20} color="accent" />
        <Text className="flex-1 font-body-semibold text-base text-foreground">
          {a.status === "not_started"
            ? t("mobile.onb.academy.title")
            : t("mobile.onb.academy.continueTitle")}
        </Text>
        <Pill
          label={t("mobile.onb.academy.progress", { done: a.done, total: a.total })}
          tone="neutral"
        />
      </View>
      <View
        className="h-1 overflow-hidden rounded-full bg-surface-secondary"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View
          className="h-full rounded-full bg-accent"
          style={{ width: `${(a.done / Math.max(1, a.total)) * 100}%` }}
        />
      </View>
      <Text className="font-body text-sm text-muted">{t("mobile.onb.academy.body")}</Text>
      {url ? (
        <Button variant="secondary" onPress={() => void Linking.openURL(url)}>
          <Button.Label className="font-body-semibold">{t("mobile.onb.academy.open")}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}

export function PersonalSetupRow() {
  const { t } = useI18n();
  const summary = useOnboardingSummary();
  const p = summary.data?.personal;
  if (!p) return null;
  const open = p.status !== "complete";
  if (!open && !p.securityReminder) return null;
  return (
    <ListGroup className="rounded-md">
      {open ? (
        <ListGroup.Item
          accessibilityRole="button"
          accessibilityLabel={t("mobile.onb.resume.title")}
          accessibilityHint={t("mobile.onb.resume.progress", { done: p.done, total: p.total })}
          onPress={() => router.push("/onboarding")}
        >
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.onb.resume.title")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {p.runId
                ? t("mobile.onb.resume.progress", { done: p.done, total: p.total })
                : t("mobile.onb.resume.start")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix />
        </ListGroup.Item>
      ) : null}
      {p.securityReminder ? (
        <ListGroup.Item
          accessibilityRole="button"
          accessibilityLabel={`${t("mobile.onb.resume.security")}. ${t("mobile.onb.resume.securityHint")}`}
          onPress={() => router.push("/security/passkeys")}
        >
          <ListGroup.ItemPrefix>
            <Icon as={ShieldCheck} size={20} color="warning" />
          </ListGroup.ItemPrefix>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.onb.resume.security")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {t("mobile.onb.resume.securityHint")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix />
        </ListGroup.Item>
      ) : null}
    </ListGroup>
  );
}
