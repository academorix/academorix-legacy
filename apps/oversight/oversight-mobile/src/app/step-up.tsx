import { isApiError } from "@academorix/oversight-api";
import { refreshOversight, useCompleteStepUp, useSession } from "@academorix/oversight-api/react";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  TextField,
  useThemeColor,
  useToast,
} from "heroui-native";
import { KeyRound, TriangleAlert } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { markStepUpSheet } from "@/src/components/step-up-host/step-up-host";
import { SheetTitle } from "@/src/components/work/work";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  cleanStepUpCode,
  STEP_UP_CODE_LENGTH,
  stepUpMinutes,
  stepUpWhyFrom,
} from "@/src/functions/step-up.function";

/*
 * Confirm it's you (M3, ACA-1331; spec 7.8.5): a code from the official's authenticator app, asked
 * for when the server refuses a call for a fresh proof (deciding an approval, a named record, a
 * sensitive export, a security setting) or for the authority's second factor. The sheet takes the
 * code (`completeStepUp`), says how many tries are left or when the lock ends, and after a right
 * code asks the person to do the same thing again: the refused call is never replayed for them. A
 * passkey is a way in, never a step-up. Opened by `StepUpHost`, never by a screen's own logic.
 */

type Outcome =
  | { kind: "wrong"; left: number }
  | { kind: "locked"; until: string }
  | { kind: "noFactor" }
  | { kind: "failed" };

export default function StepUpSheet() {
  const { t, td, format } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const { toast } = useToast();
  const session = useSession().data;
  const step = useCompleteStepUp();
  const why = stepUpWhyFrom(useLocalSearchParams<{ why?: string }>().why);
  const [code, setCode] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [accent, warning] = useThemeColor(["accent-soft-foreground", "warning"]);
  const authority = session?.authority.shortName ?? "";

  useEffect(() => {
    markStepUpSheet(true);
    return () => markStepUpSheet(false);
  }, []);

  const submit = () => {
    if (code.length !== STEP_UP_CODE_LENGTH || step.isPending) return;
    setOutcome(null);
    step.mutate(
      { code },
      {
        onSuccess: (result) => {
          if (result.outcome === "elevated") {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            toast.show({
              variant: "success",
              label: t("oversight.auth.stepUp.done", {
                minutes: stepUpMinutes(session?.auth.lifetimes.stepUpSeconds),
              }),
            });
            // Everything the refusal left empty is asked again.
            void refreshOversight(qc, "all");
            router.back();
            return;
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setCode("");
          setOutcome(
            result.outcome === "wrong_code"
              ? { kind: "wrong", left: result.attemptsLeft }
              : { kind: "locked", until: result.until },
          );
        },
        onError: (error) => {
          setCode("");
          setOutcome(
            isApiError(error) && error.reason === "no_second_factor"
              ? { kind: "noFactor" }
              : { kind: "failed" },
          );
        },
      },
    );
  };

  const message =
    outcome?.kind === "wrong"
      ? t("oversight.auth.stepUp.wrong", { left: format.number(outcome.left) })
      : outcome?.kind === "locked"
        ? t("oversight.auth.stepUp.locked", { time: format.time(new Date(outcome.until)) })
        : outcome?.kind === "failed"
          ? t("oversight.auth.stepUp.failed")
          : null;

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <View className="flex-row items-center gap-3">
        <View className="size-11 items-center justify-center rounded-full bg-accent-soft">
          <KeyRound color={accent} size={22} />
        </View>
        <View className="flex-1">
          <SheetTitle subtitle={authority || undefined} title={t("oversight.auth.stepUp.title")} />
        </View>
      </View>
      <Text className="font-body text-base text-foreground">
        {td(`oversight.auth.stepUp.why.${why}`, t("oversight.mobile.stepUp.why"), { authority })}
      </Text>
      {outcome?.kind === "noFactor" ? (
        <View
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          className="flex-row gap-3 rounded-xl bg-surface px-4 py-3"
        >
          <TriangleAlert color={warning} size={20} />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("oversight.auth.stepUp.noFactor")}
          </Text>
        </View>
      ) : (
        <TextField isInvalid={Boolean(message)}>
          <Label>{t("oversight.auth.stepUp.label")}</Label>
          <Input
            autoFocus
            accessibilityLabel={t("oversight.auth.stepUp.label")}
            autoComplete="one-time-code"
            className="font-body-semibold text-xl tracking-widest"
            editable={outcome?.kind !== "locked"}
            keyboardType="number-pad"
            maxLength={STEP_UP_CODE_LENGTH + 4}
            placeholder="000000"
            textContentType="oneTimeCode"
            value={code}
            onChangeText={(typed) => {
              setOutcome((o) => (o?.kind === "locked" ? o : null));
              setCode(cleanStepUpCode(typed));
            }}
            onSubmitEditing={submit}
          />
          <Description>{t("oversight.mobile.stepUp.hint")}</Description>
          {message ? <FieldError>{message}</FieldError> : null}
        </TextField>
      )}
      <Button
        accessibilityState={{ busy: step.isPending }}
        isDisabled={
          code.length !== STEP_UP_CODE_LENGTH || step.isPending || outcome?.kind === "locked"
        }
        size="lg"
        variant="primary"
        onPress={submit}
      >
        <Button.Label>{t("oversight.auth.stepUp.confirm")}</Button.Label>
      </Button>
      <Button size="lg" variant="ghost" onPress={() => router.back()}>
        <Button.Label>{t("oversight.auth.stepUp.cancel")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
