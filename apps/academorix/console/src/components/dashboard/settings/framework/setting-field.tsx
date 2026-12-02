import { formatDate } from "@/components/dashboard/format";
import {
  isApiError,
  type EffectiveSettingEntry,
  type SettingFormMeta,
  type SettingsScopeOption,
  type SettingsScopeSelector,
} from "@academorix/api";
import { useTrack } from "@academorix/analytics/react";
import { useResetSetting, useSaveSetting } from "@academorix/api/react";
import { CircleCheck, Eye, Lock, Pencil, Star } from "@gravity-ui/icons";
import { Button, Checkbox, Chip } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { lazy, Suspense, useState } from "react";

import { PasswordField } from "@/components/password-field/password-field";
import { SettingSwitch } from "@/components/platform/setting-switch";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { useI18n } from "@/components/i18n/i18n";
import { useMarkFallback } from "@academorix/i18n/react";

import { ConfirmDialog, Field, type FieldValue, type FormField } from "../../crud";
import { LabelAdornment } from "../../help/field-help";
import { biggerUnit, FieldInfo, rangeText } from "./field-info";
import { canReset, kindOf, lowerScopes } from "./model";
import { overrideMode } from "./override";
import { rowStates, type RowStateIcon } from "./row-states";

// The Arrange screen (R1-24) is the custom page of `appearance.layout`; its own chunk (drag and drop).
const ArrangeScreen = lazy(() =>
  import("@/components/platform/shell/arrange").then((m) => ({ default: m.ArrangeScreen })),
);

/*
 * One setting at one scope (spec 049, Requirement 8): the control from its Form Metadata,
 * the Inherited / Overridden badge, the lock naming the locking scope, "Reset to inherited"
 * with the inherited value, the enforce confirmation, and the write-only secret field.
 * Whether the caller may edit comes from the server (`editable`) — never recomputed here.
 * The parent keys this component by the set version, so a fresh value remounts the draft.
 *
 * Row 20.25: at a lower scope (a node, Me) an inherited value shows read-only with one
 * **Override** switch. Switching it on unlocks the control (Save stores the override here);
 * switching it off on a stored override resets to the inherited value.
 */

export type Translate = (key: string, fallback?: string) => string;

