/*
 * "Report this message" (map: MobileCommsMessages frame 7). Replaces the composer while it is open:
 * what happens in one sentence, an optional note, Cancel and the one danger action that confirms.
 * A safeguarding action, so it is quiet: no motion, no poster. The report goes to the safeguarding
 * lead with the message quoted; the person gets a reference and cannot read the case back.
 */
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

export function ReportPanel({
  note,
  onNoteChange,
  pending,
  onCancel,
  onSubmit,
}: {
  note: string;
  onNoteChange: (v: string) => void;
  pending: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const { t: tr } = useI18n();
  // A report to the safeguarding lead is a protective action (F40): never refused on an offline guess.
  // It is not queued, it is always tried; a hint says the phone may be offline, a failure shows the toast.
  const online = useIsOnline();
  return (
    <View
      testID="messagesThread.report"
      className="gap-3 border-t border-border bg-surface px-4 pb-8 pt-4"
    >
      <Text accessibilityRole="header" className="font-body-semibold text-base text-foreground">
        {tr("mobile.messages.reportTitle")}
      </Text>
      <Text className="font-body text-sm text-muted">{tr("mobile.messages.reportBody")}</Text>
      <FormField
        label={tr("mobile.messages.reportNoteLabel")}
        hideLabel
        multiline
        rows={3}
        testID="messagesThread.report.note"
        value={note}
        onChangeText={onNoteChange}
        placeholder={tr("mobile.messages.reportNotePlaceholder")}
        inputClassName="font-body"
      />
      {!online ? (
        <Text className="font-body text-sm text-muted" testID="messagesThread.report.offline">
          {tr("mobile.offline.protectiveTry")}
        </Text>
      ) : null}
      <View className="flex-row gap-3">
        <Button
          variant="secondary"
          className="flex-1"
          testID="messagesThread.report.cancel"
          accessibilityLabel={tr("mobile.messages.cancel")}
          onPress={onCancel}
        >
          <Button.Label>{tr("mobile.messages.cancel")}</Button.Label>
        </Button>
        <Button
          variant="danger"
          className="flex-1"
          testID="messagesThread.report.send"
          accessibilityLabel={tr("mobile.messages.report")}
          accessibilityHint={tr("mobile.messages.reportToLead")}
          isDisabled={pending}
          onPress={onSubmit}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{tr("mobile.messages.report")}</Button.Label>
        </Button>
      </View>
    </View>
  );
}
