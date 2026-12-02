import type { AiOwnKeysView, AiProviderStatusKind } from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CircleXmark,
  Clock,
  Key,
  Lock,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Description, InputGroup, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { useErrorText, useFormatDateTime } from "../marketing/shared";
import { ToneChip } from "../tone-chip";
import { SettingsCard } from "./kit";
import {
  isStaleOwnKey,
  ownKeyCanSave,
  ownKeyChoice,
  ownKeyRows,
  ownKeyStatusKey,
  ownKeyStatusTone,
  type OwnKeyModelRow,
} from "./ai-own-key-model";

/*
 * Settings → AI, "your own key" (shared ticket `shared--ai-provider-screens-api`, section B and the
 * server's reply F; the pattern is the SMS credentials card, `connectors/sms-page.tsx`). An academy
 * may bring its own key for a provider Ops allows. The key is write-only: the field takes a new one,
 * the card never shows a stored one, only "Set on <date> by <name>", and Replace / Test / Remove. The
 * card is presentational: the view and the four callbacks come in as props; the hooks
 * (`useAiOwnKeys`, `useSetAiOwnKey`, `useRemoveAiOwnKey`, `useTestAiOwnKey`) are wired when the
 * endpoints exist. The providers and models are the view's, never written here. With its own key the
 * academy is billed by its provider (one line says so).
 */

export interface AiOwnKeyCardProps {
  view: AiOwnKeysView;
  /** Sends a new key for a provider (write-only); the server's refusal is thrown. */
  onSetKey: (provider: string, apiKey: string) => Promise<unknown>;
  /** Deletes the academy's key for a provider; the platform's key is used again. */
  onRemoveKey: (provider: string) => Promise<unknown>;
  /** One real minimal call on the academy's key (a few tokens, never credits). */
  onTestKey: (provider: string) => Promise<{ status: AiProviderStatusKind; message: string }>;
  /** Reads the view again (after a stale write, `aborted`). */
  onReload: () => void;
}

const STATUS_ICON = {
  ready: CircleCheck,
  key_rejected: CircleXmark,
  no_credit: CircleXmark,
  model_unavailable: CircleXmark,
  not_checked: Clock,
  not_configured: Key,
} as const;

export function AiOwnKeyCard(props: AiOwnKeyCardProps) {
  const t = useT();
  const { view } = props;
  const rows = ownKeyRows(view);
  const choice = ownKeyChoice(view);
  const [stale, setStale] = useState(false);
  return (
    <SettingsCard helper={t("console.ai.key.helper")} title={t("console.ai.key.title")}>
      <div className="space-y-4">
        {stale ? (
          <Notice kind="warning" role="alert">
            <span className="flex flex-wrap items-center gap-3">
              {t("console.ai.key.aborted")}
              <Button size="sm" variant="secondary" onPress={props.onReload}>
                {t("console.ai.key.reload")}
              </Button>
            </span>
          </Notice>
        ) : null}
        {view.canEdit ? null : (
          <p className="type-small flex items-center gap-1.5 text-muted">
            <Lock aria-hidden className="size-3.5 shrink-0" />
            {t("console.ai.key.readOnly")}
          </p>
        )}
        <p className="type-small text-muted">{t("console.ai.key.billing")}</p>
        <p className="type-small">
          {t("console.ai.key.choice", {
            choice: choice.kind === "default" ? t("console.ai.key.choiceDefault") : choice.label,
          })}
        </p>
        {rows.length === 0 ? (
          <p className="type-small text-muted">{t("console.ai.key.none")}</p>
        ) : (
          rows.map((row) => (
            <ProviderKey
              key={row.id}
              row={row}
              onSetKey={props.onSetKey}
              onRemoveKey={props.onRemoveKey}
              onTestKey={props.onTestKey}
              onStale={() => setStale(true)}
            />
          ))
        )}
      </div>
    </SettingsCard>
  );
}

function StatusChip({ status }: { status: AiProviderStatusKind }) {
  const t = useT();
  return (
    <ToneChip
      icon={STATUS_ICON[status]}
      label={t(ownKeyStatusKey(status))}
      tone={ownKeyStatusTone(status)}
    />
  );
}

