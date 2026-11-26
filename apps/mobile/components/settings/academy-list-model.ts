/*
 * The academy switcher's rows, as data (F16). The server's order of memberships is kept (the app never
 * ranks academies); exactly one row is marked current, by the session's active academy id. A list of one
 * still shows its single row (the sheet is only opened for two or more, but the list never assumes it);
 * no active academy or no memberships is an empty list.
 */

export interface AcademyRow {
  id: string;
  name: string;
  current: boolean;
  /** The test id the journeys use: `tenantList.current` for the current one, else `tenantList.<id>`. */
  testID: string;
}

export function academyRows(
  memberships: readonly { tenant: { id: string; name: string } }[],
  activeId: string | null | undefined,
): AcademyRow[] {
  if (!activeId) return [];
  return memberships.map((m) => {
    const current = m.tenant.id === activeId;
    return {
      id: m.tenant.id,
      name: m.tenant.name,
      current,
      testID: current ? "tenantList.current" : `tenantList.${m.tenant.id}`,
    };
  });
}
