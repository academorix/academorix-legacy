import { useAwardSpecialCard } from "@academorix/api/react";
import {
  SPECIAL_CARD_KINDS,
  SPECIAL_CARD_TITLE,
  validateSpecialCard,
  type Id,
  type SpecialCardKind,
  type SportKey,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import {
  BottomSheet,
  Button,
  Description,
  Input,
  Label,
  TextField,
  useBottomSheetAwareHandlers,
  useToast,
} from "heroui-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { SPECIAL_CARD_KEY, SPECIAL_PROMPT_KEY } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";

type Toast = ReturnType<typeof useToast>["toast"];
type Award = ReturnType<typeof useAwardSpecialCard>;
type T = ReturnType<typeof useI18n>["t"];

/**
 * A coach awards a special card (Player of the Match, Most Improved, Tournament, Academy
 * Graduate). Independent of the rating — a Bronze player can be Player of the Match. The
 * server checks the coach coaches this athlete and validates the title.
 *
 * A HeroUI `BottomSheet`. Its portal host sits above the app's providers, so the mutation,
 * toast and `t` are taken here and handed to the form rendered inside the portal.
 */
export function AwardSpecialSheet({
  open,
  onClose,
  athleteId,
  firstName,
  sportKey,
}: {
  open: boolean;
  onClose: () => void;
  athleteId: Id<"athlete">;
  firstName: string;
  sportKey: SportKey;
}) {
  const { t } = useI18n();
  const award = useAwardSpecialCard();
  const { toast } = useToast();
  // A fresh form each time the sheet opens; the old one stays mounted through the close animation.
  const [session, setSession] = useState(0);
  useEffect(() => {
    if (open) setSession((n) => n + 1);
  }, [open]);

  return (
    <BottomSheet isOpen={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content keyboardBehavior="interactive" keyboardBlurBehavior="restore">
          <View className="gap-5 pb-6">
            <View className="flex-row items-center justify-between gap-3">
              <BottomSheet.Title className="flex-1 font-heading-semibold text-xl">
                {t("mobile.ui.award.title")}
              </BottomSheet.Title>
              <BottomSheet.Close accessibilityLabel={t("mobile.ui.close")} />
            </View>
            <BottomSheet.Description className="font-body text-sm text-muted">
              {t("mobile.ui.award.intro", { name: firstName })}
            </BottomSheet.Description>
            <Form
              key={session}
              onClose={onClose}
              athleteId={athleteId}
              firstName={firstName}
              sportKey={sportKey}
              award={award}
              toast={toast}
              t={t}
            />
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}

function Form({
  onClose,
  athleteId,
  firstName,
  sportKey,
  award,
  toast,
  t,
}: {
  onClose: () => void;
  athleteId: Id<"athlete">;
  firstName: string;
  sportKey: SportKey;
  award: Award;
  toast: Toast;
  t: T;
}) {
  const keyboard = useBottomSheetAwareHandlers();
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
          onClose();
        },
        onError: (e) => setError(e instanceof Error ? e.message : t("mobile.ui.award.failed")),
      },
    );
  };

  return (
    <View className="gap-5">
      <View className="flex-row flex-wrap gap-2">
        {SPECIAL_CARD_KINDS.map((k) => (
          <FilterChip
            key={k}
            label={t(SPECIAL_CARD_KEY[k])}
            selected={kind === k}
            onPress={() => {
              setKind(k);
              setError(null);
            }}
          />
        ))}
      </View>
      <TextField isRequired={rule.required}>
        <Label className="font-body-semibold">
          {rule.required ? prompt : t("mobile.ui.award.promptOptional", { prompt })}
        </Label>
        <Input
          accessibilityLabel={prompt}
          value={title}
          onChangeText={(v) => {
            setTitle(v);
            setError(null);
          }}
          onFocus={keyboard.onFocus}
          onBlur={keyboard.onBlur}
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
      <Button onPress={save} isDisabled={award.isPending}>
        {award.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.ui.award.submit", { card: t(SPECIAL_CARD_KEY[kind]) })}
        </Button.Label>
      </Button>
    </View>
  );
}
