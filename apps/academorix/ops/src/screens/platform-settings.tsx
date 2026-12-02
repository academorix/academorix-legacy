import {
  isApiError,
  SETTINGS_FORM,
  SETTINGS_PAGES,
  type EffectiveSettingEntry,
  type OperatorChange,
  type SettingFormMeta,
  type SettingKey,
} from "@academorix/api";
import {
  supportKeys,
  useEffectiveSettings,
  useOperatorChangeHistory,
  useResetSetting,
  useSaveSetting,
  useSupportSession,
} from "@academorix/api/react";
import { pendingReviewLine } from "@academorix/i18n";
import { useMarkFallback } from "@academorix/i18n/react";
import { Button, Chip, Label, Link, Switch, toast } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { SettingControl } from "@/components/setting-control/setting-control";
import { canDo } from "@/functions/capabilities.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  controlOf,
  displayValue,
  careOf,
  draftProblem,
  filterGroups,
  humanise,
  isEditable,
  legalTextsOf,
  linkOf,
  platformGroups,
  sameValue,
  storedValue,
  valueToSave,
  type SettingGroup,
} from "@/functions/platform-settings.function";
import { readValue } from "@/functions/history.function";
import {
  Empty,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  SearchBox,
  Section,
  StatusNote,
  Trail,
} from "@/components/ui";

/*
 * Platform settings (ACA-1541, move 2): every setting an operator can set at the platform scope,
 * on `PUT /settings/values`. What is drawn for a key — a switch, a number with its unit, a choice,
 * text, a list — comes from its definition (`SETTINGS_FORM`, from `pnpm academorix gen settings`); what it
 * is now, whether it is changed from the default and whether the caller may change it come from
 * the server (`GET /settings/effective?scope=platform`: `value`, `overridden`, `editable`).
 * The code's value stays the default and the fallback: "Reset to default" removes the stored
 * value and the default applies again.
 *
 * Every operator reads the list and the history; changing needs the roster's `platform_config`
 * (the controls are hidden without it, the service refuses anyway), a reason of 10 to 500
 * characters kept in the change history, and a fresh second factor ("Confirm it's you" opens by
 * itself when the service asks). A value someone else changed first answers `aborted`: the
 * list is read again.
 */

type Dialog = {
  meta: SettingFormMeta;
  entry: EffectiveSettingEntry;
  action: "change" | "reset";
  draft: unknown;
  tried: boolean;
};

