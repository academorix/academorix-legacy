/**
 * Which photos of the landing's library show a child (ACA-3126; brand rule in
 * apps/academorix/docs/src/internal/standards/ui.md "Imagery": no realistic child face on a published
 * page, the drawn 3D cast is the only athlete face).
 *
 * Every id of `PHOTOS` (./photos.function.ts) sits in exactly one of the two lists below, and
 * `scripts/__tests__/child-photo-ids.test.mjs` fails until a new photo is classified, and whenever a
 * landing page, content file or constant names a photo of `CHILD_PHOTO_IDS`. A photo is a child photo
 * when a child is its subject or shows a readable face; a scene where children are only far off and
 * unreadable (a venue at dusk, a coach with a session far behind) is not.
 */
import type { PhotoId } from "./photos.function";

/**
 * Realistic photos of children: every athlete portrait, cut-out, action shot and squad scene. They
 * stay in the library for their alt texts and the design files, never on a page.
 */
export const CHILD_PHOTO_IDS = [
  "img-001",
  "img-002",
  "img-003",
  "img-004",
  "img-005",
  "img-006",
  "img-007",
  "img-008",
  "img-009",
  "img-010",
  "img-012",
  "img-013",
  "img-014",
  "img-015",
  "img-016",
  "img-017",
  "img-018",
  "img-019",
  "img-020",
  "img-021",
  "img-022",
  "img-023",
  "img-024",
  "img-025",
  "img-026",
  "img-027",
  "img-028",
  "img-029",
  "img-030",
  "img-031",
  "img-032",
  "img-131",
  "img-136",
  "img-206",
  "img-304",
] as const satisfies readonly PhotoId[];

/** Photos with no child in them (adults, places, textures): free to use on any page. */
export const NO_CHILD_PHOTO_IDS = [
  "img-033",
  "img-034",
  "img-035",
  "img-036",
  "img-037",
  "img-038",
  "img-039",
  "img-040",
  "img-041",
  "img-042",
  "img-043",
  "img-044",
  "img-045",
  "img-046",
  "img-047",
  "img-048",
  "img-049",
  "img-050",
  "img-051",
  "img-052",
  "img-053",
  "img-054",
  "img-055",
  "img-056",
  "img-057",
  "img-058",
  "img-059",
  "img-060",
  "img-061",
  "img-062",
  "img-063",
  "img-064",
  "img-065",
  "img-066",
  "img-067",
  "img-068",
  "img-069",
  "img-095",
  "img-096",
  "img-097",
  "img-098",
  "img-175",
] as const satisfies readonly PhotoId[];

const CHILD = new Set<string>(CHILD_PHOTO_IDS);

/**
 * True when `id` is a library photo of a child, which no public page may draw.
 *
 * @param id - a library id such as `img-008`
 * @returns whether the photo is in `CHILD_PHOTO_IDS`
 */
export function isChildPhoto(id: string): boolean {
  return CHILD.has(id);
}
