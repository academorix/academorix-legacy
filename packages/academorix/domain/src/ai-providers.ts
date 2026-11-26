import type { AiProviderStatusKind } from "./ai-provider-status";

/*
 * The AI provider switch (Ops) and an academy's own key (console): the shapes both screens read and
 * the pure rules they share. The server's answers decide everything (rule 5): nothing here grants a
 * permission; it only checks what a form is about to send and says, in codes, what changed. The
 * contract with the endpoints is in the shared ticket `shared--ai-provider-screens-api` (section F:
 * the server's reply wins where it differs from sections A and B).
 */

/**
 * A provider id as the server names it. The list of providers is NOT written here or in a screen: it
 * comes from the settings (`AiProviderSwitchView.providers`, `AiOwnKeysView.providers`). The pilot's
 * list is Anthropic (primary) and Bedrock with the zai.glm-5 model (the fallback); the server decides.
 */
export type AiProviderId = string;

/** What may start the fallback. NEVER a refusal or a safety block: there is no such value to choose. */
export const AI_FALLBACK_TRIGGERS = ["timeout", "overload", "server_error"] as const;
export type AiFallbackTrigger = (typeof AI_FALLBACK_TRIGGERS)[number];

export interface AiProviderHealth {
  status: AiProviderStatusKind;
  checkedAt: string | null;
  message: string | null;
}

/**
 * Where a catalogue model stands today (owner, 19 Nov: "validate if it's available for us or later"):
 * `available` is offered in an allowed region AND our account has access; `not_yet` is listed but
 * greyed and NOT selectable, with the reason; `retired` is never returned by the server (and is hidden
 * here if it ever is).
 */
export type AiModelState = "available" | "not_yet" | "retired";

export type AiModelWhyNot =
  | "not_offered_in_region"
  | "access_not_granted"
  | "key_not_set"
  | "no_price"
  | "check_failed";

/** A note that informs and never greys a row (the owner's "all in"). */
export type AiModelNote = "not_named_in_addendum";

/** A model of the catalogue setting (provider, model id, regions); never written into a screen. */
export interface AiModelOption {
  id: string;
  label: string;
  state: AiModelState;
  /** Why a `not_yet` model cannot be chosen (a code); null for the others. */
  reason: AiModelWhyNot | null;
  /** The server's sentence for the reason, shown as it is; null for an available model. */
  reasonText: string | null;
  /** The provider that offers it. */
  provider: AiProviderId;
  /** The region the data goes to when this model answers. */
  region: string;
  /** The regions the catalogue lists it in. */
  regions: string[];
  /**
   * Availability is PER REGION (lead, 19 Nov): when the model is not offered in the current region
   * but is in other allowed ones, `reason` is `not_offered_in_region`, this lists them and the
   * server's `reasonText` names them ("us-east-1, us-west-2, eu-north-1").
   */
  otherRegions: string[];
  /** Price per 1,000 tokens as the server sends it: decimal text, never computed in a screen. */
  price: { inputPer1k: string; outputPer1k: string; readAt: string } | null;
  /** Notes that inform: a provider not yet named in the AI addendum. They never block. */
  notes: AiModelNote[];
  /** When the server's read-only availability check last ran (cached briefly; Recheck refreshes). */
  checkedAt: string | null;
}

/** The result of the "Test" action: ONE tiny real call, on a person's click only, with its cost. */
export interface AiModelTestResult {
  status: AiProviderStatusKind;
  message: string;
  /** Tokens the call used, in and out (the server's `tokens: { in, out }`). */
  tokens: { in: number; out: number };
  /** What the call cost in US dollars as decimal text; the server writes it to the ledger. */
  costUsd: string;
}

/** Whether a model may be chosen: only an available one. */
export const aiModelSelectable = (m: Pick<AiModelOption, "state">): boolean =>
  m.state === "available";

