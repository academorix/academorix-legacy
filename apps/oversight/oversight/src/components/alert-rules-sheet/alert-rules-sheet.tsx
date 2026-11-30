import type { AlertRuleRow, AlertRulesView, OfficialRole } from "@academorix/oversight-api";
import {
  useAlertRules,
  useIntentKey,
  usePreviewAlertRule,
  useSaveAlertRule,
} from "@academorix/oversight-api/react";
import { Clock, Lock } from "@gravity-ui/icons";
import { Button, Checkbox, Description, FieldError, Label, NumberField } from "@heroui/react";
import { useEffect, useState } from "react";

import { useCaseWords } from "@/components/case-kit/case-kit";
import { LevelChip, QueryState, useSafetyText } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ErrorState } from "@/components/kit-console/error-state";
import { LockedReason } from "@/components/kit-console/inline-help";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { StaleNotice } from "@/components/settings/stale-notice";
import { SwitchRow } from "@/components/settings/switch-row";
import { StateChip, useRoleName } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  audienceInOrder,
  canSave,
  draftOf,
  isChanged,
  lockOf,
  previewInput,
  summaryOf,
  thresholdProblem,
  type RuleDraft,
} from "@/functions/alert-rules.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { useTextRef } from "@/functions/text-ref.function";
import { knownFields } from "@/functions/write-failure.function";

/*
 * Alert rules (board CcAlerts, the button beside the title): what raises each kind of alert, how often it is
 * checked, at which level, which standard of the pack it follows and how many are open now, and, for an official
 * who may change settings, an editor for each rule: switch it on or off (not a statutory rule), move its
 * threshold inside the range the server sent, and choose which roles receive it (only among the roles the
 * server offered, and not for a rule the law fixes the audience of). Before saving, a threshold shows what it
 * would have raised in the last 30 days, banded like every safety count. A save counts from the next
 * nightly run: it closes and raises no alert already open, and the editor says so. The edit carries the
 * rule's revision, so a rule someone else changed meanwhile is refused (`stale_revision`) and the form
 * offers to reload. Counts only; no alert names a child, and the safeguarding rule says who sees the academy.
 */

const FIELDS = ["threshold", "audience", "enabled"] as const;
type Field = (typeof FIELDS)[number];

function Summary({ rule, view }: { rule: AlertRuleRow; view: AlertRulesView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const roles = useRoleName();
  const s = summaryOf(rule);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
      <StateChip
        label={t(s.enabled ? "oversight.alerts.rules.on" : "oversight.alerts.rules.off")}
        tone={s.enabled ? "done" : "off"}
      />
      {s.threshold ? (
        <span>
          {t("oversight.alerts.rules.threshold.now", {
            value: n(s.threshold.value),
            measure: t(`oversight.alerts.rules.unit.${s.threshold.unit}`),
          })}
        </span>
      ) : null}
      <span>
        {rule.audience.length
          ? audienceInOrder(view.audienceOptions, rule.audience)
              .map((r) => roles(r))
              .join(", ") || t("oversight.alerts.rules.audience.count", { n: n(s.audienceCount) })
          : t("oversight.alerts.rules.audience.none")}
      </span>
      {s.locked ? (
        <span className="inline-flex items-center gap-1.5">
          <Lock aria-hidden className="size-3.5" />
          {t(
            rule.locked?.statutory
              ? "oversight.alerts.rules.locked.statutory"
              : "oversight.alerts.rules.locked.audience",
          )}
        </span>
      ) : null}
    </div>
  );
}

