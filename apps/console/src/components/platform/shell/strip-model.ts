/*
 * The app strip: one slot above the top bar (CTO 27 Nov; ui.md "The app strip: one slot, most
 * severe first"). Every app-wide banner competes for it; the most severe one that is true is drawn.
 *
 * No layout shift (ui.md 5g.13): the slot sits above the top bar, so whatever it holds moves the
 * whole frame. The strip is decided once per page visit and never added or swapped after paint:
 *
 *   - A boot (the console's first render, a new member or academy) paints at once from the answer
 *     kept on this device for that member and academy (`StoredStrip`). If the reads disagree
 *     before the boot wait runs out the strip is corrected in place (rare); past the wait it stays.
 *   - With nothing kept (a member's first visit on this device, an academy never opened here) the
 *     boot waits for the reads, at most the boot wait, behind the loading screen; past it the visit
 *     has no strip.
 *   - A new page takes the reads' answer in the same render as the page. A read still out keeps
 *     what the last page had.
 *
 * Set-up mode (the role home's set-up card and band, the set-up strip) is decided the same way,
 * beside the strip, so the home and the strip read one answer.
 *
 * Pure TypeScript, tested by `strip-model.test.ts` under node:test.
 */

/** Most severe first; ui.md lists the same ids in the same order (the test reads it). */
export const STRIP_ORDER = [
  "impersonation",
  "billing",
  "factor",
  "sandbox",
  "supportAccess",
  "sample",
  "setup",
  "trial",
  "openInApp",
] as const;

export type StripKind = (typeof STRIP_ORDER)[number];

/**
 * The looks a banner can take, decided by its read (ui.md "The pending shape is the variant that
 * will show"). The pending shape must paint the look the loaded banner will have, so the variant is
 * part of the strip's answer and kept with it:
 *
 *   billing — read-only or past due (`billingStatus`), for a billing manager or not (the server's
 *             `canManageBilling`, never a client role check): the action exists only for a manager;
 *   trial   — the 15-day countdown or the founding academy's (`trialKind`);
 *   sandbox — with a live academy to go to (the button) or without;
 *   sample  — loaded (warning, Remove), loading (info), or loading with the person's own job row.
 *
 * A banner without an entry has one look.
 */
export const STRIP_VARIANTS = {
  billing: ["readOnly", "readOnlyOther", "pastDue", "pastDueOther"],
  trial: ["trial", "founding"],
  sandbox: ["live", "noLive"],
  sample: ["loaded", "loading", "loadingJob"],
} as const;

export type VariantKind = keyof typeof STRIP_VARIANTS;
export type StripVariantOf<K extends VariantKind> = (typeof STRIP_VARIANTS)[K][number];
export type StripVariant = StripVariantOf<VariantKind>;

const VARIANT_KINDS: readonly VariantKind[] = ["billing", "trial", "sandbox", "sample"];

function isVariantOf<K extends VariantKind>(kind: K, v: unknown): v is StripVariantOf<K> {
  const list: readonly unknown[] = STRIP_VARIANTS[kind];
  return list.includes(v);
}

/** `v` when it is one of `kind`'s looks, else null (absent, another banner's, tampered). */
export function stripVariantOf<K extends VariantKind>(
  kind: K,
  v: unknown,
): StripVariantOf<K> | null {
  return isVariantOf(kind, v) ? v : null;
}

/** `v` when it is a look of the banner `kind` (one with looks), else undefined. */
function variantFor(kind: StripKind | null, v: unknown): StripVariant | undefined {
  const vk = VARIANT_KINDS.find((k) => k === kind);
  if (vk === undefined) return undefined;
  return stripVariantOf(vk, v) ?? undefined;
}

/**
 * What one banner's reads say: answered (`settled`, a failure too), whether it is true, and which
 * look it has (`variant`, for a banner with looks; absent while out).
 */
export interface StripRead {
  settled: boolean;
  show: boolean;
  variant?: StripVariant;
}