/** The dropdown's entries: retired ones hidden, available first, not-yet ones after them (greyed). */
export function aiModelChoices(models: readonly AiModelOption[]): AiModelOption[] {
  const shown = models.filter((m) => m.state !== "retired");
  return [...shown.filter(aiModelSelectable), ...shown.filter((m) => !aiModelSelectable(m))];
}

export interface AiProviderRow {
  id: AiProviderId;
  label: string;
  models: AiModelOption[];
  region: string;
  /** The region is one the 12 Nov exception allows (EU or US; UAE where offered). */
  regionAllowed: boolean;
  health: AiProviderHealth;
}

/** The Ops switch: platform settings, each with a default (anthropic, no fallback, anthropic allowed). */
export interface AiProviderSwitch {
  primary: { provider: AiProviderId; model: string };
  fallback: { provider: AiProviderId | null; model: string | null; triggers: AiFallbackTrigger[] };
  allowed: AiProviderId[];
}

export interface AiProviderSwitchView extends AiProviderSwitch {
  /** Optimistic lock, an OPAQUE string (never parsed): a stale write answers `aborted` and the screen offers Reload. */
  version: string;
  /** The server's answer. */
  canEdit: boolean;
  providers: AiProviderRow[];
  /** When the catalogue availability was last read (the Recheck button refreshes it). */
  catalogueCheckedAt: string | null;
  /** The daily read-only recheck is on (a setting, default on; it costs nothing). Shown as text. */
  dailyRecheck: boolean;
  history: Array<{ at: string; byName: string; change: string }>;
}

/** The body of the one audited write: a reason of at least 10 characters, like every Ops write. */
export interface AiProviderSwitchWrite extends AiProviderSwitch {
  version: string;
  reason: string;
}

export const AI_SWITCH_REASON_MIN = 10;

/** Whether the reason is long enough to send (the server checks the same). */
export const aiSwitchReasonOk = (reason: string): boolean =>
  reason.trim().length >= AI_SWITCH_REASON_MIN;

export const AI_SWITCH_DEFAULT: AiProviderSwitch = {
  primary: { provider: "anthropic", model: "" },
  fallback: { provider: null, model: null, triggers: [...AI_FALLBACK_TRIGGERS] },
  allowed: ["anthropic"],
};

export type AiSwitchProblem =
  | "none_allowed"
  | "primary_not_allowed"
  | "primary_model_missing"
  | "primary_model_unknown"
  | "primary_model_unavailable"
  | "fallback_is_primary"
  | "fallback_not_allowed"
  | "fallback_needs_trigger"
  | "fallback_model_missing"
  | "fallback_model_unknown"
  | "fallback_model_unavailable"
  | "region_not_allowed";

/**
 * What is wrong with a switch before it is sent. The server checks the same and wins; this keeps an
 * operator from sending a form it will refuse and says which field to fix.
 */
export function validateAiSwitch(
  next: AiProviderSwitch,
  providers: readonly Pick<AiProviderRow, "id" | "models" | "regionAllowed">[],
): AiSwitchProblem[] {
  const problems: AiSwitchProblem[] = [];
  const by = new Map(providers.map((p) => [p.id, p]));
  if (next.allowed.length === 0) problems.push("none_allowed");
  if (!next.allowed.includes(next.primary.provider)) problems.push("primary_not_allowed");
  const primary = by.get(next.primary.provider);
  if (next.primary.model.trim() === "") problems.push("primary_model_missing");
  else if (primary) {
    const m = primary.models.find((x) => x.id === next.primary.model);
    if (!m) problems.push("primary_model_unknown");
    else if (!aiModelSelectable(m)) problems.push("primary_model_unavailable");
  }
  if (primary && !primary.regionAllowed) problems.push("region_not_allowed");
  const fb = next.fallback.provider;
  if (fb !== null) {
    if (fb === next.primary.provider) problems.push("fallback_is_primary");
    if (!next.allowed.includes(fb)) problems.push("fallback_not_allowed");
    if (next.fallback.triggers.length === 0) problems.push("fallback_needs_trigger");
    const fbRow = by.get(fb);
    if (next.fallback.model === null || next.fallback.model.trim() === "")
      problems.push("fallback_model_missing");
    else if (fbRow) {
      const fm = fbRow.models.find((x) => x.id === next.fallback.model);
      if (!fm) problems.push("fallback_model_unknown");
      else if (!aiModelSelectable(fm)) problems.push("fallback_model_unavailable");
    }
    if (fbRow && !fbRow.regionAllowed && !problems.includes("region_not_allowed"))
      problems.push("region_not_allowed");
  }
  return problems;
}

