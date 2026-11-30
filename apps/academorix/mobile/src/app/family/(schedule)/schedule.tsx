import { useFamily } from "@academorix/api/react";
import { useMemo } from "react";

import { ScheduleView } from "@/src/components/family/schedule-view";

/** F3 — the family agenda: next 21 days (or past), filterable per child. */
export default function FamilySchedule() {
  const family = useFamily();
  const filters = useMemo(
    () =>
      (family.data?.children ?? []).map((c) => ({ id: c.athlete.id, label: c.athlete.firstName })),
    [family.data],
  );
  return <ScheduleView view="family" filters={filters} />;
}
