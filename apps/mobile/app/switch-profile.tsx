import { avatarRoleForAny, type Persona } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, ListGroup } from "heroui-native";
import { Check } from "lucide-react-native";
import { Alert, ScrollView, Text, View } from "react-native";

import { Crest } from "@/components/brand/crest";
import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Eyebrow, Title } from "@/components/ui/typography";
import { PERSONAS } from "@/lib/persona";
import { useSignedIn } from "@/lib/session";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";
import { useLeaveGuard } from "@/lib/leave-guard";

const PERSONA_PICTOGRAM: Record<Persona, PictoName> = {
  coach: "coach",
  family: "guardian",
  athlete: "athlete",
  staff: "report",
};

/**
 * Role switcher (within the academy) + academy list (workspace switcher) + sign out.
 *
 * `?firstRun=1` (spec 054 OD-2): `app/index.tsx` opens it for a member with several personas and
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
      <Title>
        {t(firstRun ? "mobile.switchProfile.firstRun.title" : "mobile.header.profiles")}
      </Title>
      {firstRun ? (
        <Text className="font-body text-base text-muted">
          {t("mobile.switchProfile.firstRun.body")}
        </Text>
      ) : null}
      <View
        accessible
        accessibilityLabel={`${me.user.firstName} ${me.user.lastName}, ${me.user.email}`}
        className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
      >
        <Avatar
          role={avatarRoleForAny(me.grants.map((g) => g.role))}
          firstName={me.user.firstName}
          lastName={me.user.lastName}
          photoUrl={me.user.avatarUrl}
          size="lg"
          seed={me.user.id}
          choice={me.user.avatarChoice}
        />
        <View className="flex-1">
          <Text className="font-heading-semibold text-xl text-foreground">
            {me.user.firstName} {me.user.lastName}
          </Text>
          <Text className="font-body text-sm text-muted">{me.user.email}</Text>
        </View>
      </View>

      {me.personas.length > 1 ? (
        <View className="gap-2">
          <Eyebrow>{t("mobile.switch.profile.viewAs")}</Eyebrow>
          <ListGroup className="rounded-md">
            {me.personas.map((p) => (
              <ListGroup.Item
                key={p}
                testID={`switchProfile.persona.${p}`}
                onPress={() => void choose(p)}
                accessibilityRole="button"
                accessibilityLabel={t("mobile.switch.profile.viewAsLabel", {
                  persona: t(PERSONAS[p].labelKey),
                  description: t(PERSONAS[p].descriptionKey),
                })}
                accessibilityState={{ selected: p === persona }}
              >
                <ListGroup.ItemPrefix>
                  <View className="size-10 items-center justify-center rounded-md bg-surface-secondary">
                    <Pictogram
                      name={PERSONA_PICTOGRAM[p]}
                      size={24}
                      color={p === persona ? "link" : "muted"}
                      active={p === persona}
                    />
                  </View>
                </ListGroup.ItemPrefix>
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle className="font-body-semibold">
                    {t(PERSONAS[p].labelKey)}
                  </ListGroup.ItemTitle>
                  <ListGroup.ItemDescription className="font-body">
                    {t(PERSONAS[p].descriptionKey)}
                  </ListGroup.ItemDescription>
                </ListGroup.ItemContent>
                {p === persona ? (
                  <ListGroup.ItemSuffix>
                    <Icon as={Check} size={18} color="link" />
                  </ListGroup.ItemSuffix>
                ) : null}
              </ListGroup.Item>
            ))}
          </ListGroup>
        </View>
      ) : null}

      <View className="gap-2">
        <Eyebrow>{t("common.academy")}</Eyebrow>
        <ListGroup className="rounded-md">
          {me.memberships.map((m) => (
            <ListGroup.Item
              key={m.tenant.id}
              accessible
              accessibilityLabel={
                m.tenant.id === me.activeTenantId
                  ? t("mobile.switch.profile.currentAcademy", { name: m.tenant.name })
                  : m.tenant.name
              }
            >
              <ListGroup.ItemPrefix>
                <Crest
                  name={m.tenant.name}
                  color={m.tenant.brandColor}
                  logoUrl={m.tenant.logoUrl}
                  height={36}
                />
              </ListGroup.ItemPrefix>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">
                  {m.tenant.name}
                </ListGroup.ItemTitle>
                <ListGroup.ItemDescription className="font-body">
                  {m.personas.map((p) => t(PERSONAS[p].labelKey)).join(" · ")}
                </ListGroup.ItemDescription>
              </ListGroup.ItemContent>
              {m.tenant.id === me.activeTenantId ? (
                <ListGroup.ItemSuffix>
                  <Icon as={Check} size={18} color="link" />
                </ListGroup.ItemSuffix>
              ) : null}
            </ListGroup.Item>
          ))}
        </ListGroup>
      </View>

      <Button
        variant="danger-soft"
        onPress={confirmSignOut}
        accessibilityLabel={t("mobile.switch.profile.signOut")}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.switch.profile.signOut")}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
