import type { z } from "zod/mini";

import {
  FORM_ERROR,
  serverErrorToFieldErrors,
  zodIssuesToFieldErrors,
  type FieldErrors,
} from "./errors";
import { rootOf, type FieldDef, type FormValuesShape } from "./fields";

export interface FormStepDef<V extends FormValuesShape> {
  id: string;
  title: string;
  description?: string;
  /** Top-level fields this step owns. Errors under them (`guardians.0.email`) belong to it. */
  fields: readonly (keyof V & string)[];
}

type Input<S extends z.ZodMiniType> = z.input<S> & FormValuesShape;

export interface DefineFormInput<S extends z.ZodMiniType, C> {
  /** Stable id — analytics `form_id` and the draft key. */
  id: string;
  schema: S;
  /** The coded field list; a function when options come from loaded data (regions, teams). */
  fields: readonly FieldDef<Input<S>>[] | ((ctx: C) => readonly FieldDef<Input<S>>[]);
  steps?: readonly FormStepDef<Input<S>>[];
}

export type ParseResult<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

export interface FormDefinition<S extends z.ZodMiniType = z.ZodMiniType, C = void> {
  readonly id: string;
  readonly schema: S;
  readonly steps: readonly FormStepDef<Input<S>>[];
  fieldsFor(ctx: C): readonly FieldDef<Input<S>>[];
  /** Visible fields of one step (all fields when the form has no steps). */
  stepFields(stepId: string, ctx: C, values: Input<S>): readonly FieldDef<Input<S>>[];
  /** Every schema error, as `{ path: message }`; errors on hidden fields are dropped. */
  validate(values: Input<S>, ctx: C): FieldErrors;
  /** Errors on one step's visible fields only — what "Continue" checks. */
  validateStep(stepId: string, values: Input<S>, ctx: C): FieldErrors;
  /** The step that owns an error path (for jumping back after a server error). */
  stepOf(path: string): string | undefined;
  parse(values: Input<S>, ctx: C): ParseResult<z.output<S>>;
  /** A server `ApiError` → field errors, unknown fields folded into the form-level message. */
  serverErrors(err: unknown, ctx: C): FieldErrors;
}

/**
 * Declare a form: a zod schema (the rules), a coded field list (how values are entered) and
 * optional steps (how a create flow is paced). Types flow from the schema.
 */
export function defineForm<S extends z.ZodMiniType, C = void>(
  def: DefineFormInput<S, C>,
): FormDefinition<S, C> {
  const steps = def.steps ?? [];
  const fieldsFor = (ctx: C) => (typeof def.fields === "function" ? def.fields(ctx) : def.fields);

  const hiddenRoots = (values: Input<S>, ctx: C) =>
    new Set(
      fieldsFor(ctx)
        .filter((f) => f.hidden?.(values))
        .map((f) => f.name as string),
    );

  const allErrors = (values: Input<S>, ctx: C): FieldErrors => {
    const r = def.schema.safeParse(values);
    if (r.success) return {};
    const hidden = hiddenRoots(values, ctx);
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(zodIssuesToFieldErrors(r.error.issues)))
      if (!hidden.has(rootOf(k))) out[k] = v;
    return out;
  };

  const stepOf = (path: string) => {
    const root = rootOf(path);
    return steps.find((s) => (s.fields as readonly string[]).includes(root))?.id;
  };

  return {
    id: def.id,
    schema: def.schema,
    steps,
    fieldsFor,
    stepFields(stepId, ctx, values) {
      const step = steps.find((s) => s.id === stepId);
      const all = fieldsFor(ctx).filter((f) => !f.hidden?.(values));
      if (!step) return all;
      const own = new Set<string>(step.fields);
      return all.filter((f) => own.has(f.name));
    },
    validate: allErrors,
    validateStep(stepId, values, ctx) {
      const step = steps.find((s) => s.id === stepId);
      const own = new Set<string>(step ? step.fields : fieldsFor(ctx).map((f) => f.name));
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(allErrors(values, ctx)))
        if (own.has(rootOf(k))) out[k] = v;
      return out;
    },
    stepOf,
    parse(values, ctx) {
      const r = def.schema.safeParse(values);
      if (r.success) return { ok: true, data: r.data };
      const errors = allErrors(values, ctx);
      // Every remaining issue sat on a hidden field: surface it rather than fail silently.
      return {
        ok: false,
        errors: Object.keys(errors).length
          ? errors
          : { [FORM_ERROR]: r.error.issues[0]?.message ?? "Check the form." },
      };
    },
    serverErrors(err, ctx) {
      return serverErrorToFieldErrors(err, new Set(fieldsFor(ctx).map((f) => f.name as string)));
    },
  };
}
