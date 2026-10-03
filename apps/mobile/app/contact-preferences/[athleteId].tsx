import { isApiError } from "@academorix/api";
import { useAthlete, useSetGuardianPreferences } from "@academorix/api/react";
import {
  validateCommunicationPrefs,
  type CommunicationChannel,
  type CommunicationPrefs,
  type Id,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, ListGroup, Switch, TextField, useToast } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { CHANNELS } from "@/components/athlete-profile/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { ListSkeleton } from "@/components/ui/screen";
import { Eyebrow, Title } from "@/components/ui/typography";
import { useSignedIn } from "@/lib/session";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * How the academy reaches this guardian about this child: channels (in the order switched
 * on = order of preference) and language. The guardian's own link only — the server
 * re-checks. A native formSheet route.
 */
export default function ContactPreferences() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useAthlete(athleteId);
  const { me } = useSignedIn();
  const save = useSetGuardianPreferences();
  const { toast } = useToast();
  const mine = q.data?.guardians.find((g) => g.userId === me.user.id);
  const [prefs, setPrefs] = useState<CommunicationPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mine && !prefs) setPrefs(mine.communication);
  }, [mine, prefs]);

  if (!q.data || !prefs) return <ListSkeleton rows={3} />;

  const toggle = (c: CommunicationChannel, on: boolean) => {
    void Haptics.selectionAsync();
    setError(null);
    setPrefs({
      ...prefs,
      channels: on
        ? [...prefs.channels.filter((x) => x !== c), c]
        : prefs.channels.filter((x) => x !== c),
    });
  };
  const problem = validateCommunicationPrefs(prefs);

  const submit = async () => {
    if (problem) return setError(problem);
    try {
      await save.mutateAsync({ athleteId, communication: prefs });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: "Preferences saved" });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(isApiError(e) ? e.message : "Something went wrong. Try again.");
    }
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>Contact me</Title>
        <Text className="font-body text-sm text-muted">About {q.data.athlete.firstName}</Text>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">Channels</Eyebrow>
        <ListGroup className="rounded-md">
          {CHANNELS.map((c) => {
            const rank = prefs.channels.indexOf(c.key);
            const on = rank >= 0;
            return (
              <ListGroup.Item
                key={c.key}
                accessibilityRole="switch"
                accessibilityLabel={on ? `${c.label}, choice ${rank + 1}` : c.label}
                accessibilityState={{ checked: on }}
                onPress={() => toggle(c.key, !on)}
              >
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle className="font-body-semibold">
                    {c.label}
                  </ListGroup.ItemTitle>
                  {on ? (
                    <ListGroup.ItemDescription className="font-body">
                      {rank === 0 ? "First choice" : `Choice ${rank + 1}`}
                    </ListGroup.ItemDescription>
                  ) : null}
                </ListGroup.ItemContent>
                <ListGroup.ItemSuffix>
                  <Switch
                    isSelected={on}
                    onSelectedChange={(v) => toggle(c.key, v)}
                    accessibilityLabel={c.label}
                  />
                </ListGroup.ItemSuffix>
              </ListGroup.Item>
            );
          })}
        </ListGroup>
        <Text className="px-1 font-body text-xs text-muted">
          Switch channels on in the order you prefer them. Urgent safety messages may use every
          channel.
        </Text>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">Language</Eyebrow>
        <Segment
          value={prefs.language}
          onValueChange={(v: string) => {
            void Haptics.selectionAsync();
            setPrefs({ ...prefs, language: v === "ar" ? "ar" : "en" });
          }}
        >
          <Segment.Group>
            <Segment.ScrollView>
              <Segment.Indicator />
              <Segment.Item value="en">
                <Segment.Label className="font-body-semibold">English</Segment.Label>
              </Segment.Item>
              <Segment.Item value="ar">
                <Segment.Label className="font-body-semibold">العربية</Segment.Label>
              </Segment.Item>
            </Segment.ScrollView>
          </Segment.Group>
        </Segment>
      </View>

      {error ? (
        <TextField isInvalid>
          <FieldError>{error}</FieldError>
        </TextField>
      ) : null}

      <Button
        size="lg"
        isDisabled={save.isPending}
        onPress={() => void submit()}
        accessibilityLabel="Save preferences"
      >
        {save.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {save.isPending ? "Saving…" : "Save"}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
