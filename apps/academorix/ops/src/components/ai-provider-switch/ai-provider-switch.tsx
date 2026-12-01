import {
  AI_FALLBACK_TRIGGERS,
  aiSwitchReasonOk,
  type AiFallbackTrigger,
  type AiModelTestResult,
  type AiProviderStatusKind,
  type AiProviderSwitch,
  type AiProviderSwitchView,
  type AiProviderSwitchWrite,
  type AiSwitchChange,
  type AiSwitchProblem,
} from "@academorix/domain";
import { isApiError } from "@academorix/api";
import {
  ArrowRotateRight,
  CircleCheck,
  CircleExclamation,
  CircleMinus,
  CircleQuestion,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Checkbox, Separator } from "@heroui/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Picker } from "@/components/picker/picker";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  changesOf,
  confirmNotes,
  draftOf,
  modelLabel,
  modelOf,
  modelOptions,
  problemsOf,
  providerLabel,
  removedProviders,
  withAllowed,
  withFallbackModel,
  withFallbackProvider,
  withPrimaryModel,
  withPrimaryProvider,
  writeBody,
} from "@/functions/ai-switch.function";
import { aiSwitchStrings, type AiSwitchKey } from "@/constants/ai-switch-strings.constant";
import { dubaiDay, dubaiDayTime } from "@/functions/website/values.function";
import { useWebsiteT } from "@/functions/website/i18n.function";
import { ActionDialog, WriteError } from "@/screens/website/ui";
import { Choice, MultiChoice } from "@/components/ui";

/*
 * Ops > AI providers: the provider switch. PRESENTATIONAL: it takes the server's view and the
 * callbacks of the mutations (`GET` / `PUT /support/operator/ai/providers`, `…/recheck`,
 * `…/test`) as props and holds only the draft of the form; no route and no hook yet (the wiring
 * lands with ai-day1's endpoints, shared ticket `shared--ai-provider-screens-api`). The server
 * answers `canEdit`, checks every write again and wins (rule 5); this screen never recomputes a
 * permission. No provider or model id is written here: the view lists them (a setting).
 *
 *   Primary   provider (a Segment, or a select when a name would be cut: rule L21) and a model
 *             dropdown (the library's select): a model that is not available yet is greyed with an
 *             icon, the words "Not available yet" and the server's own reason, and cannot be chosen
 *   Fallback  none or a provider, its model, and what starts it (never a refusal or a safety block)
 *   Allowed   the providers an academy may choose and bring its own key for
 *   Each chosen model shows its region, price per 1,000 tokens with the date it was read, a note
 *   when the AI addendum does not name the provider, and a Test button (one tiny real call, only on
 *   a press, with its cost)
 *   Recheck   the read-only availability check, with when it last ran
 *   Save      one confirmation with the changes, the sentences about what moves, a reason of at
 *             least 10 characters and a step-up note; a stale write (`aborted`) offers Reload
 */

export interface AiSwitchTestState {
  isPending: boolean;
  result: AiModelTestResult | null;
  error: unknown;
}

export interface AiProviderSwitchProps {
  view: AiProviderSwitchView;
  /** The one audited write. The view that comes back (a new `version`) resets the form. */
  onSave: (body: AiProviderSwitchWrite) => void;
  isSaving: boolean;
  saveError: unknown;
  /** The read-only availability check; no paid call. */
  onRecheck: () => void;
  isRechecking: boolean;
  /** One tiny real call on a person's press. */
  onTest: (provider: string, model: string) => void;
  test: AiSwitchTestState;
  /** Reload the view (after a stale write). */
  onReload: () => void;
}

const STATUS: Readonly<
  Record<AiProviderStatusKind, { key: AiSwitchKey; tone: ChipTone; icon: ChipIcon }>
> = {
  ready: { key: "statusReady", tone: "success", icon: CircleCheck },
  not_configured: { key: "statusNotConfigured", tone: "default", icon: CircleMinus },
  key_rejected: { key: "statusKeyRejected", tone: "danger", icon: CircleExclamation },
  no_credit: { key: "statusNoCredit", tone: "warning", icon: TriangleExclamation },
  model_unavailable: { key: "statusModelUnavailable", tone: "danger", icon: CircleExclamation },
  not_checked: { key: "statusNotChecked", tone: "default", icon: CircleQuestion },
};

