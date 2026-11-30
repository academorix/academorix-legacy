import { useCreateMyInvoicePayLink } from "@academorix/api/react";
import type { Id, Money } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { familySafeMessage, toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/*
 * Pay by card in the browser (money audit B1). This build's in-app card form takes a Stripe test
 * key only (`src/functions/stripe.function.ts`, unchanged); when it is not ready and the academy takes cards, Pay mints
 * the payer's own pay link (`POST /commerce/invoices/:id/pay-link`, the server checks the payer and
 * that the invoice is payable) and opens Academorix's pay page in the system browser. On return the
 * invoice is refreshed (the signed webhook settles it). The link is a bearer URL: it is never
 * logged, stored or shown; a fresh one is minted per press.
 */

const MONEY_READS = ["commerce", "invoices", "invoice", "family", "notifications"] as const;

export function PayLinkButton({
  invoiceId,
  amount,
  isPaid,
}: {
  invoiceId: Id<"invoice">;
  amount: Money;
  /** Re-reads the invoice and says whether it is now paid. */
  isPaid: () => Promise<boolean>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const mint = useCreateMyInvoicePayLink();
  const [inBrowser, setInBrowser] = useState(false);
  const online = useIsOnline();
  // Display only: true from the browser closing until the payment has been looked up.
  const [checking, setChecking] = useState(false);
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
    setChecking(true);
    let paidNow: boolean;
    try {
      await refresh();
      paidNow = await isPaid();
    } catch (e) {
      // A failed read must not become an unhandled rejection from `void open()` (items 50, 52).
      setChecking(false);
      toastFailure(toast, t("mobile.pay.link.couldntCheck"), e);
      return;
    }
    if (paidNow) {
      setChecking(false);
      toastSuccess(toast, t("mobile.pay.link.paid", { amount: formatMoney(amount) }));
      return;
    }
    setTimeout(() => {
      void refresh()
        .then(async () => {
          if (await isPaid())
            toastSuccess(toast, t("mobile.pay.link.paid", { amount: formatMoney(amount) }));
        })
        .catch((e) => toastFailure(toast, t("mobile.pay.link.couldntCheck"), e))
        .finally(() => setChecking(false));
    }, 2500);
  };

  // Disabled while the payment is being checked too: a second pay link must not be minted for a payment
  // that is still settling (items 6, 7, 49, 51).
  const busy = mint.isPending || inBrowser || checking;
  return (
    <View className="gap-1.5">
      <Button
        testID="invoice.payLink"
        size="lg"
        variant="primary"
        isDisabled={busy || !online}
        onPress={() => void open()}
        accessibilityLabel={t("mobile.pay.link.a11y", { amount: formatMoney(amount) })}
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.invoice.pay", { amount: formatMoney(amount) })}
        </Button.Label>
      </Button>
      <Text
        testID={checking ? "invoice.payLink.checking" : undefined}
        accessibilityLiveRegion="polite"
        className="font-body text-xs text-muted"
      >
        {checking ? t("mobile.payments.state.checking") : t("mobile.pay.link.hint")}
      </Text>
    </View>
  );
}