export type StripReads = Readonly<Record<StripKind, StripRead>>;

/** The reads' answer: which banner wins, once every more severe one has answered, and its look. */
export interface StripPick {
  settled: boolean;
  kind: StripKind | null;
  variant?: StripVariant;
}

export const STRIP_UNSETTLED: StripPick = { settled: false, kind: null };

/**
 * The most severe banner that is true. Settled as soon as it is known: the first banner that is
 * true once every more severe one has answered (less severe reads need not answer), or none once
 * every read has answered.
 */
export function pickStrip(reads: StripReads): StripPick {
  for (const kind of STRIP_ORDER) {
    const r = reads[kind];
    if (!r.settled) return STRIP_UNSETTLED;
    if (r.show) {
      const variant = variantFor(kind, r.variant);
      return variant ? { settled: true, kind, variant } : { settled: true, kind };
    }
  }
  return { settled: true, kind: null };
}

// --- what this device keeps ----------------------------------------------------------------------

/** The last answer, kept per member and academy: ids and enums only, never text. */
export interface StoredStrip {
  kind: StripKind | null;
  /** Set-up mode; null when it was never answered here. */
  setup: boolean | null;
  /** The banner's look (`STRIP_VARIANTS`); absent for a banner with one look or an older answer. */
  variant?: StripVariant;
}

const isKind = (v: unknown): v is StripKind =>
  typeof v === "string" && (STRIP_ORDER as readonly string[]).includes(v);

/** A kept answer, with its look only when it has one. */
function stored(kind: StripKind | null, setup: boolean | null, variant: StripVariant | undefined) {
  const s: StoredStrip = variant ? { kind, setup, variant } : { kind, setup };
  return s;
}

/**
 * The kept answer from its stored text; null for anything else (absent, old, tampered). An answer
 * kept before looks were kept has none: its banner paints its default look.
 */
export function parseStoredStrip(raw: string | null): StoredStrip | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const kind: unknown = Reflect.get(value, "kind");
  const setup: unknown = Reflect.get(value, "setup");
  const look: unknown = Reflect.get(value, "variant");
  if (kind !== null && !isKind(kind)) return null;
  if (setup !== null && typeof setup !== "boolean") return null;
  // A support session is this tab's alone (its credential): never painted from a kept answer.
  if (kind === "impersonation") return { kind: null, setup };
  const variant = variantFor(kind, look);
  if (look !== undefined && look !== null && variant === undefined) return null;
  return stored(kind, setup, variant);
}

export function serializeStoredStrip(s: StoredStrip): string {
  return JSON.stringify(stored(s.kind, s.setup, variantFor(s.kind, s.variant)));
}

/**
 * What to keep after this render: the reads' latest answers over what was kept. A support session
 * is never kept (the banners under it are not known), and an answer still out keeps the old one;
 * nothing is kept before the strip's answer is known once. Returns `prev` itself when nothing
 * changed (no write).
 */
export function nextStoredStrip(
  prev: StoredStrip | null,
  pick: StripPick,
  setup: { settled: boolean; active: boolean },
): StoredStrip | null {
  const fresh = pick.settled && pick.kind !== "impersonation";
  const kind = fresh ? pick.kind : prev ? prev.kind : undefined;
  const variant = fresh ? variantFor(pick.kind, pick.variant) : prev?.variant;
  const active = setup.settled ? setup.active : prev ? prev.setup : null;
  if (kind === undefined) return prev;
  if (prev && prev.kind === kind && prev.setup === active && prev.variant === variant) return prev;
  return stored(kind, active, variant);
}

// --- the visit -----------------------------------------------------------------------------------

/** A value decided for the page visit: undefined until decided; `final` once it may not change. */
export interface Latched<T> {
  value: T | undefined;
  final: boolean;
}

