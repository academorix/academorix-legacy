import { useFileDownloadUrl } from "@academorix/api/react";
import type { FileRef, Id } from "@academorix/domain";
import { FileText, ReceiptText } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { ExternalLink } from "@/src/components/ui/external-mark";
import { MediaStage } from "@/src/components/ui/media-stage";
import { Card } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * An expense's receipt (spec 054 Requirement 5, board MobileStaffToday frame 6). The expense holds
 * a file reference, never the bytes and never a link: the picture or the document comes through a
 * short-lived signed URL the files service gives only to people who may read it
 * (`useFileDownloadUrl`: five minutes, renewed while the sheet is open, dropped when it closes,
 * never retried). A photo sits on a media stage; a PDF or other document is a quiet external link
 * that carries the external mark. The address is never shown, copied or stored.
 */
export function InboxReceipt({ receipt }: { receipt: FileRef | null }) {
  const { t } = useI18n();
  if (!receipt)
    return (
      <View testID="staffExpense.receipt.none">
        <Card className="flex-row items-center gap-3">
          <View className="size-10 items-center justify-center rounded-md bg-surface-secondary">
            <Icon as={ReceiptText} size={20} color="muted" />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="font-body-semibold text-base text-foreground">
              {t("mobile.staff.expense.receiptTitle")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t("mobile.staff.expense.noReceipt")}
            </Text>
          </View>
        </Card>
      </View>
    );
  return <ReceiptFile receipt={receipt} />;
}

function ReceiptFile({ receipt }: { receipt: FileRef }) {
  const { t } = useI18n();
  const isPhoto = receipt.contentType?.startsWith("image/") ?? false;
  const signed = useFileDownloadUrl(receipt.fileId as Id<"file">, isPhoto ? "1024" : undefined);
  const url = signed.data?.url ?? null;
  const unavailable = signed.isError;
  if (isPhoto)
    return (
      <View className="gap-2" testID="staffExpense.receipt">
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          {t("mobile.staff.expense.receiptTitle")}
        </Text>
        <MediaStage
          testID="staffExpense.receipt.photo"
          ratio="4:5"
          rounded
          label={t("mobile.staff.expense.receiptPhoto")}
          uri={url}
          noDiskCache
        />
        {unavailable ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.staff.expense.receiptUnavailable")}
          </Text>
        ) : null}
      </View>
    );
  return (
    <View testID="staffExpense.receipt">
      <Card className="gap-2">
        <View className="flex-row items-center gap-3">
          <View className="size-10 items-center justify-center rounded-md bg-surface-secondary">
            <Icon as={FileText} size={20} color="muted" />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="font-body-semibold text-base text-foreground">
              {t("mobile.staff.expense.receiptTitle")}
            </Text>
            <Text numberOfLines={1} className="font-body text-sm text-muted">
              {receipt.name}
            </Text>
          </View>
        </View>
        {url ? (
          <ExternalLink
            testID="staffExpense.receipt.open"
            label={t("mobile.staff.expense.openReceipt")}
            url={url}
          />
        ) : (
          <Text className="font-body text-sm text-muted">
            {unavailable
              ? t("mobile.staff.expense.receiptUnavailable")
              : t("mobile.staff.expense.receiptChecking")}
          </Text>
        )}
      </Card>
    </View>
  );
}
