import { parsePickupQr } from "@academorix/domain";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Linking, Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { useT } from "@/lib/i18n";

/**
 * Full-screen QR scanner for the pickup gate (expo-camera). Only a pickup QR (or a bare 6-digit
 * code) is accepted; anything else shows "Not a pickup code" and keeps scanning. The camera
 * asks for permission only when the coach opens it. The simulator has no camera, so it shows
 * an empty preview there — type the code instead.
 */
export function QrScanner({
  visible,
  onClose,
  onCode,
}: {
  visible: boolean;
  onClose: () => void;
  onCode: (code: string) => void;
}) {
  const t = useT();
  const [permission, requestPermission] = useCameraPermissions();
  const [hint, setHint] = useState<string | null>(null);
  const handled = useRef(false);
  const insets = useSafeAreaInsets();

  const onScanned = (r: BarcodeScanningResult) => {
    if (handled.current) return;
    const code = parsePickupQr(r.data);
    if (!code) {
      setHint(t("mobile.safety.qr.notPickup"));
      return;
    }
    handled.current = true;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onCode(code);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onShow={() => {
        handled.current = false;
        setHint(null);
      }}
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black">
        {permission?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={onScanned}
          />
        ) : (
          <View className="flex-1 items-center justify-center gap-4 bg-background px-8">
            <Title className="text-center">{t("mobile.safety.qr.title")}</Title>
            <Text className="text-center font-body text-sm text-muted">
              {t("mobile.safety.qr.permission")}
            </Text>
            {permission && !permission.canAskAgain ? (
              <Button size="lg" onPress={() => void Linking.openSettings()}>
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.qr.openSettings")}
                </Button.Label>
              </Button>
            ) : (
              <Button size="lg" onPress={() => void requestPermission()}>
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.qr.allowCamera")}
                </Button.Label>
              </Button>
            )}
          </View>
        )}

        {permission?.granted ? (
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <View className="size-64 rounded-md border-4 border-white/90" />
            <Text className="mt-6 px-8 text-center font-body-semibold text-base text-white">
              {hint ?? t("mobile.safety.qr.point")}
            </Text>
          </View>
        ) : null}

        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.safety.qr.close")}
          hitSlop={12}
          style={{ top: insets.top + 12 }}
          className="absolute end-5 size-11 items-center justify-center rounded-full bg-black/60"
        >
          <Icon as={X} size={22} rawColor="#FFFFFF" />
        </Pressable>
      </View>
    </Modal>
  );
}
