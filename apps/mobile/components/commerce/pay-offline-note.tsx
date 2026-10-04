import { Callout } from "@/components/safety/callout";

/**
 * Shown instead of a "Pay" button when this build / academy can't take card payments (no
 * Stripe test key, or `card` isn't an enabled method — `useCardPayments()`): the family pays
 * the academy directly and the academy records it, which settles the invoice or order here.
 */
export function PayOfflineNote({ what }: { what: "invoice" | "order" }) {
  return (
    <Callout tone="info" title="Pay at the academy">
      Card payments aren&apos;t available in the app yet. Pay the academy directly (bank transfer or
      cash) and they&apos;ll record it on this {what}.
    </Callout>
  );
}
