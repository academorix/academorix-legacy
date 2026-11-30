import { parsePickupQr } from "@academorix/domain";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Haptics from "@/src/functions/haptics.function";
import { X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Button } from "heroui-native";
import { Modal, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PermissionPrimer } from "@/src/components/onboarding/permission-primer";
import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";

/**
 * Full-screen QR scanner for the pickup gate (expo-camera). Only a pickup QR (or a bare 6-digit
 * code) is accepted; anything else shows "Not a pickup code" and keeps scanning. Until the camera
 * is allowed it shows the camera primer, which asks the OS only after "Turn on". The simulator has no camera, so it shows
 * an empty preview there — type the code instead.
 *
 * The gate check-in reuses it with its own `parse` (a credential UID) and texts.
 */
export function QrScanner({
  visible,
  onClose,
  onCode,
  parse = parsePickupQr,
  pointText,
  invalidText,
}: {
  visible: boolean;
  onClose: () => void;
  onCode: (code: string) => void;
  /** The accepted value from a QR's text, or null to keep scanning. */
  parse?: (data: string) => string | null;
  pointText?: string;
  invalidText?: string;
}) {
  const t = useT();
  const [permission, , getPermission] = useCameraPermissions();
  const [hint, setHint] = useState<string | null>(null);
  const handled = useRef(false);
  const insets = useSafeAreaInsets();

  const onScanned = (r: BarcodeScanningResult) => {
    if (handled.current) return;
    const code = parse(r.data);
    if (!code) {
      setHint(invalidText ?? t("mobile.safety.qr.notPickup"));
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
          // The camera primer (spec 057 V.34): the OS is asked only after "Turn on".
          <PermissionPrimer
            kind="camera"
            variant="sheet"
            onResult={(r) => r === "granted" && void getPermission()}
            onLater={onClose}
          />
        )}

        {permission?.granted ? (
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <View className="size-64 rounded-md border-4 border-white/90" />
            <Text
              accessibilityLiveRegion="polite"
              className="mt-6 px-8 text-center font-body-semibold text-base text-white"
            >
              {hint ?? pointText ?? t("mobile.safety.qr.point")}
            </Text>
          </View>
        ) : null}

        <Button
          isIconOnly
          variant="ghost"
          testID="safety.qr.close"
          onPress={onClose}
          accessibilityLabel={t("mobile.safety.qr.close")}
          hitSlop={12}
          style={{ top: insets.top + 12 }}
          className="absolute end-5 size-11 min-h-11 min-w-11 rounded-full"
          background={<Button.Background className="rounded-full bg-black/50" />}
        >
          <Icon as={X} size={22} rawColor="#FFFFFF" />
        </Button>
      </View>
    </Modal>
  );
}