export type AiSwitchChange =
  | { kind: "primary_provider"; from: AiProviderId; to: AiProviderId }
  | { kind: "primary_model"; from: string; to: string }
  | { kind: "fallback_provider"; from: AiProviderId | null; to: AiProviderId | null }
  | { kind: "fallback_model"; from: string | null; to: string | null }
  | { kind: "fallback_triggers"; from: AiFallbackTrigger[]; to: AiFallbackTrigger[] }
  | { kind: "allowed"; from: AiProviderId[]; to: AiProviderId[] };

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join("\0") === [...b].sort().join("\0");

/** The changes between two switches, in the order the audit line lists them (who, when, from, to). */
export function aiSwitchChanges(
  before: AiProviderSwitch,
  after: AiProviderSwitch,
): AiSwitchChange[] {
  const out: AiSwitchChange[] = [];
  if (before.primary.provider !== after.primary.provider)
    out.push({
      kind: "primary_provider",
      from: before.primary.provider,
      to: after.primary.provider,
    });
  if (before.primary.model !== after.primary.model)
    out.push({ kind: "primary_model", from: before.primary.model, to: after.primary.model });
  if (before.fallback.provider !== after.fallback.provider)
    out.push({
      kind: "fallback_provider",
      from: before.fallback.provider,
      to: after.fallback.provider,
    });
  if (before.fallback.model !== after.fallback.model)
    out.push({ kind: "fallback_model", from: before.fallback.model, to: after.fallback.model });
  if (!sameSet(before.fallback.triggers, after.fallback.triggers))
    out.push({
      kind: "fallback_triggers",
      from: before.fallback.triggers,
      to: after.fallback.triggers,
    });
  if (!sameSet(before.allowed, after.allowed))
    out.push({ kind: "allowed", from: before.allowed, to: after.allowed });
  return out;
}

/** What an academy may do with its own key for one provider, from the server's row. */
export interface AiOwnKeyRow {
  id: AiProviderId;
  label: string;
  /** On Ops' allowed list: only then may the academy bring a key. */
  allowedByOps: boolean;
  ownKey: { set: boolean; setAt: string | null; setByName: string | null };
  /** The status of the key IN USE (own key if set, else the platform's). */
  status: AiProviderStatusKind;
  /**
   * Only the models on Ops' allowed list, with the same entry fields as the Ops view (lead 03:20,
   * item 7); the server's availability check ran with the academy's key when it has one.
   */
  models: AiModelOption[];
}

export interface AiOwnKeysView {
  /** `settings.tenant.edit`, the server's answer. */
  canEdit: boolean;
  /** What the academy picked in Settings -> AI: follow the platform, or one provider on Ops' list. */
  choice: "default" | AiProviderId;
  providers: AiOwnKeyRow[];
}

export type AiOwnKeyAction = "set" | "replace" | "test" | "remove";

/**
 * The buttons a provider row may show. The key is write-only: it is never returned, so there is no
 * "show" action; a provider not on Ops' list shows none, and a read-only caller sees none.
 */
export function aiOwnKeyActions(row: AiOwnKeyRow, canEdit: boolean): AiOwnKeyAction[] {
  if (!canEdit || !row.allowedByOps) return [];
  return row.ownKey.set ? ["test", "replace", "remove"] : ["set"];
}

/** Whether a typed key may be sent: not blank once trimmed; its shape is the provider's to judge. */
export function aiOwnKeyReady(typed: string): boolean {
  return typed.trim().length >= 8;
}
