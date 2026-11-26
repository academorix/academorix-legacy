const DAY_MS = 86_400_000;

/** A date as YYYY-MM-DD in the phone's own calendar day (the same rule as `todayIso` in labels.ts). */
function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The due-date window a goal form offers, in the phone's own calendar days, from `now`. */
export function dueBounds(now: Date): { today: string; tomorrow: string; maxDue: string } {
  const at = now.getTime();
  return {
    today: localIso(now),
    tomorrow: localIso(new Date(at + DAY_MS)),
    maxDue: localIso(new Date(at + 400 * DAY_MS)),
  };
}
