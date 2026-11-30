import * as Calendar from "expo-calendar";
import { Camera, type PermissionResponse } from "expo-camera";
import * as Haptics from "@/src/functions/haptics.function";
import * as Linking from "expo-linking";
import { BottomSheet, Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Illustration, type SpotName } from "@/src/components/brand/illustration";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Title } from "@/src/components/ui/typography";
import { useSheetAnnouncement } from "@/src/functions/announce.function";
import {
  biometricName,
  readBiometricPrefs,
  setBiometricPref,
} from "@/src/components/biometrics/biometrics";
import { useI18n } from "@/src/components/i18n/i18n";
import { biometricGate } from "@/src/functions/identity.function";
import type { AcademorixMessageKey, T } from "@/src/types/message.type";
import { verticalScrollProps } from "@/src/functions/scroll.function";

/*
 * The permission primer for camera, calendar and biometric unlock (spec 057 V.34), after the push
 * primer's pattern (src/components/notifications/push-primer.tsx): an illustration, why the app asks,
 * "Turn on" (the OS is asked only after that tap) and "Not now". Once the OS has said no for good,
 * "Turn on" becomes "Open Settings". Asked at first use, never all at once: the front-desk arrival
 * step and the QR scanner (camera), the first "Add to calendar" (calendar), the personal
 * journey's security step (biometrics).
 */

export type PrimerKind = "camera" | "calendar" | "biometrics";
export type PrimerResult = "granted" | "denied" | "undetermined" | "unavailable";

const fromOs = (p: PermissionResponse): PrimerResult =>
  p.granted ? "granted" : p.canAskAgain ? "undetermined" : "denied";

const ADAPTER: Record<
  PrimerKind,
  { get(): Promise<PrimerResult>; request(t: T): Promise<PrimerResult> }
> = {
  camera: {
    get: () => Camera.getCameraPermissionsAsync().then(fromOs),
    request: () => Camera.requestCameraPermissionsAsync().then(fromOs),
  },
  // Write-only (iOS 17+): the app adds events, never reads the calendar (src/functions/calendar.function.ts).
  calendar: {
    get: () => Calendar.getCalendarPermissions(true).then(fromOs),
    request: () => Calendar.requestCalendarPermissions(true).then(fromOs),
  },
  // No OS permission to deny: "granted" = unlock is on (after one successful check).
  biometrics: {
    get: async () => {
      const kind = await biometricGate.available();
      if (kind === "none") return "unavailable";
      return (await readBiometricPrefs()).unlock ? "granted" : "undetermined";
    },
    request: async (t) => {
      const kind = await biometricGate.available();
      const r = await biometricGate.authenticate({
        reason: "sensitive",
        prompt: t("mobile.onb.security.biometricPrompt", { method: biometricName(kind, t) }),
      });
      if (!r.ok) return "undetermined";
      await setBiometricPref("unlock", true);
      return "granted";
    },
  },
};

/** The OS answer (or unlock state) without asking: callers gate the primer on it. */
export const primerStatus = (kind: PrimerKind): Promise<PrimerResult> =>
  ADAPTER[kind].get().catch(() => "unavailable" as const);

const COPY: Record<
  PrimerKind,
  { art: SpotName; title: AcademorixMessageKey; body: AcademorixMessageKey }
> = {
  camera: {
    art: "primer-camera",
    title: "mobile.primer.camera.title",
    body: "mobile.primer.camera.body",
  },
  calendar: {
    art: "primer-calendar",
    title: "mobile.primer.calendar.title",
    body: "mobile.primer.calendar.body",
  },
  biometrics: {
    art: "primer-biometric",
    title: "mobile.primer.biometrics.title",
    body: "mobile.primer.biometrics.body",
  },
};

