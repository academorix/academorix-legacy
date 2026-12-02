import { isId, type Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";

import { WalletPassFlow } from "@/src/components/wallet/wallet-pass-flow";
import { useI18n } from "@/src/components/i18n/i18n";
import { MessageScreen } from "@/src/components/ui/message-screen";

/**
 * The Wallet pass sheet for one child (MobileFamilyWalletPass): add the membership pass, see that
 * it is issued, add it again on a new phone, remove it, or see why it no longer works. A native
 * formSheet above the child's profile; the server decides who may issue (the caller or one of
 * their children). Route param: `athleteId` (public id).
 */
export default function WalletPassRoute() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: string }>();
  const valid = isId("athlete", athleteId) ? (athleteId as Id<"athlete">) : null;
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.walletPass.header"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.9, 1],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      {valid ? (
        <WalletPassFlow athleteId={valid} />
      ) : (
        <MessageScreen
          shell="note"
          illustration="error"
          title={t("mobile.walletPass.notFound")}
          action={{
            label: t("mobile.ui.close"),
            testID: "walletpass.close",
            onPress: () => router.back(),
          }}
        />
      )}
    </>
  );
}
