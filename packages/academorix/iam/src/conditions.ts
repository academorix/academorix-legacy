import {
  defineConditions,
  intersects,
  type IamObject,
  type IamSubject,
} from "@academorix/iam-core";

/**
 * The Academorix caller. Relationship sets are resolved server-side from the session
 * (staff assignments, guardian links, the linked athlete) — never from the request.
 */
export interface AcademorixSubject extends IamSubject {
  /** User id. */
  id: string;
  /** Teams this person coaches (active assignments). */
  teamIds?: readonly string[];
  /** Athletes this person is a guardian of. */
  childIds?: readonly string[];
  /** Their own athlete record, when they are an athlete. */
  athleteId?: string | null;
}

/**
 * Objects name their owners in `ownerIds`: an athlete carries its own id and its teams'
 * ids; a session, board or lineup carries its team id; a user-authored record its author.
 */
export type AcademorixObject = IamObject<
  | "athlete"
  | "team"
  | "event"
  | "invoice"
  | "board"
  | "document"
  | "case"
  | "tenant"
  | (string & {})
>;

export const ACADEMORIX_CONDITIONS = defineConditions({
  "own-teams": {
    label: "their own teams",
    description: "Only athletes, sessions and boards of the teams they coach.",
    test: (s: AcademorixSubject, o) => intersects(s.teamIds, o.ownerIds),
  },
  "own-children": {
    label: "their own children",
    description: "Only the athletes they are a guardian of.",
    test: (s: AcademorixSubject, o) => intersects(s.childIds, o.ownerIds),
  },
  self: {
    label: "themselves",
    description: "Only their own athlete record.",
    test: (s: AcademorixSubject, o) => !!s.athleteId && (o.ownerIds ?? []).includes(s.athleteId),
  },
  "own-records": {
    label: "records they created",
    description: "Only what they authored (their drills, their notes).",
    test: (s: AcademorixSubject, o) => (o.ownerIds ?? []).includes(s.id),
  },
});

export type AcademorixCondition = keyof typeof ACADEMORIX_CONDITIONS;
