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
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { useState } from "react";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";

import { useToast } from "@/src/functions/toast.function";
import { SPECIAL_DESIGNS } from "@/src/components/player-card/special-designs";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { QueryPending } from "@/src/components/ui/screen";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { SPECIAL_CARD_KEY, SPECIAL_PROMPT_KEY } from "@/src/functions/domain-labels.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { validationMessage } from "@/src/functions/validation-messages.function";
import { FormField } from "@/src/components/ui/form-field";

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
          testID="awardSpecial.error.back"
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

  // The athlete must exist (server re-checks)
  if (!q.data)
    return <QueryPending query={q} rows={3} title={t("mobile.queryState.title.player")} />;

  const name = firstName ?? "…";

  return (
    <View className="gap-5 p-4 pb-8">
      <SheetHeader
        title={t("mobile.ui.award.title")}
        subtitle={t("mobile.ui.award.intro", { name })}
      />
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
  const online = useIsOnline();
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
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("mobile.ui.award.kindsA11y")}
        className="flex-row flex-wrap gap-3"
      >
        {SPECIAL_CARD_KINDS.map((k) => {
          const design = SPECIAL_DESIGNS[k];
          const c = design.colors;
          const on = kind === k;
          return (
            <PressableScale
              key={k}
              testID={`award-special-kind-${k}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, checked: on }}
              accessibilityLabel={t(SPECIAL_CARD_KEY[k])}
              onPress={() => {
                if (kind !== k) void Haptics.selectionAsync().catch(() => undefined);
                setKind(k);
                setError(null);
              }}
              className="min-h-16 flex-row items-center gap-2.5 rounded-md p-3"
              style={{
                width: "48%",
                backgroundColor: c.ground,
                borderColor: c.edge,
                borderWidth: on ? 3 : 1,
                borderStyle: design.edgeStyle,
                borderCurve: "continuous",
                opacity: on ? 1 : 0.8,
              }}
            >
              <View
                className="size-9 items-center justify-center rounded-full"
                style={{ backgroundColor: c.edge }}
              >
                <Icon as={design.icon} size={18} rawColor={c.ground} />
              </View>
              <Text
                numberOfLines={2}
                className="flex-1 font-body-semibold text-sm"
                style={{ color: c.ink }}
              >
                {t(SPECIAL_CARD_KEY[k])}
              </Text>
              {on ? <Icon as={Check} size={16} rawColor={c.ink} strokeWidth={2.5} /> : null}
            </PressableScale>
          );
        })}
      </View>
      <FormField
        label={rule.required ? prompt : t("mobile.ui.award.promptOptional", { prompt })}
        labelClassName="font-body-semibold"
        required={rule.required}
        description={t("mobile.ui.award.hint")}
        descriptionClassName="font-body text-xs"
        accessibilityLabel={prompt}
        testID="award-special-title"
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          setError(null);
        }}
        placeholder={rule.required ? t("mobile.ui.award.required") : t("mobile.ui.award.optional")}
        inputClassName="font-body"
        inputProps={{ maxLength: 40 }}
      />
      {error ? (
        <Text accessibilityRole="alert" className="font-body text-sm text-danger">
          {error}
        </Text>
      ) : null}
      {!online ? (
        <Text
          testID="award-special-offline"
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      <Button
        onPress={save}
        isDisabled={award.isPending || !online}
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
