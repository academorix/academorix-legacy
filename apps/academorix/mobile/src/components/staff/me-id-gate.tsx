/*
 * StaffIdGate: the gate display (MobileWalletTickets 8, 9): a panel for the reader at the door.
 * The code is a big QR on a white tile (a reader needs the contrast, in dark mode too), the
 * member's round official photo with the verified mark and their name beside it so the gate team
 * can match the face, and the same code as characters under it (`CodeDisplay`) for a reader that
 * is down.
 *
 * Props-driven. `code` is the server's gate code, held by the caller in memory only: drawn here,
 * never logged, stored or put in a test id. Raising the screen brightness is the OS's (there is no
 * brightness module in the app); the QR sits on a white tile so a reader has its contrast in dark
 * mode too, and the rest of the panel follows the theme.
 */
import { Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { Avatar } from "@/src/components/ui/avatar";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { useI18n } from "@/src/components/i18n/i18n";

import type { StaffIdFacts } from "./me-id-model";

export interface StaffIdGateProps {
  facts: StaffIdFacts;
  /** The approved official photo's signed link, or null. Held in memory only. */
  approvedUrl: string | null;
  /** The gate code the reader scans (QR). */
  code: string;
  /** The same code as characters for a reader that is down, or null. */
  shortCode?: string | null;
  testID: string;
}

export function StaffIdGate({
  facts,
  approvedUrl,
  code,
  shortCode = null,
  testID,
}: StaffIdGateProps) {
  const { t } = useI18n();
  const name = `${facts.firstName} ${facts.lastName}`.trim();
  return (
    <View
      testID={testID}
      className="items-center gap-4 rounded-xl border border-border bg-surface p-5"
      style={{ borderCurve: "continuous" }}
    >
      <View className="w-full flex-row items-center gap-3">
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Avatar
            role={facts.role}
            firstName={facts.firstName}
            lastName={facts.lastName}
            seed={facts.seed}
            avatar={facts.avatar}
            size="lg"
            shape="circle"
            photoUrl={approvedUrl}
            verified={!!approvedUrl}
            photoCachePolicy={approvedUrl ? "memory" : undefined}
          />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            numberOfLines={2}
            className="font-body-semibold text-base text-foreground"
            maxFontSizeMultiplier={1.4}
          >
            {name}
          </Text>
          <Text numberOfLines={1} className="font-body text-sm text-muted">
            {facts.roleLabel}
          </Text>
        </View>
      </View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("mobile.staffId.gate.qrA11y", { name })}
        testID={`${testID}.code`}
        className="rounded-md bg-white p-3"
      >
        <QRCode value={code} size={208} ecl="M" />
      </View>
      {shortCode ? (
        <CodeDisplay
          testID={`${testID}.short`}
          code={shortCode}
          label={t("mobile.staffId.gate.codeLabel")}
        />
      ) : null}
      <Text className="text-center font-body text-sm text-muted">
        {t("mobile.staffId.gate.hold")}
      </Text>
    </View>
  );
}
