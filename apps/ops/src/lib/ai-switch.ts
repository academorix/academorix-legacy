import {
  aiModelChoices,
  aiModelSelectable,
  aiSwitchChanges,
  validateAiSwitch,
  type AiModelOption,
  type AiProviderRow,
  type AiProviderSwitch,
  type AiProviderSwitchView,
  type AiSwitchChange,
  type AiSwitchProblem,
} from "@academorix/domain";

/*
 * Ops > AI providers: the pure rules behind the switch screen (`components/ai-provider-switch.tsx`).
 * Which provider and models exist comes from the server's view, never from this file (the pilot's
 * list is a setting). The server checks every write again and wins; this keeps a form the server
 * would refuse from being sent, and says in codes what a save changes.
 */

/** The form's draft, a copy of the view's switch so an edit never touches the query data. */
export const draftOf = (view: AiProviderSwitch): AiProviderSwitch => ({
  primary: { ...view.primary },
  fallback: { ...view.fallback, triggers: [...view.fallback.triggers] },
  allowed: [...view.allowed],
});

/** The first model an operator may choose for a provider, else "" (the form then asks for one). */
export function firstSelectableModel(row: Pick<AiProviderRow, "models"> | undefined): string {
  return aiModelChoices(row?.models ?? []).find(aiModelSelectable)?.id ?? "";
}

const rowOf = (view: Pick<AiProviderSwitchView, "providers">, id: string | null) =>
  id === null ? undefined : view.providers.find((p) => p.id === id);

/** A new primary provider; its model resets to the provider's first available one (never kept from another). */
export function withPrimaryProvider(
  draft: AiProviderSwitch,
  provider: string,
  view: Pick<AiProviderSwitchView, "providers">,
): AiProviderSwitch {
  if (provider === draft.primary.provider) return draft;
  return {
    ...draft,
    primary: { provider, model: firstSelectableModel(rowOf(view, provider)) },
  };
}

export function withPrimaryModel(draft: AiProviderSwitch, model: string): AiProviderSwitch {
  return { ...draft, primary: { ...draft.primary, model } };
}

/** A new fallback provider, or `null` for none (the model clears; the triggers stay as they were). */
export function withFallbackProvider(
  draft: AiProviderSwitch,
  provider: string | null,
  view: Pick<AiProviderSwitchView, "providers">,
): AiProviderSwitch {
  if (provider === draft.fallback.provider) return draft;
  return {
    ...draft,
    fallback: {
      ...draft.fallback,
      provider,
      model: provider === null ? null : firstSelectableModel(rowOf(view, provider)) || null,
    },
  };
}

export function withFallbackModel(draft: AiProviderSwitch, model: string | null): AiProviderSwitch {
  return { ...draft, fallback: { ...draft.fallback, model } };
}

/** Allow or stop allowing a provider for academies, keeping the view's order. */
export function withAllowed(
  draft: AiProviderSwitch,
  provider: string,
  on: boolean,
  view: Pick<AiProviderSwitchView, "providers">,
): AiProviderSwitch {
  const next = view.providers
    .map((p) => p.id)
    .filter((id) => (id === provider ? on : draft.allowed.includes(id)));
  // An id the view no longer lists is kept as it was (never dropped by an unrelated edit).
  const unknown = draft.allowed.filter((id) => !view.providers.some((p) => p.id === id));
  return { ...draft, allowed: [...next, ...unknown] };
}

/** One entry of a model dropdown: a greyed one carries the server's own sentence, shown as it is. */
export interface ModelOption {
  id: string;
  label: string;
  disabled: boolean;
  /** The server's reason for a model that is not available yet; null when it can be chosen. */
  note: string | null;
}

export function modelOptions(row: Pick<AiProviderRow, "models"> | undefined): ModelOption[] {
  return aiModelChoices(row?.models ?? []).map((m) => ({
    id: m.id,
    label: m.label,
    disabled: !aiModelSelectable(m),
    note: aiModelSelectable(m) ? null : (m.reasonText ?? ""),
  }));
}

/** The catalogue entry a draft names, for the details under a dropdown. */
export const modelOf = (
  row: Pick<AiProviderRow, "models"> | undefined,
  id: string | null,
): AiModelOption | undefined =>
  id === null || id === "" ? undefined : row?.models.find((m) => m.id === id);

/** What a save changes, from the saved switch to the draft (the order the audit line lists them). */
export const changesOf = (view: AiProviderSwitch, draft: AiProviderSwitch): AiSwitchChange[] =>
  aiSwitchChanges(view, draft);

export const problemsOf = (
  draft: AiProviderSwitch,
  view: Pick<AiProviderSwitchView, "providers">,
): AiSwitchProblem[] => validateAiSwitch(draft, view.providers);

export type ConfirmNote =
  /** The primary provider or model changes: new conversations only, a running one finishes. */
  | "primary_applies_to_new"
  /** Every academy that follows the platform default moves; an academy that chose stays on its own. */
  | "primary_provider_moves_defaults"
  /** A provider is no longer allowed: an academy's explicit choice falls back, its own key stops being used. */
  | "allowed_shrinks";

/** The sentences the confirm step must carry for this change (the server's behaviour, stated). */
export function confirmNotes(changes: readonly AiSwitchChange[]): ConfirmNote[] {
  const out: ConfirmNote[] = [];
  if (changes.some((c) => c.kind === "primary_provider" || c.kind === "primary_model"))
    out.push("primary_applies_to_new");
  if (changes.some((c) => c.kind === "primary_provider"))
    out.push("primary_provider_moves_defaults");
  const shrinks = changes.some(
    (c) => c.kind === "allowed" && c.from.some((id) => !c.to.includes(id)),
  );
  if (shrinks) out.push("allowed_shrinks");
  return out;
}

/** The ids of an `allowed` change that were removed (named in the confirm step). */
export const removedProviders = (changes: readonly AiSwitchChange[]): string[] => {
  const c = changes.find((x) => x.kind === "allowed");
  return c && c.kind === "allowed" ? c.from.filter((id) => !c.to.includes(id)) : [];
};

/** A provider's label, else its id (an id this view does not list). */
export const providerLabel = (
  view: Pick<AiProviderSwitchView, "providers">,
  id: string | null,
): string => (id === null ? "" : (rowOf(view, id)?.label ?? id));

/** A model's label, else its id; with no provider named, the first provider that lists it. */
export const modelLabel = (
  view: Pick<AiProviderSwitchView, "providers">,
  provider: string | null,
  id: string | null,
): string => {
  if (id === null || id === "") return "";
  const rows = provider === null ? view.providers : view.providers.filter((p) => p.id === provider);
  for (const r of rows) {
    const m = modelOf(r, id);
    if (m) return m.label;
  }
  return id;
};

/** The part of the view a save needs: the opaque version and the draft, with the reason as typed. */
export function writeBody(
  view: Pick<AiProviderSwitchView, "version">,
  draft: AiProviderSwitch,
  reason: string,
) {
  return {
    version: view.version,
    reason: reason.trim(),
    primary: draft.primary,
    fallback: draft.fallback,
    allowed: draft.allowed,
  };
}
