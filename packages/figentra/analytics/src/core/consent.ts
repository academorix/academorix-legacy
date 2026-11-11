/*
 * Consent (PDPL / GDPR). Three categories:
 *   necessary  always on — the app working, and local-only diagnostics (the debug adapter)
 *   analytics  product events to a provider (PostHog, GA4) — off until the person says yes
 *   replay     masked session replay — needs analytics, off until the person says yes
 *   advertising  ad conversion pixels (Meta Pixel, Google Ads) — the landing and the console
 *                sign-up only, off until yes
 *
 * A pure reducer + a tiny store. Nothing is sent before a choice ("unset" = everything but
 * necessary is off). Bumping `policyVersion` re-asks everyone.
 */

export type ConsentCategory = "necessary" | "analytics" | "replay" | "advertising";

export interface ConsentChoices {
  necessary: true;
  analytics: boolean;
  replay: boolean;
  advertising: boolean;
}

export interface ConsentState {
  status: "unset" | "set";
  choices: ConsentChoices;
  policyVersion: number;
  /** ISO time of the last choice; null while unset. */
  updatedAt: string | null;
}

export type ConsentEvent =
  | { type: "accept_all" }
  | { type: "reject_all" }
  | { type: "save"; analytics: boolean; replay: boolean; advertising?: boolean }
  /** Withdraw everything optional (the "change my mind" link). */
  | { type: "withdraw" }
  /** Forget the choice — the banner shows again. */
  | { type: "reset" };

const NONE: ConsentChoices = {
  necessary: true,
  analytics: false,
  replay: false,
  advertising: false,
};

export function initialConsent(policyVersion = 1): ConsentState {
  return { status: "unset", choices: NONE, policyVersion, updatedAt: null };
}

export function consentReducer(
  state: ConsentState,
  event: ConsentEvent,
  now: Date = new Date(),
): ConsentState {
  const set = (choices: ConsentChoices): ConsentState => ({
    status: "set",
    // Replay without analytics is meaningless and not allowed.
    choices: {
      necessary: true,
      analytics: choices.analytics,
      replay: choices.analytics && choices.replay,
      advertising: choices.advertising,
    },
    policyVersion: state.policyVersion,
    updatedAt: now.toISOString(),
  });
  switch (event.type) {
    case "accept_all":
      return set({ necessary: true, analytics: true, replay: true, advertising: true });
    case "reject_all":
    case "withdraw":
      return set(NONE);
    case "save":
      return set({
        necessary: true,
        analytics: event.analytics,
        replay: event.replay,
        advertising: event.advertising === true,
      });
    case "reset":
      return initialConsent(state.policyVersion);
  }
}

/** Is a category allowed right now? `necessary` always; the rest only after an explicit yes. */
export function allows(state: ConsentState, category: ConsentCategory): boolean {
  if (category === "necessary") return true;
  return state.status === "set" && state.choices[category];
}

/** Where a choice is remembered (localStorage on web, SecureStore / memory on native). */
export interface ConsentStorage {
  get(): string | null;
  set(value: string | null): void;
}

export function memoryConsentStorage(initial: string | null = null): ConsentStorage {
  let v = initial;
  return { get: () => v, set: (x) => void (v = x) };
}

export interface ConsentStore {
  get(): ConsentState;
  dispatch(event: ConsentEvent): ConsentState;
  subscribe(listener: (s: ConsentState) => void): () => void;
}

/** Restore a stored choice; a stored choice under an older policy version counts as unset. */
export function readStoredConsent(raw: string | null, policyVersion: number): ConsentState {
  if (!raw) return initialConsent(policyVersion);
  try {
    const s = JSON.parse(raw) as Partial<ConsentState>;
    if (s.status !== "set" || s.policyVersion !== policyVersion || !s.choices)
      return initialConsent(policyVersion);
    const analytics = s.choices.analytics === true;
    return {
      status: "set",
      choices: {
        necessary: true,
        analytics,
        replay: analytics && s.choices.replay === true,
        advertising: s.choices.advertising === true,
      },
      policyVersion,
      updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : null,
    };
  } catch {
    return initialConsent(policyVersion);
  }
}

export function createConsentStore({
  storage = memoryConsentStorage(),
  policyVersion = 1,
  now = () => new Date(),
}: { storage?: ConsentStorage; policyVersion?: number; now?: () => Date } = {}): ConsentStore {
  let state = readStoredConsent(safeGet(storage), policyVersion);
  const listeners = new Set<(s: ConsentState) => void>();
  return {
    get: () => state,
    dispatch(event) {
      state = consentReducer(state, event, now());
      safeSet(storage, state.status === "unset" ? null : JSON.stringify(state));
      for (const l of listeners) l(state);
      return state;
    },
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

// Storage can throw (private mode, blocked site data): consent then lasts for the session.
function safeGet(s: ConsentStorage) {
  try {
    return s.get();
  } catch {
    return null;
  }
}
function safeSet(s: ConsentStorage, v: string | null) {
  try {
    s.set(v);
  } catch {
    /* keep the in-memory choice */
  }
}
