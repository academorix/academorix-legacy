/*
 * TicketBack: the back of a trial or event ticket (MobileWalletTickets 3, 4, 15): the QR the door
 * reader scans, the short code under it (for the person at the door who types it), and how to use
 * the ticket. A ticket that is used or cancelled shows no code at all, only what happened.
 *
 * Props-driven. `code` is the server's ticket code, held by the caller in memory only: it is drawn
 * here and never logged, stored or put in a test id. The back says what it admits as a count and
 * never names or shows a child.
 */
import { Ban, CircleCheck } from "lucide-react-native";
import QRCode from "react-native-qrcode-svg";
import { Text, View } from "react-native";

import { CodeDisplay } from "@/src/components/ui/code-field";
import { Icon } from "@/src/components/ui/icon";
import { Card } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

import { ticketScannable, type TicketFacts } from "./ticket-model";

export interface TicketBackProps {
  facts: TicketFacts;
  /** The ticket code the door reader scans (QR), or null when the server has not given one. */
  code?: string | null;
  /** The short code a person can type at the door, or null. */
  shortCode?: string | null;
  testID: string;
}

export function TicketBack({ facts, code = null, shortCode = null, testID }: TicketBackProps) {
  const { t } = useI18n();
  const scannable = ticketScannable(facts.state);
  return (
    <Card className="items-center gap-4">
      {scannable ? (
        code ? (
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t("mobile.walletTicket.back.qrA11y", {
              title: facts.title,
              admits: t("mobile.walletTicket.face.admits", { count: facts.admits }),
            })}
            testID={`${testID}.code`}
            className="rounded-md bg-white p-3"
          >
            <QRCode value={code} size={176} ecl="M" />
          </View>
        ) : (
          <Text testID={`${testID}.noCode`} className="text-center font-body text-sm text-muted">
            {t("mobile.walletTicket.back.noCode")}
          </Text>
        )
      ) : (
        <View testID={`${testID}.spent`} className="items-center gap-2 py-4">
          <Icon as={facts.state === "used" ? CircleCheck : Ban} size={32} color="muted" />
          <Text className="text-center font-body-semibold text-base text-foreground">
            {facts.state === "used"
              ? t("mobile.walletTicket.back.usedTitle")
              : t("mobile.walletTicket.back.cancelledTitle")}
          </Text>
          <Text className="text-center font-body text-sm text-muted">
            {facts.state === "used"
              ? t("mobile.walletTicket.back.usedBody")
              : t("mobile.walletTicket.back.cancelledBody")}
          </Text>
        </View>
      )}
      {scannable && shortCode ? (
        <View className="items-center gap-2">
          <Text className="font-body text-xs text-muted">
            {t("mobile.walletTicket.back.typeCode")}
          </Text>
          <CodeDisplay
            testID={`${testID}.short`}
            code={shortCode}
            label={t("mobile.walletTicket.back.codeLabel")}
          />
        </View>
      ) : null}
      {scannable ? (
        <View className="w-full gap-1 border-t border-border pt-3">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.walletTicket.back.howTitle")}
          </Text>
          <Text className="font-body text-sm text-muted">
            {t("mobile.walletTicket.back.how", { academy: facts.academyName })}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}
