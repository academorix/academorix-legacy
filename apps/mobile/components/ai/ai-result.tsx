import type { AiFailure } from "@academorix/api";
import * as Haptics from "@/lib/haptics";
import { Button, Spinner, TextArea, TextField } from "heroui-native";
import { RotateCcw, Share2 } from "lucide-react-native";
import { useState } from "react";
import { Share, Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { Icon } from "@/components/ui/icon";
import type { AcademorixMessageKey } from "@/lib/message";
import { useI18n } from "@/lib/i18n";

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
  | { status: "done"; text: string };

export const FAILURE_KEY: Record<AiFailure, AcademorixMessageKey> = {
  off: "mobile.ai.error.off",
  notConfigured: "mobile.ai.error.notConfigured",
  cap: "mobile.ai.error.cap",
  rate: "mobile.ai.error.rate",
  denied: "mobile.ai.error.denied",
  notFound: "mobile.ai.error.notFound",
  unavailable: "mobile.ai.error.unavailable",
  noConsent: "mobile.ai.error.noConsent",
  refused: "mobile.ai.error.refused",
  generic: "mobile.ai.error.generic",
};

export function AiResult({ state, onRetry }: { state: AiRunState; onRetry: () => void }) {
  const { t } = useI18n();
  if (state.status === "idle") return null;
  if (state.status === "running")
    return (
      <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2 py-2">
        <Spinner size="sm" />
        <Text className="font-body text-sm text-muted">{t("mobile.ai.writing")}</Text>
      </View>
    );
  if (state.status === "failed")
    return (
      <View accessibilityLiveRegion="polite" className="gap-2 py-1">
        <Text className="font-body text-sm text-foreground">{t(FAILURE_KEY[state.failure])}</Text>
        {state.failure === "generic" || state.failure === "rate" ? (
          <Button
            size="sm"
            variant="secondary"
            accessibilityLabel={t("mobile.ai.retry")}
            onPress={onRetry}
            className="self-start"
          >
            <Icon as={RotateCcw} size={14} />
            <Button.Label className="font-body-semibold">{t("mobile.ai.retry")}</Button.Label>
          </Button>
        ) : null}
      </View>
    );
  // Keyed by the answer: a new answer starts a fresh editable draft.
  return <Draft key={state.text} text={state.text} />;
}

function Draft({ text }: { text: string }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(text);
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-1.5">
        <AiMark size={14} />
        <Text className="font-body-semibold text-xs text-muted">{t("mobile.ai.label")}</Text>
      </View>
      <TextField>
        <TextArea
          value={draft}
          onChangeText={setDraft}
          accessibilityLabel={t("mobile.ai.draftLabel")}
          accessibilityHint={t("mobile.ai.draftHint")}
          numberOfLines={8}
          className="font-body"
        />
      </TextField>
      <Text className="font-body text-xs text-muted">{t("mobile.ai.draftNote")}</Text>
      <Button
        size="sm"
        variant="secondary"
        accessibilityLabel={t("mobile.ai.share")}
        className="self-start"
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
