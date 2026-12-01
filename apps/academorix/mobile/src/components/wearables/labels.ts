import type { WearableActivity } from "@academorix/domain";

import { dayMonth } from "@/src/functions/format.function";
import type { AcademorixMessageKey, T } from "@/src/types/message.type";

/** Footbar's activity kinds, as a family / coach reads them. */
export const ACTIVITY: Record<WearableActivity, AcademorixMessageKey> = {
  match: "mobile.wearables.activity.match",
  small_sided: "mobile.wearables.activity.smallSided",
  training: "mobile.wearables.activity.training",
  running: "mobile.wearables.activity.running",
};

/** "Mon 22 Sep" week heading for the Monday that starts the week of `iso`. */
export function weekHeading(t: T, iso: string): string {
  const d = new Date(iso);
  const monday = new Date(d);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return t("mobile.wearables.weekOf", {
    date: dayMonth(monday),
  });
}

/** Local Monday key (yyyy-mm-dd) used to group sessions by week. */
export function weekKey(iso: string): string {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
