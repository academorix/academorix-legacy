/*
 * The local CreateFlow draft — what <CreateFlow> keeps in browser storage while someone is
 * part-way through a create, so a refresh or a closed tab picks up where they left off.
 *
 * Stored at `academorix.draft.<tenant>.<user>.<flowId>[.<draftScope>]` as
 *   { version: 2, values, stepIndex, completed, savedAt }
 * One academy × one user: a shared browser never offers one member's half-typed record (it
 * can carry a child's name) to another member or another academy. Version 1 (the bare values
 * object, written under `academorix.draft.<flowId>` with no owner) still parses, but unscoped
 * legacy keys are dropped rather than adopted — nothing says whose they were.
 *
 * At rest only for a while and only while signed in (CXF-004): a draft older than
 * `DRAFT_MAX_AGE_MS` is dropped on read, writes stop the moment the session ends on this tab
 * (`blockDraftWrites`), and a flow can keep special-category fields out of storage entirely
 * (`CreateFlowDefinition.draftOmit`).
 *
 * Pure and dependency-free (Node runs it directly in `scripts/flow-draft.test.mjs`).
 */

export const DRAFT_PREFIX = "academorix.draft.";
export const DRAFT_VERSION = 2;
/** shortcut: a fixed 7 days, not an academy setting yet; make it one if academies ask. */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 3_600_000;

let writesBlocked = false;
/** The session ended on this tab: an open flow's pending / unmount write must not re-save. */
export function blockDraftWrites(blocked: boolean): void {
  writesBlocked = blocked;
}

/** The part of `Storage` the draft needs (window.localStorage, or a fake in tests). */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export interface FlowDraft<V> {
  version: typeof DRAFT_VERSION;
  values: V;
  /** The step the person was on. */
  stepIndex: number;
  /** Steps that had passed validation (shown as completed in the progress tabs). */
  completed: number[];
  /** ISO time of the last write. */
  savedAt: string;
  /**
   * The idempotency key of this create, kept with the draft so a refresh mid-request retries
   * the same write instead of making a second record. Absent in drafts saved before it existed.
   */
  key?: string;
}

/** The member a draft belongs to — `null` until both are known (no draft is kept then). */
export function draftOwner(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
): string | null {
  return tenantId && userId ? `${tenantId}.${userId}` : null;
}

/** Storage key for one flow (and optional per-parent scope) of one owner. */
export function draftStorageKey(
  owner: string | null,
  flowId: string,
  draftScope?: string,
): string | null {
  if (!owner) return null;
  return `${DRAFT_PREFIX}${owner}.${flowId}${draftScope ? `.${draftScope}` : ""}`;
}

/** The pre-owner key (v1) — read only to delete it. */
export function legacyDraftStorageKey(flowId: string, draftScope?: string): string {
  return `${DRAFT_PREFIX}${flowId}${draftScope ? `.${draftScope}` : ""}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const clampIndex = (i: unknown, stepCount: number): number => {
  const n = typeof i === "number" && Number.isInteger(i) ? i : 0;
  return Math.max(0, Math.min(n, Math.max(stepCount - 1, 0)));
};

/**
 * Parse a stored draft. Accepts v2 and the v1 bare-values shape (step 0, nothing completed);
 * anything else — corrupt JSON, an array, a future version — is `null`. `stepIndex` is clamped
 * to the flow's current steps; `completed` keeps valid step indexes other than the current one
 * (missing in a v2 draft: every step before the current one).
 */
export function parseDraft<V extends Record<string, unknown>>(
  raw: string | null,
  stepCount: number,
): FlowDraft<V> | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if ("version" in parsed) {
    if (parsed.version !== DRAFT_VERSION || !isRecord(parsed.values)) return null;
    const stepIndex = clampIndex(parsed.stepIndex, stepCount);
    const completed = Array.isArray(parsed.completed)
      ? [...new Set(parsed.completed)]
          .filter((i): i is number => Number.isInteger(i) && (i as number) >= 0)
          .filter((i) => i < stepCount && i !== stepIndex)
          .sort((a, b) => a - b)
      : Array.from({ length: stepIndex }, (_, i) => i);
    return {
      version: DRAFT_VERSION,
      values: parsed.values as V,
      stepIndex,
      completed,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
      ...(typeof parsed.key === "string" && parsed.key ? { key: parsed.key } : {}),
    };
  }
  // v1: the values object itself.
  return { version: DRAFT_VERSION, values: parsed as V, stepIndex: 0, completed: [], savedAt: "" };
}

/** The draft, or null when missing, unreadable or older than `DRAFT_MAX_AGE_MS` (then removed). */
export function readDraft<V extends Record<string, unknown>>(
  storage: DraftStorage | null,
  key: string | null,
  stepCount: number,
  now: () => number = Date.now,
): FlowDraft<V> | null {
  if (!storage || !key) return null;
  try {
    const draft = parseDraft<V>(storage.getItem(key), stepCount);
    if (!draft) return null;
    const saved = Date.parse(draft.savedAt);
    // No save time (a v1 draft) is as good as expired: its age is unknown.
    if (Number.isNaN(saved) || now() - saved > DRAFT_MAX_AGE_MS) {
      storage.removeItem(key);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

/** Write (or with `null`, clear) a draft. Blocked or full storage is ignored: the flow still works. */
export function writeDraft(
  storage: DraftStorage | null,
  key: string | null,
  draft: Omit<FlowDraft<unknown>, "version" | "savedAt"> | null,
  now: () => Date = () => new Date(),
): void {
  if (!storage || !key) return;
  try {
    if (draft === null) storage.removeItem(key);
    else if (writesBlocked) return;
    else
      storage.setItem(
        key,
        JSON.stringify({
          version: DRAFT_VERSION,
          values: draft.values,
          stepIndex: draft.stepIndex,
          completed: draft.completed,
          ...(draft.key ? { key: draft.key } : {}),
          savedAt: now().toISOString(),
        }),
      );
  } catch {
    /* storage blocked: the flow works, it just won't resume */
  }
}

/** Remove the unscoped v1 draft of a flow (it cannot be attributed to a member). */
export function dropLegacyDraft(
  storage: DraftStorage | null,
  flowId: string,
  draftScope?: string,
): void {
  if (!storage) return;
  try {
    storage.removeItem(legacyDraftStorageKey(flowId, draftScope));
  } catch {
    /* nothing to clear */
  }
}

/** Sign-out: forget every flow draft this user left on this browser, in every academy. */
export function clearUserDrafts(
  storage: DraftStorage | null,
  userId: string | null | undefined,
): void {
  if (!storage || !userId || typeof storage.length !== "number" || !storage.key) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      // `academorix.draft.<tenant>.<user>.<flow…>`
      if (k?.startsWith(DRAFT_PREFIX) && k.slice(DRAFT_PREFIX.length).split(".")[1] === userId)
        keys.push(k);
    }
    for (const k of keys) storage.removeItem(k);
  } catch {
    /* nothing to clear */
  }
}

/** `window.localStorage`, or `null` where it is missing or throws on access. */
export function browserDraftStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
