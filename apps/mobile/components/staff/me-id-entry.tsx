/*
 * StaffIdEntry: the one row on a staff or coach Me tab that opens the staff ID (MobileWalletTickets
 * 7). Props-driven and NOT MOUNTED: there is no staff ID read on the server yet (no pass kind, no
 * gate code), so no screen has data for it. When one does, mount it with one line under the photo
 * row on `components/staff/me-staff.tsx` (staff) and `components/coach/coach-me.tsx` (coach).
 *
 * A quiet row (not a poster): the academy-tone stripe, the title and the status in words.
 * The row is the one target (44 pt at least).
 */
import { ChevronRight, IdCard } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { StripeRow } from "@/components/ui/stripe-row";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

import { STAFF_ID_STATUS_KEY, type StaffIdStatus } from "./me-id-model";

export function StaffIdEntry({ status, onOpen }: { status: StaffIdStatus; onOpen: () => void }) {
  const { t } = useI18n();
  const label = t(STAFF_ID_STATUS_KEY[status]);
  return (
    <StripeRow
      testID="staffId.entry"
      title={t("mobile.staffId.entry.title")}
      subtitle={t("mobile.staffId.entry.subtitle")}
      accessibilityLabel={t("mobile.staffId.entry.a11y", { state: label })}
      accessibilityHint={t("mobile.staffId.entry.hint")}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onOpen();
      }}
      leading={<Icon as={IdCard} size={24} />}
      trailing={
        <View className="flex-row items-center gap-2">
          <Pill rowHeight label={label} tone={status === "active" ? "success" : "warning"} />
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
      }
    />
  );
}
