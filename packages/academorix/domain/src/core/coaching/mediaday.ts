/*
 * Media day (ACA-1068, MD-1): AI studio portraits of athletes. The pure half, shared by the service
 * `services/academorix/coaching/media-day` and its tests; no I/O, no Encore.
 *
 * Owner decisions (14, 15 and 16 Nov 2026): one reference photo plus the real kit photos make one
 * studio portrait; the face is kept and only kit, light and background change; the product owns the
 * method (no free text from anyone); UAE processing only; built and kept switched off until its
 * privacy assessment is signed.
 *
 * - The method is a code constant, the same for everyone (`PORTRAIT_METHOD`): there is no prompt.
 * - The provider is a contract; `fakePortraitProvider` is the ONLY provider that exists. A real one
 *   needs the signed privacy assessment first, and then a name added to `PORTRAIT_PROVIDER_ALLOW`.
 * - Consent, review and the "AI-made portrait" mark are separate rows (MD-2, MD-5, MD-6): the job
 *   states below leave room for them, nothing here decides who may see a portrait.
 */

/** The closed words are written out as explicit unions (Encore's parser refuses typeof-indexed ones). */
export type PortraitStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export const PORTRAIT_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const satisfies readonly PortraitStatus[];

/** A fixed method id and version: the product's own, never typed by a user. */
export const PORTRAIT_METHOD = "studio-v1";

/** Reference photo count is exactly one; kit photos are one to six. */
export const PORTRAIT_KIT_MIN = 1;
export const PORTRAIT_KIT_MAX = 6;
/** A job that fails is tried again up to this many times in all. */
export const PORTRAIT_MAX_ATTEMPTS = 3;

/**
 * The tag a portrait's use carries on the shared AI credit ledger (`ai_usage.capability`, MD-8):
 * Media day has no pool of its own. An operator can switch it off with `ai.capabilities.off`.
 */
export const PORTRAIT_CAPABILITY = "mediaday.portrait";

/**
 * What the local fake provider "costs" in micro-US$ (US$0.04, 4 credits at 1 credit = US$0.01), so
 * the metering is exercised end to end with no real provider. A real provider reports its own cost.
 */
export const FAKE_PORTRAIT_COST_MICROS = 40_000;
/** A reported cost above this (US$10) is refused as unusable: no portrait costs that much. */
export const PORTRAIT_COST_MAX_MICROS = 10_000_000;

/** The providers the service may run. Only the local fake exists until the assessment is signed. */
export const PORTRAIT_PROVIDER_ALLOW: readonly string[] = ["fake"];

export const isAllowedPortraitProvider = (name: string): boolean =>
  PORTRAIT_PROVIDER_ALLOW.includes(name);

/** Image types a portrait or a kit photo may have. */
export const PORTRAIT_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
const isImageMime = (v: string): boolean => (PORTRAIT_IMAGE_MIME as readonly string[]).includes(v);

// --- the job's states -------------------------------------------------------------------------

const NEXT: Readonly<Record<PortraitStatus, readonly PortraitStatus[]>> = {
  queued: ["running", "cancelled"],
  running: ["succeeded", "failed", "queued"],
  succeeded: [],
  failed: ["queued"],
  cancelled: [],
};

/** `running -> queued` is a retry after a worker died; `failed -> queued` is "try again". */
export const canMovePortrait = (from: PortraitStatus, to: PortraitStatus): boolean =>
  NEXT[from].includes(to);

/** A job in one of these states blocks a new one for the same athlete. */
export const isLivePortrait = (s: PortraitStatus): boolean => s === "queued" || s === "running";

export const isFinishedPortrait = (s: PortraitStatus): boolean =>
  s === "succeeded" || s === "cancelled" || s === "failed";

/** May a failed job be put back in the queue: only below the attempts cap. */
export const mayRetryPortrait = (status: PortraitStatus, attempts: number): boolean =>
  status === "failed" && attempts < PORTRAIT_MAX_ATTEMPTS;

// --- the request ------------------------------------------------------------------------------

export type PortraitRequestCheck =
  | { ok: true }
  | { ok: false; reason: "no_reference" | "no_kit" | "too_many_kit" | "duplicate_file" };

/** The shape of a request: the files themselves are checked by the service (they must exist and be the athlete's). */
export function checkPortraitRequest(input: {
  referenceFileId: string | null | undefined;
  kitFileIds: readonly string[];
}): PortraitRequestCheck {
  if (!input.referenceFileId) return { ok: false, reason: "no_reference" };
  if (input.kitFileIds.length < PORTRAIT_KIT_MIN) return { ok: false, reason: "no_kit" };
  if (input.kitFileIds.length > PORTRAIT_KIT_MAX) return { ok: false, reason: "too_many_kit" };
  const all = [input.referenceFileId, ...input.kitFileIds];
  if (new Set(all).size !== all.length) return { ok: false, reason: "duplicate_file" };
  return { ok: true };
}

// --- the provider contract ---------------------------------------------------------------------

export interface PortraitInput {
  /** The reference photo, as bytes the service read from platform/files. */
  reference: { mime: string; bytes: Uint8Array };
  /** The real kit photos, in order. */
  kit: readonly { mime: string; bytes: Uint8Array }[];
  /** Always `PORTRAIT_METHOD`: the provider is never given text a user wrote. */
  method: string;
}

export interface PortraitAsset {
  mime: string;
  bytes: Uint8Array;
}

export type PortraitResult =
  | {
      ok: true;
      providerRef: string;
      portrait: PortraitAsset;
      /** What the provider charged for this portrait, whole micro-US$ (the credits come from it). */
      costMicros: number;
    }
  | { ok: false; failure: string };

export interface PortraitProvider {
  /** The provider's name, stored on the job; must be in `PORTRAIT_PROVIDER_ALLOW`. */
  key: string;
  create(input: PortraitInput): Promise<PortraitResult>;
  /** Delete the provider's copy (withdrawal, MD-7). Safe to repeat. */
  remove(providerRef: string): Promise<void>;
}

export type PortraitResultCheck =
  | { ok: true }
  | { ok: false; reason: "no_image" | "bad_type" | "wrong_method" | "bad_cost" };

/** A provider result is accepted only as a non-empty image from the product's own method. */
export function checkPortraitResult(
  result: Extract<PortraitResult, { ok: true }>,
  method: string = PORTRAIT_METHOD,
): PortraitResultCheck {
  if (method !== PORTRAIT_METHOD) return { ok: false, reason: "wrong_method" };
  if (!isImageMime(result.portrait.mime)) return { ok: false, reason: "bad_type" };
  if (result.portrait.bytes.byteLength === 0) return { ok: false, reason: "no_image" };
  if (
    !Number.isInteger(result.costMicros) ||
    result.costMicros < 0 ||
    result.costMicros > PORTRAIT_COST_MAX_MICROS
  )
    return { ok: false, reason: "bad_cost" };
  return { ok: true };
}

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Deterministic stand-in: no network, no likeness; the bytes only name the job's inputs. */
export function fakePortraitProvider(): PortraitProvider & { removed: string[] } {
  const removed: string[] = [];
  return {
    key: "fake",
    removed,
    async create(input) {
      if (input.method !== PORTRAIT_METHOD) return { ok: false, failure: "method_not_allowed" };
      const ref = `fake-portrait-${input.reference.bytes.byteLength}-${input.kit.length}`;
      return {
        ok: true,
        providerRef: ref,
        portrait: { mime: "image/png", bytes: enc(`png:${ref}`) },
        costMicros: FAKE_PORTRAIT_COST_MICROS,
      };
    },
    async remove(ref) {
      removed.push(ref);
    },
  };
}
