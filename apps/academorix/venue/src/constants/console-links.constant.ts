import type { PictogramName, UiPictogramName } from "@academorix/brand/pictograms";

/*
 * The console's places on Venue's rail: each is a full-document link back to the console (ui.md 5k), in the order
 * and with the pictograms of the console's own rail. The words are the console's catalogue (`nav.section.<id>`).
 * Venue shows the same list for everyone it lets in; a person who may not open a section meets the console's own
 * answer there (permissions stay the server's). The addresses are the first page of each console section.
 */
export interface ConsoleLink {
  /** The console section's id: the catalogue key is `nav.section.<id>`. */
  readonly id: "home" | "schedule" | "attendance" | "people" | "teams";
  readonly href: string;
  readonly pictogram: PictogramName | UiPictogramName;
}

export const CONSOLE_LINKS: readonly ConsoleLink[] = [
  { id: "home", href: "/", pictogram: "ui-home" },
  { id: "schedule", href: "/schedule/calendar", pictogram: "schedule" },
  { id: "attendance", href: "/attendance/registers", pictogram: "attendance" },
  { id: "people", href: "/people/athletes", pictogram: "athlete" },
  { id: "teams", href: "/teams", pictogram: "programme-team" },
];