/** What a threshold would have raised in the last 30 days, before it is saved. */
function Preview({
  rule,
  threshold,
  view,
}: {
  rule: AlertRuleRow;
  threshold: number | null;
  view: AlertRulesView;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const safety = useSafetyText();
  // A value being typed is asked for once it rests (a preview per keystroke would be a read per digit).
  const [rest, setRest] = useState(threshold);
  useEffect(() => {
    const id = setTimeout(() => setRest(threshold), 400);
    return () => clearTimeout(id);
  }, [threshold]);
  const input = previewInput(rule, rest, view.can.edit);
  const preview = usePreviewAlertRule(input);
  if (!rule.threshold || threshold === null || threshold === rule.threshold.value) return null;
  if (thresholdProblem(rule.threshold, threshold) !== null) return null;
  const unit = t(`oversight.alerts.rules.unit.${rule.threshold.unit}`);
  return (
    <div className="space-y-1.5 rounded-surface border border-separator p-3 text-sm" role="status">
      {preview.isError ? (
        <ErrorState compact error={preview.error} onRetry={() => void preview.refetch()} />
      ) : !preview.data || preview.isFetching || rest !== threshold ? (
        <p aria-busy="true" className="text-muted">
          {t("oversight.alerts.rules.preview.working")}
        </p>
      ) : (
        <>
          <p className="font-medium">
            {t("oversight.alerts.rules.preview.title", { days: n(preview.data.days) })}
          </p>
          <p>
            {t("oversight.alerts.rules.preview.line", {
              current: safety(preview.data.current),
              now: n(rule.threshold.value),
              proposed: safety(preview.data.proposed),
              value: n(preview.data.threshold),
              measure: unit,
            })}
          </p>
          <p className="text-muted">
            {t(`oversight.alerts.rules.preview.change.${preview.data.change}`)}
          </p>
        </>
      )}
    </div>
  );
}

function Editor({
  rule,
  view,
  onDirty,
  onDone,
  onReload,
  reloading,
}: {
  rule: AlertRuleRow;
  view: AlertRulesView;
  onDirty: (dirty: boolean) => void;
  onDone: () => void;
  onReload: () => void;
  reloading: boolean;
}) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const roles = useRoleName();
  const save = useSaveAlertRule();
  const wait = useRetryAfter(save.error);
  const fail = useWriteFail("oversight.alerts.rules.refused.");
  const intent = useIntentKey();
  const lock = lockOf(rule);
  const [draft, setDraft] = useState<RuleDraft>(() => draftOf(rule));
  const [marked, setMarked] = useState<readonly Field[]>([]);
  const [stale, setStale] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const changed = isChanged(rule, draft);
  useEffect(() => {
    onDirty(changed);
    return () => onDirty(false);
  }, [changed, onDirty]);

  const th = rule.threshold;
  const problem = th ? thresholdProblem(th, draft.threshold) : null;
  const thresholdError =
    marked.includes("threshold") || (changed && problem)
      ? t("oversight.alerts.rules.threshold.error", {
          min: n(th?.min ?? 0),
          max: n(th?.max ?? 0),
          step: n(th?.step ?? 1),
          measure: th ? t(`oversight.alerts.rules.unit.${th.unit}`) : "",
        })
      : undefined;
  const audienceError =
    marked.includes("audience") || (draft.enabled && draft.audience.length === 0 && changed)
      ? t("oversight.alerts.rules.audience.error")
      : undefined;

  const submit = () => {
    setMarked([]);
    setRefusal(null);
    setStale(false);
    save.mutate(
      {
        ruleId: rule.ruleId,
        revision: rule.revision,
        enabled: draft.enabled,
        audience: audienceInOrder(view.audienceOptions, draft.audience),
        ...(th && draft.threshold !== null ? { threshold: draft.threshold } : {}),
      },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(
            t("oversight.alerts.rules.saved", {
              rule: t(`oversight.alerts.rules.signal.${rule.signal}`),
              time: view.nightlyAt,
            }),
          );
          onDone();
        },
        onError: (error) => {
          const failure = fail(error, ["stale", "fields", "refused"]);
          if (failure?.kind === "stale") setStale(true);
          else if (failure?.kind === "fields") {
            const known = knownFields(failure, FIELDS);
            setMarked(known);
            if (known.length === 0) notify.error(t("oversight.settings.error.invalid_argument"));
          } else if (failure?.kind === "refused") {
            if (failure.reason === "statutory_rule" || failure.reason === "audience_fixed")
              setRefusal(failure.reason);
            else
              notify.error(
                td(
                  `oversight.alerts.rules.refused.${failure.reason}`,
                  t("oversight.settings.error.failed_precondition"),
                ),
              );
          }
        },
      },
    );
  };

  const toggleRole = (role: OfficialRole, on: boolean) => {
    setMarked((m) => m.filter((f) => f !== "audience"));
    setDraft((d) => ({
      ...d,
      audience: on ? [...d.audience, role] : d.audience.filter((r) => r !== role),
    }));
  };

  return (
    <form
      noValidate
      className="space-y-4 rounded-surface border border-separator p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave(rule, draft)) submit();
      }}
    >
      {stale ? <StaleNotice isPending={reloading} onReload={onReload} /> : null}
      <RateLimitNotice error={save.error} />
      {refusal ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(
            `oversight.alerts.rules.refused.${refusal}`,
            t("oversight.settings.error.failed_precondition"),
          )}
        />
      ) : null}

      <SwitchRow
        hint={lock.statutory ? t("oversight.alerts.rules.locked.statutoryWhy") : undefined}
        isDisabled={lock.statutory || save.isPending}
        isSelected={draft.enabled}
        label={
          <span className="inline-flex items-center gap-1.5">
            {t("oversight.alerts.rules.enabled")}
            {lock.statutory ? (
              <LockedReason
                label={t("oversight.alerts.rules.enabled")}
                reason={t("oversight.alerts.rules.locked.statutoryWhy")}
                title={t("oversight.alerts.rules.locked.statutory")}
              />
            ) : null}
          </span>
        }
        onChange={(on) => setDraft((d) => ({ ...d, enabled: on }))}
      />

      {th ? (
        <NumberField
          fullWidth
          isRequired
          className="max-w-xs"
          isDisabled={save.isPending}
          isInvalid={thresholdError !== undefined}
          maxValue={th.max}
          minValue={th.min}
          step={th.step}
          value={draft.threshold ?? Number.NaN}
          onChange={(v) => {
            setMarked((m) => m.filter((f) => f !== "threshold"));
            setDraft((d) => ({ ...d, threshold: Number.isNaN(v) ? null : v }));
          }}
        >
          <Label>
            {t("oversight.alerts.rules.threshold.label", {
              measure: t(`oversight.alerts.rules.unit.${th.unit}`),
            })}
          </Label>
          <NumberField.Group>
            <NumberField.Input className="w-full text-base sm:text-sm" dir="ltr" />
          </NumberField.Group>
          <Description>
            {t("oversight.alerts.rules.threshold.hint", {
              min: n(th.min),
              max: n(th.max),
              step: n(th.step),
              measure: t(`oversight.alerts.rules.unit.${th.unit}`),
              usual: n(th.default),
            })}
          </Description>
          <FieldError>{thresholdError}</FieldError>
        </NumberField>
      ) : (
        <p className="text-sm text-muted">{t("oversight.alerts.rules.threshold.none")}</p>
      )}

      {th ? <Preview rule={rule} threshold={draft.threshold} view={view} /> : null}

      <fieldset className="space-y-2" disabled={lock.audience || save.isPending}>
        <legend className="flex items-center gap-1.5 text-sm font-medium">
          {t("oversight.alerts.rules.audience.label")}
          {lock.audience ? (
            <LockedReason
              label={t("oversight.alerts.rules.audience.label")}
              reason={t("oversight.alerts.rules.locked.audienceWhy")}
              title={t("oversight.alerts.rules.locked.audience")}
            />
          ) : null}
        </legend>
        <ul className="grid gap-2 sm:grid-cols-2">
          {/* Only the roles the server offered: a role outside its list is refused. */}
          {view.audienceOptions.map((role) => (
            <li key={role}>
              <Checkbox
                className="w-full"
                isDisabled={lock.audience}
                isSelected={draft.audience.includes(role)}
                variant="secondary"
                onChange={(on) => toggleRole(role, on)}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="text-sm">{roles(role)}</span>
                </Checkbox.Content>
              </Checkbox>
            </li>
          ))}
        </ul>
        {audienceError ? (
          <p className="text-sm text-danger" role="alert">
            {audienceError}
          </p>
        ) : null}
      </fieldset>

      <p className="flex items-start gap-1.5 text-xs text-muted">
        <Clock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("oversight.alerts.rules.audit", { time: view.nightlyAt })}
      </p>

      <div className="flex flex-wrap justify-end gap-2">
        <Button isDisabled={save.isPending} size="sm" variant="secondary" onPress={onDone}>
          {t("oversight.overlay.cancel")}
        </Button>
        <Button
          isDisabled={!canSave(rule, draft) || wait.waiting}
          isPending={save.isPending}
          size="sm"
          type="submit"
          variant="primary"
        >
          {t("oversight.alerts.rules.save")}
        </Button>
      </div>
    </form>
  );
}

