/*
 * TicketPanel: the body of a trial or event ticket sheet, every state as props
 * (MobileWalletTickets 1 to 6, 14 to 16: valid, used, cancelled with the reason; the front and the
 * back). No hooks to the server, no data: a caller (none exists yet, the server has no ticket kind)
 * passes `TicketFacts` and the code in. Opens with a tone pool; the blocks arrive in order.
 *
 * One accent action, only when the caller gives `onAdd` and the ticket is still valid: add to
 * Wallet, using the same hand-off as the membership pass (the caller owns it). Without `onAdd` the
 * panel shows no button, so nothing here is wired to something that does not exist. A used or
 * cancelled ticket offers nothing to do. The ticket never shows a child.
 */
import { Button } from "heroui-native";
import { Wallet as WalletIcon } from "lucide-react-native";
import { useState } from "react";
import { Text } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { ViewSegment } from "@/src/components/ui/view-segment";
import { useI18n } from "@/src/components/i18n/i18n";

import { addLabelKey } from "./pass-model";
import { TicketBack } from "./ticket-back";
import { TicketFace } from "./ticket-face";
import { TICKET_KIND_KEY, ticketScannable, type TicketFacts } from "./ticket-model";

type Side = "front" | "back";

export interface TicketPanelProps {
  facts: TicketFacts;
  /** The ticket code the door reader scans, in memory only. */
  code?: string | null;
  /** The short code a person can type at the door. */
  shortCode?: string | null;
  /** The platform (`Platform.OS`), for the add button's words. */
  os: string;
  /** An add is running. */
  busy?: boolean;
  /** Add to Wallet. Leave out where the hand-off is not built: no button is drawn. */
  onAdd?: () => void;
  /** The side showing first. */
  initialSide?: Side;
}

export function TicketPanel({
  facts,
  code,
  shortCode,
  os,
  busy = false,
  onAdd,
  initialSide = "front",
}: TicketPanelProps) {
  const { t } = useI18n();
  const [side, setSide] = useState<Side>(initialSide);
  const label = t(addLabelKey(os));
  return (
    <>
      <ToneGlow programme={facts.sportKey} height={240} testID="ticket.glow" />
      <Rise index={0}>
        <SheetHeader
          title={t("mobile.walletTicket.header")}
          subtitle={t(TICKET_KIND_KEY[facts.kind])}
        />
      </Rise>
      <Rise index={1} className="gap-3">
        {side === "front" ? (
          <TicketFace testID="ticket.face" facts={facts} />
        ) : (
          <TicketBack testID="ticket.back" facts={facts} code={code} shortCode={shortCode} />
        )}
        <ViewSegment<Side>
          testID="ticket.side"
          accessibilityLabel={t("mobile.walletTicket.side.a11y")}
          value={side}
          onChange={setSide}
          options={[
            {
              value: "front",
              label: t("mobile.walletTicket.side.front"),
              testID: "ticket.side.front",
            },
            {
              value: "back",
              label: t("mobile.walletTicket.side.back"),
              testID: "ticket.side.back",
            },
          ]}
        />
      </Rise>
      {onAdd && ticketScannable(facts.state) ? (
        <Rise index={2}>
          <Button
            testID="ticket.add"
            isDisabled={busy}
            onPress={onAdd}
            accessibilityLabel={`${label}. ${facts.title}`}
            className="min-h-11"
          >
            {busy ? (
              <ButtonSpinner />
            ) : (
              <Icon as={WalletIcon} size={18} color="accent-foreground" />
            )}
            <Button.Label className="font-body-semibold">{label}</Button.Label>
          </Button>
        </Rise>
      ) : null}
      <Rise index={3}>
        <Section title={t("mobile.walletTicket.carries.title")} pictogram="guardian">
          <Card className="gap-2">
            <Text className="font-body text-sm text-foreground">
              {t("mobile.walletTicket.carries.list")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t("mobile.walletTicket.carries.never")}
            </Text>
          </Card>
        </Section>
      </Rise>
    </>
  );
}
