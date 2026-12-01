import { newIdempotencyKey } from "@academorix/api";
import { useMe } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { ArrowLeft, ClockArrowRotateLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useTrack } from "@academorix/analytics/react";
import { useT } from "@/components/i18n/i18n";
import { clsx } from "clsx";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  Field,
  type FieldValue,
  type FormField,
  type FormValues,
  useMediaQuery,
  validateField,
} from "../crud";
import { ScopeNames } from "../tenancy/scope-picker";
import {
  OverlayForm,
  ProgressTabs,
  RecordPager,
  ResourceDrawer,
  RouteDrawer,
  RouteFocusSheet,
  RouteOverlayForm,
  StackedDrawer,
  StackedFocusSheet,
  useDrawerStep,
  useOptionalRouteOverlay,
  useOverlayLayer,
  useRecordPager,
  type DrawerAction,
  type ProgressStatus,
  type RecordPagerSpec,
} from "../drawer";
import { formatDate, formatTime } from "../format";
import { FormSkeleton } from "../ui";
import { ViewSegment } from "../layout/view-segment";
import { FieldHelp } from "../help/field-help";
import { isPlanLimitFailure, isReadOnlyFailure, UpgradePrompt } from "../plan/upgrade-prompt";
import { fieldErrorsOf, mapFieldErrors } from "@/components/platform/errors";
import { describeError } from "../refine";
import {
  browserDraftStorage,
  draftOwner,
  draftStorageKey,
  dropLegacyDraft,
  readDraft,
  writeDraft,
} from "./flow-draft";
import type { CreateFlowDefinition, FlowStep, FlowValues, SummaryRow } from "./types";
import { Notice } from "@/components/platform";

/*
 * <CreateFlow> renders a coded flow definition in its tier:
 *   focus  → RouteFocusSheet (or StackedFocusSheet) with progress tabs
 *   drawer → RouteDrawer md (or StackedDrawer)
 * The inline tier edits in place (EditableCell). `onSubmit` performs the create through Refine and
 * resolves to where to go next; without it (module not shipped) saving is gated.
 */

export type FlowMode = { kind: "route" } | { kind: "stacked"; id: string };

export interface FlowResult {
  /** Route to land on after a route flow (default: back to the parent). */
  to?: string;
}

export interface CreateFlowProps<V extends FlowValues, D> {
  flow: CreateFlowDefinition<V, D>;
  /** What the steps need (options, suggestions). `undefined` while it loads. */
  data: D | undefined;
  /**
   * `ctx.idempotencyKey` is stable for one create: it survives a refresh (kept with the draft)
   * and a failed attempt, and is replaced after success or "Start over".
   */
  onSubmit?: (values: V, ctx: { idempotencyKey: string }) => Promise<FlowResult | void>;
  mode?: FlowMode;
  /** Draft key suffix when one flow runs per parent (e.g. per season). */
  draftScope?: string;
  /** Stacked flows: the created record, handed back to the parent flow. */
  onDone?: (values: V) => void;
  /** Drawer-tier width (default md). */
  size?: "sm" | "md" | "lg" | "xl";
  /** Extra footer actions (secondary; the primary stays Continue / submit). */
  secondary?: readonly DrawerAction[];
  /** Header subtitle override (e.g. the record being edited). */
  subtitle?: ReactNode;
  /** Route mode: where Cancel / close goes (default: the parent route). */
  prev?: string;
  /**
   * Edit drawers opened from a list (T18): previous / next in the list's order, and "Save and
   * next" as the primary while there is a next record.
   */
  pager?: RecordPagerSpec;
  /** The record being edited: a new record starts the form afresh in the same drawer. */
  recordKey?: string;
  /**
   * A live preview of the values as typed (ui.md 5g.5, "anything with a visible result"). A route
   * drawer shows it as the pane beside the drawer from 1024 px; narrower, or in a focus sheet or a
   * stacked drawer, a Preview segment above the step switches to it. Not on the Review step.
   */
  preview?: (values: V, data: D) => ReactNode;
}

