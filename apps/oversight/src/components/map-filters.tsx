import type { OversightSession, SportKey } from "@academorix/oversight-api";

import { Picker } from "@/components/picker";
import { useI18n } from "@/lib/i18n";

/* The filters the three map views share: the office or area in view, and the sport. */

export const ALL = "all";

export const SPORTS: readonly SportKey[] = [
  "football",
  "swimming",
  "karate",
  "tennis",
  "gymnastics",
  "basketball",
  "athletics",
  "volleyball",
  "padel",
  "handball",
  "other",
];

export function useOffices(session: OversightSession) {
  return session.profile.organisation.offices.filter(
    (o) => session.reach.all || session.reach.officeIds.includes(o.id),
  );
}

/** The office filter as a searchable picker (ui.md: a value from a list is always a picker). */
export function ScopePicker({
  session,
  value,
  onChange,
}: {
  session: OversightSession;
  value: string;
  onChange: (scope: string) => void;
}) {
  const { t, text } = useI18n();
  const offices = useOffices(session);
  if (offices.length < 2) return null;
  return (
    <Picker
      className="w-48"
      label={t("oversight.scope.label")}
      options={[
        { id: ALL, label: t("oversight.scope.all") },
        ...offices.map((o) => ({ id: o.id, label: text(o.name) })),
      ]}
      value={value}
      onChange={(id) => onChange(id ?? ALL)}
    />
  );
}

export function SportPicker({
  value,
  onChange,
  allowAll = true,
}: {
  value: SportKey | null;
  onChange: (sport: SportKey | null) => void;
  allowAll?: boolean;
}) {
  const { t, td } = useI18n();
  return (
    <Picker
      className="w-48"
      label={t("oversight.map.filter.sport")}
      options={[
        ...(allowAll ? [{ id: ALL, label: t("oversight.map.filter.allSports") }] : []),
        ...SPORTS.map((s) => ({ id: s, label: td(`oversight.sport.${s}`, s) })),
      ]}
      value={value ?? (allowAll ? ALL : null)}
      onChange={(id) => onChange(id === null || id === ALL ? null : (id as SportKey))}
    />
  );
}
