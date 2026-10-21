import { Redirect, router } from "expo-router";
import { Button } from "heroui-native";
import { PauseCircle } from "lucide-react-native";
import { Text, View } from "react-native";

import { AuthFrame } from "@/components/auth/auth-frame";
import { Icon } from "@/components/ui/icon";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/**
 * Academy suspended (row 2.41): a platform operator suspended the active academy, so the server
 * refuses every call into it and says so on `GET /identity/me` (`academySuspended`). This screen
 * only explains; switching academy and signing out stay available.
 */
export default function AcademySuspended() {
  const t = useT();
  const { signOut, me } = useSession();
  if (!me?.academySuspended) return <Redirect href="/" />;
  const academy = me.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name;

  return (
    <AuthFrame gap="gap-6">
      <View className="gap-4 pt-6" testID="academy.suspended">
        <View className="size-14 items-center justify-center rounded-full bg-warning-soft">
          <Icon as={PauseCircle} size={26} color="warning-soft-foreground" />
        </View>
        <Text
          accessibilityRole="header"
          className="font-display text-3xl uppercase text-foreground"
        >
          {t("academy.suspended.title")}
        </Text>
        <Text className="font-body text-base leading-6 text-muted">
          {t("academy.suspended.body", { academy: academy ?? "" })}
        </Text>
      </View>
      <View className="gap-3">
        {me.memberships.length >= 2 ? (
          <Button
            size="lg"
            testID="academy.suspended.switchAcademy"
            onPress={() => router.push("/switch-academy")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.security.required.switchAcademy")}
            </Button.Label>
          </Button>
        ) : null}
        <Button
          size="lg"
          variant={me.memberships.length >= 2 ? "ghost" : "primary"}
          testID="academy.suspended.signOut"
          onPress={() => void signOut()}
        >
          <Button.Label className="font-body-semibold">{t("mobile.me.signOut")}</Button.Label>
        </Button>
      </View>
    </AuthFrame>
  );
}
