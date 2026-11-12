import { useFamily, useInvoices } from "@academorix/api/react";
import { router } from "expo-router";
import { CreditCard } from "lucide-react-native";
import { Fragment, useState } from "react";
import { Text, View } from "react-native";

import { FilterSegment, filterToolbar } from "@/components/bottom-toolbar";
import { CommerceShortcuts } from "@/components/commerce/shortcuts";
import { InvoiceRow } from "@/components/family/invoice-row";
import { MembershipCard } from "@/components/family/membership-card";
import { formatTotals, isPayable } from "@/components/family/money";
import { PaymentMethodRow } from "@/components/family/payment-method-row";
import { Icon } from "@/components/ui/icon";
import { Pictogram } from "@/components/brand/pictogram";
import { DisplayNum, Eyebrow } from "@/components/ui/typography";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useCardPayments } from "@/lib/stripe-provider";

const HISTORY_LIMIT = 12;

/**
 * F5 — memberships per child (payer vs read-only, D5), open invoices grouped by
 * child (never merged, D4), history and saved payment methods.
 */
export default function FamilyPayments() {
  const { t } = useI18n();
  const family = useFamily();
  const history = useInvoices();
  // Saved cards only mean something where the app can take card payments.
  const cardsReady = useCardPayments().state === "ready";
  // Invoice list filter (row 4.23): bottom toolbar on iOS, Pro Segment on Android.
  const [show, setShow] = useState<"all" | "open" | "history">("all");
  const options = [
    { value: "all" as const, label: t("mobile.family.payments.filter.all") },
    { value: "open" as const, label: t("mobile.family.payments.filter.open") },
    { value: "history" as const, label: t("mobile.family.payments.filter.history") },
  ];

  return (
    <QueryState query={family}>
      {(d) => {
        const nameOf = new Map(d.children.map((c) => [c.athlete.id, c.athlete.firstName]));
        const overdue = d.openInvoices.some((i) => i.status === "overdue");
        const nextDue = d.openInvoices[0];
        const past = (history.data ?? []).filter((i) => !isPayable(i)).slice(0, HISTORY_LIMIT);
        const byChild = d.children
          .map((c) => ({
            child: c,
            invoices: d.openInvoices.filter((i) => i.athleteId === c.athlete.id),
          }))
          .filter((g) => g.invoices.length > 0);

        return (
          <Screen onRefresh={() => Promise.all([family.refetch(), history.refetch()])}>
            {filterToolbar({
              title: t("mobile.family.payments.filterA11y"),
              options,
              value: show,
              onChange: setShow,
            })}
            <FilterSegment options={options} value={show} onChange={setShow} />
            <Card className={`gap-1 ${overdue ? "border-danger bg-danger-soft" : ""}`}>
              {d.openInvoices.length === 0 ? (
                <View className="flex-row items-center gap-3">
                  <Pictogram name="payment" size={32} color="success" />
                  <View>
                    <Text className="font-heading-semibold text-lg text-foreground">
                      {t("mobile.family.payments.allPaid")}
                    </Text>
                    <Text className="font-body text-sm text-muted">
                      {t("mobile.family.payments.nothingDue")}
                    </Text>
                  </View>
                </View>
              ) : (
                <>
                  <Eyebrow>{t("mobile.family.payments.dueNow")}</Eyebrow>
                  <DisplayNum className="text-5xl leading-[48px]">
                    {formatTotals(d.openInvoices.map((i) => i.amountDue))}
                  </DisplayNum>
                  <Text
                    className={`font-body-medium text-sm ${overdue ? "text-danger-soft-foreground" : "text-muted"}`}
                  >
                    {t("mobile.family.payments.openCount", {
                      summary: overdue
                        ? t("mobile.family.payments.someOverdue")
                        : nextDue
                          ? t("mobile.family.payments.nextDue", { date: shortDate(nextDue.dueOn) })
                          : "",
                      count: d.openInvoices.length,
                    })}
                  </Text>
                </>
              )}
            </Card>

            <CommerceShortcuts />

            {d.children.length > 0 ? (
              <Section title={t("mobile.family.payments.memberships")}>
                {d.children.map((c) => (
                  <MembershipCard key={c.athlete.id} child={c} />
                ))}
              </Section>
            ) : null}

            {show !== "history" && byChild.length > 0 ? (
              <Section title={t("mobile.family.payments.openInvoices")}>
                {byChild.map(({ child, invoices }) => (
                  <View key={child.athlete.id} className="gap-2">
                    {byChild.length > 1 ? (
                      <Text className="px-1 font-body-semibold text-sm text-foreground">
                        {child.athlete.firstName}
                      </Text>
                    ) : null}
                    <Card className="p-0">
                      {invoices.map((i, idx) => (
                        <Fragment key={i.id}>
                          {idx > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                          <InvoiceRow invoice={i} />
                        </Fragment>
                      ))}
                    </Card>
                  </View>
                ))}
              </Section>
            ) : null}

            {show !== "open" && past.length > 0 ? (
              <Section title={t("mobile.family.payments.history")}>
                <Card className="p-0">
                  {past.map((i, idx) => (
                    <Fragment key={i.id}>
                      {idx > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                      <InvoiceRow invoice={i} childName={nameOf.get(i.athleteId)} />
                    </Fragment>
                  ))}
                </Card>
              </Section>
            ) : null}

            {cardsReady || d.paymentMethods.length > 0 ? (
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
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}