// --- review formatting ---------------------------------------------------------------

function display(f: FormField<FormValues>, v: FieldValue, t: ReturnType<typeof useT>): ReactNode {
  if (v === null || v === "" || (Array.isArray(v) && v.length === 0)) return "—";
  switch (f.kind) {
    case "select":
      return f.options.find((o) => o.id === v)?.label ?? String(v);
    case "multiselect":
      return (v as readonly string[])
        .map((x) => f.options.find((o) => o.id === x)?.label ?? x)
        .join(", ");
    case "scope":
      return <ScopeNames ids={Array.isArray(v) ? v : [String(v)]} />;
    case "switch":
      return v ? t("console.flow.yes") : t("console.flow.no");
    case "money":
      return (
        <span className="type-data">
          {formatMoney({ amountMinor: v as number, currency: f.currency })}
        </span>
      );
    case "date":
      return <span className="type-data">{formatDate(String(v))}</span>;
    case "number":
      return <span className="type-data">{String(v)}</span>;
    default:
      return String(v);
  }
}

function stepSummary<V extends FlowValues, D>(
  step: FlowStep<V, D>,
  values: V,
  data: D,
  t: ReturnType<typeof useT>,
): SummaryRow[] {
  const rows: SummaryRow[] = [];
  for (const f of step.fields?.(data, values) ?? []) {
    if (f.hidden?.(values as FormValues)) continue;
    rows.push({ label: f.label, value: display(f, (values[f.name] ?? null) as FieldValue, t) });
  }
  rows.push(...(step.summarize?.(values, data) ?? []));
  return rows;
}

// --- body ------------------------------------------------------------------------------

