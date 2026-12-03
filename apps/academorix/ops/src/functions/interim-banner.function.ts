import { INTERIM_REGION_REGISTRY, type InterimRegion } from "@academorix/domain";

/*
 * The Ops interim hosting banner (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026). Pure. While the
 * platform flag of an interim entry (`residency.interimEu`) is on, every Ops page shows that entry's
 * notice: "INTERIM EU HOSTING (eu-west-3): no real academy or child data until the owner signs the
 * interim wording (FIG-88)". The flag reads on when the backend's host rule holds it (the flag list's
 * `default` is then true, services/platform/support operator flags) or an operator stored it ON.
 * The words are the registry's (`InterimRegion.notice`), never typed here.
 */

/** A flag row as the Ops flag list answers it (the fields this reads). */
export interface FlagRowLike {
  key: string;
  default: boolean | number | string;
  override: boolean | number | string | null;
}

/** The interim entry whose flag is on, or null (no rows yet, or every interim flag off). */
export function interimBanner(
  flags: readonly FlagRowLike[] | null | undefined,
  registry: readonly InterimRegion[] = INTERIM_REGION_REGISTRY,
): InterimRegion | null {
  if (!flags) return null;
  for (const entry of registry) {
    const row = flags.find((f) => f.key === entry.flag);
    if (row && (row.default === true || row.override === true)) return entry;
  }
  return null;
}
