/** Late fee rules (settings audit slice 3): pure, no service imports. See late-fee.ts. */

export interface EntryLike {
  key: string;
  value: unknown;
}

export interface LateFeePolicy {
  mode: "off" | "fixed" | "percent";
  amountMinor: number;
  percentBps: number;
  graceDays: number;
}

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Pure: the fee for `dueMinor` still unpaid on `dueOn`, charged on `day`; 0 = none (yet). */
export function lateFeeMinor(
  p: LateFeePolicy,
  dueOn: string,
  dueMinor: number,
  day: string,
): number {
  if (p.mode === "off" || dueMinor <= 0 || day <= addDays(dueOn, p.graceDays)) return 0;
  const fee = p.mode === "fixed" ? p.amountMinor : Math.round((dueMinor * p.percentBps) / 10_000);
  return Math.max(0, fee);
}

/** Pure: the policy from Registry entries (the Registry defaults apply for a missing key). */
export function policyFrom(entries: EntryLike[]): LateFeePolicy {
  const v = (k: string) => entries.find((e) => e.key === `invoicing.lateFee.${k}`)?.value;
  const n = (x: unknown, d: number) => (typeof x === "number" ? x : d);
  const mode = v("mode");
  return {
    mode: mode === "fixed" || mode === "percent" ? mode : "off",
    amountMinor: n(v("amountMinor"), 0),
    percentBps: n(v("percentBps"), 0),
    graceDays: n(v("graceDays"), 7),
  };
}
