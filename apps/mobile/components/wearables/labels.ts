import type { WearableActivity } from "@academorix/domain";

/** Footbar's activity kinds, as a family / coach reads them. */
export const ACTIVITY: Record<WearableActivity, string> = {
  match: "Match",
  small_sided: "Small-sided game",
  training: "Training",
  running: "Running",
};

/** "Mon 22 Sep" week heading for the Monday that starts the week of `iso`. */
export function weekHeading(iso: string): string {
  const d = new Date(iso);
  const monday = new Date(d);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return `Week of ${monday.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/** Local Monday key (yyyy-mm-dd) used to group sessions by week. */
export function weekKey(iso: string): string {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