const PROBLEM_KEY: Readonly<Record<AiSwitchProblem, AiSwitchKey>> = {
  none_allowed: "problemNoneAllowed",
  primary_not_allowed: "problemPrimaryNotAllowed",
  primary_model_missing: "problemPrimaryModelMissing",
  primary_model_unknown: "problemPrimaryModelUnknown",
  primary_model_unavailable: "problemPrimaryModelUnavailable",
  fallback_is_primary: "problemFallbackIsPrimary",
  fallback_not_allowed: "problemFallbackNotAllowed",
  fallback_needs_trigger: "problemFallbackNeedsTrigger",
  fallback_model_missing: "problemFallbackModelMissing",
  fallback_model_unknown: "problemFallbackModelUnknown",
  fallback_model_unavailable: "problemFallbackModelUnavailable",
  region_not_allowed: "problemRegionNotAllowed",
};

const TRIGGER_KEY: Readonly<Record<AiFallbackTrigger, AiSwitchKey>> = {
  timeout: "triggerTimeout",
  overload: "triggerOverload",
  server_error: "triggerServerError",
};

/** The id the "no fallback" entry carries in the fallback's Segment (never a provider id). */
const NO_FALLBACK = "\u0000none";

export function AiProviderSwitch(props: AiProviderSwitchProps) {
  const { view, isSaving, saveError, onSave, onReload } = props;
  const w = useWebsiteT(aiSwitchStrings);
  const [draft, setDraft] = useState<AiProviderSwitch>(() => draftOf(view));
  const [confirming, setConfirming] = useState(false);
  const [testRole, setTestRole] = useState<"primary" | "fallback" | null>(null);

  // A new `version` is a saved (or reloaded) switch: the form shows it and the confirm closes.
  useEffect(() => {
    setDraft(draftOf(view));
    setConfirming(false);
    // oxlint-disable-next-line react/exhaustive-deps
  }, [view.version]);

  const changes = useMemo(() => changesOf(view, draft), [view, draft]);
  const problems = useMemo(() => problemsOf(draft, view), [view, draft]);
  const readOnly = !view.canEdit;
  const providerOptions = (current: string | null) =>
    view.providers
      .filter((p) => draft.allowed.includes(p.id) || p.id === current)
      .map((p) => ({ id: p.id, label: p.label }));
  const primaryRow = view.providers.find((p) => p.id === draft.primary.provider);
  const fallbackRow = view.providers.find((p) => p.id === draft.fallback.provider);
  const aborted = isApiError(saveError, "aborted");

  return (
    <div className="space-y-8">
      <p className="max-w-prose text-sm text-muted">{w("description")}</p>
      {readOnly ? (
        <p className="text-sm text-muted" role="status">
          {w("readOnly")}
        </p>
      ) : null}

      <ProviderHealth view={view} />

      <RecheckBar
        isRechecking={props.isRechecking}
        onRecheck={props.onRecheck}
        readOnly={readOnly}
        view={view}
      />

      <Separator />

      <section aria-labelledby="ai-primary" className="space-y-4">
        <div>
          <h2 className="text-base font-semibold" id="ai-primary">
            {w("primaryTitle")}
          </h2>
          <p className="text-sm text-muted">{w("primaryHint")}</p>
        </div>
        <Choice
          label={w("providerLabel")}
          options={providerOptions(draft.primary.provider)}
          value={draft.primary.provider}
          onChange={(id) => !readOnly && setDraft(withPrimaryProvider(draft, id, view))}
        />
        <Picker
          isDisabled={readOnly}
          label={w("modelLabel")}
          options={pickerModels(primaryRow, w("notYet"))}
          value={draft.primary.model || null}
          onChange={(id) => setDraft(withPrimaryModel(draft, id ?? ""))}
        />
        <ModelDetails
          isTesting={testRole === "primary" && props.test.isPending}
          model={draft.primary.model}
          readOnly={readOnly}
          row={primaryRow}
          test={testRole === "primary" ? props.test : null}
          onTest={() => {
            setTestRole("primary");
            props.onTest(draft.primary.provider, draft.primary.model);
          }}
        />
      </section>

      <Separator />

      <section aria-labelledby="ai-fallback" className="space-y-4">
        <div>
          <h2 className="text-base font-semibold" id="ai-fallback">
            {w("fallbackTitle")}
          </h2>
          <p className="text-sm text-muted">{w("fallbackHint")}</p>
        </div>
        <Choice
          label={w("providerLabel")}
          options={[
            { id: NO_FALLBACK, label: w("noFallback") },
            ...providerOptions(draft.fallback.provider),
          ]}
          value={draft.fallback.provider ?? NO_FALLBACK}
          onChange={(id) =>
            !readOnly && setDraft(withFallbackProvider(draft, id === NO_FALLBACK ? null : id, view))
          }
        />
        {draft.fallback.provider !== null ? (
          <>
            <Picker
              isDisabled={readOnly}
              label={w("modelLabel")}
              options={pickerModels(fallbackRow, w("notYet"))}
              value={draft.fallback.model || null}
              onChange={(id) => setDraft(withFallbackModel(draft, id))}
            />
            <MultiChoice
              label={w("triggersLabel")}
              options={AI_FALLBACK_TRIGGERS.map((t) => ({ id: t, label: w(TRIGGER_KEY[t]) }))}
              value={draft.fallback.triggers}
              onChange={(triggers) =>
                !readOnly && setDraft({ ...draft, fallback: { ...draft.fallback, triggers } })
              }
            />
            <ModelDetails
              isTesting={testRole === "fallback" && props.test.isPending}
              model={draft.fallback.model ?? ""}
              readOnly={readOnly}
              row={fallbackRow}
              test={testRole === "fallback" ? props.test : null}
              onTest={() => {
                setTestRole("fallback");
                props.onTest(draft.fallback.provider ?? "", draft.fallback.model ?? "");
              }}
            />
          </>
        ) : null}
      </section>

      <Separator />

      <section aria-labelledby="ai-allowed" className="space-y-3">
        <div>
          <h2 className="text-base font-semibold" id="ai-allowed">
            {w("allowedTitle")}
          </h2>
          <p className="text-sm text-muted">{w("allowedHint")}</p>
        </div>
        <ul className="space-y-2">
          {view.providers.map((p) => (
            <li key={p.id}>
              <Checkbox
                isDisabled={readOnly}
                isSelected={draft.allowed.includes(p.id)}
                onChange={(on) => setDraft(withAllowed(draft, p.id, on, view))}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="text-sm">{p.label}</span>
                </Checkbox.Content>
              </Checkbox>
            </li>
          ))}
        </ul>
      </section>

      {problems.length > 0 ? (
        <ul className="space-y-1 text-sm text-danger" role="alert">
          {problems.map((p) => (
            <li key={p} className="flex items-start gap-2">
              <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{w(PROBLEM_KEY[p])}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {!readOnly ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            isDisabled={changes.length === 0 || problems.length > 0}
            variant="primary"
            onPress={() => setConfirming(true)}
          >
            {w("review")}
          </Button>
          <Button
            isDisabled={changes.length === 0}
            variant="secondary"
            onPress={() => setDraft(draftOf(view))}
          >
            {w("discard")}
          </Button>
          {changes.length === 0 ? (
            <span className="text-sm text-muted">{w("noChanges")}</span>
          ) : null}
        </div>
      ) : null}

      <Separator />
      <History view={view} />

      <ActionDialog
        canConfirm={problems.length === 0 && changes.length > 0}
        confirmLabel={w("confirmButton")}
        error={saveError}
        isOpen={confirming}
        isPending={isSaving}
        stepUp
        subject={w("confirmSubject", { count: changes.length })}
        title={w("confirmTitle")}
        body={
          <div className="space-y-3">
            <ul className="space-y-1 text-sm">
              {changes.map((c) => (
                <li key={c.kind} dir="auto">
                  {changeLine(c, view, w)}
                </li>
              ))}
            </ul>
            <ConfirmNotes changes={changes} view={view} />
            {aborted ? (
              <Button size="sm" variant="secondary" onPress={onReload}>
                <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
                {w("reload")}
              </Button>
            ) : null}
          </div>
        }
        onClose={() => setConfirming(false)}
        onConfirm={(reason) => {
          if (aiSwitchReasonOk(reason)) onSave(writeBody(view, draft, reason));
        }}
      />
    </div>
  );
}

/** The model dropdown's entries: a greyed one names why, after the words "Not available yet". */
function pickerModels(row: AiProviderSwitchView["providers"][number] | undefined, notYet: string) {
  return modelOptions(row).map((m) => ({
    id: m.id,
    label: m.label,
    disabled: m.disabled,
    note: m.disabled ? [notYet, m.note].filter(Boolean).join(". ") : undefined,
  }));
}

function ProviderHealth({ view }: { view: AiProviderSwitchView }) {
  const w = useWebsiteT(aiSwitchStrings);
  const { formatLocale } = useI18n();
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {view.providers.map((p) => {
        const s = STATUS[p.health.status];
        return (
          <li key={p.id} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{p.label}</span>
              <ToneChip icon={s.icon} label={w(s.key)} tone={s.tone} />
            </div>
            <p className="text-xs text-muted">{w("region", { region: p.region })}</p>
            {!p.regionAllowed ? (
              <p className="flex items-start gap-1 text-xs text-danger">
                <TriangleExclamation aria-hidden className="mt-0.5 size-3 shrink-0" />
                {w("regionNotAllowed")}
              </p>
            ) : null}
            {p.health.message ? (
              <p className="text-xs text-muted" dir="auto">
                {p.health.message}
                {p.health.checkedAt ? ` · ${dubaiDayTime(p.health.checkedAt, formatLocale)}` : ""}
              </p>
            ) : null}
          </li>
        );
      })}
      <li className="text-xs text-muted sm:col-span-2">{w("regionReadOnly")}</li>
    </ul>
  );
}

function RecheckBar({
  view,
  readOnly,
  isRechecking,
  onRecheck,
}: {
  view: AiProviderSwitchView;
  readOnly: boolean;
  isRechecking: boolean;
  onRecheck: () => void;
}) {
  const w = useWebsiteT(aiSwitchStrings);
  const { formatLocale } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Button
        isDisabled={readOnly || isRechecking}
        size="sm"
        variant="secondary"
        onPress={onRecheck}
      >
        <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
        {isRechecking ? w("rechecking") : w("recheck")}
      </Button>
      <span className="text-muted">
        {view.catalogueCheckedAt
          ? w("checkedAt", { when: dubaiDayTime(view.catalogueCheckedAt, formatLocale) })
          : w("neverChecked")}
        {" · "}
        {w("recheckHint")} {view.dailyRecheck ? w("dailyOn") : w("dailyOff")}
      </span>
    </div>
  );
}

/** What Ops needs to choose a model: where the data goes, the price, notes, and one real test. */
function ModelDetails({
  row,
  model,
  readOnly,
  test,
  isTesting,
  onTest,
}: {
  row: AiProviderSwitchView["providers"][number] | undefined;
  model: string;
  readOnly: boolean;
  test: AiSwitchTestState | null;
  isTesting: boolean;
  onTest: () => void;
}) {
  const w = useWebsiteT(aiSwitchStrings);
  const { formatLocale } = useI18n();
  const entry = modelOf(row, model);
  if (!row || !entry) return null;
  const mark = (icon: ReactNode, text: string) => (
    <p className="flex items-start gap-1.5 text-xs text-muted">
      {icon}
      <span dir="auto">{text}</span>
    </p>
  );
  return (
    <div className="space-y-1 rounded-lg bg-surface-secondary p-3">
      <p className="text-xs text-muted">{w("region", { region: entry.region })}</p>
      <p className="text-xs text-muted" dir="auto">
        {entry.price
          ? w("price", {
              input: entry.price.inputPer1k,
              output: entry.price.outputPer1k,
              date: dubaiDay(entry.price.readAt, formatLocale),
            })
          : w("priceNone")}
      </p>
      {entry.state === "not_yet"
        ? mark(
            <Clock aria-hidden className="mt-0.5 size-3 shrink-0" />,
            [w("notYet"), entry.reasonText].filter(Boolean).join(". "),
          )
        : null}
      {entry.notes.includes("not_named_in_addendum")
        ? mark(
            <CircleExclamation aria-hidden className="mt-0.5 size-3 shrink-0" />,
            w("addendumNote"),
          )
        : null}
      {entry.state === "available" ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button isDisabled={readOnly || isTesting} size="sm" variant="secondary" onPress={onTest}>
            {isTesting ? w("testing") : w("testButton")}
          </Button>
          <span className="text-xs text-muted">{w("testHint")}</span>
        </div>
      ) : null}
      {test?.result ? <TestLine result={test.result} /> : null}
      {test?.error ? <WriteError error={test.error} /> : null}
    </div>
  );
}

function TestLine({ result }: { result: AiModelTestResult }) {
  const w = useWebsiteT(aiSwitchStrings);
  const s = STATUS[result.status];
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs" role="status">
      <ToneChip icon={s.icon} label={w(s.key)} tone={s.tone} />
      <span dir="auto">
        {w("testResult", {
          status: w(s.key),
          message: result.message,
          tokens: result.tokens.in + result.tokens.out,
          cost: result.costUsd,
        })}
      </span>
    </p>
  );
}

