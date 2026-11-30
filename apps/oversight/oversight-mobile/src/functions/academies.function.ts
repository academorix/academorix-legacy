import type { AcademyRef, Band, LicenceStatus } from "@academorix/oversight-api";

import type { BranchPin } from "./map-view.function";

/*
 * The academies of the map view, one row per academy with its branches (the Academies board). The
 * band, score and licence are the academy's; the server repeats them on each of its branches.
 *
 * Pure: runs in node (lib/academies.test.ts).
 */

export interface AcademyItem {
  id: string;
  academy: AcademyRef;
  band: Band;
  score: number | null;
  licence: LicenceStatus;
  branches: BranchPin[];
}

export function academiesOf(pins: readonly BranchPin[]): AcademyItem[] {
  const byId = new Map<string, AcademyItem>();
  for (const pin of pins) {
    const item = byId.get(pin.academy.id);
    if (item) item.branches.push(pin);
    else
      byId.set(pin.academy.id, {
        id: pin.academy.id,
        academy: pin.academy,
        band: pin.band,
        score: pin.score,
        licence: pin.licence,
        branches: [pin],
      });
  }
  return [...byId.values()];
}

/** The academies whose name matches what is typed, in any of its languages; case and accent blind. */
export function filterAcademies(items: readonly AcademyItem[], query: string): AcademyItem[] {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().trim();
  const q = fold(query);
  if (!q) return [...items];
  return items.filter((i) => Object.values(i.academy.name).some((name) => fold(name).includes(q)));
}
