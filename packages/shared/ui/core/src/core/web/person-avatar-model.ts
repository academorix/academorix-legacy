/*
 * The web part's view of the person-picture model. The rules live in `../person` (no React, no
 * DOM), so the phone's PersonAvatar reads the same ones through `@academorix/ui/person`.
 */
export {
  avatarSource,
  CAST_IDS,
  castImageUrl,
  defaultCastId,
  isCastId,
  isShippedCast,
  PERSON_SIZES,
  shippedCastOf,
  type CastId,
  type PersonKind,
  type PersonPicture,
  type PersonPictureInput,
  type PersonSize,
} from "../person";
