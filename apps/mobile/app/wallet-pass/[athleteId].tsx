import { isId, type Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { WalletPassFlow } from "@/components/wallet/wallet-pass-flow";
import { useI18n } from "@/lib/i18n";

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
        <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
          <Text className="text-center font-body text-base text-muted">
            {t("mobile.walletPass.notFound")}
          </Text>
          <Button
            variant="secondary"
            testID="walletpass.close"
            onPress={() => router.back()}
            accessibilityLabel={t("mobile.ui.close")}
          >
            <Button.Label className="font-body-semibold">{t("mobile.ui.close")}</Button.Label>
          </Button>
        </View>
      )}
    </>
  );
}
