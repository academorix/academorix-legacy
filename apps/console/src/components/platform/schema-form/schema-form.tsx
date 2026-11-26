import {
  FORM_ERROR,
  applyServerErrors,
  errorAt,
  type FieldErrors,
  type FormDefinition,
} from "@academorix/forms";
import { Controller, focusFirstError, useWatch, useZodForm } from "@academorix/forms/web";
import { ArrowLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { OverlayForm } from "@/components/dashboard/drawer/overlay-form";
import { useOptionalOverlayLayer } from "@/components/dashboard/drawer/layer";
import { ProgressTabs } from "@/components/dashboard/drawer/progress-tabs";
import { Notice } from "@/components/platform/notice";
import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { SchemaField } from "./schema-field";
import {
  bindingProblems,
  errorOn,
  errorPathsInOrder,
  firstFailingStep,
  spansFull,
  splitServerErrors,
  stepStatuses,
  wasCancelled,
  widgetOf,
  type AnyField,
  type FieldBindings,
} from "./schema-form-model";

/*
 * SchemaForm — the console's one renderer for a `defineForm` definition (`@academorix/forms`):
 * the zod schema decides what is valid, the coded field list decides how each value is entered,
 * the steps decide the pace. Steps use the create-flow's `ProgressTabs`, every field is a
 * SchemaField (HeroUI parts and the console pickers; no hand-built field), and a server refusal
 * lands on the inputs through `applyServerErrors`, with the person sent back to the step that
 * owns the first one. It owns no overlay: put it in a route drawer, a stacked drawer or a page.
 * In a drawer it reports its dirty state to the layer, so closing asks "Discard unsaved changes?".
 *
 * Timing (ui.md 5g.6): a field is checked when it loses focus, the whole step on Continue or
 * Save, never on the first keystroke; once an error shows it re-checks as the person types.
 */

// oxlint-disable-next-line typescript/no-explicit-any -- a definition of any schema and context
type AnyForm = FormDefinition<any, any>;
type InputOf<F extends AnyForm> = Parameters<F["validate"]>[0];
type CtxOf<F extends AnyForm> = Parameters<F["fieldsFor"]>[0];
export type SchemaFormOutput<F extends AnyForm> = Extract<
  ReturnType<F["parse"]>,
  { ok: true }
>["data"];

/** What a host's own footer needs to mirror the form's progress. */
export interface SchemaFormState {
  formId: string;
  index: number;
  count: number;
  isLast: boolean;
  isBusy: boolean;
  back: () => void;
}

export interface SchemaFormProps<F extends AnyForm> {
  /** Names the form for assistive tech and its step progress ("New season"). */
  title: string;
  form: F;
  /** The definition's context (regions, teams). Keep it stable between renders: the resolver rebuilds when it changes. */
  ctx?: CtxOf<F>;
  defaultValues: InputOf<F>;
  /** Records, teams, times and uploads, by field name (the package has no kind for them). */
  bindings?: FieldBindings;
  /**
   * Write through the screen's `use*` mutation hook and let its `ApiError` through: field errors
   * land on the inputs, the rest goes through `notify.apiError`. Receives the parsed (output) values.
   */
  onSubmit: (data: SchemaFormOutput<F>) => Promise<unknown>;
  onDone?: (result: unknown) => void;
  /** Last-step button, a verb ("Create season"). Default "Save". */
  submitLabel?: string;
  onCancel?: () => void;
  /** The form element's id (a host footer's primary uses `form={id}`). */
  id?: string;
  /** `false` when the host draws Back and the primary itself; a function draws a custom footer. */
  footer?: false | ((state: SchemaFormState) => ReactNode);
  onDirtyChange?: (dirty: boolean) => void;
}

export function SchemaForm<F extends AnyForm>({
  title,
  form,
  ctx,
  defaultValues,
  bindings,
  onSubmit,
  onDone,
  submitLabel,
  onCancel,
  id,
  footer,
  onDirtyChange,
}: SchemaFormProps<F>) {
  const t = useT();
  const autoId = useId();
  const formId = id ?? `schema-form-${autoId.replace(/:/g, "")}`;
  const context = ctx as CtxOf<F>;
  const layer = useOptionalOverlayLayer();

  // Nothing is validated before the first submit; the checks below decide what to show.
  const rhf = useZodForm(form, context, {
    defaultValues: defaultValues as never,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const { control, setError, getValues, reset, handleSubmit, formState } = rhf;
  const values = useWatch({ control }) as InputOf<F>;

  const steps = form.steps;
  const count = Math.max(steps.length, 1);
  const stepped = steps.length > 1;
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<ReadonlySet<number>>(() => new Set());
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set());
  const [uploading, setUploading] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(0);

  const step = steps[index];
  const isLast = index >= count - 1;
  const fields = form.stepFields(step?.id ?? "", context, values) as readonly AnyField[];
  // What the schema says now. Shown only for fields the person has left or tried to pass.
  const found: FieldErrors = useMemo(() => form.validate(values, context), [form, values, context]);

  useEffect(() => onDirtyChange?.(formState.isDirty), [formState.isDirty, onDirtyChange]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    for (const p of bindingProblems(form.fieldsFor(context), bindings))
      console.warn(`[SchemaForm ${form.id}] ${p}`);
  }, [form, context, bindings]);

  // A new step starts at its heading, so a screen reader hears where it is.
  useEffect(() => {
    if (shownStep.current === index) return;
    shownStep.current = index;
    heading.current?.focus();
  }, [index]);

  const statuses = stepStatuses(count, index, done);
  const goTo = (i: number) => setIndex(i);
  const reveal = (names: readonly string[]) =>
    setShown((s) => new Set([...s, ...names.map((n) => n.split(".")[0]!)]));
  // A rule that spans fields (an empty path) has no input to sit under: it joins the form-level line.
  const sayForm = (errors: FieldErrors) => setFormError(errors[FORM_ERROR] ?? null);
  const focusFirst = (errors: FieldErrors, order: readonly string[]) => {
    const paths = errorPathsInOrder(errors, order);
    requestAnimationFrame(() => root.current && focusFirstError(root.current, paths));
  };

  const run = async (data: SchemaFormOutput<F>) => {
    setBusy(true);
    setFormError(null);
    try {
      const result = await onSubmit(data);
      // Saved: the form is no longer dirty, so closing the drawer does not ask.
      reset(getValues());
      onDone?.(result);
    } catch (e) {
      // The person cancelled a confirm step inside the write: nothing was sent.
      if (wasCancelled(e)) return;
      const { fields: named, hasForm } = splitServerErrors(form.serverErrors(e, context));
      const paths = Object.keys(named);
      if (paths.length) {
        applyServerErrors(setError, named);
        reveal(paths);
        const target = firstFailingStep(steps, named);
        if (target >= 0) goTo(target);
        focusFirst(
          named,
          form.fieldsFor(context).map((f) => f.name as string),
        );
        setFormError(hasForm ? errorSentence(e) : t("console.form.fixBelow"));
      } else {
        notify.apiError(e);
        setFormError(errorSentence(e));
      }
    } finally {
      setBusy(false);
    }
  };

  // Last step: the schema checks everything; the earliest step with a mistake gets the person back.
  const submit = () =>
    handleSubmit(
      (data) => run(data as SchemaFormOutput<F>),
      () => {
        const errors = form.validate(getValues(), context);
        sayForm(errors);
        reveal(Object.keys(errors));
        const target = firstFailingStep(steps, errors);
        if (target >= 0) goTo(target);
        focusFirst(
          errors,
          form.fieldsFor(context).map((f) => f.name as string),
        );
      },
    )();

  const advance = () => {
    if (busy || uploading.size > 0) return;
    const errors = form.validateStep(step?.id ?? "", getValues(), context);
    sayForm(errors);
    if (Object.keys(errors).length) {
      reveal(fields.map((f) => f.name as string));
      focusFirst(
        errors,
        fields.map((f) => f.name as string),
      );
      return;
    }
    setDone((d) => new Set(d).add(index));
    if (isLast) void submit();
    else goTo(index + 1);
  };

  const errorOf = (name: string) =>
    errorAt(formState.errors, name) ?? (shown.has(name) ? errorOn(found, name) : undefined);

  const state: SchemaFormState = {
    formId,
    index,
    count,
    isLast,
    isBusy: busy,
    back: () => goTo(Math.max(0, index - 1)),
  };
  const Form = layer ? OverlayForm : PlainForm;
  const waiting = uploading.size > 0;

  return (
    <div ref={root} aria-label={title} className="space-y-5" role="group">
      {stepped ? (
        <ProgressTabs
          current={index}
          label={t("console.flow.progress", { title })}
          steps={steps.map((s, i) => ({
            id: s.id,
            title: s.title,
            status: statuses[i]!,
          }))}
          onSelect={goTo}
        />
      ) : null}

      {formError ? (
        <Notice kind="danger" role="alert">
          {formError}
        </Notice>
      ) : null}

      {step ? (
        <div>
          <h2 ref={heading} className="type-h3 outline-none" tabIndex={-1}>
            {step.title}
          </h2>
          {step.description ? (
            <p className="type-small mt-0.5 text-muted">{step.description}</p>
          ) : null}
        </div>
      ) : null}

      <Form id={formId} isDirty={formState.isDirty} onSubmit={advance}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fields.map((f) => (
            <div
              key={f.name}
              className={
                spansFull(f, widgetOf(f, bindings?.[f.name])) ? "sm:col-span-2" : undefined
              }
              data-field={f.name}
            >
              <Controller
                control={control as never}
                name={f.name as never}
                render={({ field }) => (
                  <SchemaField
                    binding={bindings?.[f.name]}
                    error={errorOf(f.name)}
                    field={f}
                    value={field.value}
                    onBlur={() => {
                      field.onBlur();
                      reveal([f.name]);
                    }}
                    onBusyChange={(on) =>
                      setUploading((s) => {
                        const next = new Set(s);
                        if (on) next.add(f.name);
                        else next.delete(f.name);
                        return next;
                      })
                    }
                    onChange={field.onChange}
                  />
                )}
              />
            </div>
          ))}
        </div>
      </Form>

      {footer === false ? null : footer ? (
        footer(state)
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-4">
          <div className="flex items-center gap-2">
            {index > 0 ? (
              <Button className="min-h-11" isDisabled={busy} variant="ghost" onPress={state.back}>
                <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("console.flow.back")}
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {waiting ? (
              <span className="type-small text-muted" role="status">
                {t("console.schemaForm.uploading")}
              </span>
            ) : null}
            {onCancel ? (
              <Button className="min-h-11" isDisabled={busy} variant="ghost" onPress={onCancel}>
                {t("console.form.cancel")}
              </Button>
            ) : null}
            <Button
              className="min-h-11"
              form={formId}
              isDisabled={waiting}
              isPending={busy}
              type="submit"
              variant="primary"
            >
              {isLast ? (submitLabel ?? t("console.form.save")) : t("console.flow.continue")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Outside a drawer there is no layer to report to: a plain form, Enter goes to the same handler. */
function PlainForm({
  id,
  onSubmit,
  children,
}: {
  id: string;
  isDirty: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      noValidate
      id={id}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}
