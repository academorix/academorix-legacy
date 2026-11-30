/*
 * One message in a help request thread: a small face, who and when, the text and any files. The
 * family's own messages sit on the end side on the secondary surface, the academy's on the start
 * side; who wrote it is also said in words (the face and the side are never the only signal).
 */
import { Text, View } from "react-native";

import { FileChips } from "@/src/components/shared/file-chips";
import { splitName } from "@/src/components/safety/labels";
import { Face } from "@/src/components/ui/staff-avatar";
import { useI18n } from "@/src/components/i18n/i18n";

export function CaseMessage({
  mine,
  fromFamily = mine,
  byName,
  byUserId,
  when,
  body,
  fileIds,
  testID,
}: {
  mine: boolean;
  /** The author is the payer (the family), whoever is reading: never drawn as academy staff. */
  fromFamily?: boolean;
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
    // Not one accessible group: that would swallow the file chips (links) inside. The words are
    // one element; each file chip stays its own link, in reading order after the words.
    <View
      testID={testID}
      className={`max-w-[88%] flex-row gap-2 ${mine ? "self-end" : "self-start"}`}
    >
      {/* The face is spoken in the text's label (who), so it is hidden from the reader here. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Face
          kind={fromFamily ? "household" : "staff"}
          size="xs"
          firstName={firstName}
          lastName={lastName}
          userId={fromFamily ? undefined : byUserId}
          role="admin"
          seed={byUserId}
        />
      </View>
      <View
        className={`min-w-0 shrink gap-1 rounded-lg border border-border p-3 ${mine ? "bg-accent-soft" : "bg-surface"}`}
      >
        <View
          testID={`${testID}.text`}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${t("mobile.cases.detail.messageA11y", { who, when, body })}${fileIds.length ? `. ${t("mobile.messages.attachments", { count: fileIds.length })}` : ""}`}
          className="gap-1"
        >
          <Text className="font-body-semibold text-xs text-muted">
            {t("mobile.cases.detail.messageMeta", { who, when })}
          </Text>
          <Text className="font-body text-sm text-foreground">{body}</Text>
        </View>
        <FileChips fileIds={fileIds} />
      </View>
    </View>
  );
}
