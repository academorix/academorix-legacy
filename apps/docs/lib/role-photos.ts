/**
 * The role pages' pictures (Help Centre style v2 "People"): the home's role tiles (HelpV2Home) and
 * the 404's role pills (HelpNotFound) show the same face for a role, from one table.
 */

/**
 * Each role page's picture, by the role page's slug: staff roles show a fictional staff member's
 * official photo, round, with no tick; the athlete shows the 3D character's head; the parent has no
 * row and keeps the brand guardian pictogram by ruling (CTO 29 Nov: no realistic guardian photo as
 * a profile picture). Decorative (the words next to it name the role), from the design
 * repository's cast (public/people/; sources in apps/docs/README.md).
 */
export const ROLE_PHOTOS: Readonly<Record<string, string>> = {
  owner: "/people/staff-khalid.webp",
  admin: "/people/staff-mariam.webp",
  staff: "/people/staff-dalia.webp",
  "front-desk": "/people/staff-noor.webp",
  finance: "/people/staff-yusuf.webp",
  coach: "/people/staff-omar.webp",
  medical: "/people/staff-leila.webp",
  athlete: "/people/athlete-layla-head.webp",
};

/**
 * A role page's slug from its address, the language left out:
 * `/ar/start/choose-your-role/front-desk` → `front-desk`.
 *
 * @param url - The role page's address, with or without the language.
 * @returns The last segment of the path, or an empty string for an empty path.
 */
export function roleSlug(url: string): string {
  return url.split(/[?#]/)[0]?.split("/").filter(Boolean).at(-1) ?? "";
}
