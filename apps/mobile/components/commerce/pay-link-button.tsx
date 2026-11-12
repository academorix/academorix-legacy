import { useCreateMyInvoicePayLink } from "@academorix/api/react";
import type { Id, Money } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { familySafeMessage, toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Pay by card in the browser (money audit B1). This build's in-app card form takes a Stripe test
 * key only (`lib/stripe.ts`, unchanged); when it is not ready and the academy takes cards, Pay mints
 * the payer's own pay link (`POST /commerce/invoices/:id/pay-link`, the server checks the payer and
 * that the invoice is payable) and opens Academorix's pay page in the system browser. On return the
 * invoice is refreshed (the signed webhook settles it). The link is a bearer URL: it is never
 * logged, stored or shown; a fresh one is minted per press.
 */

const MONEY_READS = ["commerce", "invoices", "invoice", "family", "notifications"] as const;

export function PayLinkButton({
  invoiceId,
  amount,
  overdue = false,
  isPaid,
}: {
  invoiceId: Id<"invoice">;
  amount: Money;
  overdue?: boolean;
  /** Re-reads the invoice and says whether it is now paid. */
  isPaid: () => Promise<boolean>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const mint = useCreateMyInvoicePayLink();
  const [inBrowser, setInBrowser] = useState(false);
  // Every money read (invoice, invoices, family, wallet, notifications) by its root key.
  const refresh = () =>
    qc.invalidateQueries({
      predicate: (q) => (MONEY_READS as readonly unknown[]).includes(q.queryKey[0]),
    });

  const open = async () => {
    let url: string;
    try {
      url = (await mint.mutateAsync({ invoiceId })).url;
    } catch (e) {
      // A fixed sentence (the server's words are for staff), unless the refusal has family words.
      toastFailure(
        toast,
        t("mobile.pay.link.failed"),
        new Error(familySafeMessage(e) ?? t("mobile.pay.link.failedBody")),
      );
      return;
    }
    setInBrowser(true);
    try {
      await WebBrowser.openBrowserAsync(url, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      });
    } catch {
      toastFailure(
        toast,
        t("mobile.pay.link.couldntOpen"),
        new Error(t("mobile.pay.link.failedBody")),
      );
    } finally {
      setInBrowser(false);
    }
    // Back from the browser: the webhook may land a moment later, so read now and again shortly.
    await refresh();
    if (await isPaid()) {
      toastSuccess(toast, t("mobile.pay.link.paid", { amount: formatMoney(amount) }));
      return;
    }
    setTimeout(() => {
      void refresh().then(async () => {
        if (await isPaid())
          toastSuccess(toast, t("mobile.pay.link.paid", { amount: formatMoney(amount) }));
      });
    }, 2500);
  };

  const busy = mint.isPending || inBrowser;
  return (
    <View className="gap-1.5">
      <Button
        testID="invoice.payLink"
        size="lg"
        variant={overdue ? "danger" : "primary"}
        isDisabled={busy}
        onPress={() => void open()}
        accessibilityLabel={t("mobile.pay.link.a11y", { amount: formatMoney(amount) })}
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.invoice.pay", { amount: formatMoney(amount) })}
        </Button.Label>
      </Button>
      <Text className="font-body text-xs text-muted">{t("mobile.pay.link.hint")}</Text>
    </View>
  );
}
