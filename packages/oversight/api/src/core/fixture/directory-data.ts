import type { DirectoryGroup } from "../../contracts/settings";
import { LOCAL_TODAY, type OfficeSlot } from "./base";
import type { World } from "./world";

/*
 * What the sign-in settings and the directory connection share (the sample certificate, the
 * directory groups of the sample world), kept apart from both so neither imports the other.
 */

export const CERTIFICATE = {
  validFrom: "2023-12-13",
  validTo: "2026-12-13",
  ending: "9C:41:7E",
} as const;

export const daysUntil = (day: string) =>
  Math.round(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${LOCAL_TODAY}T00:00:00Z`)) / 86_400_000,
  );

/** An office's name as one word of a directory group ("Northern office" gives "Northern"). */
const groupWord = (world: World, slot: OfficeSlot) =>
  world.officeOf[slot].name.en.replace(/\s+office$/i, "").replace(/\s+/g, "");

export function groupsOf(world: World): DirectoryGroup[] {
  const p = world.def.directory.groupPrefix;
  const all = { kind: "all" } as const;
  const office = (slot: OfficeSlot) =>
    ({ kind: "office", officeId: world.officeOf[slot].id }) as const;
  const g = (
    group: string,
    role: DirectoryGroup["role"],
    reach: DirectoryGroup["reach"],
    people: number,
    twoAdministrators = false,
  ): DirectoryGroup => ({ group: `${p}-${group}`, role, reach, people, twoAdministrators });
  return [
    g("Chair", "chairman", all, 1),
    g("Licensing-Heads", "head_of_licensing", all, 1),
    g("Approvers", "approver", all, 2, true),
    g(`Inspectors-${groupWord(world, "b")}`, "inspector", office("b"), 1),
    g(`Inspectors-${groupWord(world, "c")}`, "inspector", office("c"), 1),
    g(`Inspectors-${groupWord(world, "a")}`, "inspector", office("a"), 0),
    g("Reviewers", "reviewer", all, 2),
    g(
      `Reviewers-${world.areaOf.c1.name.en.replace(/\s+/g, "")}`,
      "reviewer",
      { kind: "area", areaId: world.areaOf.c1.id },
      1,
    ),
    g("Safeguarding", "safeguarding_lead", all, 1, true),
    g("Analysts", "analyst", all, 1),
    g("CallCentre", "call_centre", all, 1),
    g("Audit", "auditor", all, 1, true),
  ];
}