export function PlatformSettingsScreen() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useEffectiveSettings("platform");
  const mayChange = canDo(useSupportSession().data?.capabilities, "platformSettings");
  const save = useSaveSetting();
  const reset = useResetSetting();
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [history, setHistory] = useState<SettingFormMeta | null>(null);

  const groups = useMemo(() => platformGroups(SETTINGS_FORM, SETTINGS_PAGES), []);
  const total = useMemo(() => groups.reduce((n, g) => n + g.keys.length, 0), [groups]);
  const entries = useMemo(
    () => new Map<string, EffectiveSettingEntry>((q.data?.entries ?? []).map((e) => [e.key, e])),
    [q.data?.entries],
  );

  const nameOf = (m: SettingFormMeta) => t.dynamic(m.label, m.key);
  const words = {
    tr: (key: string, fallback?: string) => t.dynamic(key, fallback ?? key),
    on: t("ops.flags.on"),
    off: t("ops.flags.off"),
    none: t("ops.history.none"),
  };
  const show = (m: SettingFormMeta, v: unknown) => displayValue(m, v, words);

  const shown = filterGroups(groups, query, (m) =>
    [nameOf(m), m.description ? t.dynamic(m.description, "") : ""].join(" "),
  );
  const shownCount = shown.reduce((n, g) => n + g.keys.length, 0);

  const done = (message: string) => {
    toast.success(message);
    setDialog(null);
    // The change history is read fresh after any write (settings-fw refreshes the values).
    void qc.invalidateQueries({ queryKey: supportKeys.operatorChangeHistory });
  };
  // `aborted`: someone changed it first, so what was on screen is stale: read it again, and give the
  // open dialog the fresh entry (the draft stays), or a retry would send the old version again.
  const failed = (e: unknown) => {
    if (!isApiError(e) || e.code !== "aborted") return;
    void q.refetch().then((r) => {
      const fresh = new Map((r.data?.entries ?? []).map((x) => [x.key, x]));
      setDialog((d) => {
        const entry = d ? fresh.get(d.meta.key) : undefined;
        return d && entry ? { ...d, entry } : d;
      });
    });
  };

  const open = (meta: SettingFormMeta, action: Dialog["action"], draft?: unknown) => {
    const entry = entries.get(meta.key);
    if (!entry) return;
    setDialog({ meta, entry, action, draft: draft ?? entry.value, tried: false });
  };

  const problem =
    dialog && dialog.action === "change" ? draftProblem(dialog.meta, dialog.draft) : null;
  const changed = dialog ? !sameValue(dialog.draft, dialog.entry.value) : false;
  const mutation = dialog?.action === "reset" ? reset : save;
  // A module switched off or a security floor changed: a warning in the dialog, danger-tone confirm.
  const care = dialog
    ? careOf(
        dialog.meta,
        dialog.entry.value,
        dialog.action === "reset" ? dialog.entry.inherited : dialog.draft,
      )
    : null;

  const confirm = (reason: string) => {
    if (!dialog) return;
    const { meta, entry } = dialog;
    if (dialog.action === "reset") {
      reset.mutate(
        { scope: "platform", key: meta.key, expectedVersion: entry.rowVersion, reason },
        { onSuccess: () => done(t("ops.settings.resetDone")), onError: failed },
      );
      return;
    }
    if (problem) {
      setDialog({ ...dialog, tried: true });
      return;
    }
    save.mutate(
      {
        scope: "platform",
        key: meta.key,
        value: valueToSave(meta, dialog.draft),
        expectedVersion: entry.rowVersion,
        reason,
      },
      { onSuccess: () => done(t("ops.settings.saved")), onError: failed },
    );
  };

  const closeDialog = () => {
    save.reset();
    reset.reset();
    setDialog(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.platformSettings")}
        title={t("ops.nav.platformSettings")}
      />
      {!mayChange ? <StatusNote status="default" title={t("ops.settings.needsRole")} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBox label={t("ops.settings.search")} value={query} onChange={setQuery} />
        <p aria-live="polite" className="text-xs text-muted">
          {t("ops.settings.count", { shown: shownCount, total })}
        </p>
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : shown.length === 0 ? (
        <Empty>{t("ops.settings.none", { query: query.trim() })}</Empty>
      ) : (
        shown.map((g) => (
          <GroupSection key={g.id} group={g}>
            <ul className="divide-y divide-separator">
              {g.keys.map((m) => {
                const entry = entries.get(m.key);
                return entry ? (
                  <SettingRow
                    key={m.key}
                    entry={entry}
                    mayChange={mayChange}
                    meta={m}
                    name={nameOf(m)}
                    show={show}
                    onChange={(draft) => open(m, "change", draft)}
                    onHistory={() => setHistory(m)}
                    onReset={() => open(m, "reset")}
                  />
                ) : null;
              })}
            </ul>
          </GroupSection>
        ))
      )}
      <RecentChanges name={(key) => nameOfKey(key, nameOf)} show={show} />
      <ReasonDialog
        key={dialog ? `${dialog.meta.key}:${dialog.action}` : "none"}
        body={
          dialog
            ? dialog.action === "reset"
              ? t("ops.settings.dialog.resetBody", {
                  value: show(dialog.meta, dialog.entry.inherited),
                })
              : t("ops.settings.dialog.body")
            : undefined
        }
        canConfirm={dialog?.action === "reset" || changed}
        confirmLabel={dialog?.action === "reset" ? t("ops.settings.reset") : t("ops.settings.save")}
        danger={care !== null}
        error={mutation.error}
        isOpen={dialog !== null}
        isPending={mutation.isPending}
        title={
          dialog
            ? dialog.action === "reset"
              ? t("ops.settings.resetOf", { name: nameOf(dialog.meta) })
              : t("ops.settings.changeOf", { name: nameOf(dialog.meta) })
            : ""
        }
        onClose={closeDialog}
        onConfirm={confirm}
      >
        {care ? (
          <StatusNote
            status="warning"
            title={t(
              care === "module"
                ? "ops.settings.care.module"
                : care === "deletion"
                  ? "ops.settings.care.deletion"
                  : "ops.settings.care.security",
            )}
          />
        ) : null}
        {dialog && dialog.action === "change" ? (
          dialog.meta.control === "switch" ? (
            <p className="text-sm">
              {t("ops.settings.recent.from", {
                before: show(dialog.meta, dialog.entry.value),
                after: show(dialog.meta, dialog.draft),
              })}
            </p>
          ) : (
            <SettingControl
              meta={dialog.meta}
              problem={problem}
              tried={dialog.tried}
              value={dialog.draft}
              onChange={(draft) => setDialog({ ...dialog, draft })}
            />
          )
        ) : null}
      </ReasonDialog>
      <HistoryDrawer
        meta={history}
        name={history ? nameOf(history) : ""}
        show={show}
        onClose={() => setHistory(null)}
      />
    </div>
  );
}

