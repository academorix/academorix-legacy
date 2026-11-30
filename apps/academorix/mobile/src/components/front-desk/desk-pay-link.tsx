import type { PayLink } from "@academorix/api";
import { useCreateInvoicePaymentLink } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native";
import { QrCode, Share2 } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Share, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { shortDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { dropPayLinkMutations } from "@/src/functions/pay-link-cache.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * The hosted pay link for one open invoice, as a QR to scan at the desk or a link to send (board
 * MobileStaffDesk frame 16; `POST /commerce/invoices/:id/pay-link`, needs `finance.manage` or
 * `payments.record_desk`, the server checks). The URL is a bearer secret the server returns once:
 * it is held in this component's state only, never logged, stored or written as text, a fresh key
 * is used for every press, and the mutation is reset when the panel is hidden or leaves.
 * A newer link replaces the older one on the server. Money is not shown here; the invoice card
 * above carries the amount.
 */
export function DeskPayLink({
  invoiceId,
  invoiceNumber,
  online = true,
}: {
  invoiceId: Id<"invoice">;
  invoiceNumber: string;
  /** Offline, a link cannot be made (a paused request would fire by itself on reconnect). */
  online?: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const mint = useCreateInvoicePaymentLink();
  const { reset } = mint;
  const mutations = useQueryClient().getMutationCache();
  const [link, setLink] = useState<PayLink | null>(null);
  // The URL held right now, so the cleanup on leaving can find its cached mutation.
  const heldUrl = useRef<string | null>(null);
  useEffect(() => {
    heldUrl.current = link?.url ?? null;
  }, [link]);

  // Hiding or leaving drops the link: the settled mutation (the URL is its answer) is removed from
  // the mutation cache and this component's view of it is reset. `reset()` alone would leave the
  // mutation cached for the default time (the api hook has no gcTime 0: owed to the api package).
  useEffect(
    () => () => {
      dropPayLinkMutations(mutations, heldUrl.current);
      reset();
    },
    [mutations, reset],
  );

  const open = () => {
    void Haptics.selectionAsync();
    mint.mutate(
      { invoiceId },
      {
        onSuccess: (l) => {
          setLink(l);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.desk.payLink.failed"), e);
        },
      },
    );
  };

  const hide = () => {
    void Haptics.selectionAsync();
    dropPayLinkMutations(mutations, link?.url ?? null);
    setLink(null);
    reset();
  };

  if (!link)
    return (
      <Button
        variant="secondary"
        isDisabled={mint.isPending || !online}
        accessibilityLabel={t("mobile.desk.payLink.openFor", { number: invoiceNumber })}
        testID={`desk.payment.link.${invoiceId}`}
        onPress={open}
      >
        {mint.isPending ? <ButtonSpinner /> : <Icon as={QrCode} size={16} />}
        <Button.Label className="font-body-semibold">{t("mobile.desk.payLink.open")}</Button.Label>
      </Button>
    );

  return (
    <View
      testID={`desk.payLink.panel.${invoiceId}`}
      className="items-center gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("mobile.desk.payLink.qrA11y", { number: invoiceNumber })}
        className="rounded-md bg-white p-4"
      >
        <QRCode value={link.url} size={184} ecl="M" />
      </View>
      <Text className="text-center font-body text-sm text-muted">
        {t("mobile.desk.payLink.expires", { date: shortDate(link.expiresAt.slice(0, 10)) })}
      </Text>
      <Text className="text-center font-body text-xs text-muted">
        {t("mobile.desk.payLink.hint")}
      </Text>
      <View className="w-full flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          accessibilityLabel={t("mobile.desk.payLink.hide")}
          testID={`desk.payLink.hide.${invoiceId}`}
          onPress={hide}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.desk.payLink.hide")}
          </Button.Label>
        </Button>
        <Button
          className="flex-1"
          variant="secondary"
          accessibilityLabel={t("mobile.desk.payLink.share")}
          testID={`desk.payLink.share.${invoiceId}`}
          onPress={() => {
            void Haptics.selectionAsync();
            void Share.share({ message: link.url });
          }}
        >
          <Icon as={Share2} size={16} />
          <Button.Label className="font-body-semibold">
            {t("mobile.desk.payLink.share")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
