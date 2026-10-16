/*
 * What each native menu / tray id means to the console (the ids are set in
 * `src-tauri/src/menu.rs`; "print" is handled in Rust). Pure: the shell runs the result, so the
 * mapping is testable and the menu, the web shortcuts and the palette stay one set of actions.
 */

export type MenuAction =
  | { kind: "navigate"; to: string }
  | { kind: "palette" }
  | { kind: "preferences" }
  | { kind: "shortcuts" }
  | { kind: "kiosk" }
  | { kind: "check-update" };

export function menuAction(id: string): MenuAction | null {
  switch (id) {
    case "palette":
    case "search":
      // The command palette is the console's search (athletes, guardians, teams, pages).
      return { kind: "palette" };
    case "new-athlete":
      return { kind: "navigate", to: "/people/athletes/new" };
    case "approvals":
      return { kind: "navigate", to: "/front-desk/approvals" };
    case "preferences":
      return { kind: "preferences" };
    case "shortcuts":
      return { kind: "shortcuts" };
    case "open-kiosk":
      return { kind: "kiosk" };
    case "check-update":
      return { kind: "check-update" };
    default:
      return null;
  }
}