/** A key's name for the history lines; a key this build does not know shows as its code. */
function nameOfKey(key: string, nameOf: (m: SettingFormMeta) => string): string {
  const meta = (SETTINGS_FORM as Record<string, SettingFormMeta | undefined>)[key];
  return meta ? nameOf(meta) : key;
}

function GroupSection({ group, children }: { group: SettingGroup; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <Section title={t.dynamic(`ops.settings.group.${group.id}`, humanise(group.group))}>
      {children}
    </Section>
  );
}

function SettingRow({
  meta,
  entry,
  name,
  mayChange,
  show,
  onChange,
  onReset,
  onHistory,
}: {
  meta: SettingFormMeta;
  entry: EffectiveSettingEntry;
  name: string;
  mayChange: boolean;
  show: (m: SettingFormMeta, v: unknown) => string;
  onChange: (draft?: unknown) => void;
  onReset: () => void;
  onHistory: () => void;
}) {
  const { t } = useI18n();
  const kind = controlOf(meta);
  // The server's answer decides whether this key may be changed; the roster role only hides.
  const canEdit = mayChange && entry.editable && isEditable(kind);
  const description = meta.description ? t.dynamic(meta.description, "") : "";
  // ACA-3020: a legal setting's name and description in the approved English are marked lang="en"
  // dir="ltr" (driven by the key, so a setting text legal-fallback.keys adds is marked with no change).
  const mark = useMarkFallback();
  // ACA-2987: a legal text reads in the approved English until its translation is signed off.
  const pending = pendingReviewLine(t, legalTextsOf(meta));
  const link = linkOf(meta);
  return (
    <li
      className="flex flex-wrap items-start justify-between gap-3 py-3"
      id={`setting-${meta.key}`}
    >
      <div className="min-w-0 flex-1 basis-64 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{mark(meta.label, name)}</p>
          <Chip color={entry.overridden ? "accent" : "default"} size="sm" variant="soft">
            <Chip.Label>
              {entry.overridden ? t("ops.settings.badge.changed") : t("ops.settings.badge.default")}
            </Chip.Label>
          </Chip>
        </div>
        {description ? (
          <p className="max-w-prose text-sm text-muted">
            {mark(meta.description ?? "", description)}
          </p>
        ) : null}
        {pending ? <p className="max-w-prose text-xs text-muted">{pending}</p> : null}
        <code className="block text-xs text-muted" dir="ltr">
          {meta.key}
        </code>
        {kind !== "switch" ? (
          <p className="text-sm">
            <span dir="auto">{show(meta, entry.value)}</span>
          </p>
        ) : null}
        {entry.overridden ? (
          <p className="text-xs text-muted">
            {t("ops.settings.default", { value: show(meta, entry.inherited) })}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {kind === "switch" ? (
          <Switch
            aria-label={t("ops.settings.changeOf", { name })}
            isDisabled={!canEdit}
            isSelected={entry.value === true}
            size="sm"
            onChange={(on) => onChange(on)}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label className="text-sm">
                {entry.value === true ? t("ops.flags.on") : t("ops.flags.off")}
              </Label>
            </Switch.Content>
          </Switch>
        ) : null}
        {canEdit && kind !== "switch" ? (
          <Button
            aria-label={t("ops.settings.changeOf", { name })}
            size="sm"
            variant="secondary"
            onPress={() => onChange()}
          >
            {t("ops.settings.change")}
          </Button>
        ) : null}
        {link ? (
          <Link className="text-sm" href={link}>
            {t("ops.settings.link.open")}
          </Link>
        ) : kind === "readonly" ? (
          <span className="text-xs text-muted">{t("ops.settings.notEditable")}</span>
        ) : null}
        {mayChange && entry.editable && entry.overridden ? (
          <Button
            aria-label={t("ops.settings.resetOf", { name })}
            size="sm"
            variant="ghost"
            onPress={onReset}
          >
            {t("ops.settings.reset")}
          </Button>
        ) : null}
        <Button
          aria-label={t("ops.settings.historyOf", { name })}
          size="sm"
          variant="ghost"
          onPress={onHistory}
        >
          {t("ops.settings.history")}
        </Button>
      </div>
    </li>
  );
}

/** One line of the change history: what changed, from and to, who, when and why. */
function ChangeLine({
  change,
  name,
  meta,
  show,
}: {
  change: OperatorChange;
  name?: string;
  meta: SettingFormMeta | null;
  show: (m: SettingFormMeta, v: unknown) => string;
}) {
  const { t, format } = useI18n();
  const read = (json: string | null) => {
    if (meta) return show(meta, storedValue(json));
    const v = readValue(json);
    return v.kind === "none"
      ? t("ops.history.none")
      : v.kind === "text"
        ? v.text
        : t(v.kind === "on" ? "ops.flags.on" : "ops.flags.off");
  };
  return (
    <>
      {name ? <p className="font-medium">{name}</p> : null}
      <p>
        <span dir="auto">
          {t("ops.settings.recent.from", {
            before: read(change.before),
            after: read(change.after),
          })}
        </span>
      </p>
      <p className="text-xs text-muted">
        <span dir="auto">{change.actorName || "—"}</span>
        {" · "}
        {format.dateTime(change.at)}
      </p>
      {change.reason ? (
        <p className="text-xs text-muted">
          <span dir="auto">{change.reason}</span>
        </p>
      ) : null}
    </>
  );
}

/** The latest platform setting changes, any key: who, what, from and to, when and why. */
function RecentChanges({
  name,
  show,
}: {
  name: (key: string) => string;
  show: (m: SettingFormMeta, v: unknown) => string;
}) {
  const { t } = useI18n();
  const q = useOperatorChangeHistory({ source: "settings", limit: 15 });
  const entries = q.data?.entries ?? [];
  return (
    <Section title={t("ops.settings.recent.title")}>
      {q.isPending ? (
        <Loading rows={3} />
      ) : q.isError ? (
        <LoadError size="sm" onRetry={() => void q.refetch()} />
      ) : entries.length === 0 ? (
        <Empty>{t("ops.settings.recent.empty")}</Empty>
      ) : (
        <Trail
          getKey={(e) => `${e.source}:${e.id}`}
          items={entries}
          label={t("ops.settings.recent.title")}
          render={(e) => (
            <ChangeLine
              change={e}
              meta={metaOf(e.key)}
              name={e.key ? name(e.key) : undefined}
              show={show}
            />
          )}
        />
      )}
    </Section>
  );
}

const metaOf = (key: SettingKey | string | null): SettingFormMeta | null =>
  key ? ((SETTINGS_FORM as Record<string, SettingFormMeta | undefined>)[key] ?? null) : null;

/** One key's whole history, newest first, in a side drawer. */
function HistoryDrawer({
  meta,
  name,
  show,
  onClose,
}: {
  meta: SettingFormMeta | null;
  name: string;
  show: (m: SettingFormMeta, v: unknown) => string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const q = useOperatorChangeHistory(
    { source: "settings", key: meta?.key ?? "", limit: 50 },
    { enabled: meta !== null },
  );
  const entries = q.data?.entries ?? [];
  return (
    <DetailDrawer
      eyebrow={meta?.key}
      isOpen={meta !== null}
      title={t("ops.settings.historyOf", { name })}
      onClose={onClose}
    >
      {q.isPending ? (
        <Loading rows={3} />
      ) : q.isError ? (
        <LoadError size="sm" onRetry={() => void q.refetch()} />
      ) : entries.length === 0 ? (
        <Empty>{t("ops.settings.history.empty")}</Empty>
      ) : (
        <Trail
          getKey={(e) => `${e.source}:${e.id}`}
          items={entries}
          label={t("ops.settings.historyOf", { name })}
          render={(e) => <ChangeLine change={e} meta={meta} show={show} />}
        />
      )}
    </DetailDrawer>
  );
}
