import { useDemo } from "@academorix/oversight-api/react";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { ListGroup, Spinner, useThemeColor, useToast } from "heroui-native";
import { Globe, UserRoundX } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/src/components/empty-state/empty-state";
import { ForwardChevron } from "@/src/components/icons/icons";
import { PersonAvatar } from "@/src/components/person-avatar/person-avatar";
import { SectionLabel } from "@/src/components/screen/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { LOCALE_INFO } from "@/src/functions/locales.function";

/*
 * Sign-in (M0, the minimum M4 needs). On the sample world the app signs in as one of the sample
 * officials, the web demo's menu (`useDemo`): an inspector opens the inspector's home, an official
 * the official's. A real server has no demo extension; the officials' own sign-in on a phone (the
 * platform realm, UAE PASS) is M0's remaining part (ACA-1325).
 *
 * The form is one centred column, at most 460 wide on a tablet (apps/academorix/help/src/internal/standards/ui.md 5g.2).
 */
export default function SignIn() {
  const { t, td, text, locale } = useI18n();
  const demo = useDemo();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useToast();
  const muted = useThemeColor("muted");
  const [busy, setBusy] = useState<string | null>(null);

  const signIn = async (officialId: string) => {
    setBusy(officialId);
    try {
      await demo.signInAs.mutateAsync({ officialId });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/today");
    } catch {
      toast.show({ variant: "danger", label: t("oversight.mobile.signIn.failed") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="w-full max-w-[460px] gap-4 self-center px-4 pb-10"
      contentContainerStyle={{ paddingTop: insets.top + 32 }}
    >
      <Text className="font-body-semibold text-sm uppercase text-accent-soft-foreground">
        {t("oversight.mobile.appName")}
      </Text>
      <Text
        accessibilityRole="header"
        className="font-heading-bold text-3xl uppercase text-foreground"
      >
        {t("oversight.mobile.signIn.title")}
      </Text>
      <Text className="font-body text-base text-muted">{t("oversight.mobile.signIn.body")}</Text>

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
            <ListGroup.ItemTitle>{LOCALE_INFO[locale].nativeLabel}</ListGroup.ItemTitle>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <ForwardChevron color={muted} />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>

      <SectionLabel>{t("oversight.mobile.signIn.officials")}</SectionLabel>
      {!demo.available ? (
        <EmptyState
          body={t("oversight.mobile.signIn.liveBody")}
          icon={UserRoundX}
          title={t("oversight.mobile.signIn.liveTitle")}
        />
      ) : demo.officials.length === 0 ? (
        <View className="items-center py-10">
          <Spinner accessibilityLabel={t("oversight.mobile.loading")} />
        </View>
      ) : (
        <ListGroup>
          {demo.officials.map((o) => {
            const name = text(o.name);
            const role = td(`oversight.role.${o.role}`, o.role);
            return (
              <ListGroup.Item
                key={o.id}
                accessibilityHint={t("oversight.mobile.signIn.asHint")}
                accessibilityLabel={t("oversight.mobile.signIn.as", {
                  name,
                  role,
                  reach: text(o.reachLabel),
                })}
                accessibilityRole="button"
                accessibilityState={{ busy: busy === o.id, disabled: busy !== null }}
                disabled={busy !== null}
                onPress={() => void signIn(o.id)}
              >
                <ListGroup.ItemPrefix>
                  <PersonAvatar picture={o.picture} seed={o.id} size="md" />
                </ListGroup.ItemPrefix>
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle>{name}</ListGroup.ItemTitle>
                  <ListGroup.ItemDescription>
                    {`${role} · ${text(o.reachLabel)}`}
                  </ListGroup.ItemDescription>
                </ListGroup.ItemContent>
                <ListGroup.ItemSuffix>
                  {busy === o.id ? <Spinner size="sm" /> : <ForwardChevron color={muted} />}
                </ListGroup.ItemSuffix>
              </ListGroup.Item>
            );
          })}
        </ListGroup>
      )}
      <Text className="font-body text-xs text-muted">{t("oversight.mobile.signIn.sample")}</Text>
    </ScrollView>
  );
}
