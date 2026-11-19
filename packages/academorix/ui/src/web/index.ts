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
export { StoryScene, type SceneProps } from "./story-scene";
export { loopPeriod, pickScene, scenePlaying, type SceneKey } from "./story-scene-model";
export { Spotlight, SPOTLIGHT_ATTRIBUTE } from "./spotlight";
export { placeCard, ringRect, trapTarget, type Placement, type Rect } from "./spotlight-model";
export { ConfirmDialog } from "./confirm-dialog";
export {
  confirmLook,
  runConfirm,
  type ConfirmOutcome,
  type ConfirmTone,
} from "./confirm-dialog-model";
