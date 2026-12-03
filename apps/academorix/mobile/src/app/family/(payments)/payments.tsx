import { useFamily, useInvoices } from "@academorix/api/react";
import { router } from "expo-router";
import { CloudOff, CreditCard, History as HistoryIcon } from "lucide-react-native";
import { Skeleton } from "heroui-native";
import { Fragment, useState } from "react";
import { Text, View } from "react-native";

import { FilterSegment, filterToolbar } from "@/src/components/bottom-toolbar/bottom-toolbar";
import { CommerceShortcuts } from "@/src/components/commerce/shortcuts";
import { InvoiceRow } from "@/src/components/family/invoice-row";
import { MembershipCard } from "@/src/components/family/membership-card";
import { formatTotals, isPayable } from "@/src/components/family/money";
import { PaymentMethodRow } from "@/src/components/family/payment-method-row";
import { Pictogram } from "@/src/components/brand/pictogram";
import { Callout } from "@/src/components/safety/callout";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { AvatarGroup } from "@/src/components/ui/staff-avatar";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { primarySportKey } from "@/src/functions/sport-theme.function";
import { useCardPayments } from "@/src/components/stripe-provider/stripe-provider";

const HISTORY_LIMIT = 12;

/**
 * F5 — the Payments tab. A poster in the programme's tone opens it with what is due (plain integer
 * money, never animated) and the one accent action, "Open invoice"; with nothing due, the tone pool
 * and an "All paid up" card. Then memberships per child (payer vs read-only, D5), open invoices
 * grouped by child (never merged, D4), history and saved payment methods, and the "Pay by
 * Academorix" lockup once at the foot. Blocks arrive in order.
 */