function FlowBody<V extends FlowValues, D>({
  flow,
  data,
  onSubmit,
  mode,
  draftScope,
  onDone,
  secondary,
  subtitle,
  owner,
  pager,
  preview,
  previewInline,
  onValues,
}: CreateFlowProps<V, D> & {
  mode: FlowMode;
  data: D;
  owner: string | null;
  /** The preview is not in a pane beside the drawer: a segment above the step switches to it. */
  previewInline: boolean;
  /** The values as typed, for the pane beside the drawer (drawn by the overlay, outside this body). */
  onValues?: (values: V) => void;
}) {
  const pagerState = useRecordPager(pager);
  /** Set by "Save and next"; Save, Enter in a field and a failed save leave it false. */
  const andNext = useRef(false);
  const t = useT();
  const layer = useOverlayLayer();
  const routeOverlay = useOptionalRouteOverlay();
  const route = mode.kind === "route" ? routeOverlay : null;
  const action = flow.action ?? "create";
  const useDraft = flow.draft ?? action === "create";
  // One academy × one user (null until both are known: no draft is read or written then).
  const draftKey = useDraft ? draftStorageKey(owner, flow.id, draftScope) : null;
  const storage = useMemo(() => browserDraftStorage(), []);

  const steps = useMemo(() => {
    const all: FlowStep<V, D>[] = [...flow.steps];
    if (flow.review) all.push({ id: "review", title: t("console.flow.review") });
    return all;
  }, [flow, t]);

  // Frozen at open: a background refetch must not move the "unchanged" baseline.
  const [initial] = useState(() => flow.initialValues(data));
  const [restored] = useState(() => {
    if (!useDraft) return null;
    dropLegacyDraft(storage, flow.id, draftScope);
    const draft = readDraft<V>(storage, draftKey, steps.length);
    if (!draft) return null;
    // Restored values sit over today's initial values (a field added since keeps its default).
    const merged = { ...initial, ...draft.values };
    // Nothing typed and still on step one: nothing to pick up.
    const changed = JSON.stringify(merged) !== JSON.stringify(initial);
    return changed || draft.stepIndex > 0 ? { ...draft, values: merged } : null;
  });
  const [values, setValues] = useState<V>(() => restored?.values ?? initial);
  useEffect(() => onValues?.(values), [onValues, values]);
  // Below the pane's width: the step or its live preview, one at a time.
  const [showing, setShowing] = useState<"step" | "preview">("step");
  const [intentKey, setIntentKey] = useState(() => restored?.key ?? newIdempotencyKey());
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  // When the kept draft was last written (the head's "draft saved 10:14"); null while none is kept.
  const [savedAt, setSavedAt] = useState<string | null>(() => restored?.savedAt || null);

  const freshStatus = () =>
    steps.map((_, i): ProgressStatus => (i === 0 ? "in-progress" : "not-started"));
  // Resume on the step they were on, with the steps they had passed marked complete.
  // A route flow keeps its step in the address (`?step=2`): a refresh or a shared link lands on
  // the same step, but never past the furthest step this session (or its draft) reached. A
  // stacked flow or a flow outside a route keeps the step in state: the stack owns the address.
  const inUrl = mode.kind === "route" && routeOverlay !== null;
  const [urlStep, setUrlStep] = useDrawerStep(steps.length);
  const [localIndex, setLocalIndex] = useState(() => restored?.stepIndex ?? 0);
  const [reached, setReached] = useState(() => restored?.stepIndex ?? 0);
  const index = inUrl ? Math.min(urlStep, reached) : localIndex;
  const setIndex = useCallback(
    (i: number) => {
      setReached((r) => Math.max(r, i));
      if (inUrl) setUrlStep(i);
      else setLocalIndex(i);
    },
    [inUrl, setUrlStep],
  );
  // Resuming a draft: put its step in the address once.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    if (inUrl && urlStep === 0 && (restored?.stepIndex ?? 0) > 0) setUrlStep(restored!.stepIndex);
  }, [inUrl, urlStep, restored, setUrlStep]);
  // Analytics: step start / complete / error and the submit outcome — ids and field NAMES only.
  const track = useTrack();
  const stepIds = { form_id: flow.id, step_id: steps[index]?.id ?? "", step_index: index };
  useEffect(() => {
    track("form_step_started", {
      form_id: flow.id,
      step_id: steps[index]?.id ?? "",
      step_index: index,
    });
  }, [track, flow.id, steps, index]);
  const [status, setStatus] = useState<ProgressStatus[]>(() => {
    if (!restored) return freshStatus();
    const completed = new Set(restored.completed);
    return steps.map((_, i) =>
      i === restored.stepIndex
        ? "in-progress"
        : completed.has(i)
          ? "completed"
          : i < restored.stepIndex
            ? "in-progress"
            : "not-started",
    );
  });
  const [submitted, setSubmitted] = useState<ReadonlySet<number>>(new Set());
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // Backend field problems, by form field name; a field's entry clears when it is edited.
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  // The academy's plan refused the write: an upgrade prompt instead of a plain error.
  const [planLimited, setPlanLimited] = useState(false);
  const [readOnly, setReadOnly] = useState(false);

  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  // Submitted: the ref for the draft effects (read in a cleanup), the state for rendering.
  const done = useRef(false);
  const [finished, setFinished] = useState(false);

  // The local draft: kept while editing (values, the current step, the steps passed),
  // cleared on success or "Start over". Writes are debounced; the pending one is flushed
  // when the page is hidden or unloads and when the flow closes, so a refresh straight
  // after typing keeps the last edit.
  const pending = useRef<(() => void) | null>(null);
  const flush = useCallback(() => {
    const write = pending.current;
    pending.current = null;
    write?.();
  }, []);
  useEffect(() => {
    if (done.current || !draftKey) return;
    const completed = status.flatMap((s, i) => (s === "completed" ? [i] : []));
    // Worth keeping once something was typed or a step was passed.
    const keep = dirty || index > 0;
    pending.current = () => {
      const at = new Date();
      writeDraft(
        storage,
        draftKey,
        keep ? { values, stepIndex: index, completed, key: intentKey } : null,
        () => at,
      );
      setSavedAt(keep ? at.toISOString() : null);
    };
    const timer = setTimeout(flush, 250);
    return () => clearTimeout(timer);
  }, [draftKey, storage, values, dirty, index, status, flush, intentKey]);
  useEffect(() => {
    if (!draftKey) return;
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onHidden);
      // Closing the flow keeps the draft for next time — unless it was just submitted.
      if (!done.current) flush();
    };
  }, [draftKey, flush]);

  const step = steps[index]!;
  const isReview = flow.review && index === steps.length - 1;
  const isLast = index === steps.length - 1;
  const inlinePreview = preview && previewInline && !isReview ? preview : null;
  const previewShown = inlinePreview !== null && showing === "preview";
  const fields = (step.fields?.(data, values) ?? []).filter(
    (f) => !f.hidden?.(values as FormValues),
  );

  const errorsFor = (i: number): Record<string, string> => {
    const s = steps[i]!;
    const e: Record<string, string> = {};
    for (const f of s.fields?.(data, values) ?? []) {
      const msg = validateField(f, values as FormValues, t) ?? serverFields[f.name];
      if (msg) e[f.name] = msg;
    }
    return { ...e, ...s.validate?.(values, data) };
  };
  const errors = errorsFor(index);
  const showErrors = submitted.has(index);
  // The step says it can't go on now (a consent check failing, say): Continue waits, with the reason.
  const blockedReason = isReview ? null : (step.blocked?.(values, data) ?? null);

  const set = <K extends keyof V & string>(name: K, value: V[K]) => {
    setValues((v) => ({ ...v, [name]: value }));
    setServerError(null);
    setServerFields(({ [name]: _gone, ...rest }) => rest);
  };

  const goTo = (i: number) => {
    setIndex(i);
    setStatus((s) => s.map((x, j) => (j === i && x === "not-started" ? "in-progress" : x)));
  };

  const submit = async () => {
    if (!onSubmit) return;
    setBusy(true);
    setServerError(null);
    setServerFields({});
    try {
      const result = await onSubmit(values, { idempotencyKey: intentKey });
      track("form_submitted", { form_id: flow.id });
      done.current = true;
      setFinished(true);
      pending.current = null;
      writeDraft(storage, draftKey, null);
      onDone?.(values);
      if (andNext.current && pagerState?.next) pagerState.move("next", { saved: true });
      else if (route) route.handleSuccess(result?.to);
      else layer.forceClose();
    } catch (e) {
      const code =
        (e as { code?: unknown; statusCode?: unknown } | null)?.code ??
        (e as { statusCode?: unknown } | null)?.statusCode;
      // The person cancelled a confirm step inside the submit: nothing was sent, not a failure.
      if (code === "cancelled") return;
      track("form_submit_failed", { form_id: flow.id, error_code: String(code ?? "unknown") });
      // Fields the backend named are marked where they live (back to that step); the rest
      // of its words join the form-level message.
      const names = steps.map((s) => (s.fields?.(data, values) ?? []).map((f) => f.name));
      const { mapped, rest } = mapFieldErrors(fieldErrorsOf(e), names.flat());
      const target = names.findIndex((n) => n.some((x) => x in mapped));
      if (target >= 0) {
        setServerFields(mapped);
        setSubmitted((s) => new Set(s).add(target));
        goTo(target);
        setStatus((s) => s.map((x, j) => (j === target ? "in-progress" : x)));
      }
      setServerError(
        target >= 0 && !rest.length
          ? t("console.form.fixBelow")
          : [describeError(e), ...rest].join(" "),
      );
      setPlanLimited(isPlanLimitFailure(e));
      setReadOnly(isReadOnlyFailure(e));
    } finally {
      andNext.current = false;
      setBusy(false);
    }
  };

  const advance = () => {
    // Enter in a field submits the form too: a blocked step stays put (its notice says why).
    if (blockedReason) return;
    setShowing("step");
    setSubmitted((s) => new Set(s).add(index));
    // Every earlier step must still be valid (a later edit can invalidate one).
    for (let i = 0; i <= index; i++) {
      if (Object.keys(errorsFor(i)).length) {
        const failed = Object.keys(errorsFor(i));
        track("form_step_error", {
          form_id: flow.id,
          step_id: steps[i]!.id,
          step_index: i,
          error_count: failed.length,
          fields: failed.join(","),
        });
        if (i !== index) {
          setSubmitted((s) => new Set(s).add(i));
          goTo(i);
        } else {
          const first = fields.find((f) => errors[f.name]);
          if (first)
            document
              .querySelector<HTMLElement>(
                `[data-field="${first.name}"] input, [data-field="${first.name}"] textarea, [data-field="${first.name}"] button`,
              )
              ?.focus();
        }
        setStatus((s) => s.map((x, j) => (j === i ? "in-progress" : x)));
        andNext.current = false;
        return;
      }
    }
    track("form_step_completed", stepIds);
    setStatus((s) => s.map((x, j) => (j === index ? "completed" : x)));
    if (isLast) void submit();
    else goTo(index + 1);
  };

  // The head's line: the caller's subtitle, else "<name> · draft saved 10:14" once a draft is
  // kept (RegisterAthlete), else the flow's description.
  const draftName = flow.draftName?.(values).trim() ?? "";
  const draftLine =
    draftKey && savedAt && !finished
      ? draftName
        ? t("console.flow.draftSavedNamed", { name: draftName, time: formatTime(savedAt) })
        : t("console.flow.draftSaved", { time: formatTime(savedAt) })
      : null;
  const aside = flow.aside?.(values, data);

  const formId = `flow-${flow.id}`;
  const Form = mode.kind === "route" ? RouteOverlayForm : OverlayForm;
  const focus = flow.tier === "focus";

  const primaryLabel = isLast ? flow.submitLabel : t("console.flow.continue");
  // Editing from a list with a record after this one: "Save and next" leads, Save stays beside it.
  const saveAndNext = isLast && Boolean(onSubmit) && Boolean(pagerState?.next);
  const primary: DrawerAction | undefined = saveAndNext
    ? {
        label: t("console.drawer.saveAndNext"),
        isPending: busy,
        access: { resource: flow.resource, action: "create" },
        onPress: () => {
          const form = document.getElementById(formId);
          if (!(form instanceof HTMLFormElement)) return;
          andNext.current = true;
          form.requestSubmit();
        },
      }
    : isLast
      ? onSubmit
        ? {
            label: primaryLabel,
            form: formId,
            isPending: busy,
            access: { resource: flow.resource, action: "create" },
            disabledReason: blockedReason ?? undefined,
          }
        : undefined
      : { label: primaryLabel, form: formId, disabledReason: blockedReason ?? undefined };

  return (
    <ResourceDrawer
      footerStart={
        steps.length > 1 ? (
          <>
            {index > 0 ? (
              <Button variant="ghost" onPress={() => goTo(index - 1)}>
                <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("console.flow.back")}
              </Button>
            ) : null}
            <span className="type-small text-muted tabular-nums" aria-live="polite">
              {t("console.flow.stepOf", { step: index + 1, total: steps.length })}
            </span>
          </>
        ) : null
      }
      headerActions={pagerState ? <RecordPager pager={pagerState} /> : undefined}
      primary={primary}
      secondary={
        saveAndNext
          ? [{ label: flow.submitLabel, form: formId, isDisabled: busy }, ...(secondary ?? [])]
          : secondary
      }
      subtitle={subtitle ?? draftLine ?? flow.description}
      title={flow.title}
      toolbar={
        steps.length > 1 ? (
          <div className={clsx(focus && "mx-auto max-w-3xl")}>
            <ProgressTabs
              current={index}
              label={t("console.flow.progress", { title: flow.title })}
              steps={steps.map((s, i) => ({ id: s.id, title: s.title, status: status[i]! }))}
              onSelect={goTo}
            />
          </div>
        ) : undefined
      }
    >
      <div
        className={clsx(
          aside ? "@container" : "space-y-5",
          focus && "mx-auto py-2",
          focus && (aside ? "max-w-4xl" : "max-w-2xl"),
        )}
      >
        <div
          className={clsx(
            aside && "grid gap-x-8 gap-y-6 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]",
          )}
        >
          <div className="min-w-0 space-y-5">
            {showRestored ? (
              <div className="type-small flex flex-wrap items-center gap-2 rounded-surface border border-separator bg-surface px-3 py-2">
                <ClockArrowRotateLeft aria-hidden className="size-3.5 text-muted" />
                <span className="me-auto">{t("console.flow.pickedUp")}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setValues(initial);
                    setIntentKey(newIdempotencyKey());
                    pending.current = null;
                    writeDraft(storage, draftKey, null);
                    setSavedAt(null);
                    setShowRestored(false);
                    setSubmitted(new Set());
                    setStatus(freshStatus());
                    setIndex(0);
                  }}
                >
                  {t("console.flow.startOver")}
                </Button>
              </div>
            ) : null}
            {serverError && planLimited ? (
              <UpgradePrompt message={serverError} readOnly={readOnly} />
            ) : serverError ? (
              <Notice kind="danger" role="alert">
                {serverError}
              </Notice>
            ) : null}

            <div>
              <div className="flex items-center gap-1">
                <h2 className="type-h3">{step.title}</h2>
                {step.help ? <FieldHelp help={step.help} label={step.title} /> : null}
              </div>
              {step.description ? (
                <p className="type-small mt-0.5 text-muted">{step.description}</p>
              ) : null}
            </div>

            {inlinePreview ? (
              <ViewSegment<"step" | "preview">
                ariaLabel={t("console.drawer.preview")}
                options={[
                  { id: "step", label: step.title },
                  { id: "preview", label: t("console.drawer.preview") },
                ]}
                size="sm"
                value={showing}
                onChange={setShowing}
              />
            ) : null}
            {inlinePreview && previewShown ? (
              <section
                aria-label={t("console.drawer.preview")}
                className="rounded-surface border border-separator"
              >
                {inlinePreview(values, data)}
              </section>
            ) : null}

            <div hidden={previewShown}>
              <Form id={formId} isDirty={dirty && !finished} onSubmit={advance}>
                {isReview ? (
                  <Review
                    data={data}
                    flow={flow}
                    steps={steps.slice(0, -1)}
                    values={values}
                    onEdit={goTo}
                  />
                ) : (
                  <div className="space-y-5">
                    {fields.length ? (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {fields.map((f, i) => (
                          <Fragment key={f.name}>
                            {f.section && f.section !== fields[i - 1]?.section ? (
                              <h4 className="type-label border-b border-separator pb-1 pt-2 text-muted sm:col-span-2">
                                {f.section}
                              </h4>
                            ) : null}
                            <div
                              className={
                                f.wide ||
                                f.kind === "textarea" ||
                                f.kind === "multiselect" ||
                                (f.kind === "scope" && f.multiple)
                                  ? "sm:col-span-2"
                                  : undefined
                              }
                              data-field={f.name}
                            >
                              <Field
                                error={
                                  showErrors || touched.has(f.name) ? errors[f.name] : undefined
                                }
                                field={f}
                                value={(values[f.name] ?? null) as FieldValue}
                                onBlur={() => setTouched((prev) => new Set(prev).add(f.name))}
                                onChange={(v) =>
                                  set(f.name as keyof V & string, v as V[keyof V & string])
                                }
                              />
                            </div>
                          </Fragment>
                        ))}
                      </div>
                    ) : null}
                    {step.render?.({ values, data, set, errors, showErrors })}
                  </div>
                )}
              </Form>
            </div>
          </div>
          {aside ? (
            <aside
              aria-labelledby={`${formId}-when-you-finish`}
              className="min-w-0 space-y-2 @2xl:pt-1"
              data-testid="flow-when-you-finish"
            >
              <h3 className="type-label text-muted" id={`${formId}-when-you-finish`}>
                {t("console.flow.whenYouFinish")}
              </h3>
              {aside}
            </aside>
          ) : null}
        </div>
      </div>
    </ResourceDrawer>
  );
}