function RuleRow({
  rule,
  view,
  isOpen,
  onOpen,
  onClose,
  onDirty,
  onReload,
  reloading,
}: {
  rule: AlertRuleRow;
  view: AlertRulesView;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onDirty: (dirty: boolean) => void;
  onReload: () => void;
  reloading: boolean;
}) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const sentence = useTextRef();
  const caseWords = useCaseWords();
  const title = t(`oversight.alerts.rules.signal.${rule.signal}`);
  return (
    <li className="space-y-2 py-3 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{title}</h3>
        {rule.levels.map((level) => (
          <LevelChip key={level} level={level} />
        ))}
        <span className="ms-auto text-sm text-muted">
          {t("oversight.alerts.rules.open", { count: rule.open, n: n(rule.open) })}
        </span>
      </div>
      <p className="text-sm">{sentence("oversight.alertRule.", rule.rule)}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
        <StatusChip
          icon={Clock}
          label={
            rule.cadence === "nightly"
              ? t("oversight.alerts.rules.nightly", { time: view.nightlyAt })
              : t("oversight.alerts.rules.live")
          }
          tone="default"
        />
        {rule.standardKey ? (
          <span>
            {t("oversight.alerts.drawer.standard", {
              standard: caseWords.standard(rule.standardKey),
              pillar: t(`oversight.pillar.${rule.standardKey.split(".")[0] as "licensing"}`),
              version: rule.packVersion ?? "",
            })}
          </span>
        ) : null}
        {rule.restrictedTo ? (
          <span className="inline-flex items-center gap-1.5">
            <Lock aria-hidden className="size-3.5" />
            {t("oversight.alerts.rules.restricted")}
          </span>
        ) : null}
        {rule.changedBy ? (
          <span>{t("oversight.alerts.rules.changed", { time: time(rule.changedBy.at) })}</span>
        ) : null}
      </div>
      {isOpen ? (
        // A new editor for each revision: a rule reloaded after a conflict starts from the current one.
        <Editor
          key={rule.revision}
          reloading={reloading}
          rule={rule}
          view={view}
          onDirty={onDirty}
          onDone={onClose}
          onReload={onReload}
        />
      ) : (
        <>
          <Summary rule={rule} view={view} />
          {view.can.edit ? (
            <Button
              aria-label={t("oversight.alerts.rules.edit.named", { rule: title })}
              size="sm"
              variant="secondary"
              onPress={onOpen}
            >
              {t("oversight.alerts.rules.edit")}
            </Button>
          ) : null}
        </>
      )}
    </li>
  );
}

export function AlertRulesSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const rules = useAlertRules();
  const [editing, setEditing] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  return (
    <OverlaySheet
      dirty={dirty}
      footer={<OverlayCancel>{t("oversight.drawer.close")}</OverlayCancel>}
      title={t("oversight.alerts.rules.title")}
      width="wide"
      onClose={onClose}
    >
      <QueryState query={rules} rows={6}>
        {(view) => (
          <>
            <p className="text-sm text-muted">
              {t(
                view.can.edit
                  ? "oversight.alerts.rules.intro"
                  : "oversight.alerts.rules.intro.readOnly",
              )}
            </p>
            <ul className="divide-y divide-separator">
              {view.rules.map((r) => (
                <RuleRow
                  key={r.ruleId}
                  isOpen={editing === r.ruleId}
                  reloading={rules.isFetching}
                  rule={r}
                  view={view}
                  onClose={() => {
                    setEditing(null);
                    setDirty(false);
                  }}
                  onDirty={setDirty}
                  onOpen={() => setEditing(r.ruleId)}
                  onReload={() => void rules.refetch()}
                />
              ))}
            </ul>
          </>
        )}
      </QueryState>
    </OverlaySheet>
  );
}
