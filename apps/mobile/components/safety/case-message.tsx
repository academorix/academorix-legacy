/*
 * One message in a help request thread: a small face, who and when, the text and any files. The
 * family's own messages sit on the end side on the secondary surface, the academy's on the start
 * side; who wrote it is also said in words (the face and the side are never the only signal).
 */
import { Text, View } from "react-native";

import { FileChips } from "@/components/shared/file-chips";
import { splitName } from "@/components/safety/labels";
import { Face } from "@/components/ui/staff-avatar";
import { useI18n } from "@/lib/i18n";

export function CaseMessage({
  mine,
  byName,
  byUserId,
  when,
  body,
  fileIds,
  testID,
}: {
  mine: boolean;
  byName: string;
  byUserId: string | null;
  /** Already formatted. */
  when: string;
  body: string;
  fileIds: readonly string[];
  testID: string;
}) {
  const { t } = useI18n();
  const who = mine ? t("mobile.cases.detail.you") : byName;
  const { firstName, lastName } = splitName(byName);
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={t("mobile.cases.detail.messageA11y", { who, when, body })}
      className={`max-w-[88%] flex-row gap-2 ${mine ? "self-end" : "self-start"}`}
    >
      <Face
        kind={mine ? "household" : "staff"}
        size="xs"
        firstName={firstName}
        lastName={lastName}
        userId={mine ? undefined : byUserId}
        role="admin"
        seed={byUserId}
      />
      <View
        className={`min-w-0 shrink gap-1 rounded-lg border border-border p-3 ${mine ? "bg-surface-secondary" : "bg-surface"}`}
      >
        <Text className="font-body-semibold text-xs text-muted">
          {t("mobile.cases.detail.messageMeta", { who, when })}
        </Text>
        <Text className="font-body text-sm text-foreground">{body}</Text>
        <FileChips fileIds={fileIds} />
      </View>
    </View>
  );
}
