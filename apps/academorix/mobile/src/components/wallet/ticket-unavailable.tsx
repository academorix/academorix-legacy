/*
 * TicketUnavailable: the two quiet states around a ticket (MobileWalletTickets 14 to 16 empty
 * states). `none` is "no ticket yet" (the booking has not made one, or the caller holds none);
 * `unavailable` is "tickets are not available yet" (the server has no ticket pass kind, which is
 * today's truth: `WalletPassKind` is membership only). Both are plain brand empty states with no
 * action: nothing here can be done from the phone.
 */
import { Empty } from "@/src/components/ui/empty";
import { useI18n } from "@/src/components/i18n/i18n";

export type TicketUnavailableKind = "none" | "unavailable";

export function TicketUnavailable({ kind }: { kind: TicketUnavailableKind }) {
  const { t } = useI18n();
  return kind === "none" ? (
    <Empty
      testID="ticket.empty"
      illustration="empty-schedule"
      title={t("mobile.walletTicket.empty.title")}
      description={t("mobile.walletTicket.empty.body")}
    />
  ) : (
    <Empty
      testID="ticket.unavailable"
      illustration="empty-schedule"
      title={t("mobile.walletTicket.unavailable.title")}
      description={t("mobile.walletTicket.unavailable.body")}
    />
  );
}
