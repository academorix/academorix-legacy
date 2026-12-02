import { useDataExportStatus, useRequestDataExport } from "@academorix/api/react";
import { ListGroup } from "heroui-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/*
 * Privacy and data → "Email me a copy of my data" (spec 057 V.30). The server builds the file
 * and emails a signed link that expires; it also decides how often a member may ask (the row
 * shows when they can ask again). Nothing is downloaded on the device.
 */
export function DataExportRow() {
  const { t, format } = useI18n();
  const { toast } = useToast();
  const status = useDataExportStatus();
  const request = useRequestDataExport();
  const s = status.data;
  const when = (iso: string) => format.dateTime(iso, { dateStyle: "medium", timeStyle: "short" });
  const waiting = !!s?.nextAllowedAt;
  const description = !s
    ? t("mobile.dataExport.hint")
    : s.last?.status === "sent" && s.last.expiresAt
      ? t("mobile.dataExport.sent", { date: when(s.last.expiresAt) })
      : s.last?.status === "queued"
        ? t("mobile.dataExport.queued")
        : waiting
          ? t("mobile.dataExport.again", { date: when(s.nextAllowedAt!) })
          : t("mobile.dataExport.hint");
  const disabled = request.isPending || waiting || s?.last?.status === "queued";

  return (
    <ListGroup className="rounded-md">
      <ListGroup.Item
        testID="settings.dataExport"
        accessibilityRole="button"
        accessibilityLabel={t("mobile.dataExport.title")}
        accessibilityHint={description}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() =>
          void request.mutateAsync({}).then(
            () => toastSuccess(toast, t("mobile.dataExport.requested")),
            (e: unknown) => toastFailure(toast, t("mobile.dataExport.failed"), e),
          )
        }
      >
        <ListGroup.ItemContent>
          <ListGroup.ItemTitle className="font-body-semibold">
            {t("mobile.dataExport.title")}
          </ListGroup.ItemTitle>
          <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
        </ListGroup.ItemContent>
        <ListGroup.ItemSuffix>{request.isPending ? <ButtonSpinner /> : null}</ListGroup.ItemSuffix>
      </ListGroup.Item>
    </ListGroup>
  );
}