export interface StripVisit {
  /** The member and academy (`stripScope`); a new one is a boot. */
  scope: string;
  /** The path; a new one is a new page visit. */
  page: string;
  /** Counts boots, so the wait of an earlier boot never closes this one. */
  boot: number;
  strip: Latched<StripKind | null>;
  /** The look of the banner in `strip`, latched with it (null: its default look, or none). */
  variant: Latched<StripVariant | null>;
  setup: Latched<boolean>;
}

export function stripScope(userId: string | null, tenantId: string | null): string {
  return `${userId ?? ""}|${tenantId ?? ""}`;
}

export interface StripVisitInput {
  scope: string;
  page: string;
  pick: StripPick;
  /** The set-up read: answered (or not made for this person), and its answer. */
  setup: { settled: boolean; active: boolean };
  /** What this device kept for `scope`. */
  stored: StoredStrip | null;
  /** The boot whose wait ran out (or was closed). */
  closedBoot: number | null;
}

type Step = "boot" | "page" | "same";

function latch<T>(
  prev: Latched<T> | undefined,
  step: Step,
  o: { settled: boolean; value: T; stored: T | undefined; open: boolean; none: T },
): Latched<T> {
  if (step === "boot" || !prev) {
    if (o.settled) return { value: o.value, final: true };
    if (o.stored !== undefined) return { value: o.stored, final: !o.open };
    return o.open ? { value: undefined, final: false } : { value: o.none, final: true };
  }
  if (step === "page") {
    if (o.settled) return { value: o.value, final: true };
    if (prev.value === undefined) return o.open ? prev : { value: o.none, final: true };
    // A read still out (rare on a later page): the last page's answer stays.
    return { value: prev.value, final: prev.final || !o.open };
  }
  if (prev.final) return prev;
  if (!o.open) return { value: prev.value === undefined ? o.none : prev.value, final: true };
  // Inside the boot wait: the reads' answer decides, or corrects a kept one (rare).
  return o.settled ? { value: o.value, final: true } : prev;
}

const same = <T>(a: Latched<T>, b: Latched<T>) => a.value === b.value && a.final === b.final;

/**
 * The visit after this render. Returns `prev` itself when nothing changed, so it can be kept in
 * React state and set during render.
 */
export function nextStripVisit(prev: StripVisit | null, input: StripVisitInput): StripVisit {
  const step: Step =
    !prev || prev.scope !== input.scope ? "boot" : prev.page !== input.page ? "page" : "same";
  const boot = step === "boot" ? (prev ? prev.boot + 1 : 0) : (prev?.boot ?? 0);
  const open = input.closedBoot !== boot;
  const strip = latch(prev?.strip, step, {
    settled: input.pick.settled,
    value: input.pick.kind,
    stored: input.stored ? input.stored.kind : undefined,
    open,
    none: null,
  });
  // The look moves with the banner: the same reads, the same kept answer, the same wait.
  const variant = latch(prev?.variant, step, {
    settled: input.pick.settled,
    value: variantFor(input.pick.kind, input.pick.variant) ?? null,
    stored: input.stored
      ? (variantFor(input.stored.kind, input.stored.variant) ?? null)
      : undefined,
    open,
    none: null,
  });
  const setup = latch(prev?.setup, step, {
    settled: input.setup.settled,
    value: input.setup.active,
    stored: input.stored && input.stored.setup !== null ? input.stored.setup : undefined,
    open,
    none: false,
  });
  if (
    prev &&
    step === "same" &&
    same(strip, prev.strip) &&
    same(variant, prev.variant) &&
    same(setup, prev.setup)
  )
    return prev;
  return { scope: input.scope, page: input.page, boot, strip, variant, setup };
}

/** The loading screen covers the console while the strip is not decided (a boot with nothing kept). */
export function stripHolds(visit: StripVisit): boolean {
  return visit.strip.value === undefined;
}

/** The boot wait still matters: something is not final yet. */
export function stripWaiting(visit: StripVisit, closedBoot: number | null): boolean {
  return closedBoot !== visit.boot && !(visit.strip.final && visit.setup.final);
}
