import { useCreateSkillChallenge, useFlag, useTeamSkillChallenges } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, RadioGroup } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { skillKindLabel } from "@/src/components/skills/labels";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/**
 * The coach sets a skills challenge for a team (formSheet). The kinds are the ones the team's
 * sport offers, answered by the server from `sport()`; the server checks the coach again.
 */
export default function NewSkillChallenge() {
  const { t } = useI18n();
  const { teamId } = useLocalSearchParams<{ teamId: string }>();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useTeamSkillChallenges(teamId as Id<"team">, on);
  const create = useCreateSkillChallenge();
  const online = useIsOnline();
  const { toast } = useToast();
  const [kind, setKind] = useState<string | undefined>(undefined);
  const [note, setNote] = useState("");

  const submit = async () => {
    if (!kind || !teamId) return;
    try {
      await create.mutateAsync({ teamId: teamId as Id<"team">, kind, note: note.trim() || null });
      toastSuccess(toast, t("mobile.skills.created"));
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.skills.createFailed"), e);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 p-6 pb-10"
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen
        options={{
          title: t("mobile.skills.new"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.7, 0.95],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      {/* The tone pool in the team's programme sits behind the head. */}
      <ToneGlow testID="skills.new.glow" programme={q.data?.team.sportKey} height={200} />
      <SheetHeader
        title={t("mobile.skills.new")}
        subtitle={q.data ? memberText(q.data.team.name) : undefined}
      />
      {!q.data ? (
        <QueryPending query={q} rows={3} title={t("mobile.queryState.title.challenge")} />
      ) : !q.data.coach ? (
        // The server says this person does not coach the team: not the same as an empty catalogue.
        <Empty
          compact
          pictogram="report"
          testID="skills.new.notCoach"
          title={t("mobile.development.state.notCoachTitle")}
          description={t("mobile.development.state.notCoachBody")}
        />
      ) : q.data.catalogue.length === 0 ? (
        <Empty compact pictogram="report" title={t("mobile.skills.noCatalogue")} />
      ) : (
        <Rise index={0} className="gap-4">
          <Text className="font-body text-sm text-muted">
            {t("mobile.coachDev.skills.newHint")}
          </Text>
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.skills.kindLabel")}
          </Text>
          <RadioGroup value={kind} onValueChange={setKind} className="gap-1">
            {q.data.catalogue.map((k) => {
              const label = skillKindLabel(t, q.data.team.sportKey, k);
              return (
                <RadioGroup.Item
                  key={k}
                  value={k}
                  accessibilityLabel={label}
                  className="min-h-11"
                  testID={`skills.kind.${k}`}
                >
                  {label}
                </RadioGroup.Item>
              );
            })}
          </RadioGroup>
          <FormField
            label={t("mobile.skills.noteLabel")}
            labelClassName="font-body-semibold"
            testID="skills.note"
            value={note}
            onChangeText={setNote}
            placeholder={t("mobile.skills.notePlaceholder")}
            inputClassName="font-body"
            inputProps={{ maxLength: 200 }}
          />
          <Button
            size="lg"
            testID="skills.create"
            isDisabled={!kind || create.isPending || !online}
            onPress={() => void submit()}
            accessibilityLabel={t("mobile.skills.create")}
          >
            {create.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{t("mobile.skills.create")}</Button.Label>
          </Button>
          {!online ? (
            <Text
              testID="skills.create.offline"
              accessibilityLiveRegion="polite"
              className="text-center font-body text-xs text-muted"
            >
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
        </Rise>
      )}
    </ScrollView>
  );
}
