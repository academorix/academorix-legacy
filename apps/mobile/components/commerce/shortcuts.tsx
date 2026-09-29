import { useMyCases, useMyOrders, useWallet } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { LifeBuoy, ShoppingBag, Wallet } from "lucide-react-native";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";

import { NavRow, RowDivider } from "./rows";

/** Payments-tab entry points: wallet (balance + expiring nudge), orders (to pay), get help. */
export function CommerceShortcuts() {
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
        title="Wallet"
        detail={
          w
            ? w.usable.amountMinor !== w.balance.amountMinor
              ? `${formatMoney(w.balance)} · ${formatMoney(w.usable)} usable`
              : `${formatMoney(w.balance)} credit`
            : "Credit and history"
        }
        trailing={expiring ? <Pill label="Expiring soon" tone="warning" /> : null}
        onPress={() => router.push("/wallet")}
      />
      <RowDivider />
      <NavRow
        icon={ShoppingBag}
        title="Orders"
        detail="Memberships, camps, events and kit"
        trailing={toPay > 0 ? <Pill label={`${toPay} to pay`} tone="warning" /> : null}
        onPress={() => router.push("/orders")}
      />
      <RowDivider />
      <NavRow
        icon={LifeBuoy}
        title="Get help"
        detail={
          openCases > 0
            ? `${openCases} open request${openCases === 1 ? "" : "s"}`
            : "Billing questions, refunds, anything else"
        }
        trailing={waiting > 0 ? <Pill label="Reply needed" tone="warning" /> : <View />}
        onPress={() => router.push("/cases")}
      />
    </Card>
  );
}
