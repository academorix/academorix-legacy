import { useSession, useSignOut } from "@academorix/oversight-api/react";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Button, ListGroup, useThemeColor, useToast } from "heroui-native";
import { Globe, Inbox } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { ForwardChevron } from "@/components/icons";
import { PersonAvatar } from "@/components/person-avatar";
import { Screen, SectionLabel } from "@/components/screen";
import { useOutbox, useSignOutAndForget } from "@/lib/data/provider";
import { useI18n } from "@/lib/i18n";
import { LOCALE_INFO } from "@/lib/locales";
import { MAP_ATTRIBUTION } from "@/lib/map-view";

/*
 * Settings: who is signed in, the language (the one switcher, as a sheet), what the map is drawn
 * from, and signing out. The appearance follows the phone (light and dark). Signing out is held
 * while the outbox holds anything, then deletes everything the phone kept (`lib/data/layer.ts`).
 */
export default function Settings() {
  const { t, td, text, locale } = useI18n();
  const session = useSession().data;
  const { signOut, isPending } = useSignOut();
  const signOutAndForget = useSignOutAndForget();
  const router = useRouter();
  const { toast } = useToast();
  const muted = useThemeColor("muted");
  const outbox = useOutbox();

  const leave = async () => {
    try {
      const result = await signOutAndForget(() => signOut());
      if (!result.done) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        Alert.alert(
          t("oversight.mobile.settings.signOutHeldTitle"),
          t("oversight.mobile.settings.signOutHeldBody", { count: result.held }),
          [{ text: t("oversight.mobile.settings.signOutHeldOk") }],
        );
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/sign-in");
    } catch {
      toast.show({ variant: "danger", label: t("oversight.mobile.settings.signOutFailed") });
    }
  };

  return (
    <Screen>
      {session ? (
        <View accessible className="flex-row items-center gap-3 rounded-xl bg-surface p-4">
          <PersonAvatar picture={session.official.picture} seed={session.official.id} size="lg" />
          <View className="flex-1 gap-0.5">
            <Text className="font-heading text-lg text-foreground">
              {text(session.official.name)}
            </Text>
            <Text className="font-body text-sm text-muted">
              {td(`oversight.role.${session.official.role}`, session.official.role)}
            </Text>
            <Text className="font-body text-sm text-muted">{text(session.authority.name)}</Text>
          </View>
        </View>
      ) : null}

      <SectionLabel>{t("oversight.mobile.settings.general")}</SectionLabel>
      <ListGroup>
        <ListGroup.Item
          accessibilityHint={t("oversight.mobile.language.rowHint")}
          accessibilityLabel={t("oversight.mobile.language.rowLabel", {
            language: LOCALE_INFO[locale].nativeLabel,
          })}
          accessibilityRole="button"
          onPress={() => router.push("/language")}
        >
          <ListGroup.ItemPrefix>
            <Globe color={muted} size={20} />
          </ListGroup.ItemPrefix>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle>{t("oversight.mobile.language.title")}</ListGroup.ItemTitle>
            <ListGroup.ItemDescription>{LOCALE_INFO[locale].nativeLabel}</ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <ForwardChevron color={muted} />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
        <ListGroup.Item
          accessibilityHint={t("oversight.mobile.outbox.openHint")}
          accessibilityLabel={`${t("oversight.mobile.outbox.title")}, ${t("oversight.mobile.outbox.strip.waiting", { count: outbox.pending })}`}
          accessibilityRole="button"
          onPress={() => router.push("/outbox")}
        >
          <ListGroup.ItemPrefix>
            <Inbox color={muted} size={20} />
          </ListGroup.ItemPrefix>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle>{t("oversight.mobile.outbox.title")}</ListGroup.ItemTitle>
            <ListGroup.ItemDescription>
              {t("oversight.mobile.outbox.strip.waiting", { count: outbox.pending })}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <ForwardChevron color={muted} />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>

      <SectionLabel>{t("oversight.mobile.settings.about")}</SectionLabel>
      <View className="gap-2 rounded-xl bg-surface p-4">
        <Text className="font-body text-sm text-foreground">
          {t("oversight.mobile.settings.sample")}
        </Text>
        <Text className="font-body text-xs text-muted">
          {t("oversight.mobile.settings.mapData", { attribution: MAP_ATTRIBUTION })}
        </Text>
      </View>

      <Button
        accessibilityState={{ busy: isPending }}
        className="mt-2"
        isDisabled={isPending}
        size="md"
        variant="danger-soft"
        onPress={() => void leave()}
      >
        <Button.Label>{t("oversight.mobile.settings.signOut")}</Button.Label>
      </Button>
    </Screen>
  );
}
