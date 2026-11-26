/** What every rail style receives from `ShellRail`. */
export interface RailBodyProps {
  /** The sidebar is on its icon rail (desktop, not open). */
  folded: boolean;
  /** The current page is in the Settings window. */
  inSettings: boolean;
}
