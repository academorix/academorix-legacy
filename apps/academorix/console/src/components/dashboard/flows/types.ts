import type { ReactNode } from "react";

import type { FormField, FormValues } from "../crud";
import type { FieldHelpRef } from "../help/registry";
import type { ModuleId } from "../nav";

/*
 * CreateFlow — every create in the console is ONE coded flow definition, rendered by
 * <CreateFlow>. Definitions live next to their Refine resource (flows/registry.ts); a
 * flow is data + components in code, never a runtime form engine.
 *
 * Tiers (chosen per resource):
 *   focus   RouteFocusSheet + progress tabs. Multi-section, dependent data, money or
 *           notifications. URL-bound (`/people/athletes/new`); a hard refresh reopens it.
 *   drawer  RouteDrawer, single step (≈3–8 independent fields). Also openable as a
 *           StackedDrawer inside a focus flow ("Add guardian") without losing the parent.
 *   inline  in-place edit (rename, status toggle, tag) on the record itself (EditableCell).
 *
 * Shared: the same field components, per-step validation on Continue, Back, the
 * unsaved-changes guard, a permission-aware footer (useCan), a Review step before any
 * create that touches money or notifies people, and a local per-flow draft (resumed when
 * reopened, cleared on success).
 */

export type FlowTier = "focus" | "drawer" | "inline";

/** Flow values: scalars for fields, plus any structured parts custom steps own. */
export type FlowValues = Record<string, unknown>;

export interface StepRenderProps<V extends FlowValues, D> {
  values: V;
  data: D;
  set: <K extends keyof V & string>(name: K, value: V[K]) => void;
  /** Errors from this step's `validate`, shown once the step has been submitted. */
  errors: Readonly<Record<string, string>>;
  showErrors: boolean;
}

export interface SummaryRow {
  label: string;
  value: ReactNode;
}

export interface FlowStep<V extends FlowValues, D> {
  id: string;
  title: string;
  description?: string;
  /** An ⓘ beside the step title (for custom steps: windows, rules) — `fieldHelp(…)`. */
  help?: FieldHelpRef;
  /** Coded fields for this step (the same Field components as every form). */
  fields?: (data: D, values: V) => readonly FormField<FormValues>[];
  /** A custom step body (a repeatable list, a preview) — instead of or after `fields`. */
  render?: (props: StepRenderProps<V, D>) => ReactNode;
  /** Cross-field rules for this step: `{ fieldOrKey: message }`. */
  validate?: (values: V, data: D) => Readonly<Record<string, string>>;
  /**
   * Why this step can't go on now, or null (ui.md "not now"): while it returns a reason, the footer's
   * Continue is disabled and carries the reason as its tooltip and accessible name. The step's body
   * shows the reason in words too (a notice beside what caused it), so it is never hover-only.
   */
  blocked?: (values: V, data: D) => string | null;
  /** Review lines for a custom step (field steps summarise themselves). */
  summarize?: (values: V, data: D) => readonly SummaryRow[];
}

export interface CreateFlowDefinition<V extends FlowValues = FlowValues, D = unknown> {
  /** Stable id — also the draft key. */
  id: string;
  /** Refine resource (identifier) the create belongs to — drives `useCan({ action: "create" })`. */
  resource: string;
  tier: FlowTier;
  /** Drawer tier: the width when the screen does not pass one (default md). */
  size?: "sm" | "md" | "lg" | "xl";
  module: ModuleId;
  /** "New season", "Register athlete". */
  title: string;
  /** The drawer's subtitle; a node, so a legal sentence can draw through `<T>` (ACA-3020). */
  description?: ReactNode;
  /** Last-step button: "Create season". */
  submitLabel: string;
  /** Adds a Review step (required when the create touches money or notifies people). */
  review: boolean;
  steps: readonly FlowStep<V, D>[];
  initialValues: (data: D) => V;
  /** `edit` reuses the flow machinery for an edit drawer (access = edit, no draft). */
  action?: "create" | "edit";
  /** Keep a local draft (default: true for creates, false for edits). */
  draft?: boolean;
  /**
   * Who or what the draft is (RegisterAthlete: "Aisha Al Zaabi"): the head's line under the title
   * reads "<name> · draft saved 10:14" once a draft is kept. Empty: "Draft saved 10:14".
   */
  draftName?: (values: V) => string;
  /**
   * "When you finish" (RegisterAthlete, CreateFlow): what happens on the last press, beside the
   * step's fields (below them in a narrow drawer). Plain consequences in the person's words; it
   * never holds a field or an action.
   */
  aside?: (values: V, data: D) => ReactNode;
}

/** Declare a flow with its value and data types inferred. */
export function defineCreateFlow<V extends FlowValues, D = unknown>(
  def: CreateFlowDefinition<V, D>,
): CreateFlowDefinition<V, D> {
  return def;
}

/**
 * A step's coded fields from an `@academorix/forms` definition (hidden ones included —
 * CreateFlow applies `hidden` itself). The package's field kinds are a superset of the kit's.
 */
export function stepFields<C>(
  form: {
    steps: readonly { id: string; fields: readonly string[] }[];
    fieldsFor: (ctx: C) => readonly { name: string }[];
  },
  stepId: string,
  ctx: C,
): readonly FormField<FormValues>[] {
  const own = new Set(form.steps.find((s) => s.id === stepId)?.fields ?? []);
  return form
    .fieldsFor(ctx)
    .filter((f) => own.has(f.name)) as unknown as readonly FormField<FormValues>[];
}
