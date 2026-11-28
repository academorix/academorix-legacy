import { isApiError, SETTINGS_FORM, type SettingFormMeta } from "@academorix/api";
import {
  supportKeys,
  useEffectiveSettings,
  useSaveSetting,
  useSupportSession,
} from "@academorix/api/react";
import { Button, Chip, Label, Switch, toast } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { canDo } from "@/lib/capabilities";
import { useI18n } from "@/lib/i18n";
import { listJoin } from "@/lib/list-join";
import {
  asksOf,
  changeCount,
  changeOf,
  STEP_UP_ACTIONS_KEY,
  STEP_UP_ALWAYS,
  toggled,
  valueOf,
  weakens,
} from "@/lib/step-up-policy";
import {
  Empty,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  Section,
  StatusNote,
} from "@/ui";

/*
 * Step-up policy (R1-108c, ACA-1051, board OpsStepUpPolicy): which operator changes ask for a
 * fresh second factor ("Confirm it's you") before they run. The changes that always ask are fixed
 * in code and listed read-only, one line per roster capability; the lower-stakes ones are
 * switches on the platform setting `support.operator.stepUpActions` (`PUT /settings/values`).
 * Which switches exist comes from the setting's definition; what is on and whether the caller may
 * change it come from the server.
 *
 * Every operator reads; changing needs the roster's `platform_config` (the switches are disabled
 * without it, the service refuses anyway), a reason kept in the change history and a fresh
 * second factor ("Confirm it's you" opens by itself). The switches make a draft; one save sends
 * it. Taking a step-up away warns and confirms in the danger tone. A value someone else changed
 * first answers `aborted`: the policy is read again and the draft stays.
 */

/** The setting's definition (from `pnpm settings:gen`): its options are the switches. */
const META = (SETTINGS_FORM as Readonly<Record<string, SettingFormMeta | undefined>>)[
  STEP_UP_ACTIONS_KEY
];
const OPTIONS = META?.options ?? [];

