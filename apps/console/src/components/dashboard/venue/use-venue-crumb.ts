import { usePageCrumb } from "@/components/platform/shell/page-crumb";

/*
 * The venue's name in the top bar's breadcrumb (W2: "Venue › <name>"; the place is said once, in the breadcrumb, never in a
 * page header). Every Venue page calls THIS hook with the venue's name; it names the record through the shell's
 * `usePageCrumb`. The top bar that shows the crumb comes with the console revamp; until then the toolbars keep the name.
 */
export function useVenueCrumb(label: string | null | undefined): void {
  usePageCrumb(label);
}
