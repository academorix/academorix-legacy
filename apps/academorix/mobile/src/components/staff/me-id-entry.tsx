/*
 * StaffIdEntry: the one row on a staff or coach Me tab that opens the staff ID (MobileWalletTickets
 * 7). Props-driven and NOT MOUNTED: there is no staff ID read on the server yet (no pass kind, no
 * gate code), so no screen has data for it. When one does, mount it with one line under the photo
 * row on `src/components/staff/me-staff.tsx` (staff) and `src/components/coach/coach-me.tsx` (coach).
 *
 * A quiet row (not a poster): the academy-tone stripe, the title and the status in words.
 * The row is the one target (44 pt at least).
 */
import { IdCard } from "lucide-react-native";

import { Icon } from "@/src/components/ui/icon";
import { LinkCard } from "@/src/components/ui/link-card";
import { Pill } from "@/src/components/ui/pill";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { STAFF_ID_STATUS_KEY, type StaffIdStatus } from "./me-id-model";

export function StaffIdEntry({ status, onOpen }: { status: StaffIdStatus; onOpen: () => void }) {
  const { t } = useI18n();
  const label = t(STAFF_ID_STATUS_KEY[status]);
  return (
    <LinkCard
      testID="staffId.entry"
      stripe
      chevronSize={16}
      title={t("mobile.staffId.entry.title")}
      description={t("mobile.staffId.entry.subtitle")}
      accessibilityLabel={t("mobile.staffId.entry.a11y", { state: label })}
      accessibilityHint={t("mobile.staffId.entry.hint")}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onOpen();
      }}
      leading={<Icon as={IdCard} size={24} />}
      trailing={<Pill rowHeight label={label} tone={status === "active" ? "success" : "warning"} />}
    />
  );
}