export function StepUpPolicyScreen() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const q = useEffectiveSettings("platform");
  const mayChange = canDo(useSupportSession().data?.capabilities, "platformSettings");
  const save = useSaveSetting();
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [confirming, setConfirming] = useState(false);

  const meta = META;
  const options = OPTIONS;
  const entry = q.data?.entries.find((e) => e.key === STEP_UP_ACTIONS_KEY);
  const saved = useMemo(() => asksOf(entry?.value, OPTIONS), [entry?.value]);
  const current = draft ?? saved;
  const change = changeOf(saved, current, options);
  const count = changeCount(change);
  // The server's answer decides whether the value may be changed; the roster role only hides.
  const canEdit = mayChange && entry?.editable === true;

  const nameOf = (id: string) => {
    const o = options.find((x) => x.id === id);
    return o ? t.dynamic(o.i18n, id) : id;
  };
  const names = (ids: readonly string[]) => listJoin(ids.map(nameOf), locale);

  const closeDialog = () => {
    save.reset();
    setConfirming(false);
  };

  const confirm = (reason: string) => {
    if (!meta || !entry || count === 0) return;
    save.mutate(
      {
        scope: "platform",
        key: meta.key,
        value: valueOf(current, options),
        expectedVersion: entry.rowVersion,
        reason,
      },
      {
        onSuccess: () => {
          toast.success(t("ops.stepUp.saved"));
          setDraft(null);
          setConfirming(false);
          void qc.invalidateQueries({ queryKey: supportKeys.operatorChangeHistory });
        },
        // `aborted`: someone changed the policy first; read it again (the draft stays).
        onError: (e) => {
          if (isApiError(e) && e.code === "aborted") void q.refetch();
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.stepUpPolicy")}
        title={t("ops.nav.stepUpPolicy")}
      />
      {!mayChange ? <StatusNote status="default" title={t("ops.stepUp.needsRole")} /> : null}
      <Section title={t("ops.stepUp.always.title")}>
        <p className="max-w-prose text-sm text-muted">{t("ops.stepUp.always.note")}</p>
        <ul className="divide-y divide-separator">
          {STEP_UP_ALWAYS.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 basis-64 space-y-1">
                <p className="font-medium">{t.dynamic(`ops.stepUp.always.${a.id}`, a.id)}</p>
                <p className="max-w-prose text-sm text-muted">
                  {t.dynamic(`ops.stepUp.always.${a.id}.desc`, "")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Chip size="sm" variant="soft">
                  <Chip.Label>
                    {t("ops.stepUp.role", {
                      role: t.dynamic(`ops.operators.cap.${a.capability}`, a.capability),
                    })}
                  </Chip.Label>
                </Chip>
                <Chip color="accent" size="sm" variant="soft">
                  <Chip.Label>{t("ops.stepUp.always.badge")}</Chip.Label>
                </Chip>
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        actions={
          canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              {count > 0 ? (
                <span aria-live="polite" className="text-xs text-muted">
                  {t("ops.stepUp.unsaved", { count })}
                </span>
              ) : null}
              <Button
                isDisabled={count === 0}
                size="sm"
                variant="ghost"
                onPress={() => setDraft(null)}
              >
                {t("ops.stepUp.discard")}
              </Button>
              <Button isDisabled={count === 0} size="sm" onPress={() => setConfirming(true)}>
                {t("ops.stepUp.save")}
              </Button>
            </div>
          ) : null
        }
        title={t("ops.stepUp.optional.title")}
      >
        <p className="max-w-prose text-sm text-muted">{t("ops.stepUp.optional.note")}</p>
        {q.isPending ? (
          <Loading rows={3} />
        ) : q.isError ? (
          <LoadError size="sm" onRetry={() => void q.refetch()} />
        ) : !meta || !entry ? (
          <Empty>{t("ops.stepUp.unavailable")}</Empty>
        ) : (
          <ul className="divide-y divide-separator">
            {options.map((o) => {
              const name = t.dynamic(o.i18n, o.id);
              const on = current.has(o.id);
              const changed = on !== saved.has(o.id);
              return (
                <li
                  key={o.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                  id={`step-up-${o.id}`}
                >
                  <div className="min-w-0 flex-1 basis-64 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{name}</p>
                      {changed ? (
                        <Chip color="warning" size="sm" variant="soft">
                          <Chip.Label>{t("ops.stepUp.notSaved")}</Chip.Label>
                        </Chip>
                      ) : null}
                    </div>
                    <p className="max-w-prose text-sm text-muted">
                      {t.dynamic(`ops.stepUp.action.${o.id}.desc`, "")}
                    </p>
                  </div>
                  <Switch
                    aria-label={t("ops.stepUp.toggle", { name })}
                    isDisabled={!canEdit || save.isPending}
                    isSelected={on}
                    size="sm"
                    onChange={(next) => setDraft(toggled(current, o.id, next))}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      <Label className="text-sm">
                        {on ? t("ops.stepUp.asks") : t("ops.stepUp.doesNotAsk")}
                      </Label>
                    </Switch.Content>
                  </Switch>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <ReasonDialog
        body={t("ops.stepUp.dialog.body")}
        canConfirm={count > 0}
        confirmLabel={t("ops.stepUp.save")}
        danger={weakens(change)}
        error={save.error}
        isOpen={confirming}
        isPending={save.isPending}
        title={t("ops.stepUp.dialog.title")}
        onClose={closeDialog}
        onConfirm={confirm}
      >
        {weakens(change) ? (
          <StatusNote status="warning" title={t("ops.stepUp.dialog.weaker")} />
        ) : null}
        {change.added.length > 0 ? (
          <p className="text-sm">{t("ops.stepUp.dialog.added", { list: names(change.added) })}</p>
        ) : null}
        {change.removed.length > 0 ? (
          <p className="text-sm">
            {t("ops.stepUp.dialog.removed", { list: names(change.removed) })}
          </p>
        ) : null}
      </ReasonDialog>
    </div>
  );
}
