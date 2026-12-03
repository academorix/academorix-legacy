import type { MedicalReadReason } from "@academorix/domain";
import { Button } from "heroui-native";
import { Eye } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";
import { Icon } from "@/src/components/ui/icon";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { Card } from "@/src/components/ui/section";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";

import { READ_REASON_WORD, readReasonOptions, readReasonParam } from "./medical-read-reason-model";

/**
 * "Why open this card?" (ACA-3500, board MobileSafetyMedical frame 10). Shown only after the server
 * refused a medical staff read for a missing reason (`medical_read_reason_required`); nothing of the
 * profile has been read or logged yet. The reader picks one of the server's reasons (never free text)
 * and the screen reads again with it; Cancel leaves without opening anything.
 */
export function MedicalReadReasonPrompt({
  onOpen,
  onCancel,
}: {
  onOpen: (reason: MedicalReadReason) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<MedicalReadReason | null>(null);
  return (
    <Card className="gap-4">
      <View className="gap-1">
        <Text accessibilityRole="header" className="font-heading-semibold text-lg text-foreground">
          {t("mobile.medicalAccess.reason.title")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.medicalAccess.reason.body")}
        </Text>
      </View>
      <SearchableSelect
        isRequired
        clearable={false}
        label={t("mobile.medicalAccess.reason.label")}
        placeholder={t("mobile.medicalAccess.reason.placeholder")}
        description={picked ? undefined : t("mobile.medicalAccess.reason.pickFirst")}
        options={readReasonOptions(t)}
        value={picked}
        onChange={(v) => setPicked(readReasonParam(v) ?? null)}
      />
      <Button
        testID="medical.reason.open"
        accessibilityLabel={t("mobile.medicalAccess.reason.open")}
        accessibilityHint={picked ? undefined : t("mobile.medicalAccess.reason.pickFirst")}
        isDisabled={!picked}
        onPress={() => {
          if (!picked) return;
          void Haptics.selectionAsync();
          onOpen(picked);
        }}
      >
        <Button.Label>{t("mobile.medicalAccess.reason.open")}</Button.Label>
      </Button>
      <Button
        variant="secondary"
        testID="medical.reason.cancel"
        accessibilityLabel={t("mobile.medicalAccess.reason.cancel")}
        onPress={onCancel}
      >
        <Button.Label>{t("mobile.medicalAccess.reason.cancel")}</Button.Label>
      </Button>
    </Card>
  );
}

/**
 * "Opened at 16:12 · Reason: Pre-session check. Shown in the family's Who viewed." (frame 11): the
 * reason the server logged for this read, worded in the reader's language.
 */
export function MedicalReadLogged({
  reason,
  openedAt,
}: {
  reason: MedicalReadReason;
  openedAt: string;
}) {
  const { t } = useI18n();
  return (
    <View
      accessible
      testID="medical.reason.logged"
      className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3"
    >
      <Icon as={Eye} size={16} color="muted" />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.medicalAccess.logged.openedAt", { time: time(openedAt) })}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.medicalAccess.logged.reason", { reason: t(READ_REASON_WORD[reason]) })}
        </Text>
      </View>
    </View>
  );
}
