import { useWallet } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { Stack } from "expo-router";
import { Gift, Hourglass, RotateCcw, Sparkles, Wallet as WalletIcon } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { CREDIT_SOURCE, LEDGER_KIND } from "@/components/commerce/labels";
import { Callout } from "@/components/safety/callout";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DisplayNum, Eyebrow } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";

const SOURCE_ICON = {
  refund: RotateCcw,
  make_up: Sparkles,
  promo: Gift,
  manual_adjustment: WalletIcon,
} as const;

/**
 * Wallet — credit the academy owes the family: the balance derived from the ledger, what's
 * spendable today, each credit lot with its expiry, and the history with a running balance.
 * Credit is spent automatically at checkout (soonest-expiring first).
 */
export default function WalletScreen() {
  const q = useWallet();
  return (
    <>
      <Stack.Screen options={{ title: "Wallet" }} />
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
                <Eyebrow>Wallet credit</Eyebrow>
                <DisplayNum
                  className="text-5xl leading-[48px]"
                  accessibilityLabel={`Wallet balance ${formatMoney(w.balance)}`}
                >
                  {formatMoney(w.balance)}
                </DisplayNum>
                <Text className="font-body-medium text-sm text-muted">
                  {differs
                    ? `${formatMoney(w.usable)} usable today`
                    : "All of it can be used at checkout"}
                </Text>
                <Text className="pt-2 font-body text-xs text-muted">
                  Credit comes off your next payment automatically if you choose — the
                  soonest-expiring credit is used first.
                </Text>
              </Card>

              {soon.length > 0 && firstSoon ? (
                <Callout tone="warning" title="Credit expiring soon" icon={Hourglass}>
                  {`${formatMoney(money(soonTotal, w.usable.currency))} expires ${
                    firstSoon.expiresOn ? `on ${shortDate(firstSoon.expiresOn)}` : "soon"
                  }. Use it on your next payment.`}
                </Callout>
              ) : null}

              <Section title="Credit">
                {lots.length === 0 ? (
                  <Card>
                    <Text className="font-body text-sm text-muted">
                      No credit yet. Make-up sessions, promotions and refunds you take as credit
                      show up here.
                    </Text>
                  </Card>
                ) : (
                  <Card className="p-0">
                    {lots.map((g, i) => {
                      const used = g.remainingMinor === 0;
                      const state = g.expired
                        ? { label: "Expired", tone: "danger" as const }
                        : used
                          ? { label: "Used", tone: "neutral" as const }
                          : g.expiringSoon
                            ? { label: "Expiring soon", tone: "warning" as const }
                            : null;
                      const remaining = formatMoney(money(g.remainingMinor, g.currency));
                      const original = formatMoney(money(g.amountMinor, g.currency));
                      const expiry = g.expiresOn
                        ? `${g.expired ? "Expired" : "Expires"} ${shortDate(g.expiresOn)}`
                        : "Never expires";
                      return (
                        <Fragment key={g.id}>
                          {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                          <View
                            accessible
                            accessibilityLabel={`${CREDIT_SOURCE[g.source]}, ${remaining} of ${original} left, ${expiry}${state ? `, ${state.label}` : ""}. ${g.reason}`}
                            className="flex-row items-center gap-3 px-4 py-3"
                          >
                            <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
                              <Icon as={SOURCE_ICON[g.source]} size={18} color="muted" />
                            </View>
                            <View className="flex-1 gap-0.5">
                              <Text className="font-body-semibold text-base text-foreground">
                                {CREDIT_SOURCE[g.source]}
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
                                <Text className="font-body text-xs text-muted">of {original}</Text>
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

              <Section title="History">
                {w.history.length === 0 ? (
                  <Empty pictogram="payment" title="No activity yet" />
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
                            accessibilityLabel={`${LEDGER_KIND[h.kind]}, ${h.description}, ${inbound ? "plus" : "minus"} ${abs}, balance ${formatMoney(h.balanceAfter)}, ${shortDate(h.at)}`}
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
                                {LEDGER_KIND[h.kind]}
                                {h.source ? ` · ${CREDIT_SOURCE[h.source]}` : ""} ·{" "}
                                {shortDate(h.at)}
                              </Text>
                              {h.expiresOn && inbound ? (
                                <Text className="font-body text-xs text-muted">
                                  Expires {shortDate(h.expiresOn)}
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
                                Balance {formatMoney(h.balanceAfter)}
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
