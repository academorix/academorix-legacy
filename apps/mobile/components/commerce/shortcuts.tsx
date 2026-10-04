import { useMyCases, useMyOrders, useWallet } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { LifeBuoy, ShoppingBag, Wallet } from "lucide-react-native";
import { Fragment, type ReactNode } from "react";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { useRouteOn } from "@/lib/modules";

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
    walletOn ? <WalletRow key="wallet" /> : null,
    ordersOn ? <OrdersRow key="orders" /> : null,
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
  const wallet = useWallet();
  const w = wallet.data;
  const expiring = w?.grants.some((g) => g.expiringSoon && !g.expired && g.remainingMinor > 0);
  return (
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
  );
}

function OrdersRow() {
  const orders = useMyOrders();
  const toPay = (orders.data ?? []).filter((o) => o.status === "pending_payment").length;
  return (
    <NavRow
      icon={ShoppingBag}
      title="Orders"
      detail="Memberships, camps, events and kit"
      trailing={toPay > 0 ? <Pill label={`${toPay} to pay`} tone="warning" /> : null}
      onPress={() => router.push("/orders")}
    />
  );
}

function CasesRow() {
  const cases = useMyCases();
  const waiting = (cases.data ?? []).filter((c) => c.status === "awaiting_family").length;
  const openCases = (cases.data ?? []).filter(
    (c) => c.status !== "resolved" && c.status !== "closed",
  ).length;
  return (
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
  );
}
