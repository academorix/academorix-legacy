import {
  interimRegion,
  residencyBanner,
  type InterimRegion,
  type ResidencyWords,
} from "@academorix/domain";

/*
 * The Ops interim hosting banner (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026). Pure. While the
 * platform flag `residency.interimEu` is on, every Ops page shows one neutral line naming the region
 * the backend actually runs in ("Interim EU hosting (Milan, eu-south-1)"): the running region is the
 * server's answer (`GET /support/operator/flags` `interimRegion`), never a guess, and with the flag
 * stored ON on a cell that runs in no interim region the line names no place. The flag reads on when
 * the backend's host rule holds it (the flag list's `default` is then true) or an operator stored it
 * ON. The words are the `residency` locale namespace's (`residencyBanner`), never typed here.
 */

/** A flag row as the Ops flag list answers it (the fields this reads). */
export interface FlagRowLike {
  key: string;
  default: boolean | number | string;
  override: boolean | number | string | null;
}

/** The interim flag's key (the registry's; the same for every interim entry). */
const FLAG = "residency.interimEu";

/**
 * The banner's state: null while the flag is off (or the list is not read yet); otherwise the running
 * interim entry, or null inside when the server names none.
 */
export function interimBanner(
  flags: readonly FlagRowLike[] | null | undefined,
  runningKey: string | null | undefined,
): { readonly running: InterimRegion | null } | null {
  if (!flags) return null;
  const row = flags.find((f) => f.key === FLAG);
  if (!row || (row.default !== true && row.override !== true)) return null;
  return { running: interimRegion(runningKey) ?? null };
}

/** The banner line in the operator's language (`words`), English where it has no word yet. */
export function interimBannerText(
  state: { readonly running: InterimRegion | null },
  words: ResidencyWords | null | undefined,
  english: ResidencyWords,
): string {
  return residencyBanner(state.running, words, english);
}
