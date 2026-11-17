/*
 * The venue's name in the top bar's breadcrumb (W2: "Venue › <name>"; the place is said once, in the breadcrumb, never in a
 * page header). The new shell offers `usePageCrumb(label)` (apps/console/src/components/platform/shell/page-crumb.ts, on
 * the console-revamp branch); it is not in this branch yet. Every Venue page calls THIS hook, so the day the shell lands
 * the swap is one line here: `usePageCrumb(label ?? "")`. Until then it does nothing and the toolbars keep the name.
 */
export function useVenueCrumb(label: string | null | undefined): void {
  void label;
}
