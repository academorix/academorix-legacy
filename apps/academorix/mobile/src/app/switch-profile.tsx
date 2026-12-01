import { avatarRoleForAny, type Persona } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Alert, ScrollView, Text, View } from "react-native";

import { Crest } from "@/src/components/brand/crest";
import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";
import { Avatar } from "@/src/components/ui/avatar";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSignedIn } from "@/src/components/session/session";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useLeaveGuard } from "@/src/functions/leave-guard.function";

const PERSONA_PICTOGRAM: Record<Persona, PictoName> = {
  coach: "coach",
  family: "guardian",
  athlete: "athlete",
  staff: "report",
};

/**
 * Role switcher (within the academy) + academy list (workspace switcher) + sign out.
 *
 * `?firstRun=1` (spec 054 OD-2): `src/app/index.tsx` opens it for a member with several personas and
 * none remembered for this academy on this device. Picking one remembers it and goes home.
 */
export default function SwitchProfile() {
  const { t } = useI18n();
  const { me, persona, setPersona, signOut } = useSignedIn();
  const leaveGuard = useLeaveGuard();
  const firstRun = useLocalSearchParams<{ firstRun?: string }>().firstRun === "1";

  const choose = async (p: Persona) => {
    void Haptics.selectionAsync();
    await setPersona(p);
    if (router.canDismiss()) router.dismissAll();
    router.replace(PERSONAS[p].root);
  };

  const confirmSignOut = () => {
    // Unsent offline entries: the queue warning is the confirmation (spec 054 11.6).
    if (leaveGuard.unsent > 0) {
      void leaveGuard.confirmLeave().then((ok) => {
        if (!ok) return;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void signOut();
      });
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("mobile.switch.profile.signOutTitle"), t("mobile.switch.profile.signOutBody"), [
      { text: t("mobile.switch.profile.cancel"), style: "cancel" },
      {
        text: t("mobile.switch.profile.signOut"),
        style: "destructive",
        onPress: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void signOut();
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-background">
      {firstRun ? null : <ToneGlow testID="switchProfile.glow" height={240} />}
      <ScrollView
        {...verticalScrollProps()}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 px-5 pb-10 pt-6"
        testID={firstRun ? "switchProfile.firstRun" : undefined}
      >
        {firstRun ? (
          <Stack.Screen
            options={{ title: t("mobile.switchProfile.firstRun.title"), gestureEnabled: false }}
          />
        ) : null}
        {firstRun ? (
          <HeroPoster
            index={0}
            testID="switchProfile.poster"
            eyebrow={t("mobile.header.profiles")}
            title={t("mobile.switchProfile.firstRun.title")}
          />
        ) : (
          <Rise index={0}>
            <Title>{t("mobile.header.profiles")}</Title>
          </Rise>
        )}
        {firstRun ? (
          <Text className="font-body text-base text-muted">
            {t("mobile.switchProfile.firstRun.body")}
          </Text>
        ) : null}
        <Rise index={1}>
          <View
            accessible
            accessibilityLabel={`${me.user.firstName} ${me.user.lastName}, ${me.user.email}`}
            className="flex-row items-center gap-3 rounded-xl border border-border bg-surface p-4"
          >
            <Avatar
              role={avatarRoleForAny(me.grants.map((g) => g.role))}
              firstName={me.user.firstName}
              lastName={me.user.lastName}
              photoUrl={me.user.avatarUrl}
              size="lg"
              seed={me.user.id}
              avatar={me.user.avatar}
            />
            <View className="min-w-0 flex-1">
              <Text
                numberOfLines={2}
                maxFontSizeMultiplier={1.4}
                className="font-heading-semibold text-xl text-foreground"
              >
                {me.user.firstName} {me.user.lastName}
              </Text>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
                className="font-body text-sm text-muted"
              >
                {me.user.email}
              </Text>
            </View>
          </View>
        </Rise>

        {me.personas.length > 1 ? (
          <Rise index={2} className="gap-2">
            <Eyebrow className="px-1">{t("mobile.switch.profile.viewAs")}</Eyebrow>
            <View accessibilityRole="radiogroup" className="gap-3">
              {me.personas.map((p) => {
                const current = p === persona;
                return (
                  <PressableScale
                    key={p}
                    testID={`switchProfile.persona.${p}`}
                    onPress={() => void choose(p)}
                    accessibilityRole="button"
                    accessibilityLabel={t("mobile.switch.profile.viewAsLabel", {
                      persona: t(PERSONAS[p].labelKey),
                      description: t(PERSONAS[p].descriptionKey),
                    })}
                    accessibilityState={{ selected: current }}
                    className={`min-h-16 flex-row items-center gap-3 rounded-lg border p-3 ${
                      current ? "border-accent bg-accent-soft" : "border-border bg-surface"
                    }`}
                  >
                    <View className="size-11 items-center justify-center rounded-md bg-surface-secondary">
                      <Pictogram
                        name={PERSONA_PICTOGRAM[p]}
                        size={24}
                        color={current ? "link" : "muted"}
                        active={current}
                      />
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.4}
                        className="font-body-semibold text-base text-foreground"
                      >
                        {t(PERSONAS[p].labelKey)}
                      </Text>
                      <Text
                        numberOfLines={2}
                        maxFontSizeMultiplier={1.4}
                        className="font-body text-sm text-muted"
                      >
                        {t(PERSONAS[p].descriptionKey)}
                      </Text>
                    </View>
                    {current ? (
                      <Pill label={t("mobile.switch.academy.current")} tone="success" />
                    ) : null}
                  </PressableScale>
                );
              })}
            </View>
          </Rise>
        ) : null}

        <Rise index={3} className="gap-2">
          <Eyebrow className="px-1">{t("common.academy")}</Eyebrow>
          <View className="overflow-hidden rounded-xl border border-border bg-surface">
            {me.memberships.map((m, i) => {
              const current = m.tenant.id === me.activeTenantId;
              return (
                <View
                  key={m.tenant.id}
                  accessible
                  accessibilityLabel={
                    current
                      ? t("mobile.switch.profile.currentAcademy", { name: m.tenant.name })
                      : m.tenant.name
                  }
                  className={`min-h-16 flex-row items-center gap-3 px-4 py-2 ${
                    i > 0 ? "border-t border-separator" : ""
                  }`}
                >
                  <Crest
                    name={m.tenant.name}
                    color={m.tenant.brandColor}
                    logoUrl={m.tenant.logoUrl}
                    height={36}
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      numberOfLines={2}
                      maxFontSizeMultiplier={1.4}
                      className="font-body-semibold text-base text-foreground"
                    >
                      {m.tenant.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.4}
                      className="font-body text-sm text-muted"
                    >
                      {m.personas.map((p) => t(PERSONAS[p].labelKey)).join(" · ")}
                    </Text>
                  </View>
                  {current ? (
                    <Pill label={t("mobile.switch.academy.current")} tone="success" />
                  ) : null}
                </View>
              );
            })}
          </View>
        </Rise>

        <Rise index={4}>
          <Button
            testID="switchProfile.signOut"
            variant="danger-soft"
            onPress={confirmSignOut}
            accessibilityLabel={t("mobile.switch.profile.signOut")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.switch.profile.signOut")}
            </Button.Label>
          </Button>
        </Rise>
      </ScrollView>
    </View>
  );
}
