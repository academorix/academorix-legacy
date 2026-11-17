import type { PackOffer } from "@academorix/api";
import { useBuyPack, useFamily, usePackCatalogue } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { Button, Spinner } from "heroui-native";
import { Ticket } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { HeroPoster } from "@/components/ui/hero-poster";
import { ProductLockup } from "@/components/ui/product-lockup";
import { QueryState, Screen } from "@/components/ui/screen";
import { Rise } from "@/components/ui/rise";
import { Card, Section } from "@/components/ui/section";
import { DisplayNum } from "@/components/ui/typography";
import { heroPressAnimation } from "@/components/ui/press";
import { useReducedMotion } from "@/lib/motion";
import * as Haptics from "@/lib/haptics";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { memberText } from "@/lib/member-text";
import { useToast } from "@/lib/toast";

/*
 * Spec 058 E.25 — Plans & packs: the session packs the academy sells today (price, credits,
 * validity, which sessions they pay for, the cancellation rule), bought for one child. Buying
 * raises the order's invoice and opens the split-payment sheet (`pay-split`); the credits land
 * in the wallet once it is paid — the server decides price, validity and eligibility.
 * A poster opens the screen, the packs rise in order, the price is plain integer money (never
 * animated) and the "Pay by Academorix" lockup closes it. One accent action: with a single pack
 * its Buy is the accent; with several, each Buy is secondary so none outranks the others.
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
      <QueryState query={q} title={t("mobile.queryState.title.packs")}>
        {(c) => (
          <Screen onRefresh={() => Promise.all([q.refetch(), family.refetch()])}>
            <HeroPoster
              testID="packs.poster"
              index={0}
              eyebrow={t("mobile.packs.section")}
              title={t("mobile.packs.title")}
            />
            {c.packs.length === 0 ? (
              <Empty
                illustration="empty-inbox"
                title={t("mobile.packs.empty")}
                description={t("mobile.packs.emptyHint")}
                actionLabel={t("mobile.queryState.back")}
                actionTestID="packs.emptyBack"
                onAction={() => (router.canGoBack() ? router.back() : router.replace("/"))}
              />
            ) : (
              <>
                {children.length > 1 ? (
                  <ChoiceGroup label={t("mobile.packs.forWho")}>
                    {children.map((k) => (
                      <ChoiceChip
                        key={k.id}
                        label={memberText(k.name)}
                        selected={child === k.id}
                        onPress={() => setChildId(k.id)}
                      />
                    ))}
                  </ChoiceGroup>
                ) : null}
                {!child && !family.isPending ? (
                  <View testID="packs.noChild" className="gap-2 px-1">
                    <Text className="font-body text-sm text-muted">
                      {family.isError
                        ? t("mobile.studio.state.packsFamilyFailed")
                        : t("mobile.studio.state.packsNoChild")}
                    </Text>
                    {family.isError ? (
                      <Button
                        testID="packs.family.retry"
                        size="sm"
                        variant="secondary"
                        className="min-h-11 self-start"
                        accessibilityLabel={t("mobile.queryState.retry")}
                        onPress={() => void family.refetch()}
                      >
                        <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
                      </Button>
                    ) : null}
                  </View>
                ) : null}
                <Section title={t("mobile.packs.section")}>
                  {c.packs.map((p, i) => (
                    <Rise key={p.id} index={i + 1}>
                      <PackCard pack={p} athleteId={child} only={c.packs.length === 1} />
                    </Rise>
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
                <ProductLockup product="pay" testID="packs.lockup" />
              </>
            )}
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function PackCard({
  pack,
  athleteId,
  only,
}: {
  pack: PackOffer;
  athleteId: string | null;
  only: boolean;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const { toast } = useToast();
  const buy = useBuyPack();
  const online = useIsOnline();
  const price = formatMoney(money(pack.priceMinor, pack.currency));
  return (
    <Card className="mb-3 gap-3">
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
          <Icon as={Ticket} size={18} color="muted" />
        </View>
        <Text className="flex-1 font-heading-semibold text-base text-foreground">
          {memberText(pack.name)}
        </Text>
        <DisplayNum testID={`packs.price.${pack.id}`} className="text-2xl">
          {price}
        </DisplayNum>
      </View>
      {pack.description ? (
        <Text className="font-body text-sm text-muted">{memberText(pack.description)}</Text>
      ) : null}
      <Text className="font-body text-sm text-foreground">
        {t("mobile.packs.credits", { count: pack.credits, days: pack.validityDays })}
      </Text>
      <Text className="font-body text-xs text-muted">{eligibilityLine(t, pack)}</Text>
      <Button
        testID={`packs.buy.${pack.id}`}
        size="md"
        className="min-h-11"
        variant={only ? "primary" : "secondary"}
        animation={heroPressAnimation(reduced)}
        isDisabled={!athleteId || buy.isPending || !online}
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
        {buy.isPending ? only ? <ButtonSpinner /> : <Spinner size="sm" /> : null}
        <Button.Label>{t("mobile.packs.buy", { price })}</Button.Label>
      </Button>
      {!online ? (
        <Text testID={`packs.offline.${pack.id}`} className="font-body text-sm text-muted">
          {t("mobile.offline.payNeedsConnection")}
        </Text>
      ) : null}
    </Card>
  );
}
