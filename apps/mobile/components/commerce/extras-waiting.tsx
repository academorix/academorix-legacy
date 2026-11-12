import { useMyExtras } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight, Ticket } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

/*
 * Spec 058 E.25 — the wallet's extra sessions: the ones waiting for the paying parent's
 * agreement (each opens the authorization sheet), and recent ones with their status in words.
 * Plus the way to buy more sessions (Plans & packs). Renders the packs link even with no extras.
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
      {extras.length ? (
        <Card className="gap-0 p-0">
          {extras.slice(0, 10).map((x, i) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.extras.rowA11y", {
                name: x.athleteName,
                date: shortDate(x.attendedOn),
                status: t(STATUS_KEY[x.status] ?? "mobile.extras.status.pendingReview"),
              })}
              disabled={!x.needsAuthorization && !x.invoiceId}
              onPress={() =>
                x.needsAuthorization
                  ? router.push({ pathname: "/extras/[id]", params: { id: x.id } })
                  : x.invoiceId
                    ? router.push({ pathname: "/invoices/[id]", params: { id: x.invoiceId } })
                    : undefined
              }
              className={`flex-row items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <View className="flex-1 gap-0.5">
                <Text className="font-body-semibold text-sm text-foreground">
                  {x.athleteName} · {shortDate(x.attendedOn)}
                </Text>
                <Text className="font-body text-xs text-muted">
                  {x.amount ? formatMoney(x.amount) : t("mobile.extras.priceLater")}
                </Text>
              </View>
              <Pill
                label={t(STATUS_KEY[x.status] ?? "mobile.extras.status.pendingReview")}
                tone={x.needsAuthorization ? "warning" : "neutral"}
              />
              {x.needsAuthorization || x.invoiceId ? (
                <Icon as={ChevronRight} mirror size={16} color="muted" />
              ) : null}
            </Pressable>
          ))}
        </Card>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("mobile.extras.buyPacks")}
        onPress={() => router.push("/packs")}
        className="mt-3 flex-row items-center gap-3 rounded-2xl bg-surface px-4 py-3"
      >
        <Icon as={Ticket} size={18} color="foreground" />
        <Text className="flex-1 font-body-semibold text-sm text-foreground">
          {t("mobile.extras.buyPacks")}
        </Text>
        <Icon as={ChevronRight} mirror size={16} color="muted" />
      </Pressable>
    </Section>
  );
}
