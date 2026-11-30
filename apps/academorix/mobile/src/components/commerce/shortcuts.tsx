import { useMyCases, useMyOrders, useWallet } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { LifeBuoy, ShoppingBag, Wallet } from "lucide-react-native";
import { Fragment, type ReactNode } from "react";
import { View } from "react-native";

import { Pill } from "@/src/components/ui/pill";
import { Card } from "@/src/components/ui/section";
import { useRouteOn } from "@/src/functions/modules.function";

import { useI18n } from "@/src/components/i18n/i18n";

import { NavRow, RowDivider } from "./rows";

/**
 * Payments-tab entry points: wallet (balance + expiring nudge), orders (to pay), get help.
 * A row whose module is off in this environment is not offered (and its data is not fetched);
 * with none on, the card is not rendered at all.
 */
export function CommerceShortcuts() {
  const walletOn = useRouteOn("/wallet");
  const ordersOn = useRouteOn("/orders");
  const casesOn = useRouteOn("/cases");
  const rows: ReactNode[] = [
    walletOn ? <WalletRow key="wallet" /> : null, // i18n-ignore: element, not text
    ordersOn ? <OrdersRow key="orders" /> : null, // i18n-ignore: element, not text
    casesOn ? <CasesRow key="cases" /> : null,
  ].filter(Boolean);
  if (rows.length === 0) return null;
  return (
    <Card className="p-0">
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <RowDivider /> : null}
          {row}
        </Fragment>
      ))}
    </Card>
  );
}

function WalletRow() {
  const { t } = useI18n();
  const wallet = useWallet();
  const w = wallet.data;
  const expiring = w?.grants.some((g) => g.expiringSoon && !g.expired && g.remainingMinor > 0);
  return (
    <NavRow
      testID="payments.wallet"
      icon={Wallet}
      title={t("mobile.header.wallet")}
      detail={
        w
          ? w.usable.amountMinor !== w.balance.amountMinor
            ? t("mobile.commerce.shortcuts.balanceUsable", {
                balance: formatMoney(w.balance),
                usable: formatMoney(w.usable),
              })
            : t("mobile.commerce.shortcuts.balanceCredit", { balance: formatMoney(w.balance) })
          : t("mobile.commerce.shortcuts.creditHistory")
      }
      trailing={
        expiring ? (
          <Pill label={t("mobile.commerce.shortcuts.expiringSoon")} tone="warning" />
        ) : null
      }
      onPress={() => router.push("/wallet")}
    />
  );
}

function OrdersRow() {
  const { t } = useI18n();
  const orders = useMyOrders();
  const toPay = (orders.data ?? []).filter((o) => o.status === "pending_payment").length;
  return (
    <NavRow
      testID="payments.orders"
      icon={ShoppingBag}
      title={t("mobile.header.orders")}
      detail={t("mobile.commerce.shortcuts.ordersDetail")}
      trailing={
        toPay > 0 ? (
          <Pill label={t("mobile.commerce.shortcuts.toPay", { count: toPay })} tone="warning" />
        ) : null
      }
      onPress={() => router.push("/orders")}
    />
  );
}

function CasesRow() {
  const { t } = useI18n();
  const cases = useMyCases();
  const waiting = (cases.data ?? []).filter((c) => c.status === "awaiting_family").length;
  const openCases = (cases.data ?? []).filter(
    (c) => c.status !== "resolved" && c.status !== "closed",
  ).length;
  return (
    <NavRow
      testID="payments.help"
      icon={LifeBuoy}
      title={t("mobile.header.getHelp")}
      detail={
        openCases > 0
          ? t("mobile.commerce.shortcuts.openRequests", { count: openCases })
          : t("mobile.commerce.shortcuts.helpDetail")
      }
      trailing={
        waiting > 0 ? (
          <Pill label={t("mobile.commerce.shortcuts.replyNeeded")} tone="warning" />
        ) : (
          <View />
        )
      }
      onPress={() => router.push("/cases")}
    />
  );
}
