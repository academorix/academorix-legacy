/*
 * The receipt after a safeguarding concern is sent. The person who raised it can never read the case
 * back: this screen holds the reference (a code that is shown, so `CodeDisplay`, calm) and where it
 * went, nothing of what was written. The success tick is the only motion. When the academy has no
 * safeguarding lead yet the screen says so plainly and repeats the emergency line.
 */
import type { ConcernReceipt as Receipt } from "@academorix/api";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Lock } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

export function ConcernReceipt({ receipt: r }: { receipt: Receipt }) {
  const { t } = useI18n();
  return (
    <ScrollView
      {...verticalScrollProps()}
      testID="concern.receipt"
      contentContainerClassName="items-center gap-5 px-6 pb-10 pt-10"
    >
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLabel={
          r.noLead
            ? t("mobile.safety.concern.receiptNoLeadA11y", { reference: r.reference })
            : t("mobile.safety.concern.receiptA11y", {
                reference: r.reference,
                routedTo: r.routedTo,
              })
        }
        className="items-center gap-3"
      >
        <SuccessTick size={72} label={t("mobile.safety.concern.sent")} />
        <Title className="text-center">{t("mobile.safety.concern.sent")}</Title>
      </View>
      <View className="w-full items-center gap-3 rounded-lg border border-border bg-surface p-5">
        <Eyebrow>{t("mobile.safety.concern.caseReference")}</Eyebrow>
        {/* The reference is shown as a code; it never goes into a test id. One selectable piece, so it can be copied whole. */}
        <CodeDisplay
          calm
          asOne
          code={r.reference}
          label={t("mobile.safety.concern.caseReference")}
          testID="concern.reference"
        />
        {r.noLead ? null : (
          <Text className="text-center font-body text-sm text-muted">
            {t("mobile.safety.concern.routedTo", { routedTo: r.routedTo })}
          </Text>
        )}
      </View>
      {r.noLead ? (
        <View
          testID="concern.noLead"
          accessibilityRole="alert"
          className="w-full gap-2 rounded-lg border border-border bg-surface p-4"
        >
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.safety.concern.noLeadTitle")}
          </Text>
          <Text className="font-body text-sm text-foreground">
            {r.ownerTold
              ? t("mobile.safety.concern.noLeadOwnerTold")
              : t("mobile.safety.concern.noLeadOwnerNotTold")}
          </Text>
          <Text className="font-body text-sm text-foreground">
            {t("mobile.safety.concern.immediateRisk")}
          </Text>
        </View>
      ) : null}
      <View className="w-full flex-row gap-3 rounded-lg border border-border bg-surface p-4">
        <Icon as={Lock} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-foreground">
          {t("mobile.safety.concern.protect")}
        </Text>
      </View>
      <Button
        testID="concern.done"
        size="lg"
        className="w-full"
        accessibilityLabel={t("mobile.safety.concern.done")}
        onPress={() => router.back()}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.safety.concern.done")}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