export function display(meta: SettingFormMeta, value: unknown, tr: Translate): string {
  if (value === null || value === undefined || value === "") return tr("settings.fw.value.none");
  if (typeof value === "boolean")
    return tr(value ? "settings.fw.value.on" : "settings.fw.value.off");
  const opt = (id: string) => {
    const o = meta.options.find((x) => x.id === id);
    return o ? tr(o.i18n, id) : id;
  };
  if (Array.isArray(value))
    return value.length
      ? value.map((v) => opt(String(v))).join(", ")
      : tr("settings.fw.value.none");
  if (meta.options.length) return opt(String(value));
  if (meta.unit) return `${String(value)} ${tr(meta.unit)}`;
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function formField(meta: SettingFormMeta, tr: Translate): FormField | null {
  const base = {
    name: meta.key,
    label: tr(meta.label),
    ...(meta.description ? { description: tr(meta.description) } : {}),
  };
  const options = meta.options.map((o) => ({ id: o.id, label: tr(o.i18n, o.id) }));
  switch (meta.control) {
    case "switch":
      return { ...base, kind: "switch" };
    case "select":
      return { ...base, kind: "select", options };
    case "multiselect":
      return { ...base, kind: "multiselect", options };
    case "number":
    case "duration":
      return {
        ...base,
        kind: "number",
        ...(meta.min !== null ? { min: meta.min } : {}),
        ...(meta.max !== null ? { max: meta.max } : {}),
      };
    case "textarea":
      return { ...base, kind: "textarea" };
    case "text":
    case "time":
      return { ...base, kind: "text" };
    default:
      return null;
  }
}

const STATE_ICON: Record<RowStateIcon, typeof Lock> = {
  lock: Lock,
  pencil: Pencil,
  eye: Eye,
  star: Star,
  circleCheck: CircleCheck,
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function SettingField({
  meta,
  entry,
  scope,
  scopes,
  sourceLabel,
}: {
  meta: SettingFormMeta;
  entry: EffectiveSettingEntry;
  scope: SettingsScopeSelector;
  scopes: readonly SettingsScopeOption[];
  sourceLabel: (source: string, ref: string | null) => string;
}) {
  const { t } = useI18n();
  // ACA-3020: a setting's name or description in the approved English (legal-fallback.keys) is
  // marked lang="en" dir="ltr" where the row draws it as a node (the switch row).
  const mark = useMarkFallback();
  const shellV2 = useShellV2();
  const tr: Translate = (key, fallback) => t.dynamic(key, fallback ?? key);
  const save = useSaveSetting();
  const reset = useResetSetting();
  const track = useTrack();
  const kind = kindOf(scope);
  const [draft, setDraft] = useState<unknown>(entry.value);
  const [enforce, setEnforce] = useState(entry.enforced);
  const [confirming, setConfirming] = useState(false);
  const [secret, setSecret] = useState("");
  const override = overrideMode(entry, kind, meta);
  const [overriding, setOverriding] = useState(override === "on");
  const held = override !== "none" && !overriding;

  const dirty = !same(draft, entry.value) || enforce !== entry.enforced;
  const busy = save.isPending || reset.isPending;
  const lockable = meta.lockable && kind !== "user" && entry.editable;
  const base = formField(meta, tr);
  // #40: a number names its unit and limits under the field ("1–720 hours").
  const range = rangeText(meta, (key, values) => t.dynamic(key, key, values));
  const field =
    base && base.kind === "number" && range
      ? { ...base, description: [base.description, range].filter(Boolean).join(" · ") }
      : base;
  const bigger = biggerUnit(meta.unit, draft);

  const fail = (e: unknown) =>
    notify.danger(isApiError(e) ? e.message : tr("settings.fw.loadError"));
  const tracked = (isReset: boolean, enforced: boolean) =>
    track("settings_changed", {
      key: meta.key,
      scope_kind: kind,
      enforced,
      reset: isReset,
      surface: "console",
    });

  const doSave = (value: unknown, enforced: boolean) =>
    save.mutate(
      { scope, key: meta.key, value, enforced, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => {
          tracked(false, enforced);
          notify.success(tr("settings.fw.saved"));
          setSecret("");
        },
        onError: fail,
      },
    );
  const toggleOverride = (on: boolean) => {
    setOverriding(on);
    if (on) return;
    setDraft(entry.value);
    // A value stored here goes; an override only being drafted is simply dropped.
    if (override === "on") doReset();
  };
  const doReset = () =>
    reset.mutate(
      { scope, key: meta.key, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => {
          tracked(true, false);
          notify.success(tr("settings.fw.resetDone"));
        },
        onError: fail,
      },
    );

  const lower = lowerScopes(scope, scopes);
  const lowerNames = lower.length
    ? lower
        .map((s) => (s.kind === "user" ? tr("settings.fw.enforce.everyLower") : (s.name ?? "")))
        .filter(Boolean)
        .join(", ")
    : tr("settings.fw.enforce.everyLower");

  // R1-25: four phrases for where a value comes from, each with an icon and a word.
  const states = rowStates({
    entry,
    meta,
    kind,
    branchCount: lower.filter((o) => o.kind === "node").length,
    sourceName: sourceLabel(entry.source, entry.sourceRef),
  });

  return (
    <div className="space-y-2 py-3" id={`setting-${meta.key}`} tabIndex={-1}>
      {states.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {states.map((st) => {
            const Icon = STATE_ICON[st.icon];
            return (
              <Chip
                color={st.tone === "default" ? "default" : st.tone}
                key={st.id}
                size="sm"
                variant="soft"
              >
                <Icon aria-hidden className="size-3" />
                <Chip.Label>{t.dynamic(st.key, st.key, st.values)}</Chip.Label>
              </Chip>
            );
          })}
        </div>
      ) : null}

      <LabelAdornment
        adornment={
          <FieldInfo
            defaultText={
              meta.sensitivity === "secret" ? undefined : display(meta, meta.default, tr)
            }
            explain={{
              source: sourceLabel(entry.source, entry.sourceRef),
              editable: entry.editable,
              lockedBy: entry.locked ? sourceLabel(entry.locked.scope, entry.locked.ref) : null,
              planBlocked: entry.planBlocked,
            }}
            meta={meta}
          />
        }
      >
        {meta.sensitivity === "secret" ? (
          <div className="space-y-2">
            <p className="font-medium" data-field-label>
              {mark(meta.label, tr(meta.label))}
            </p>
            <p className="type-small text-muted">
              {entry.secret?.set && entry.secret.setAt
                ? t("settings.fw.secret.set", {
                    date: formatDate(entry.secret.setAt),
                  })
                : t("settings.fw.secret.notSet")}
            </p>
            {entry.editable ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <PasswordField
                    autoComplete="new-password"
                    label={tr(meta.label)}
                    name={meta.key}
                    value={secret}
                    onChange={setSecret}
                  />
                </div>
                <Button
                  isDisabled={!secret.trim() || busy}
                  size="sm"
                  onPress={() => doSave(secret, false)}
                >
                  {t("settings.fw.secret.replace")}
                </Button>
                {entry.secret?.set ? (
                  <Button isDisabled={busy} size="sm" variant="ghost" onPress={doReset}>
                    {t("settings.fw.secret.clear")}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : field && !meta.customPage ? (
          <fieldset disabled={!entry.editable || busy || held}>
            {/* On / off: the one settings-row switch (ACA-2371), like Your settings. */}
            {field.kind === "switch" ? (
              <SettingSwitch
                description={
                  meta.description && field.description
                    ? mark(meta.description, field.description)
                    : field.description
                }
                isDisabled={!entry.editable || busy || held}
                isSelected={draft === true}
                label={mark(meta.label, field.label)}
                name={field.name}
                onChange={(on) => setDraft(on)}
              />
            ) : (
              <Field
                field={field}
                // ACA-3020: the setting's name and help drawn in the approved English are marked
                // where they show (a legal or consent setting in Urdu); accessible names stay plain.
                text={(text, part) =>
                  part === "label"
                    ? mark(meta.label, text)
                    : meta.description
                      ? mark(meta.description, text)
                      : text
                }
                value={(draft ?? null) as FieldValue}
                onBlur={() => undefined}
                onChange={(v) =>
                  setDraft(meta.control === "number" && typeof v === "string" ? Number(v) : v)
                }
              />
            )}
            {bigger ? (
              <p className="type-small mt-1 text-muted">
                {t.dynamic(bigger.key, bigger.key, { count: bigger.count })}
              </p>
            ) : null}
          </fieldset>
        ) : meta.customPage === "arrange" && shellV2 ? (
          <div>
            <p className="font-medium" data-field-label>
              {mark(meta.label, tr(meta.label))}
            </p>
            <Suspense fallback={null}>
              <ArrangeScreen />
            </Suspense>
          </div>
        ) : (
          <div>
            <p className="font-medium" data-field-label>
              {mark(meta.label, tr(meta.label))}
            </p>
            <p className="type-small text-muted">
              {display(meta, entry.value, tr)} · {t("settings.fw.customPage")}
            </p>
          </div>
        )}
      </LabelAdornment>

      {entry.editable && meta.sensitivity !== "secret" && !meta.customPage ? (
        <div className="flex flex-wrap items-center gap-3">
          {override !== "none" ? (
            <SettingSwitch
              className="basis-full"
              isDisabled={busy}
              isSelected={overriding}
              label={t("settings.fw.overrideDefault")}
              onChange={toggleOverride}
            />
          ) : null}
          {lockable ? (
            <Checkbox isSelected={enforce} variant="secondary" onChange={setEnforce}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="type-small">{t("settings.fw.enforce")}</span>
              </Checkbox.Content>
            </Checkbox>
          ) : null}
          <span className="flex-1" />
          {canReset(entry) ? (
            <Button isDisabled={busy} size="sm" variant="ghost" onPress={doReset}>
              {t("settings.fw.reset")}
            </Button>
          ) : null}
          {dirty && !held ? (
            <Button
              isPending={save.isPending}
              size="sm"
              onPress={() =>
                enforce && !entry.enforced ? setConfirming(true) : doSave(draft, enforce)
              }
            >
              {t("settings.fw.save")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {canReset(entry) && meta.sensitivity !== "secret" ? (
        <p className="type-caption text-muted">
          {t("settings.fw.resetHint", { value: display(meta, entry.inherited, tr) })}
        </p>
      ) : null}

      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("settings.fw.enforce.title"),
          body: t("settings.fw.enforce.body", { scopes: lowerNames }),
          confirmLabel: t("settings.fw.enforce.confirm"),
          tone: "default",
        }}
        onConfirm={() => doSave(draft, true)}
        onOpenChange={setConfirming}
      />
    </div>
  );
}