function changeLine(
  c: AiSwitchChange,
  view: AiProviderSwitchView,
  w: ReturnType<typeof useWebsiteT<AiSwitchKey>>,
): string {
  const none = w("none");
  const provider = (id: string | null) => (id === null ? none : providerLabel(view, id));
  const list = (ids: readonly string[]) => (ids.length === 0 ? none : ids.map(provider).join(", "));
  switch (c.kind) {
    case "primary_provider":
      return w("changePrimaryProvider", { from: provider(c.from), to: provider(c.to) });
    case "primary_model":
      return w("changePrimaryModel", {
        from: modelLabel(view, view.primary.provider, c.from) || none,
        to: modelLabel(view, null, c.to) || none,
      });
    case "fallback_provider":
      return w("changeFallbackProvider", { from: provider(c.from), to: provider(c.to) });
    case "fallback_model":
      return w("changeFallbackModel", { from: c.from ?? none, to: c.to ?? none });
    case "fallback_triggers":
      return w("changeFallbackTriggers", {
        from: c.from.map((t) => w(TRIGGER_KEY[t])).join(", ") || none,
        to: c.to.map((t) => w(TRIGGER_KEY[t])).join(", ") || none,
      });
    case "allowed":
      return w("changeAllowed", { from: list(c.from), to: list(c.to) });
  }
}

