import { useMyCases, useMyOrders, useWallet } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { LifeBuoy, ShoppingBag, Wallet } from "lucide-react-native";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";

import { useI18n } from "@/lib/i18n";

import { NavRow, RowDivider } from "./rows";

/** Payments-tab entry points: wallet (balance + expiring nudge), orders (to pay), get help. */
export function CommerceShortcuts() {
  const { t } = useI18n();
  const wallet = useWallet();
  const orders = useMyOrders();
  const cases = useMyCases();
  const w = wallet.data;
  const expiring = w?.grants.some((g) => g.expiringSoon && !g.expired && g.remainingMinor > 0);
  const toPay = (orders.data ?? []).filter((o) => o.status === "pending_payment").length;
  const waiting = (cases.data ?? []).filter((c) => c.status === "awaiting_family").length;
  const openCases = (cases.data ?? []).filter(
    (c) => c.status !== "resolved" && c.status !== "closed",
  ).length;
  return (
    <Card className="p-0">
      <NavRow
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
      <RowDivider />
      <NavRow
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
      <RowDivider />
      <NavRow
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
    </Card>
  );
}
