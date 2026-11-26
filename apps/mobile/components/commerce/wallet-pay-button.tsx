import { useWallet } from "@academorix/api/react";
import { formatMoney, type Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Wallet } from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";

/**
 * "Use wallet credit" — opens the split-pay sheet for an invoice; hidden with no usable credit,
 * and not offered at all (nor the wallet fetched) where the wallet module is off.
 */
export function WalletPayButton({ invoiceId }: { invoiceId: Id<"invoice"> }) {
  return useRouteOn("/wallet") ? <WalletPay invoiceId={invoiceId} /> : null;
}

function WalletPay({ invoiceId }: { invoiceId: Id<"invoice"> }) {
  const { t } = useI18n();
  const wallet = useWallet();
  const online = useIsOnline();
  const usable = wallet.data?.usable;
  if (!usable || usable.amountMinor <= 0) return null;
  return (
    <Button
      testID="invoice.payWithWallet"
      variant="secondary"
      isDisabled={!online}
      onPress={() => router.push({ pathname: "/pay-split", params: { invoiceId } })}
      accessibilityLabel={t("mobile.commerce.walletPay.a11y", { amount: formatMoney(usable) })}
    >
      <Icon as={Wallet} size={18} />
      <Button.Label className="font-body-semibold">
        {t("mobile.commerce.walletPay.label", { amount: formatMoney(usable) })}
      </Button.Label>
    </Button>
  );
}
