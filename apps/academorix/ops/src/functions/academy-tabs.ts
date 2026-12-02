/*
 * The Ops academy page's tabs (board OpsAcademy: Overview, Subscription, Payments, Members,
 * Switches, Activity). Pure. The open tab lives in the address (`?tab=`, ui.md 5g.3 "Page tabs sync
 * the address"), so a reload or a shared link reopens it; anything else in `?tab=` is Overview.
 */

export const ACADEMY_TABS = [
  "overview",
  "subscription",
  "payments",
  "members",
  "switches",
  "activity",
] as const;

export type AcademyTab = (typeof ACADEMY_TABS)[number];

const isAcademyTab = (value: string): value is AcademyTab =>
  ACADEMY_TABS.some((tab) => tab === value);

/** The tab an address names; Overview for none or an unknown name. */
export const academyTabOf = (value: string | null): AcademyTab =>
  value !== null && isAcademyTab(value) ? value : "overview";

/**
 * The search part after choosing `tab`: Overview drops `tab` (the plain address is Overview); every
 * other parameter is kept as it was.
 */
export function withAcademyTab(search: string, tab: string): string {
  const params = new URLSearchParams(search);
  const next = academyTabOf(tab);
  if (next === "overview") params.delete("tab");
  else params.set("tab", next);
  const s = params.toString();
  return s ? `?${s}` : "";
}

/** The Members tab's count: owners, then admins and finance staff, each person once. */
export function memberCount(
  owners: readonly { userId: string }[],
  staff: readonly { userId: string }[],
): number {
  return new Set([...owners, ...staff].map((m) => m.userId)).size;
}
