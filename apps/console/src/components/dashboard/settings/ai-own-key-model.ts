import {
  aiModelChoices,
  aiModelSelectable,
  aiOwnKeyActions,
  aiOwnKeyReady,
  type AiModelNote,
  type AiOwnKeyAction,
  type AiOwnKeysView,
  type AiProviderStatusKind,
} from "@academorix/domain";

/*
 * Settings → AI, "your own key" (shared ticket `shared--ai-provider-screens-api`, section B and the
 * server's reply F): what the card shows for each provider, decided from the server's view only. No
 * provider or model id is written here: the rows, the models and their states are the view's. The
 * key is write-only, so nothing here can hold or return a stored value, only whether one is set.
 * Pure, tested on its own (`ai-own-key-model.test.ts`).
 */

export type OwnKeyTone = "success" | "warning" | "danger" | "default";

/** The tone of the status of the key in use; the chip always carries the word and an icon too. */
export function ownKeyStatusTone(status: AiProviderStatusKind): OwnKeyTone {
  switch (status) {
    case "ready":
      return "success";
    case "key_rejected":
    case "no_credit":
    case "model_unavailable":
      return "danger";
    case "not_checked":
      return "warning";
    default:
      return "default";
  }
}

export const ownKeyStatusKey = (status: AiProviderStatusKind) =>
  `console.ai.key.status.${status}` as const;

export interface OwnKeyModelRow {
  id: string;
  label: string;
  status: AiProviderStatusKind;
  set: boolean;
  setAt: string | null;
  setByName: string | null;
  /** The buttons this row may show: none for a read-only caller. */
  actions: AiOwnKeyAction[];
  /** The academy's choice in Settings → AI is this provider. */
  chosen: boolean;
  models: Array<{
    id: string;
    label: string;
    /** Available: otherwise greyed, with the words "Not available yet" and `reasonText`. */
    selectable: boolean;
    reasonText: string | null;
    notes: AiModelNote[];
  }>;
}

/**
 * The rows to draw: only the providers Ops allows (an academy never sees another), in the server's
 * order, each with its models as `aiModelChoices` orders them (retired hidden, available first).
 */
export function ownKeyRows(view: AiOwnKeysView): OwnKeyModelRow[] {
  return view.providers
    .filter((p) => p.allowedByOps)
    .map((p) => ({
      id: p.id,
      label: p.label,
      status: p.status,
      set: p.ownKey.set,
      setAt: p.ownKey.setAt,
      setByName: p.ownKey.setByName,
      actions: aiOwnKeyActions(p, view.canEdit),
      chosen: view.choice === p.id,
      models: aiModelChoices(p.models).map((m) => ({
        id: m.id,
        label: m.label,
        selectable: aiModelSelectable(m),
        reasonText: aiModelSelectable(m) ? null : m.reasonText,
        notes: m.notes,
      })),
    }));
}

/**
 * What the academy picked in Settings → AI, for the line beside the keys (display only: the
 * existing settings write picks it). A choice of a provider Ops no longer allows reads as following
 * the platform, which is what the server does too.
 */
export function ownKeyChoice(
  view: AiOwnKeysView,
): { kind: "default" } | { kind: "provider"; label: string } {
  if (view.choice === "default") return { kind: "default" };
  const row = view.providers.find((p) => p.id === view.choice && p.allowedByOps);
  return row ? { kind: "provider", label: row.label } : { kind: "default" };
}

/** Save is offered once a key of a plausible length is typed and nothing is being sent. */
export const ownKeyCanSave = (typed: string, pending: boolean): boolean =>
  !pending && aiOwnKeyReady(typed);

/** A stale write: the server answers `aborted`, and the card offers Reload instead of a retry. */
export const isStaleOwnKey = (e: unknown): boolean =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === "aborted";
