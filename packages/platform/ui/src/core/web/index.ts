/** Shared web parts for the landing and the console (apps/academorix/docs/src/internal/standards/ui.md "Shared parts"). */
export { ArrowLink, type ArrowLinkProps } from "./arrow-link";
export { Callout, type CalloutTone } from "./callout";
export {
  HeaderToneProvider,
  headerModeFor,
  useHeaderMode,
  useHeroRegistration,
  type HeaderMode,
  type HeaderState,
  type HeroTone,
} from "./header-tone";
export { HERO_MOTION_MS, heroStep, ImmersiveHero } from "./immersive-hero";
export { FeatureThumb, type FeatureThumbFade } from "./feature-thumb";
export { LogoMarquee, type LogoMarqueeItem } from "./logo-marquee";
export {
  configureNotify,
  configureNotifyLabels,
  handleNotifyEscape,
  newestDismissibleToast,
  notify,
  NotifyRegion,
  notifyDuration,
  NOTIFY_LABELS,
  NOTIFY_MAX_VISIBLE,
  NOTIFY_MS,
  NOTIFY_WIDTH,
  type NotifyAction,
  type NotifyEscQueue,
  type NotifyKind,
  type NotifyLabels,
  type NotifyOptions,
  type NotifyRegionProps,
  type NotifyUndo,
} from "./notify";
export { PersonAvatar } from "./person-avatar";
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
} from "./person-avatar-model";
/** Letters for a tile that is NOT one person (a team, a branch, an academy): the one shared rule. */
export { initialOf, initialsOf } from "../names";
export { ProofPoints, type ProofPoint } from "./proof-points";
