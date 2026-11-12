import type { PackOffer } from "@academorix/api";
import { useBuyPack, useFamily, usePackCatalogue } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { Ticket } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Spec 058 E.25 — Plans & packs: the session packs the academy sells today (price, credits,
 * validity, which sessions they pay for, the cancellation rule), bought for one child. Buying
 * raises the order's invoice and opens the split-payment sheet (`pay-split`); the credits land
 * in the wallet once it is paid — the server decides price, validity and eligibility.
 */

type T = ReturnType<typeof useI18n>["t"];

const WEEKDAY_KEYS = [
  "mobile.packs.day.sun",
  "mobile.packs.day.mon",
  "mobile.packs.day.tue",
  "mobile.packs.day.wed",
  "mobile.packs.day.thu",
  "mobile.packs.day.fri",
  "mobile.packs.day.sat",
] as const;

/** Which sessions a pack pays for, in plain words. */
function eligibilityLine(t: T, p: PackOffer): string {
  const e = p.eligibility;
  const parts: string[] = [];
  if (e.kinds.length) parts.push(e.kinds.join(", "));
  if (e.minAge !== null || e.maxAge !== null)
    parts.push(
      e.minAge !== null && e.maxAge !== null
        ? t("mobile.packs.ages", { min: e.minAge, max: e.maxAge })
        : e.minAge !== null
          ? t("mobile.packs.agesFrom", { min: e.minAge })
          : t("mobile.packs.agesTo", { max: e.maxAge ?? 0 }),
    );
  if (e.weekdays.length) parts.push(e.weekdays.map((d) => t(WEEKDAY_KEYS[d % 7]!)).join(" · "));
  if (e.limitedVenues) parts.push(t("mobile.packs.someVenues"));
  if (e.limitedCoaches) parts.push(t("mobile.packs.someCoaches"));
  return parts.length ? parts.join(" · ") : t("mobile.packs.anySession");
}

export default function PacksScreen() {
  const { t } = useI18n();
  const q = usePackCatalogue();
  const family = useFamily();
  const children = (family.data?.children ?? []).map((c) => ({
    id: c.athlete.id as string,
    name: c.athlete.firstName,
  }));
  const [childId, setChildId] = useState<string | null>(null);
  const child = childId ?? children[0]?.id ?? null;
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.packs.title") }} />
      <QueryState query={q}>
        {(c) => (
          <Screen onRefresh={() => Promise.all([q.refetch(), family.refetch()])}>
            {c.packs.length === 0 ? (
              <Empty
                illustration="empty-inbox"
                title={t("mobile.packs.empty")}
                description={t("mobile.packs.emptyHint")}
              />
            ) : (
              <>
                {children.length > 1 ? (
                  <ChoiceGroup label={t("mobile.packs.forWho")}>
                    {children.map((k) => (
                      <ChoiceChip
                        key={k.id}
                        label={k.name}
                        selected={child === k.id}
                        onPress={() => setChildId(k.id)}
                      />
                    ))}
                  </ChoiceGroup>
                ) : null}
                <Section title={t("mobile.packs.section")}>
                  {c.packs.map((p) => (
                    <PackCard key={p.id} pack={p} athleteId={child} />
                  ))}
                </Section>
                <Text className="px-1 font-body text-xs text-muted">
                  {t("mobile.packs.policy", {
                    hours: c.policy.cancelWindowHours,
                    late:
                      c.policy.lateCancel === "forfeit"
                        ? t("mobile.packs.late.forfeit")
                        : t("mobile.packs.late.release"),
                  })}
                </Text>
              </>
            )}
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function PackCard({ pack, athleteId }: { pack: PackOffer; athleteId: string | null }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const buy = useBuyPack();
  const price = formatMoney(money(pack.priceMinor, pack.currency));
  return (
    <Card className="mb-3 gap-3">
      <View className="flex-row items-center gap-3">
        <Icon as={Ticket} size={20} color="muted" />
        <Text className="flex-1 font-heading-semibold text-base text-foreground">{pack.name}</Text>
        <Pill label={price} tone="neutral" />
      </View>
      {pack.description ? (
        <Text className="font-body text-sm text-muted">{pack.description}</Text>
      ) : null}
      <Text className="font-body text-sm text-foreground">
        {t("mobile.packs.credits", { count: pack.credits, days: pack.validityDays })}
      </Text>
      <Text className="font-body text-xs text-muted">{eligibilityLine(t, pack)}</Text>
      <Button
        size="sm"
        variant="primary"
        isDisabled={!athleteId || buy.isPending}
        accessibilityLabel={t("mobile.packs.buyA11y", { name: pack.name, price })}
        onPress={() =>
          buy.mutate(
            { packId: pack.id, athleteId: athleteId! },
            {
              onSuccess: (r) => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                if (r.invoiceId)
                  router.push({ pathname: "/pay-split", params: { invoiceId: r.invoiceId } });
                else router.push({ pathname: "/pay-split", params: { orderId: r.orderId } });
              },
              onError: (e) => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                toast.show({
                  variant: "danger",
                  label: t("mobile.packs.failed"),
                  description: e instanceof Error ? e.message : undefined,
                });
              },
            },
          )
        }
      >
        <Button.Label>{t("mobile.packs.buy", { price })}</Button.Label>
      </Button>
    </Card>
  );
}
