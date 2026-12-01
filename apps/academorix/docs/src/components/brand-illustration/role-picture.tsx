/**
 * A role's picture, round: the home's role tiles draw it at 56 px, the 404's role pills at 32 px
 * (Help canvas v3 HelpV2Home and HelpNotFound). One part, so both show the same face for a role.
 */
import { ROLE_PHOTOS, ROLE_PICTOGRAMS } from "@/src/functions/role-photos";

import { Pictogram } from "../pictogram/pictogram";

/**
 * The role's photo (lib/role-photos.ts), or its brand pictogram (the guardian for the parent, the
 * report for the authority).
 * Decorative: the tile's or pill's words name the role.
 *
 * @param slug - The role page's slug (`owner`, `front-desk`, `parent` …).
 * @param size - 56 for a home tile (the default), 32 for a 404 pill.
 */
export function RolePicture({ slug, size = 56 }: { slug: string; size?: 56 | 32 }) {
  const photo = ROLE_PHOTOS[slug];
  return (
    <span
      className="help-role-pic"
      data-photo={photo ? true : undefined}
      data-size={size === 32 ? "sm" : undefined}
    >
      {photo ? (
        <img alt="" decoding="async" height={size} loading="lazy" src={photo} width={size} />
      ) : (
        <Pictogram name={ROLE_PICTOGRAMS[slug] ?? "guardian"} />
      )}
    </span>
  );
}
