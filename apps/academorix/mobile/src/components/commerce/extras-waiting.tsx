import { useMyExtras } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight, Ticket } from "lucide-react-native";
import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * Spec 058 E.25 — the wallet's extra sessions: the ones waiting for the paying parent's
 * agreement (each opens the authorization sheet), and recent ones with their status in words.
 * Plus the way to buy more sessions (Plans & packs). Renders the packs link even with no extras.
 * Each extra is a stripe row (the academy accent: the server names no programme for an extra) with
 * the price as plain integer money and its status as a pill with words.
 */

const STATUS_KEY: Record<string, AcademorixMessageKey> = {
  pending_authorization: "mobile.extras.status.pendingAuthorization",
  pending_review: "mobile.extras.status.pendingReview",
  invoiced: "mobile.extras.status.invoiced",
  charged: "mobile.extras.status.charged",
  waived: "mobile.extras.status.waived",
  blocked: "mobile.extras.status.blocked",
  voided: "mobile.extras.status.voided",
};

export function ExtrasWaiting() {
  const { t } = useI18n();
  const q = useMyExtras();
  const extras = q.data ?? [];
  return (
    <Section title={t("mobile.extras.section")}>
      {extras.slice(0, 10).map((x) => {
        const status = t(STATUS_KEY[x.status] ?? "mobile.extras.status.pendingReview");
        const actionable = x.needsAuthorization || !!x.invoiceId;
        const price = x.amount ? formatMoney(x.amount) : t("mobile.extras.priceLater");
        return (
          <StripeRow
            key={x.id}
            testID={`extras.row.${x.id}`}
            title={`${x.athleteName} · ${shortDate(x.attendedOn)}`}
            subtitle={price}
            trailing={
              <View className="flex-row items-center gap-1">
                <Pill label={status} tone={x.needsAuthorization ? "warning" : "neutral"} />
                {actionable ? <Icon as={ChevronRight} mirror size={16} color="muted" /> : null}
              </View>
            }
            accessibilityLabel={t("mobile.extras.rowA11y", {
              name: x.athleteName,
              date: shortDate(x.attendedOn),
              status,
            })}
            {...(actionable
              ? {
                  onPress: () =>
                    x.needsAuthorization
                      ? router.push({ pathname: "/extras/[id]", params: { id: x.id } })
                      : x.invoiceId
                        ? router.push({ pathname: "/invoices/[id]", params: { id: x.invoiceId } })
                        : undefined,
                }
              : {})}
          />
        );
      })}
      <PressableFeedback
        testID="extras.buyPacks"
        accessibilityRole="button"
        accessibilityLabel={t("mobile.extras.buyPacks")}
        onPress={() => router.push("/packs")}
        className="min-h-11 flex-row items-center gap-3 overflow-hidden rounded-lg border border-border bg-surface px-4 py-3"
      >
        <PressableFeedback.Highlight />
        <Icon as={Ticket} size={18} color="foreground" />
        <Text className="flex-1 font-body-semibold text-sm text-foreground">
          {t("mobile.extras.buyPacks")}
        </Text>
        <Icon as={ChevronRight} mirror size={16} color="muted" />
      </PressableFeedback>
    </Section>
  );
}