function ProviderKey({
  row,
  onSetKey,
  onRemoveKey,
  onTestKey,
  onStale,
}: Pick<AiOwnKeyCardProps, "onSetKey" | "onRemoveKey" | "onTestKey"> & {
  row: OwnKeyModelRow;
  onStale: () => void;
}) {
  const t = useT();
  const when = useFormatDateTime();
  const errorText = useErrorText();
  // Write-only: a typed key lives in this form until it is sent, then it is cleared.
  const [typed, setTyped] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState<{ status: AiProviderStatusKind; message: string } | null>(
    null,
  );
  const [confirmRemove, setConfirmRemove] = useState(false);
  const can = (a: OwnKeyModelRow["actions"][number]) => row.actions.includes(a);
  const fieldShown = can("set") || (can("replace") && replacing);

  const fail = (e: unknown, title: string) => {
    if (isStaleOwnKey(e)) onStale();
    else notify.danger(title, { description: errorText(e) });
  };
  const save = async () => {
    if (!ownKeyCanSave(typed, saving)) return;
    setSaving(true);
    try {
      await onSetKey(row.id, typed.trim());
      setTyped("");
      setReplacing(false);
      setTested(null);
      notify.success(t("console.ai.key.saved"));
    } catch (e) {
      fail(e, t("console.ai.key.saveFailed"));
    } finally {
      setSaving(false);
    }
  };
  const test = async () => {
    setTesting(true);
    setTested(null);
    try {
      setTested(await onTestKey(row.id));
    } catch (e) {
      fail(e, t("console.ai.key.testFailed"));
    } finally {
      setTesting(false);
    }
  };
  const remove = async () => {
    try {
      await onRemoveKey(row.id);
      setTested(null);
      notify.success(t("console.ai.key.removed"));
    } catch (e) {
      fail(e, t("console.ai.key.removeFailed"));
    }
  };

  return (
    <section
      aria-label={row.label}
      className="space-y-3 rounded-surface border border-separator p-3"
      data-testid={`ai-own-key-${row.id}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold">
          <Key aria-hidden className="size-4" />
          {row.label}
        </h3>
        <StatusChip status={row.status} />
      </div>

      {row.models.length > 0 ? (
        <ul aria-label={t("console.ai.key.models")} className="space-y-1">
          {row.models.map((m) => (
            <li key={m.id} className="type-small flex flex-wrap items-start gap-x-2 gap-y-0.5">
              <span className={m.selectable ? "" : "text-muted"}>{m.label}</span>
              {m.selectable ? (
                <span className="flex items-center gap-1 text-success">
                  <CircleCheck aria-hidden className="size-3.5 shrink-0" />
                  {t("console.ai.key.modelAvailable")}
                </span>
              ) : (
                <span className="flex items-start gap-1 text-muted">
                  <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {t("console.ai.key.modelNotYet")}
                    {m.reasonText ? ` · ${m.reasonText}` : ""}
                  </span>
                </span>
              )}
              {m.notes.includes("not_named_in_addendum") ? (
                <span className="text-muted">· {t("console.ai.key.noteAddendum")}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {row.set ? (
        <p className="type-small">
          {t("console.ai.key.setOn", {
            time: row.setAt ? when(row.setAt) : "—",
            name: row.setByName ?? "—",
          })}
        </p>
      ) : (
        <p className="type-small text-muted">{t("console.ai.key.notSet")}</p>
      )}

      {fieldShown ? (
        <form
          autoComplete="off"
          className="space-y-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {/* The key and its flat partner share one box (L18). */}
          <TextField fullWidth type="password" value={typed} onChange={setTyped}>
            <Label>{t("console.ai.key.field", { provider: row.label })}</Label>
            <InputGroup fullWidth>
              <InputGroup.Input
                autoCapitalize="off"
                autoComplete="new-password"
                autoCorrect="off"
                dir="ltr"
                spellCheck={false}
              />
              <InputGroup.Suffix>
                <Button
                  isDisabled={!ownKeyCanSave(typed, saving)}
                  isPending={saving}
                  size="sm"
                  type="submit"
                  variant="ghost"
                >
                  {t("console.ai.key.save")}
                </Button>
              </InputGroup.Suffix>
            </InputGroup>
            <Description>{t("console.ai.key.fieldHint")}</Description>
          </TextField>
          {replacing ? (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="secondary"
                onPress={() => {
                  setTyped("");
                  setReplacing(false);
                }}
              >
                {t("console.ai.key.cancel")}
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}

      {can("test") || (can("replace") && !replacing) || can("remove") ? (
        <div className="flex flex-wrap items-center gap-2">
          {can("test") ? (
            <Button isPending={testing} size="sm" variant="secondary" onPress={() => void test()}>
              {t("console.ai.key.test")}
            </Button>
          ) : null}
          {can("replace") && !replacing ? (
            <Button size="sm" variant="secondary" onPress={() => setReplacing(true)}>
              {t("console.ai.key.replace")}
            </Button>
          ) : null}
          {can("remove") ? (
            <Button size="sm" variant="danger-soft" onPress={() => setConfirmRemove(true)}>
              <TrashBin aria-hidden className="size-3.5" />
              {t("console.ai.key.remove")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {can("test") ? <p className="type-small text-muted">{t("console.ai.key.testHint")}</p> : null}
      {tested ? (
        <p aria-live="polite" className="type-small flex flex-wrap items-center gap-2">
          <StatusChip status={tested.status} />
          {tested.message}
        </p>
      ) : null}

      <ConfirmDialog
        isOpen={confirmRemove}
        spec={{
          title: t("console.ai.key.removeTitle", { provider: row.label }),
          body: t("console.ai.key.removeBody"),
          confirmLabel: t("console.ai.key.remove"),
          tone: "danger",
        }}
        onConfirm={remove}
        onOpenChange={setConfirmRemove}
      />
    </section>
  );
}