export default function FamilyPayments() {
  const { t } = useI18n();
  const family = useFamily();
  const history = useInvoices();
  const online = useIsOnline();
  // Saved cards only mean something where the app can take card payments.
  const cardsReady = useCardPayments().state === "ready";
  // Invoice list filter (row 4.23): bottom toolbar on iOS, the SegmentedControl on Android.
  const [show, setShow] = useState<"all" | "open" | "history">("all");
  const options = [
    { value: "all" as const, label: t("mobile.family.payments.filter.all") },
    { value: "open" as const, label: t("mobile.family.payments.filter.open") },
    { value: "history" as const, label: t("mobile.family.payments.filter.history") },
  ];

  return (
    <QueryState query={family} title={t("mobile.queryState.title.payments")}>
      {(d) => {
        const nameOf = new Map(d.children.map((c) => [c.athlete.id, c.athlete.firstName]));
        const overdue = d.openInvoices.some((i) => i.status === "overdue");
        // The poster opens the overdue invoice first when there is one (its eyebrow says "due now").
        const nextDue = d.openInvoices.find((i) => i.status === "overdue") ?? d.openInvoices[0];
        const past = (history.data ?? []).filter((i) => !isPayable(i)).slice(0, HISTORY_LIMIT);
        const byChild = d.children
          .map((c) => ({
            child: c,
            invoices: d.openInvoices.filter((i) => i.athleteId === c.athlete.id),
          }))
          .filter((g) => g.invoices.length > 0);

        // The poster and the tone pool wear the one sport the children with open invoices share.
        const sportOf = new Map(
          d.children.map((c) => [c.athlete.id, primarySportKey(c.enrollments)]),
        );
        const dueSports = new Set(byChild.map((g) => sportOf.get(g.child.athlete.id) ?? ""));
        const tone = dueSports.size === 1 ? [...dueSports][0] || null : null;
        const total = formatTotals(d.openInvoices.map((i) => i.amountDue));
        return (
          <Screen
            testID="payments.content"
            onRefresh={() => Promise.all([family.refetch(), history.refetch()])}
          >
            {online ? null : (
              <Text
                testID="payments.stale"
                accessibilityLiveRegion="polite"
                className="px-1 font-body text-xs text-muted"
              >
                {t("mobile.offline.staleAmounts")}
              </Text>
            )}
            {nextDue ? null : <ToneGlow testID="payments.glow" programme={tone} />}
            {filterToolbar({
              title: t("mobile.family.payments.filterA11y"),
              options,
              value: show,
              onChange: setShow,
            })}
            <FilterSegment options={options} value={show} onChange={setShow} />
            {nextDue ? (
              <HeroPoster
                testID="payments.poster"
                index={0}
                programme={tone}
                eyebrow={t("mobile.family.payments.openCount", {
                  summary: overdue
                    ? t("mobile.family.payments.dueNow")
                    : t("mobile.family.payments.nextDue", { date: shortDate(nextDue.dueOn) }),
                  count: d.openInvoices.length,
                })}
                title={total}
                cutout={
                  <AvatarGroup
                    size="lg"
                    max={3}
                    people={byChild.map((g) => ({
                      id: g.child.athlete.id,
                      kind: "athlete" as const,
                      firstName: g.child.athlete.firstName,
                      lastName: g.child.athlete.lastName,
                      photoUrl: g.child.athlete.photoUrl,
                      seed: g.child.athlete.id,
                      avatar: g.child.athlete.avatar,
                      sportKey: sportOf.get(g.child.athlete.id),
                    }))}
                  />
                }
                action={{
                  label: t("mobile.payments.poster.open"),
                  accessibilityLabel: t("mobile.payments.poster.a11y", {
                    total,
                    number: nextDue.number,
                  }),
                  testID: "payments.poster.open",
                  onPress: () =>
                    router.push({ pathname: "/invoices/[id]", params: { id: nextDue.id } }),
                }}
              />
            ) : (
              <Rise index={0}>
                <Card className="gap-1">
                  <View className="flex-row items-center gap-3">
                    <Pictogram name="payment" size={32} color="success" />
                    <View className="flex-1">
                      <Text className="font-heading-semibold text-lg text-foreground">
                        {t("mobile.family.payments.allPaid")}
                      </Text>
                      <Text className="font-body text-sm text-muted">
                        {t("mobile.family.payments.nothingDue")}
                      </Text>
                    </View>
                  </View>
                </Card>
              </Rise>
            )}
            {overdue ? (
              <Callout
                testID="payments.overdue"
                tone="danger"
                title={t("mobile.family.payments.someOverdue")}
              >
                {t("mobile.payments.overdueBody")}
              </Callout>
            ) : null}

            <Rise index={1}>
              <CommerceShortcuts />
            </Rise>

            {d.children.length > 0 ? (
              <Rise index={2}>
                <Section title={t("mobile.family.payments.memberships")}>
                  {d.children.map((c) => (
                    <MembershipCard key={c.athlete.id} child={c} />
                  ))}
                </Section>
              </Rise>
            ) : null}

            {show !== "history" && byChild.length > 0 ? (
              <Rise index={3}>
                <Section title={t("mobile.family.payments.openInvoices")}>
                  {byChild.map(({ child, invoices }) => (
                    <View key={child.athlete.id} className="gap-2">
                      {byChild.length > 1 ? (
                        <Text className="px-1 font-body-semibold text-sm text-foreground">
                          {child.athlete.firstName}
                        </Text>
                      ) : null}
                      {invoices.map((i) => (
                        <InvoiceRow key={i.id} invoice={i} sportKey={sportOf.get(i.athleteId)} />
                      ))}
                    </View>
                  ))}
                </Section>
              </Rise>
            ) : null}

            {show !== "open" && past.length > 0 ? (
              <Rise index={4}>
                <Section title={t("mobile.family.payments.history")}>
                  {past.map((i) => (
                    <InvoiceRow
                      key={i.id}
                      invoice={i}
                      childName={nameOf.get(i.athleteId)}
                      sportKey={sportOf.get(i.athleteId)}
                    />
                  ))}
                </Section>
              </Rise>
            ) : null}

            {/* What the History list is doing when it has nothing to show yet (never hides rows already shown). */}
            {show !== "open" && history.data === undefined ? (
              <Rise index={4}>
                <Section title={t("mobile.family.payments.history")}>
                  {history.isPending && history.fetchStatus !== "paused" ? (
                    <View testID="payments.history.loading" className="gap-3">
                      <Skeleton className="h-20 w-full rounded-md" />
                      <Skeleton className="h-20 w-full rounded-md" />
                    </View>
                  ) : (
                    <HistoryFailed
                      title={t("mobile.payments.state.historyFailed")}
                      error={history.error}
                      online={online}
                      onRetry={() => void history.refetch()}
                    />
                  )}
                </Section>
              </Rise>
            ) : null}

            {show === "history" && history.data !== undefined && past.length === 0 ? (
              <Empty
                compact
                testID="payments.history.empty"
                icon={HistoryIcon}
                title={t("mobile.payments.state.historyEmptyTitle")}
                description={t("mobile.payments.state.historyEmptyBody")}
              />
            ) : null}

            {cardsReady || d.paymentMethods.length > 0 ? (
              <Rise index={5}>
                <Section
                  title={t("mobile.family.payments.methods")}
                  {...(cardsReady
                    ? {
                        action: t("mobile.family.payments.manage"),
                        onAction: () => router.push("/payment-methods"),
                      }
                    : {})}
                >
                  <Card className="gap-3">
                    {d.paymentMethods.length === 0 ? (
                      <View className="flex-row items-center gap-3">
                        <Icon as={CreditCard} size={20} color="muted" />
                        <Text className="flex-1 font-body text-sm text-muted">
                          {t("mobile.family.payments.noMethods")}
                        </Text>
                      </View>
                    ) : (
                      d.paymentMethods.map((m, idx) => (
                        <Fragment key={m.id}>
                          {idx > 0 ? <View className="h-px bg-border" /> : null}
                          <PaymentMethodRow method={m} />
                        </Fragment>
                      ))
                    )}
                  </Card>
                </Section>
              </Rise>
            ) : null}

            <ProductLockup product="pay" testID="payments.lockup" />
          </Screen>
        );
      }}
    </QueryState>
  );
}

/** The History list's failure: the shared description for the kind of failure, Try again only when it can help. */
function HistoryFailed({
  title,
  error,
  online,
  onRetry,
}: {
  title: string;
  error: unknown;
  online: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(error, online)];
  return (
    <Empty
      compact
      testID="payments.history.error"
      icon={CloudOff}
      title={title}
      description={t(copy.descriptionKey)}
      {...(copy.action === "retry"
        ? {
            actionLabel: t("mobile.queryState.retry"),
            actionTestID: "payments.history.retry",
            onAction: onRetry,
          }
        : {})}
    />
  );
}