function FlowLoading({ title }: { title: string }) {
  const t = useT();
  return (
    <ResourceDrawer hideCancel title={title}>
      <FormSkeleton label={t("console.state.loading")} rows={4} />
    </ResourceDrawer>
  );
}

function Review<V extends FlowValues, D>({
  flow,
  steps,
  values,
  data,
  onEdit,
}: {
  flow: CreateFlowDefinition<V, D>;
  steps: readonly FlowStep<V, D>[];
  values: V;
  data: D;
  onEdit: (index: number) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-5">
      {steps.map((s, i) => {
        const rows = stepSummary(s, values, data, t);
        return (
          <section
            key={s.id}
            aria-label={s.title}
            className="rounded-surface border border-separator"
          >
            <div className="flex items-center justify-between gap-2 border-b border-separator px-4 py-2.5">
              <h3 className="font-semibold">{s.title}</h3>
              <Button size="sm" variant="ghost" onPress={() => onEdit(i)}>
                {t("console.flow.edit")}
              </Button>
            </div>
            {rows.length ? (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-2">
                {rows.map((r, j) => (
                  <div key={`${r.label}-${j}`} className="min-w-0">
                    <dt className="type-label text-muted">{r.label}</dt>
                    <dd className="mt-0.5 type-small [overflow-wrap:anywhere]">{r.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="type-small px-4 py-3 text-muted">{t("console.flow.nothingAdded")}</p>
            )}
          </section>
        );
      })}
      <p className="type-small text-muted">
        {t("console.flow.notSaved", { action: flow.submitLabel })}
      </p>
    </div>
  );
}

/**
 * Render a create flow. In a route (`mode` default) it owns its overlay: RouteFocusSheet
 * for `focus`, RouteDrawer for `drawer`. Stacked (`{ kind: "stacked", id }`) it mounts
 * inside the current overlay; open it with `useStackedOverlay().setIsOpen(id, true)`.
 */
export function CreateFlow<V extends FlowValues, D>(props: CreateFlowProps<V, D>) {
  const mode = props.mode ?? { kind: "route" };
  // Drafts belong to one academy × one user; wait for the session so the right one is read.
  const me = useMe();
  const owner = draftOwner(me.data?.activeTenantId, me.data?.user.id);
  // The live preview: a pane beside a route drawer at the overlay's own width (1024 px and up);
  // otherwise a segment inside the body. The body hands its values up for the pane.
  const wide = useMediaQuery("(min-width: 1024px)");
  const paned =
    Boolean(props.preview) && mode.kind === "route" && props.flow.tier === "drawer" && wide;
  const [live, setLive] = useState<V | null>(null);
  const pane =
    paned && props.preview && live && props.data !== undefined
      ? props.preview(live, props.data)
      : undefined;
  const body =
    props.data === undefined || (me.isLoading && !me.data) ? (
      <FlowLoading title={props.flow.title} />
    ) : (
      <FlowBody
        key={`${owner ?? ""}|${props.recordKey ?? ""}`}
        {...props}
        data={props.data}
        mode={mode}
        owner={owner}
        previewInline={!paned}
        onValues={paned ? setLive : undefined}
      />
    );
  if (mode.kind === "stacked")
    return props.flow.tier === "focus" ? (
      <StackedFocusSheet ariaLabel={props.flow.title} id={mode.id}>
        {body}
      </StackedFocusSheet>
    ) : (
      <StackedDrawer ariaLabel={props.flow.title} id={mode.id} size={props.size ?? props.flow.size}>
        {body}
      </StackedDrawer>
    );
  return props.flow.tier === "focus" ? (
    <RouteFocusSheet ariaLabel={props.flow.title} prev={props.prev}>
      {body}
    </RouteFocusSheet>
  ) : (
    <RouteDrawer
      ariaLabel={props.flow.title}
      kind={props.flow.id}
      prev={props.prev}
      preview={pane}
      size={props.size ?? props.flow.size}
    >
      {body}
    </RouteDrawer>
  );
}
