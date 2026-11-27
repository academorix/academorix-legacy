/** Shared web parts for the landing and the console (docs/standards/ui.md "Shared parts"). */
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
  castImageUrl,
  initialsOf,
  isCastId,
  PERSON_SIZES,
  type PersonKind,
  type PersonSize,
} from "./person-avatar-model";
export { ProofPoints, type ProofPoint } from "./proof-points";
