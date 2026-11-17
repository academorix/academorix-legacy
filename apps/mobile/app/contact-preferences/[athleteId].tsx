import { isApiError } from "@academorix/api";
import { useAthlete, useSetGuardianPreferences } from "@academorix/api/react";
import {
  validateCommunicationPrefs,
  type CommunicationChannel,
  type CommunicationPrefs,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, ListGroup, Switch, TextField } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { CHANNELS } from "@/components/athlete-profile/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { QueryPending, usePullRefresh } from "@/components/ui/screen";
import { Face } from "@/components/ui/staff-avatar";
import { ToneGlow } from "@/components/ui/tone-glow";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { useSignedIn } from "@/lib/session";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";

/**
 * How the academy reaches this guardian about this child: channels (in the order switched
 * on = order of preference) and language. The guardian's own link only — the server
 * re-checks. A native formSheet route.
 */
export default function ContactPreferences() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useAthlete(athleteId);
  const { me } = useSignedIn();
  const save = useSetGuardianPreferences();
  const { toast } = useToast();
  const mine = q.data?.guardians.find((g) => g.userId === me.user.id);
  const [prefs, setPrefs] = useState<CommunicationPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = usePullRefresh(() => q.refetch());

  useEffect(() => {
    if (mine && !prefs) setPrefs(mine.communication);
  }, [mine, prefs]);

  if (!q.data || !prefs) return <QueryPending query={q} rows={3} />;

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
    if (problem) return setError(validationMessage(t, problem));
    try {
      await save.mutateAsync({ athleteId, communication: prefs });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.contact.saved") });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(isApiError(e) ? e.message : t("mobile.labels.error.generic"));
    }
  };

  return (
    <ScrollView {...refresh} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <ToneGlow testID="contact.glow" programme={q.data.enrollments[0]?.sportKey} height={200} />
      <View className="flex-row items-center gap-3">
        <Face
          kind="athlete"
          size="lg"
          firstName={q.data.athlete.firstName}
          lastName={q.data.athlete.lastName}
          photoUrl={q.data.athlete.photoUrl}
          seed={q.data.athlete.id}
          avatar={q.data.athlete.avatar}
          sportKey={q.data.enrollments[0]?.sportKey}
        />
        <View className="flex-1 gap-1">
          <Title>{t("mobile.contact.title")}</Title>
          <Text className="font-body text-sm text-muted">
            {t("mobile.contact.about", { name: q.data.athlete.firstName })}
          </Text>
        </View>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.contact.channels")}</Eyebrow>
        <ListGroup className="rounded-md">
          {CHANNELS.map((c) => {
            const rank = prefs.channels.indexOf(c.key);
            const on = rank >= 0;
            return (
              <ListGroup.Item
                key={c.key}
                testID={`contact.channel.${c.key}`}
                accessibilityRole="switch"
                accessibilityLabel={
                  on
                    ? t("mobile.contact.choiceA11y", { channel: t(c.labelKey), rank: rank + 1 })
                    : t(c.labelKey)
                }
                accessibilityState={{ checked: on }}
                onPress={() => toggle(c.key, !on)}
              >
                {/* The order is a number in a ring, so it never rests on colour alone. */}
                <ListGroup.ItemPrefix>
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    className={`size-8 items-center justify-center rounded-full border ${
                      on ? "border-mark bg-accent-soft" : "border-border"
                    }`}
                  >
                    {on ? <DataNum className="text-sm">{String(rank + 1)}</DataNum> : null}
                  </View>
                </ListGroup.ItemPrefix>
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle className="font-body-semibold">
                    {t(c.labelKey)}
                  </ListGroup.ItemTitle>
                  {on ? (
                    <ListGroup.ItemDescription className="font-body">
                      {rank === 0
                        ? t("mobile.contact.firstChoice")
                        : t("mobile.contact.choice", { rank: rank + 1 })}
                    </ListGroup.ItemDescription>
                  ) : null}
                </ListGroup.ItemContent>
                <ListGroup.ItemSuffix>
                  <Switch
                    testID={`contact.channel.${c.key}.switch`}
                    isSelected={on}
                    onSelectedChange={(v) => toggle(c.key, v)}
                    accessibilityLabel={t(c.labelKey)}
                  />
                </ListGroup.ItemSuffix>
              </ListGroup.Item>
            );
          })}
        </ListGroup>
        <Text className="px-1 font-body text-xs text-muted">{t("mobile.contact.hint")}</Text>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("common.language")}</Eyebrow>
        <Segment
          testID="contact.language"
          value={prefs.language}
          onValueChange={(v: string) => {
            void Haptics.selectionAsync();
            setPrefs({ ...prefs, language: v === "ar" ? "ar" : "en" });
          }}
        >
          <Segment.Group>
            <Segment.ScrollView>
              <Segment.Indicator />
              <Segment.Item value="en" testID="contact.language.en">
                <Segment.Label className="font-body-semibold">
                  {t("setting.option.locale.en")}
                </Segment.Label>
              </Segment.Item>
              <Segment.Item value="ar" testID="contact.language.ar">
                <Segment.Label className="font-body-semibold">
                  {t("setting.option.locale.ar")}
                </Segment.Label>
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
        testID="contact.save"
        size="lg"
        isDisabled={save.isPending}
        onPress={() => void submit()}
        accessibilityLabel={t("mobile.contact.savePreferences")}
      >
        {save.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {save.isPending ? t("mobile.contact.saving") : t("mobile.contact.save")}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
