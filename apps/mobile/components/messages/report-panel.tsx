/*
 * "Report this message" (map: MobileCommsMessages frame 7). Replaces the composer while it is open:
 * what happens in one sentence, an optional note, Cancel and the one danger action that confirms.
 * A safeguarding action, so it is quiet: no motion, no poster. The report goes to the safeguarding
 * lead with the message quoted; the person gets a reference and cannot read the case back.
 */
import { Button, TextArea, TextField } from "heroui-native";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { useI18n } from "@/lib/i18n";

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
  return (
    <View
      testID="messagesThread.report"
      className="gap-3 border-t border-border bg-surface px-4 pb-8 pt-4"
    >
      <Text accessibilityRole="header" className="font-body-semibold text-base text-foreground">
        {tr("mobile.messages.reportTitle")}
      </Text>
      <Text className="font-body text-sm text-muted">{tr("mobile.messages.reportBody")}</Text>
      <TextField>
        <TextArea
          value={note}
          onChangeText={onNoteChange}
          testID="messagesThread.report.note"
          placeholder={tr("mobile.messages.reportNotePlaceholder")}
          accessibilityLabel={tr("mobile.messages.reportNoteLabel")}
          numberOfLines={3}
          className="font-body"
        />
      </TextField>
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
          accessibilityLabel={tr("mobile.messages.reportToLead")}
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
