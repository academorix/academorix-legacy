import type { WalletView } from "@academorix/api";
import { useWallet } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { Stack } from "expo-router";
import { Gift, Hourglass, RotateCcw, Sparkles, Wallet as WalletIcon } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { AiCard } from "@/src/components/ai/ai-card";
import { CREDIT_SOURCE_KEY, LEDGER_KIND_KEY } from "@/src/components/commerce/labels";
import { ExtrasWaiting } from "@/src/components/commerce/extras-waiting";
import { SessionUnits } from "@/src/components/commerce/session-units";
import { Callout } from "@/src/components/safety/callout";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { CheckInPassEntry } from "@/src/components/wallet/check-in-pass";
import { WalletLoadNotes } from "@/src/components/wallet/load-notes";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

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
 * A tone pool opens the screen and the blocks rise in order; every amount is plain integer money
 * through `formatMoney` and never animates. The history is a virtualised list (it grows).
 */
export default function WalletScreen() {
  const { t } = useI18n();
  const q = useWallet();
  const w = q.data;
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.wallet") }} />
      <ListScreen
        testID="wallet.content"
        data={w?.history}
        keyExtractor={(h) => h.id}
        grouped
        onRefresh={() => q.refetch()}
        pending={
          <QueryState query={q} title={t("mobile.queryState.title.wallet")}>
            {() => null}
          </QueryState>
        }
        header={w ? <WalletHead w={w} /> : null}
        empty={<Empty compact pictogram="payment" title={t("mobile.wallet.emptyHistory")} />}
        renderItem={(h, i) => <HistoryRow entry={h} first={i === 0} />}
      />
    </>
  );
}

type Entry = WalletView["history"][number];
type Grant = WalletView["grants"][number];

/** Everything above the history: the balance, session units, extras, AI, expiry note, credit lots. */
function WalletHead({ w }: { w: WalletView }) {
  const { t } = useI18n();
  const live = w.grants.filter((g) => !g.expired && g.remainingMinor > 0);
  const soon = live.filter((g) => g.expiringSoon);
  const soonTotal = soon.reduce((s, g) => s + g.remainingMinor, 0);
  const firstSoon = [...soon].sort((a, b) =>
    (a.expiresOn ?? "").localeCompare(b.expiresOn ?? ""),
  )[0];
  const lots = [...w.grants].sort(
    (a, b) =>
      Number(a.expired || a.remainingMinor === 0) - Number(b.expired || b.remainingMinor === 0) ||
      (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"),
  );
  const differs = w.balance.amountMinor !== w.usable.amountMinor;
  return (
    <>
      <ToneGlow testID="wallet.glow" height={260} />
      <Rise index={0}>
        <Card className="gap-1">
          <Eyebrow>{t("mobile.wallet.credit")}</Eyebrow>
          <DisplayNum
            testID="wallet.balance"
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
      </Rise>

      {soon.length > 0 && firstSoon ? (
        <Rise index={1}>
          <Callout
            tone="warning"
            title={t("mobile.wallet.expiringSoonTitle")}
            icon={Hourglass}
            testID="wallet.expiringSoon"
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
        </Rise>
      ) : null}

      <Rise index={2} className="gap-6">
        <WalletLoadNotes />
        <SessionUnits />

        {/* Spec 058 E.25: extra sessions to agree to, and buying more sessions. */}
        <ExtrasWaiting />

        {/* The check-in pass (C-wallet-pass): one row per child, opens the Wallet pass sheet. */}
        <CheckInPassEntry />

        {/* Academorix AI explains balances and charges (spec 058 E.42); it changes nothing. */}
        <AiCard
          topic="family.billing"
          title={t("mobile.wallet.ai.title")}
          description={t("mobile.wallet.ai.description")}
          descriptionKey="mobile.wallet.ai.description"
        />
      </Rise>

      <Rise index={3}>
        <Section title={t("mobile.wallet.sectionCredit")}>
          {lots.length === 0 ? (
            <Card>
              <Empty compact pictogram="payment" title={t("mobile.wallet.emptyCredit")} />
            </Card>
          ) : (
            <Card className="p-0">
              {lots.map((g, i) => (
                <Fragment key={g.id}>
                  {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                  <LotRow grant={g} />
                </Fragment>
              ))}
            </Card>
          )}
        </Section>
      </Rise>

      <Rise index={4}>
        <Section title={t("mobile.wallet.sectionHistory")}>{null}</Section>
      </Rise>
    </>
  );
}

/** One credit lot: where it came from, what is left of it, and when it expires. */
function LotRow({ grant: g }: { grant: Grant }) {
  const { t } = useI18n();
  const used = g.remainingMinor === 0;
  const state = g.expired
    ? { label: t("mobile.labels.state.expired"), tone: "danger" as const }
    : used
      ? { label: t("mobile.labels.codeState.used"), tone: "neutral" as const }
      : g.expiringSoon
        ? { label: t("mobile.wallet.stateExpiringSoon"), tone: "warning" as const }
        : null;
  const remaining = formatMoney(money(g.remainingMinor, g.currency));
  const original = formatMoney(money(g.amountMinor, g.currency));
  const expiry = g.expiresOn
    ? t(g.expired ? "mobile.wallet.expiredOn" : "mobile.wallet.expiresOnShort", {
        date: shortDate(g.expiresOn),
      })
    : t("mobile.wallet.neverExpires");
  return (
    <View
      accessible
      testID={`wallet.lot.${g.id}`}
      accessibilityLabel={t(state ? "mobile.wallet.lotLabelWithState" : "mobile.wallet.lotLabel", {
        source: t(CREDIT_SOURCE_KEY[g.source]),
        remaining,
        original,
        expiry,
        state: state?.label ?? "",
        reason: g.reason,
      })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
        <Icon as={SOURCE_ICON[g.source]} size={18} color="muted" />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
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
  );
}

/** One line of the credit history with the running balance after it. */
function HistoryRow({ entry: h, first }: { entry: Entry; first: boolean }) {
  const { t } = useI18n();
  const inbound = h.amount.amountMinor > 0;
  const abs = formatMoney(money(Math.abs(h.amount.amountMinor), h.amount.currency));
  const signed = `${inbound ? "+" : "−"}${abs}`;
  return (
    <>
      {!first ? <View className="mx-4 h-px bg-border" /> : null}
      <View
        accessible
        testID={`wallet.entry.${h.id}`}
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
        <View className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={2} className="font-body-semibold text-sm text-foreground">
            {h.description}
          </Text>
          <Text className="font-body text-xs text-muted">
            {t(LEDGER_KIND_KEY[h.kind])}
            {h.source ? ` · ${t(CREDIT_SOURCE_KEY[h.source])}` : ""} · {shortDate(h.at)}
          </Text>
          {h.expiresOn && inbound ? (
            <Text className="font-body text-xs text-muted">
              {t("mobile.wallet.expiresOnShort", { date: shortDate(h.expiresOn) })}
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
          <Text className="font-body text-xs text-muted" style={{ fontVariant: ["tabular-nums"] }}>
            {t("mobile.wallet.balanceAfter", { amount: formatMoney(h.balanceAfter) })}
          </Text>
        </View>
      </View>
    </>
  );
}
