import { Redirect, router } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { Illustration } from "@/src/components/brand/illustration";
import { AuthFrame } from "@/src/components/auth/auth-frame";
import { Title } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";
import { useSession } from "@/src/components/session/session";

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
    <AuthFrame gap="gap-6" calm>
      <View className="gap-4 pt-6" testID="academy.suspended">
        <View className="items-center">
          <Illustration name="error" width={120} />
        </View>
        <Title>{t("academy.suspended.title")}</Title>
        <Text className="font-body text-base leading-6 text-muted">
          {t("academy.suspended.body", { academy: academy ?? "" })}
        </Text>
      </View>
      <View className="gap-3">
        {me.memberships.length >= 2 ? (
          <Button
            size="lg"
            testID="academy.suspended.switchAcademy"
            accessibilityLabel={t("mobile.security.required.switchAcademy")}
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
          accessibilityLabel={t("mobile.me.signOut")}
          onPress={() => void signOut()}
        >
          <Button.Label className="font-body-semibold">{t("mobile.me.signOut")}</Button.Label>
        </Button>
      </View>
    </AuthFrame>
  );
}
