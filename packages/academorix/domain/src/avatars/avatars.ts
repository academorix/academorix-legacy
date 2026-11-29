/**
 * Stylised player avatars (row 12.25, post-launch): the third style of the player-card
 * pipeline after `photo` and `cutout`.
 *
 *   photo → guardian photo consent (7.8) → avatar provider (rigged GLB + 2D render)
 *         → both stored as `file` slots in platform/files (private bucket, signed URLs)
 *         → card art, board tokens, replay figures, mobile profile.
 *
 * Invariants:
 * - No photo consent, no request — and a withdrawal deletes the avatar (`avatarWithdrawal`).
 * - Never a photoreal likeness of a minor: a provider result that is not `stylised` is refused
 *   for everyone (`checkAvatarResult`), so the rule cannot depend on a stale age.
 * - The provider is a contract; `fakeAvatarProvider` stands in until one is chosen (DPIA first).
 * - Props (kit, ball, cones, trophies) are Studio assets from an image→3D provider. They are
 *   never generated from a person's photo.
 */
import type { Id } from "../core/ids";
import type { EquipmentKind } from "../studio/schema";

// --- avatar provider contract ---------------------------------------------------------------

/** Only `stylised` is ever accepted; the other value exists so a provider can say what it made. */
export type AvatarStyle = "stylised" | "photoreal";

export interface AvatarRequest {
  athleteId: Id<"athlete">;
  /** The consented photo, as bytes the service read from platform/files. */
  photo: { mime: string; bytes: Uint8Array };
  /** Kit colours from the brand/tier so the figure wears the academy kit. */
  kit?: { primary: string; secondary: string };
}

export interface AvatarAsset {
  mime: string;
  bytes: Uint8Array;
}

export interface AvatarResult {
  /** The provider's own id, kept so the provider copy can be deleted on withdrawal. */
  providerRef: string;
  style: AvatarStyle;
  /** Rigged full-body model (`model/gltf-binary`). */
  model: AvatarAsset;
  /** 2D render for the card face (`image/png`, transparent). */
  render: AvatarAsset;
}

export interface AvatarProvider {
  readonly key: string;
  create(req: AvatarRequest): Promise<AvatarResult>;
  /** Remove the provider's copy. Must succeed when the ref is already gone. */
  remove(providerRef: string): Promise<void>;
}

// --- rules ----------------------------------------------------------------------------------

export type AvatarCheck = { ok: true } | { ok: false; reason: "no_consent" | "no_photo" };

/** May an avatar be requested? The same photo consent that gates the card portrait. */
export function checkAvatarRequest(input: {
  photoConsent: boolean;
  hasPhoto: boolean;
}): AvatarCheck {
  if (!input.photoConsent) return { ok: false, reason: "no_consent" };
  if (!input.hasPhoto) return { ok: false, reason: "no_photo" };
  return { ok: true };
}

export type AvatarResultCheck =
  | { ok: true }
  | { ok: false; reason: "not_stylised" | "wrong_model_type" | "wrong_render_type" };

/** Refuse anything that is not a stylised GLB + PNG before it is stored. */
export function checkAvatarResult(result: AvatarResult): AvatarResultCheck {
  if (result.style !== "stylised") return { ok: false, reason: "not_stylised" };
  if (result.model.mime !== "model/gltf-binary") return { ok: false, reason: "wrong_model_type" };
  if (result.render.mime !== "image/png") return { ok: false, reason: "wrong_render_type" };
  return { ok: true };
}

/** A stored avatar: two file slots plus the provider's ref. */
export interface StoredAvatar {
  athleteId: Id<"athlete">;
  provider: string;
  providerRef: string;
  modelFileId: Id<"file">;
  renderFileId: Id<"file">;
}

/** What a consent withdrawal must delete: both file slots and the provider copy. */
export function avatarWithdrawal(avatar: StoredAvatar): {
  fileIds: Id<"file">[];
  provider: { key: string; ref: string };
} {
  return {
    fileIds: [avatar.modelFileId, avatar.renderFileId],
    provider: { key: avatar.provider, ref: avatar.providerRef },
  };
}

// --- Studio props (image→3D) ----------------------------------------------------------------

export const STUDIO_PROP_KINDS = ["kit", "ball", "cones", "trophy"] as const;
export type StudioPropKind = (typeof STUDIO_PROP_KINDS)[number];

export interface PropRequest {
  kind: StudioPropKind;
  /** A reference image of the object (never a person). */
  image: { mime: string; bytes: Uint8Array };
}

export interface PropProvider {
  readonly key: string;
  create(req: PropRequest): Promise<{ providerRef: string; model: AvatarAsset }>;
}

export const isStudioPropKind = (v: unknown): v is StudioPropKind =>
  typeof v === "string" && (STUDIO_PROP_KINDS as readonly string[]).includes(v);

/** Longest prop name (it travels on the board as the placed prop's label). */
export const STUDIO_PROP_NAME_MAX = 60;

/** Reference images a prop can be made from (the files service's image types). */
export const STUDIO_PROP_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * The equipment a placed prop is on the board: where its image can't be shown (the mobile board,
 * an export, an athlete's shared view) this glyph is drawn instead.
 */
export const PROP_EQUIPMENT_KIND: Readonly<Record<StudioPropKind, EquipmentKind>> = {
  kit: "mannequin",
  ball: "ball",
  cones: "cone",
  trophy: "pole",
};

export type PropCheck =
  | { ok: true }
  | { ok: false; reason: "unknown_kind" | "no_name" | "name_too_long" | "not_an_image" };

/** May a prop be requested from this image? The image is of an object, never a person. */
export function checkPropRequest(input: { kind: unknown; name: string; mime: string }): PropCheck {
  if (!isStudioPropKind(input.kind)) return { ok: false, reason: "unknown_kind" };
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "no_name" };
  if (name.length > STUDIO_PROP_NAME_MAX) return { ok: false, reason: "name_too_long" };
  if (!(STUDIO_PROP_IMAGE_MIME as readonly string[]).includes(input.mime))
    return { ok: false, reason: "not_an_image" };
  return { ok: true };
}

/** A prop provider's result must be a GLB before it is stored. */
export const isPropModel = (model: AvatarAsset): boolean =>
  model.mime === "model/gltf-binary" && model.bytes.length > 0;

// --- local fakes ----------------------------------------------------------------------------

const enc = (s: string) => new TextEncoder().encode(s);

/** Deterministic stand-in: no network, no likeness — the bytes only name the athlete. */
export function fakeAvatarProvider(): AvatarProvider & { removed: string[] } {
  const removed: string[] = [];
  return {
    key: "fake",
    removed,
    async create(req) {
      const ref = `fake-avatar-${req.athleteId}`;
      return {
        providerRef: ref,
        style: "stylised",
        model: { mime: "model/gltf-binary", bytes: enc(`glTF:${ref}`) },
        render: { mime: "image/png", bytes: enc(`png:${ref}`) },
      };
    },
    async remove(ref) {
      removed.push(ref);
    },
  };
}

export function fakePropProvider(): PropProvider {
  let n = 0;
  return {
    key: "fake",
    async create(req) {
      const ref = `fake-prop-${req.kind}-${++n}`;
      return { providerRef: ref, model: { mime: "model/gltf-binary", bytes: enc(`glTF:${ref}`) } };
    },
  };
}
