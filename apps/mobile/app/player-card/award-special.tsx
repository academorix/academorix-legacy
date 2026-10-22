import { useAthlete, useAwardSpecialCard } from "@academorix/api/react";
import {
  SPECIAL_CARD_KINDS,
  SPECIAL_CARD_TITLE,
  SPORTS,
  validateSpecialCard,
  type Id,
  type SpecialCardKind,
  type SportKey,
  isId,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Button, Description, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";

import { useToast } from "@/lib/toast";
import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { SPECIAL_CARD_KEY, SPECIAL_PROMPT_KEY } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";

/**
 * Native formSheet route for awarding a special card (Player of the Match,
 * Most Improved, Tournament, Academy Graduate). Independent of the rating —
 * a Bronze player can be Player of the Match. The server checks the coach
 * coaches this athlete and validates the title.
 *
 * Route params: athleteId (public id), sportKey.
 * Opens above a pushed screen (the athlete profile).
 */
export default function AwardSpecialRoute() {
  const { t } = useI18n();
  const { athleteId, sportKey } = useLocalSearchParams<{
    athleteId: string;
    sportKey: string;
  }>();

  // Validate athleteId prefix
  const validAthleteId = isId("athlete", athleteId) ? (athleteId as Id<"athlete">) : null;
  // Validate sportKey
  const validSportKey = sportKey && sportKey in SPORTS ? (sportKey as SportKey) : null;

  if (!validAthleteId || !validSportKey) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
        <Text className="text-center font-body text-base text-muted">
          {t("console.state.loadFailedBody")}
        </Text>
        <Button
          variant="secondary"
          onPress={() => router.back()}
          accessibilityLabel={t("mobile.ui.close")}
        >
          <Button.Label className="font-body-semibold">{t("mobile.ui.close")}</Button.Label>
        </Button>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.ui.award.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.55, 0.9],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      <AwardSpecialForm athleteId={validAthleteId} sportKey={validSportKey} />
    </>
  );
}

function AwardSpecialForm({
  athleteId,
  sportKey,
}: {
  athleteId: Id<"athlete">;
  sportKey: SportKey;
}) {
  const { t } = useI18n();
  const q = useAthlete(athleteId);
  const award = useAwardSpecialCard();
  const { toast } = useToast();

  const firstName = q.data?.athlete.firstName;

  if (!q.data) {
    // The athlete must exist (server re-checks)
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Text className="font-body text-muted">
          {q.isLoading ? t("console.state.loading") : t("console.state.loadFailedBody")}
        </Text>
      </View>
    );
  }

  const name = firstName ?? "…";

  return (
    <View className="gap-5 p-6 pb-8">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-heading-semibold text-xl text-foreground">
          {t("mobile.ui.award.title")}
        </Text>
      </View>
      <Text className="font-body text-sm text-muted">{t("mobile.ui.award.intro", { name })}</Text>
      <Form
        athleteId={athleteId}
        firstName={name}
        sportKey={sportKey}
        award={award}
        toast={toast}
        t={t}
      />
    </View>
  );
}

function Form({
  athleteId,
  firstName,
  sportKey,
  award,
  toast,
  t,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
  sportKey: SportKey;
  award: ReturnType<typeof useAwardSpecialCard>;
  toast: ReturnType<typeof useToast>["toast"];
  t: ReturnType<typeof useI18n>["t"];
}) {
  const [kind, setKind] = useState<SpecialCardKind>("player_of_match");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rule = SPECIAL_CARD_TITLE[kind];
  const prompt = t(SPECIAL_PROMPT_KEY[kind]);

  const save = () => {
    const errors = validateSpecialCard({ kind, title });
    const first = Object.values(errors)[0];
    if (first) return setError(validationMessage(t, first));
    award.mutate(
      { athleteId, sportKey, kind, title: title.trim() || null },
      {
        onSuccess: (s) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => undefined,
          );
          toast.show({
            variant: "success",
            label: t("mobile.ui.award.done", {
              card: t(SPECIAL_CARD_KEY[s.kind]),
              name: firstName,
            }),
          });
          router.back();
        },
        onError: (e) => setError(e instanceof Error ? e.message : t("mobile.ui.award.failed")),
      },
    );
  };

  return (
    <View className="gap-5">
      <View className="flex-row flex-wrap gap-2">
        {SPECIAL_CARD_KINDS.map((k) => (
          <View key={k} testID={`award-special-kind-${k}`}>
            <FilterChip
              label={t(SPECIAL_CARD_KEY[k])}
              selected={kind === k}
              onPress={() => {
                setKind(k);
                setError(null);
              }}
            />
          </View>
        ))}
      </View>
      <TextField isRequired={rule.required}>
        <Label className="font-body-semibold">
          {rule.required ? prompt : t("mobile.ui.award.promptOptional", { prompt })}
        </Label>
        <Input
          accessibilityLabel={prompt}
          testID="award-special-title"
          value={title}
          onChangeText={(v) => {
            setTitle(v);
            setError(null);
          }}
          maxLength={40}
          placeholder={
            rule.required ? t("mobile.ui.award.required") : t("mobile.ui.award.optional")
          }
          className="font-body"
        />
        <Description className="font-body text-xs">{t("mobile.ui.award.hint")}</Description>
      </TextField>
      {error ? (
        <Text accessibilityRole="alert" className="font-body text-sm text-danger">
          {error}
        </Text>
      ) : null}
      <Button
        onPress={save}
        isDisabled={award.isPending}
        testID="award-special-save"
        accessibilityLabel={t("mobile.ui.award.submit", { card: t(SPECIAL_CARD_KEY[kind]) })}
      >
        {award.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.ui.award.submit", { card: t(SPECIAL_CARD_KEY[kind]) })}
        </Button.Label>
      </Button>
    </View>
  );
}
