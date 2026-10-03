import type { Persona } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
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

const PERSONA_PICTOGRAM: Record<Persona, PictoName> = {
  coach: "coach",
  family: "guardian",
  athlete: "athlete",
};

/** Role switcher (within the academy) + academy list (workspace switcher) + sign out. */
export default function SwitchProfile() {
  const { me, persona, setPersona, signOut } = useSignedIn();

  const choose = async (p: Persona) => {
    void Haptics.selectionAsync();
    await setPersona(p);
    if (router.canDismiss()) router.dismissAll();
    router.replace(PERSONAS[p].root);
  };

  const confirmSignOut = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert("Sign out?", "You'll need to sign in again to see your academy.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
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
    >
      <Title>Profiles</Title>
      <View
        accessible
        accessibilityLabel={`${me.user.firstName} ${me.user.lastName}, ${me.user.email}`}
        className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
      >
        <Avatar
          firstName={me.user.firstName}
          lastName={me.user.lastName}
          photoUrl={me.user.avatarUrl}
          size="lg"
          seed={me.user.id}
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
          <Eyebrow>View as</Eyebrow>
          <ListGroup className="rounded-md">
            {me.personas.map((p) => (
              <ListGroup.Item
                key={p}
                onPress={() => void choose(p)}
                accessibilityRole="button"
                accessibilityLabel={`View as ${PERSONAS[p].label}. ${PERSONAS[p].description}`}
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
                    {PERSONAS[p].label}
                  </ListGroup.ItemTitle>
                  <ListGroup.ItemDescription className="font-body">
                    {PERSONAS[p].description}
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
        <Eyebrow>Academy</Eyebrow>
        <ListGroup className="rounded-md">
          {me.memberships.map((m) => (
            <ListGroup.Item
              key={m.tenant.id}
              accessible
              accessibilityLabel={`${m.tenant.name}${m.tenant.id === me.activeTenantId ? ", current academy" : ""}`}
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
                  {m.personas.map((p) => PERSONAS[p].label).join(" · ")}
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

      <Button variant="danger-soft" onPress={confirmSignOut} accessibilityLabel="Sign out">
        <Button.Label className="font-body-semibold">Sign out</Button.Label>
      </Button>
    </ScrollView>
  );
}
