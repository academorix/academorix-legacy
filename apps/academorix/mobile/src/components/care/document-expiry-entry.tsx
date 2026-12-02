import type { QueueDocument } from "@academorix/api";
import { useMyDocuments } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { Card, Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

import { expiringDocuments } from "./document-expiry";
import { useUploadDocumentCopy } from "./use-upload-document";

const MAX_ROWS = 3;

/** "Expires in 12 days" / "Expires today" / "Expired 3 days ago". */
export function useExpiryCountdown() {
  const { t } = useI18n();
  return (days: number) =>
    days < 0
      ? t("mobile.documents.expiredAgo", { days: -days })
      : t("mobile.documents.expiresIn", { days });
}

/**
 * G9 — the family home's document-expiry countdown: the soonest expiring (or expired)
 * records across all children, each with a one-tap upload of the renewed copy.
 * Renders nothing until loaded or when nothing expires within 30 days.
 */
export function DocumentExpiryEntry() {
  const { t } = useI18n();
  const q = useMyDocuments();
  if (!q.data) return null;
  const rows = expiringDocuments(q.data);
  if (rows.length === 0) return null;
  return (
    <Section
      title={t("mobile.documents.expiryTitle")}
      pictogram="report"
      action={t("mobile.family.home.seeAll")}
      onAction={() => router.push("/documents")}
    >
      <View className="gap-2">
        {rows.slice(0, MAX_ROWS).map(({ doc, childName }) => (
          <ExpiryRow key={doc.id} doc={doc} childName={childName} />
        ))}
      </View>
    </Section>
  );
}

function ExpiryRow({ doc, childName }: { doc: QueueDocument; childName: string }) {
  const { t } = useI18n();
  const countdown = useExpiryCountdown();
  const { upload, isPending } = useUploadDocumentCopy(doc);
  const name = doc.label ?? doc.typeLabel;
  const expired = doc.daysToExpiry! < 0;
  return (
    <Card className="flex-row items-center gap-3">
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">{name}</Text>
        <Text className={`font-body text-sm ${expired ? "text-danger" : "text-muted"}`}>
          {`${childName} · ${countdown(doc.daysToExpiry!)}`}
        </Text>
      </View>
      <Button
        size="sm"
        variant={expired ? "primary" : "secondary"}
        isDisabled={isPending}
        onPress={() => void upload()}
        accessibilityLabel={t("mobile.documents.uploadCopyA11y", { name })}
      >
        <Button.Label className="font-body-semibold">{t("mobile.documents.upload")}</Button.Label>
      </Button>
    </Card>
  );
}
