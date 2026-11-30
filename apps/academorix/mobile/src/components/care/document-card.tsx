/*
 * One document record on the family's list: name, review state (a pill with a word), number
 * (masked), expiry and the file. A returned record shows the academy's reason and the one action,
 * "Upload a new copy"; an expiring one offers the renewal as a quiet secondary action.
 */
import type { QueueDocument } from "@academorix/api";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { useExpiryCountdown } from "@/src/components/care/document-expiry-entry";
import { DOCUMENT_REVIEW_LABEL, DOCUMENT_STATE_TONE } from "@/src/components/care/document-labels";
import { useUploadDocumentCopy } from "@/src/components/care/use-upload-document";
import { Card } from "@/src/components/ui/section";
import { Pill } from "@/src/components/ui/pill";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

export function DocumentCard({ doc }: { doc: QueueDocument }) {
  const { t } = useI18n();
  const countdown = useExpiryCountdown();
  const { upload, isPending } = useUploadDocumentCopy(doc);
  const name = doc.label ?? doc.typeLabel;
  // Expiring or expired: the renewed copy is one tap away (G9).
  const renew = doc.state !== "rejected" && doc.status !== "valid" && doc.daysToExpiry !== null;
  return (
    <Card className="gap-2 rounded-lg">
      <View testID={`documents.item.${doc.id}`} className="gap-2">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 font-body-semibold text-base text-foreground">{name}</Text>
          <Pill
            label={t(DOCUMENT_REVIEW_LABEL[doc.state])}
            tone={DOCUMENT_STATE_TONE[doc.state]}
            rowHeight
          />
        </View>
        <Text className="font-body text-sm text-muted">
          {doc.numberMasked ? `${doc.numberMasked} · ` : ""}
          {doc.expiresOn
            ? t("mobile.documents.expires", { date: shortDate(doc.expiresOn) })
            : t("mobile.documents.noExpiry")}
          {doc.status !== "valid" && doc.daysToExpiry !== null
            ? ` · ${countdown(doc.daysToExpiry)}`
            : ""}
          {doc.file ? ` · ${doc.file.name}` : ""}
        </Text>
        {doc.state === "rejected" && doc.rejection ? (
          <View className="gap-2 rounded-md bg-warning-soft p-3">
            <Text className="font-body text-sm text-foreground">
              <Text className="font-body-semibold">{t("mobile.documents.returned")} </Text>
              {doc.rejection.reason}
            </Text>
            <Button
              testID={`documents.uploadCopy.${doc.id}`}
              size="sm"
              isDisabled={isPending}
              onPress={() => void upload()}
              accessibilityLabel={t("mobile.documents.uploadCopyA11y", { name })}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.documents.uploadCopy")}
              </Button.Label>
            </Button>
          </View>
        ) : renew ? (
          <Button
            testID={`documents.renew.${doc.id}`}
            size="sm"
            variant="secondary"
            isDisabled={isPending}
            onPress={() => void upload()}
            accessibilityLabel={t("mobile.documents.uploadCopyA11y", { name })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.documents.upload")}
            </Button.Label>
          </Button>
        ) : null}
      </View>
    </Card>
  );
}
