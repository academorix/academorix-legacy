import { useWallet } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { Stack } from "expo-router";
import { Gift, Hourglass, RotateCcw, Sparkles, Wallet as WalletIcon } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { AiCard } from "@/components/ai/ai-card";
import { CREDIT_SOURCE_KEY, LEDGER_KIND_KEY } from "@/components/commerce/labels";
import { ExtrasWaiting } from "@/components/commerce/extras-waiting";
import { SessionUnits } from "@/components/commerce/session-units";
import { Callout } from "@/components/safety/callout";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DisplayNum, Eyebrow } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const SOURCE_ICON = {
  refund: RotateCcw,
  make_up: Sparkles,
  promo: Gift,
  manual_adjustment: WalletIcon,
} as const;

/**
 * Wallet — credit the academy owes the family: the balance derived from the ledger, what's
 * spendable today, each credit lot with its expiry, and the history with a running balance.
 * Credit is spent automatically at checkout (soonest-expiring first). Session units per child
 * (spec 058 E.23) sit under the balance when the academy sells them.
 */
export default function WalletScreen() {
  const { t } = useI18n();
  const q = useWallet();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.wallet") }} />
      <QueryState query={q}>
        {(w) => {
          const live = w.grants.filter((g) => !g.expired && g.remainingMinor > 0);
          const soon = live.filter((g) => g.expiringSoon);
          const soonTotal = soon.reduce((s, g) => s + g.remainingMinor, 0);
          const firstSoon = [...soon].sort((a, b) =>
            (a.expiresOn ?? "").localeCompare(b.expiresOn ?? ""),
          )[0];
          const lots = [...w.grants].sort(
            (a, b) =>
              Number(a.expired || a.remainingMinor === 0) -
                Number(b.expired || b.remainingMinor === 0) ||
              (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"),
          );
          const differs = w.balance.amountMinor !== w.usable.amountMinor;
          return (
            <Screen onRefresh={() => q.refetch()}>
              <Card className="gap-1">
                <Eyebrow>{t("mobile.wallet.credit")}</Eyebrow>
                <DisplayNum
                  className="text-5xl leading-[48px]"
                  accessibilityLabel={t("mobile.wallet.balanceLabel", {
                    amount: formatMoney(w.balance),
                  })}
                >
                  {formatMoney(w.balance)}
                </DisplayNum>
                <Text className="font-body-medium text-sm text-muted">
                  {differs
                    ? t("mobile.wallet.usableToday", { amount: formatMoney(w.usable) })
                    : t("mobile.wallet.allUsable")}
                </Text>
                <Text className="pt-2 font-body text-xs text-muted">{t("mobile.wallet.note")}</Text>
              </Card>

              <SessionUnits />

              {/* Spec 058 E.25: extra sessions to agree to, and buying more sessions. */}
              <ExtrasWaiting />

              {/* Academorix AI explains balances and charges (spec 058 E.42); it changes nothing. */}
              <AiCard
                topic="family.billing"
                title={t("mobile.wallet.ai.title")}
                description={t("mobile.wallet.ai.description")}
              />

              {soon.length > 0 && firstSoon ? (
                <Callout
                  tone="warning"
                  title={t("mobile.wallet.expiringSoonTitle")}
                  icon={Hourglass}
                >
                  {firstSoon.expiresOn
                    ? t("mobile.wallet.expiresOn", {
                        amount: formatMoney(money(soonTotal, w.usable.currency)),
                        date: shortDate(firstSoon.expiresOn),
                      })
                    : t("mobile.wallet.expiresSoon", {
                        amount: formatMoney(money(soonTotal, w.usable.currency)),
                      })}
                </Callout>
              ) : null}

              <Section title={t("mobile.wallet.sectionCredit")}>
                {lots.length === 0 ? (
                  <Card>
                    <Text className="font-body text-sm text-muted">
                      {t("mobile.wallet.emptyCredit")}
                    </Text>
                  </Card>
                ) : (
                  <Card className="p-0">
                    {lots.map((g, i) => {
                      const used = g.remainingMinor === 0;
                      const state = g.expired
                        ? { label: t("mobile.labels.state.expired"), tone: "danger" as const }
                        : used
                          ? { label: t("mobile.labels.codeState.used"), tone: "neutral" as const }
                          : g.expiringSoon
                            ? {
                                label: t("mobile.wallet.stateExpiringSoon"),
                                tone: "warning" as const,
                              }
                            : null;
                      const remaining = formatMoney(money(g.remainingMinor, g.currency));
                      const original = formatMoney(money(g.amountMinor, g.currency));
                      const expiry = g.expiresOn
                        ? t(
                            g.expired ? "mobile.wallet.expiredOn" : "mobile.wallet.expiresOnShort",
                            {
                              date: shortDate(g.expiresOn),
                            },
                          )
                        : t("mobile.wallet.neverExpires");
                      return (
                        <Fragment key={g.id}>
                          {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                          <View
                            accessible
                            accessibilityLabel={t(
                              state ? "mobile.wallet.lotLabelWithState" : "mobile.wallet.lotLabel",
                              {
                                source: t(CREDIT_SOURCE_KEY[g.source]),
                                remaining,
                                original,
                                expiry,
                                state: state?.label ?? "",
                                reason: g.reason,
                              },
                            )}
                            className="flex-row items-center gap-3 px-4 py-3"
                          >
                            <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
                              <Icon as={SOURCE_ICON[g.source]} size={18} color="muted" />
                            </View>
                            <View className="flex-1 gap-0.5">
                              <Text className="font-body-semibold text-base text-foreground">
                                {t(CREDIT_SOURCE_KEY[g.source])}
                              </Text>
                              <Text numberOfLines={2} className="font-body text-xs text-muted">
                                {g.reason}
                              </Text>
                              <Text
                                className={`font-body text-xs ${g.expiringSoon && !g.expired && !used ? "text-warning-soft-foreground" : "text-muted"}`}
                              >
                                {expiry}
                              </Text>
                            </View>
                            <View className="items-end gap-1">
                              <Text
                                className={`font-heading-semibold text-base ${g.expired || used ? "text-muted line-through" : "text-foreground"}`}
                                style={{ fontVariant: ["tabular-nums"] }}
                              >
                                {remaining}
                              </Text>
                              {g.remainingMinor !== g.amountMinor && !used ? (
                                <Text className="font-body text-xs text-muted">
                                  {t("mobile.wallet.ofOriginal", { original })}
                                </Text>
                              ) : null}
                              {state ? <Pill label={state.label} tone={state.tone} /> : null}
                            </View>
                          </View>
                        </Fragment>
                      );
                    })}
                  </Card>
                )}
              </Section>

              <Section title={t("mobile.wallet.sectionHistory")}>
                {w.history.length === 0 ? (
                  <Empty pictogram="payment" title={t("mobile.wallet.emptyHistory")} />
                ) : (
                  <Card className="p-0">
                    {w.history.map((h, i) => {
                      const inbound = h.amount.amountMinor > 0;
                      const abs = formatMoney(
                        money(Math.abs(h.amount.amountMinor), h.amount.currency),
                      );
                      const signed = `${inbound ? "+" : "−"}${abs}`;
                      return (
                        <Fragment key={h.id}>
                          {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                          <View
                            accessible
                            accessibilityLabel={t("mobile.wallet.entryLabel", {
                              kind: t(LEDGER_KIND_KEY[h.kind]),
                              description: h.description,
                              direction: inbound ? "plus" : "minus",
                              amount: abs,
                              balance: formatMoney(h.balanceAfter),
                              date: shortDate(h.at),
                            })}
                            className="flex-row items-start gap-3 px-4 py-3"
                          >
                            <View className="flex-1 gap-0.5">
                              <Text
                                numberOfLines={2}
                                className="font-body-semibold text-sm text-foreground"
                              >
                                {h.description}
                              </Text>
                              <Text className="font-body text-xs text-muted">
                                {t(LEDGER_KIND_KEY[h.kind])}
                                {h.source ? ` · ${t(CREDIT_SOURCE_KEY[h.source])}` : ""} ·{" "}
                                {shortDate(h.at)}
                              </Text>
                              {h.expiresOn && inbound ? (
                                <Text className="font-body text-xs text-muted">
                                  {t("mobile.wallet.expiresOnShort", {
                                    date: shortDate(h.expiresOn),
                                  })}
                                </Text>
                              ) : null}
                            </View>
                            <View className="items-end gap-0.5">
                              <Text
                                className={`font-body-semibold text-sm ${inbound ? "text-success" : "text-foreground"}`}
                                style={{ fontVariant: ["tabular-nums"] }}
                              >
                                {signed}
                              </Text>
                              <Text
                                className="font-body text-xs text-muted"
                                style={{ fontVariant: ["tabular-nums"] }}
                              >
                                {t("mobile.wallet.balanceAfter", {
                                  amount: formatMoney(h.balanceAfter),
                                })}
                              </Text>
                            </View>
                          </View>
                        </Fragment>
                      );
                    })}
                  </Card>
                )}
              </Section>
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
