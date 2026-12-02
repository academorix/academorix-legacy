import type { AiFailure, AiNotice } from "@academorix/api";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { RotateCcw, Share2 } from "lucide-react-native";
import { useState } from "react";
import { Share, Text, View } from "react-native";

import { AiDraftLabel } from "@/src/components/ui/ai-draft-label";
import { AiThinking } from "@/src/components/ui/ai-thinking";
import { Icon } from "@/src/components/ui/icon";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

/**
 * What an Academorix AI entry point shows after it runs: a "writing" state, the reason it
 * couldn't answer (with a retry where retrying helps), or the answer as an editable draft —
 * labelled AI-generated, editable in place, shared (or copied from the share sheet) by the
 * person. Nothing is saved or sent from here.
 */

export type AiRunState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "failed"; failure: AiFailure }
  | { status: "done"; text: string; credits?: number };

export const FAILURE_KEY: Record<AiFailure, AcademorixMessageKey> = {
  off: "mobile.ai.error.off",
  notConfigured: "mobile.ai.error.notConfigured",
  cap: "mobile.ai.error.cap",
  rate: "mobile.ai.error.rate",
  budget: "mobile.ai.error.budget",
  denied: "mobile.ai.error.denied",
  notFound: "mobile.ai.error.notFound",
  unavailable: "mobile.ai.error.unavailable",
  noConsent: "mobile.ai.error.noConsent",
  imageConsent: "mobile.ai.error.imageConsent",
  refused: "mobile.ai.error.refused",
  generic: "mobile.ai.error.generic",
};

/** Each notice an answer can carry (Idris r2: the image was not read), as one catalog key. */
export const NOTICE_KEY: Record<AiNotice, AcademorixMessageKey> = {
  ai_image_not_read: "mobile.ai.notice.imageNotRead",
};

export function AiResult({ state, onRetry }: { state: AiRunState; onRetry: () => void }) {
  const { t } = useI18n();
  const tn = useTn();
  if (state.status === "idle") return null;
  if (state.status === "running")
    return (
      <View className="py-2">
        <AiThinking label={t("mobile.ai.writing")} />
      </View>
    );
  if (state.status === "failed")
    return (
      <View accessibilityLiveRegion="polite" className="gap-2 py-1">
        <Text className="font-body text-sm text-foreground">{tn(FAILURE_KEY[state.failure])}</Text>
        {/* No retry for "budget": the same question would spend a credit and stop again. */}
        {state.failure === "generic" || state.failure === "rate" ? (
          <Button
            size="sm"
            variant="secondary"
            accessibilityLabel={t("mobile.ai.retry")}
            onPress={onRetry}
            className="min-h-11 self-start"
          >
            <Icon as={RotateCcw} size={14} />
            <Button.Label className="font-body-semibold">{t("mobile.ai.retry")}</Button.Label>
          </Button>
        ) : null}
      </View>
    );
  // Keyed by the answer: a new answer starts a fresh editable draft.
  return (
    <Draft
      key={state.text}
      text={state.text}
      {...(state.credits !== undefined ? { credits: state.credits } : {})}
    />
  );
}

function Draft({ text, credits }: { text: string; credits?: number }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(text);
  return (
    <View className="gap-2">
      <AiDraftLabel {...(credits !== undefined ? { credits } : {})} />
      <FormField
        label={t("mobile.ai.draftLabel")}
        hideLabel
        multiline
        rows={8}
        value={draft}
        onChangeText={setDraft}
        inputClassName="font-body"
        inputProps={{ accessibilityHint: t("mobile.ai.draftHint") }}
      />
      <Text className="font-body text-xs text-muted">{t("mobile.ai.draftNote")}</Text>
      <Button
        size="sm"
        variant="secondary"
        accessibilityLabel={t("mobile.ai.share")}
        className="min-h-11 self-start"
        onPress={() => {
          void Haptics.selectionAsync();
          void Share.share({ message: draft });
        }}
      >
        <Icon as={Share2} size={14} />
        <Button.Label className="font-body-semibold">{t("mobile.ai.share")}</Button.Label>
      </Button>
    </View>
  );
}
