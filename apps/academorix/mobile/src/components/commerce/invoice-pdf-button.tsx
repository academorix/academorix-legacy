import { useInvoicePdf } from "@academorix/api/react";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import type { Id } from "@academorix/domain";
import { File, Paths } from "expo-file-system";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { FileText } from "lucide-react-native";
import { Platform, Share } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Icon } from "@/src/components/ui/icon";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { shareLocale } from "@/src/functions/share.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * "Share invoice PDF" — fetches the brand-kit PDF (Arabic for an Arabic reader, English
 * otherwise), writes it to the cache and opens the share sheet (save to Files, mail, print).
 * shortcut: iOS only — React Native's Share takes no file on Android and `expo-sharing` needs a
 * native rebuild; add it with the next native build and drop the platform check.
 */
export function InvoicePdfButton({ invoiceId }: { invoiceId: Id<"invoice"> }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  // "en" | "ar" from the catalog behind the locale (pseudo-locales read English).
  const lang = shareLocale(ACADEMORIX_LOCALES.get(locale).catalog);
  const pdf = useInvoicePdf();
  const online = useIsOnline();
  if (Platform.OS !== "ios") return null;

  const share = async () => {
    try {
      const f = await pdf.mutateAsync({ invoiceId, lang });
      const file = new File(Paths.cache, f.filename);
      file.create({ overwrite: true });
      file.write(f.content, { encoding: "base64" });
      const res = await Share.share({ url: file.uri, title: f.filename });
      if (res.action === Share.sharedAction)
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
    } catch (e) {
      toastFailure(toast, t("mobile.invoice.pdfFailed"), e);
    }
  };

  return (
    <Button
      testID="invoice.sharePdf"
      variant="secondary"
      isDisabled={pdf.isPending || !online}
      onPress={() => void share()}
      accessibilityLabel={t("mobile.invoice.sharePdf")}
    >
      <Icon as={FileText} size={18} />
      <Button.Label className="font-body-semibold">{t("mobile.invoice.sharePdf")}</Button.Label>
    </Button>
  );
}