function ConfirmNotes({
  changes,
  view,
}: {
  changes: readonly AiSwitchChange[];
  view: AiProviderSwitchView;
}) {
  const w = useWebsiteT(aiSwitchStrings);
  const notes = confirmNotes(changes);
  const removed = removedProviders(changes).map((id) => providerLabel(view, id));
  return (
    <div className="space-y-1 text-sm text-muted">
      {notes.includes("primary_applies_to_new") ? <p>{w("noteAppliesToNew")}</p> : null}
      {notes.includes("primary_provider_moves_defaults") ? <p>{w("noteMovesDefaults")}</p> : null}
      {notes.includes("allowed_shrinks") ? (
        <p>{w("noteAllowedShrinks", { providers: removed.join(", ") })}</p>
      ) : null}
      <p>{w("stepUp")}</p>
    </div>
  );
}

function History({ view }: { view: AiProviderSwitchView }) {
  const w = useWebsiteT(aiSwitchStrings);
  const { formatLocale } = useI18n();
  return (
    <section aria-labelledby="ai-history" className="space-y-2">
      <h2 className="text-base font-semibold" id="ai-history">
        {w("historyTitle")}
      </h2>
      {view.history.length === 0 ? (
        <p className="text-sm text-muted">{w("historyEmpty")}</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {view.history.map((h) => (
            <li key={`${h.at}${h.change}`} className="space-y-0.5">
              <p dir="auto">{w("historyLine", { who: h.byName, change: h.change })}</p>
              <p className="text-xs text-muted">{dubaiDayTime(h.at, formatLocale)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
