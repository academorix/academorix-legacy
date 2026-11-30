/**
 * The avatar builder's controls (`apps/academorix/docs/src/internal/standards/ui.md`, "Avatars"): which steps a person sees,
 * which controls each step has and what each option does to their choices. One model for the
 * console and the mobile app; the screens only lay it out. Pure: no I/O, no clock.
 *
 * Steps: look (style) · face (head, skin, expression; facial hair and glasses for members) ·
 * hair (hair or headwear, colour) · outfit (an athlete's top, kit colours and belt; a member's
 * outfit follows their role and has no control) · extras (an athlete's background; the seasonal
 * theme and badge switches).
 */
import {
  AVATAR_BACKGROUNDS,
  AVATAR_EXPRESSIONS,
  AVATAR_HAIRS,
  AVATAR_HEADS,
  AVATAR_SKINS,
  AVATAR_STYLES,
  avatarExtra,
  withAvatarExtra,
  type AvatarAudience,
  type AvatarConfig,
  type AvatarExtra,
  type AvatarExtraGroup,
  type AvatarField,
} from "./avatar-config";
import type { AvatarCharacter } from "./default-avatars";

export const AVATAR_BUILDER_STEPS = ["look", "face", "hair", "outfit", "extras"] as const;
export type AvatarBuilderStep = (typeof AVATAR_BUILDER_STEPS)[number];

export interface AvatarBuilderOption {
  /** Stable within the control; also the last part of its label key. */
  id: string;
  /** The message key of its label (`avatar.option.<control>.<id>`; skin: `avatar.option.skin`). */
  label: string;
  /** For skin tones: the number in "Tone {n}". */
  n?: number;
}

export interface AvatarBuilderControl {
  /** `avatar.field.<id>` is its label. */
  id: AvatarField | AvatarExtraGroup;
  step: AvatarBuilderStep;
  /** `choice`: pick one of `options` (drawn as small previews); `switch`: on or off. */
  kind: "choice" | "switch";
  options: readonly AvatarBuilderOption[];
}

const opt = (control: string, ids: readonly string[]): AvatarBuilderOption[] =>
  ids.map((id) => ({ id, label: `avatar.option.${control}.${id}` }));

const field = (
  id: AvatarField,
  step: AvatarBuilderStep,
  ids: readonly string[],
): AvatarBuilderControl => ({ id, step, kind: "choice", options: opt(id, ids) });

const TONES = ["black", "espresso", "brown", "auburn", "blonde", "grey"] as const;
const BELTS = ["white", "yellow", "orange", "green", "blue", "brown", "black"] as const;

/**
 * The controls a person of this audience gets, in step order. `character` is what they wear
 * now (`avatarCharacter`): the belt control shows only on a gi. `academy.club`: the academy's
 * `avatars.kitsInOurColours` setting is on, so the kit colours offer `club` (its theme colours).
 */
export function avatarBuilderControls(
  audience: AvatarAudience,
  character: Pick<AvatarCharacter, "outfit">,
  academy: { club?: boolean } = {},
): AvatarBuilderControl[] {
  const athlete = audience === "athlete";
  const controls: AvatarBuilderControl[] = [
    field("style", "look", AVATAR_STYLES),
    field("head", "face", AVATAR_HEADS),
    {
      id: "skin",
      step: "face",
      kind: "choice",
      options: AVATAR_SKINS.map((id, i) => ({ id, label: "avatar.option.skin", n: i + 1 })),
    },
    field("expression", "face", AVATAR_EXPRESSIONS),
  ];
  if (!athlete)
    controls.push(
      {
        id: "beard",
        step: "face",
        kind: "choice",
        options: opt("beard", ["none", "full", "stubble", "moustache"]),
      },
      {
        id: "glasses",
        step: "face",
        kind: "choice",
        options: opt("glasses", ["none", "round", "square"]),
      },
    );
  controls.push(field("hair", "hair", AVATAR_HAIRS), {
    id: "tone",
    step: "hair",
    kind: "choice",
    options: opt("tone", athlete ? TONES.slice(0, 5) : TONES),
  });
  if (athlete) {
    controls.push(
      {
        id: "wear",
        step: "outfit",
        kind: "choice",
        options: opt("wear", ["sport", "training", "fitness"]),
      },
      {
        id: "kit",
        step: "outfit",
        kind: "choice",
        options: opt("kit", ["home", "away", "third", ...(academy.club ? ["club"] : [])]),
      },
    );
    if (character.outfit === "martial-arts")
      controls.push({ id: "belt", step: "outfit", kind: "choice", options: opt("belt", BELTS) });
    controls.push(field("background", "extras", AVATAR_BACKGROUNDS));
  }
  controls.push({ id: "season", step: "extras", kind: "switch", options: [] });
  if (athlete) controls.push({ id: "badge", step: "extras", kind: "switch", options: [] });
  return controls;
}

/** The option of `control` the person wears now; for a switch, "on" or "off". */
export function avatarBuilderValue(
  control: AvatarBuilderControl,
  config: AvatarConfig | null,
  character: AvatarCharacter,
): string {
  switch (control.id) {
    case "style":
    case "head":
    case "skin":
    case "expression":
    case "hair":
    case "background":
      return character[control.id];
    case "tone":
      return character.tone;
    case "beard":
      return character.beard ?? "none";
    case "glasses":
      return character.glasses ?? "none";
    case "wear":
      // From the choice, not the drawing: without a sport the sport kit is the training top too.
      return avatarExtra(config, "wear") ?? "sport";
    case "kit":
      return character.colourway ?? "home";
    case "belt":
      return character.belt ?? "white";
    case "season":
    case "badge":
      return avatarExtra(config, control.id) === "off" ? "off" : "on";
    default:
      return "";
  }
}

/** The person's choices with `option` of `control` picked (for a switch: "on" or "off"). */
export function applyAvatarOption(
  config: AvatarConfig | null,
  control: AvatarBuilderControl,
  option: string,
): AvatarConfig {
  const base: AvatarConfig = config ?? {};
  switch (control.id) {
    case "style":
    case "head":
    case "skin":
    case "expression":
    case "hair":
    case "background":
      return { ...base, [control.id]: option };
    default: {
      const group = control.id as AvatarExtraGroup;
      const none =
        option === "none" ||
        (group === "wear" && option === "sport") ||
        (group === "kit" && option === "home") ||
        ((group === "season" || group === "badge") && option === "on");
      return withAvatarExtra(base, group, none ? null : (`${group}-${option}` as AvatarExtra));
    }
  }
}
