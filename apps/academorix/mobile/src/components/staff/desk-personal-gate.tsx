import { useFocusEffect } from "expo-router";
import { Button } from "heroui-native";
import { LockKeyhole } from "lucide-react-native";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Title } from "@/src/components/ui/typography";
import { biometricGate } from "@/src/functions/identity.function";
import { useT } from "@/src/components/i18n/i18n";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";

/**
 * Re-auth before the personal screens of a shared desk (spec 054 wave 2, row 4.40): Me shows
 * only after Face ID / fingerprint / passcode (the academy's unlock method) succeeds, and covers
 * again each time the tab loses focus. Off a shared desk it renders its children untouched; the
 * app's own lock (`BiometricLock`) still covers idle time everywhere.
 */
export function DeskPersonalGate({ children }: { children: ReactNode }) {
  const desk = useSharedDesk();
  const t = useT();
  const [open, setOpen] = useState(false);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    const r = await biometricGate.authenticate({
      reason: "sensitive",
      prompt: t("mobile.desk.personal.prompt"),
      allowPasscode: desk.allowPasscode,
    });
    prompting.current = false;
    // A phone with nothing enrolled can't ask; the app lock and the server still apply.
    if (r.ok || r.reason === "unavailable" || r.reason === "not_enrolled") setOpen(true);
  }, [desk.allowPasscode, t]);

  // Ask each time the tab gains focus; cover again when it loses it.
  useFocusEffect(
    useCallback(() => {
      if (!desk.active) return;
      void unlock();
      return () => setOpen(false);
    }, [desk.active, unlock]),
  );

  if (!desk.active || open) return children;
  return (
    <View
      testID="desk.personalGate"
      accessibilityViewIsModal
      className="flex-1 items-center justify-center gap-5 bg-background px-8"
    >
      <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
        <Icon as={LockKeyhole} size={30} />
      </View>
      <Title className="text-center">{t("mobile.desk.personal.title")}</Title>
      <Text className="text-center font-body text-sm text-muted">
        {t("mobile.desk.personal.body")}
      </Text>
      <Button
        size="lg"
        testID="desk.personalGate.unlock"
        accessibilityLabel={t("mobile.desk.personal.unlock")}
        onPress={() => void unlock()}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.desk.personal.unlock")}
        </Button.Label>
      </Button>
    </View>
  );
}