export function PermissionPrimer({
  kind,
  variant = "inline",
  onResult,
  onLater,
}: {
  kind: PrimerKind;
  /** "inline" is a card inside a step; "sheet" is a whole screen (scanner, modal). */
  variant?: "inline" | "sheet";
  onResult?: (result: PrimerResult) => void;
  onLater?: () => void;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<PrimerResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState("Face ID");
  const sheet = variant === "sheet";
  const copy = COPY[kind];

  useEffect(() => {
    void primerStatus(kind).then(setStatus);
    if (kind === "biometrics")
      void biometricGate.available().then((k) => setMethod(biometricName(k, t)));
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const turnOn = async () => {
    setBusy(true);
    try {
      const r = await ADAPTER[kind].request(t);
      setStatus(r);
      onResult?.(r);
      void Haptics.notificationAsync(
        r === "granted"
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Warning,
      );
    } catch {
      setStatus("unavailable");
      onResult?.("unavailable");
    } finally {
      setBusy(false);
    }
  };

  if (status === null || status === "unavailable") return null;
  const title = t(copy.title, { method });
  if (status === "granted")
    return (
      <View className="flex-row items-center gap-2 px-1" accessibilityLiveRegion="polite">
        <Icon as={Check} size={18} color="success" />
        <Text className="font-body text-sm text-foreground">
          {t("mobile.primer.on", { what: title })}
        </Text>
      </View>
    );

  const denied = status === "denied";
  const actions = (
    <View className="gap-2">
      <Button
        size={sheet ? "lg" : "md"}
        isDisabled={busy}
        testID={`primer.${kind}.allow`}
        accessibilityLabel={t(denied ? "mobile.primer.openSettings" : "mobile.primer.turnOn")}
        onPress={() => (denied ? void Linking.openSettings() : void turnOn())}
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t(denied ? "mobile.primer.openSettings" : "mobile.primer.turnOn")}
        </Button.Label>
      </Button>
      <Button
        size={sheet ? "lg" : "md"}
        variant="ghost"
        testID={`primer.${kind}.later`}
        accessibilityLabel={t("mobile.primer.notNow")}
        onPress={() => {
          onResult?.(status);
          onLater?.();
        }}
      >
        <Button.Label className="font-body-semibold">{t("mobile.primer.notNow")}</Button.Label>
      </Button>
    </View>
  );
  const why = t(denied ? "mobile.primer.deniedBody" : copy.body, { method });

  if (!sheet)
    return (
      <View className="gap-3 rounded-lg bg-accent-soft p-4">
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        <Text className="font-body text-sm text-muted">{why}</Text>
        {actions}
      </View>
    );

  return (
    <ScrollView
      {...verticalScrollProps()}
      className="bg-background"
      contentContainerClassName="gap-6 px-5 pb-10 pt-10"
    >
      <View className="items-center gap-3">
        <Illustration name={copy.art} width={180} />
        <Title className="text-center">{title}</Title>
        <Text className="text-center font-body text-base text-muted">{why}</Text>
      </View>
      {actions}
    </ScrollView>
  );
}

/** The primer as a bottom sheet (HeroUI `BottomSheet`, row 4.34 C), for a gate in front of a first use ("Add to calendar"). */
export function PermissionPrimerModal({
  kind,
  visible,
  onClose,
  onGranted,
}: {
  kind: PrimerKind;
  visible: boolean;
  onClose: () => void;
  onGranted: () => void;
}) {
  const { t } = useI18n();
  // Biometric unlock is never asked from a modal; its title names the method, which only the
  // primer itself reads from the device.
  useSheetAnnouncement(visible, kind === "biometrics" ? null : t(COPY[kind].title, { method: "" }));
  return (
    <BottomSheet isOpen={visible} onOpenChange={(open) => (open ? undefined : onClose())}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content>
          <PermissionPrimer
            kind={kind}
            variant="sheet"
            onLater={onClose}
            onResult={(r) => {
              if (r !== "granted") return;
              onClose();
              onGranted();
            }}
          />
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
