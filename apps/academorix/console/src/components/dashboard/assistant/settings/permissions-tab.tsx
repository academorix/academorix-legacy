import type {
  AiAcademyFeature,
  AiPermissionGroupId,
  AiPermissionId,
  AiPermissionPreset,
} from "@academorix/domain";
import type { AiPermissionGroup, AiPermissionRow, AiPermissionsView } from "@academorix/api";
import {
  useAcademyAiFeatures,
  useAiPermissions,
  useSetAcademyAiFeatures,
  useSetAiPermissions,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Lock } from "@gravity-ui/icons";
import { Label, SearchField, Switch } from "@heroui/react";
import { useId, useState } from "react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ViewSegment } from "#components/dashboard/layout/view-segment";
import { filterGroups, PRESETS } from "./permissions-model";

/*
 * Sidekick settings → Permissions (plan ai-full-scope §14; Permissions artboard): what Academorix
 * AI may do for me. A preset as a segmented control (Read only / Ask before acting / Custom);
 * Custom turns each row into a switch, with search and a count per group. Rows the academy
 * switched off are locked and say so; the never-list is one line at the end. Every row, count and
 * lock is the server's answer (`GET /assistant/permissions`); this view never decides what the AI
 * may do. Shown only when the server lists the tab (`ai.permissions`).
 *
 * The Academy tab gains `AcademyFeatures`: the academy's ceiling switches (owners / admins; the
 * server refuses anyone else).
 */

const P = "console.assistant.permissions";
const key = (k: string) => `${P}.${k}` as AcademorixMessageKey;

export function PermissionsTab() {
  const t = useT();
  const q = useAiPermissions(true);
  if (q.isError)
    return (
      <p className="type-small text-danger" role="alert">
        {errorSentence(q.error)}
      </p>
    );
  if (!q.data)
    return (
      <p className="type-small text-muted" role="status">
        {t("console.assistant.settings.loading")}
      </p>
    );
  return <PermissionsView view={q.data} />;
}

/** The view for one answer (exported for the component test). */
export function PermissionsView({ view }: { view: AiPermissionsView }) {
  const t = useT();
  const set = useSetAiPermissions();
  const [search, setSearch] = useState("");
  const custom = view.preset === "custom";
  const label = (id: AiPermissionId) => t(key(`perm.${id}`));
  const groups = custom
    ? filterGroups(view.groups, search, (id) => label(id))
    : (view.groups as AiPermissionGroup[]);
  const save = (input: {
    preset: AiPermissionPreset;
    custom?: Partial<Record<AiPermissionId, boolean>>;
  }) =>
    set.mutate(input, {
      onSuccess: () => notify.success(t(key("saved"))),
      onError: (e) => notify.danger(errorSentence(e)),
    });
  return (
    <div className="space-y-5" data-testid="sidekick-permissions">
      <p className="type-small m-0 text-muted">{t(key("intro"))}</p>
      <section className="space-y-2">
        <ViewSegment
          fullWidth
          ariaLabel={t(key("preset"))}
          options={PRESETS.map((p) => ({ id: p, label: t(key(`preset.${p}`)) }))}
          size="sm"
          value={view.preset}
          onChange={(preset) => save({ preset })}
        />
        <p className="type-small m-0 text-muted">{t(key(`preset.${view.preset}.hint`))}</p>
      </section>

      {view.lockedByAcademy > 0 ? (
        <p className="type-small m-0 flex items-center gap-2" role="note">
          <Lock aria-hidden className="size-4 shrink-0 text-muted" />
          {t(key("lockedSummary"), { count: view.lockedByAcademy })}
        </p>
      ) : null}

      {custom ? (
        <SearchField
          className="w-full"
          name="permission-search"
          value={search}
          onChange={setSearch}
        >
          <Label className="sr-only">{t(key("search"))}</Label>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t(key("search"))} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      ) : null}

      {groups.length ? (
        groups.map((g) => (
          <Group
            key={g.id}
            custom={custom}
            group={g}
            label={label}
            onToggle={(id, on) => save({ preset: "custom", custom: { [id]: on } })}
          />
        ))
      ) : (
        <p className="type-small text-muted" role="status">
          {t(key("noMatch"))}
        </p>
      )}

      <p className="type-small m-0 border-t border-separator pt-3 text-muted" role="note">
        {t(key("never"))}
      </p>
    </div>
  );
}

function Group({
  group,
  custom,
  label,
  onToggle,
}: {
  group: AiPermissionGroup;
  custom: boolean;
  label: (id: AiPermissionId) => string;
  onToggle: (id: AiPermissionId, on: boolean) => void;
}) {
  const t = useT();
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="space-y-2"
      data-testid={`permission-group-${group.id}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="type-small m-0 font-semibold" id={id}>
          {t(key(`group.${group.id satisfies AiPermissionGroupId}`))}
        </h3>
        <span className="type-caption text-muted">
          {t(key("count"), { allowed: group.allowed, total: group.total })}
        </span>
      </div>
      <ul className="m-0 list-none space-y-2 p-0">
        {group.permissions.map((p) => (
          <li key={p.id}>
            <Row
              custom={custom}
              label={label(p.id)}
              row={p}
              onToggle={(on) => onToggle(p.id, on)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Row({
  row,
  label,
  custom,
  onToggle,
}: {
  row: AiPermissionRow;
  label: string;
  custom: boolean;
  onToggle: (on: boolean) => void;
}) {
  const t = useT();
  const noteId = useId();
  const locked = row.locked !== null;
  // Colour is never the only signal: the state is also a word.
  const state = locked
    ? t(key("state.locked"))
    : row.allowed
      ? t(key("state.on"))
      : t(key("state.off"));
  const notes = [row.kind === "act" ? t(key("approval")) : null, locked ? t(key("locked")) : null]
    .filter((x): x is string => !!x)
    .join(" · ");
  return (
    <div
      className="flex min-h-11 items-start gap-3 sm:min-h-9"
      data-testid={`permission-${row.id}`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <Switch
          aria-describedby={notes ? noteId : undefined}
          isDisabled={!custom || locked}
          isSelected={locked ? false : custom ? row.chosen : row.allowed}
          onChange={onToggle}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className="type-small">{label}</Label>
          </Switch.Content>
        </Switch>
        {notes ? (
          <p className="type-caption m-0 ps-12 text-muted" id={noteId}>
            {notes}
          </p>
        ) : null}
      </div>
      <span className="type-caption flex shrink-0 items-center gap-1 text-muted">
        {locked ? <Lock aria-hidden className="size-3" /> : null}
        {state}
      </span>
    </div>
  );
}

// --- the academy's ceiling (Academy tab) ---------------------------------------------------------

const FEATURES: readonly AiAcademyFeature[] = [
  "chat",
  "familyBilling",
  "studio",
  "scheduledBriefs",
  "webSearch",
  "uiTools",
  "guides",
];

/** Owners / admins: which areas of Academorix AI are on for everyone in the academy. */
export function AcademyFeatures() {
  const t = useT();
  const q = useAcademyAiFeatures(true);
  const set = useSetAcademyAiFeatures();
  if (!q.data) return null;
  const f = q.data.features;
  return (
    <section
      aria-labelledby="sidekick-academy-features"
      className="space-y-3 rounded-surface border border-separator px-4 py-3"
      data-testid="sidekick-academy-features"
    >
      <h3 className="type-small m-0 font-semibold" id="sidekick-academy-features">
        {t(key("academy.heading"))}
      </h3>
      <p className="type-small m-0 text-muted">{t(key("academy.hint"))}</p>
      {FEATURES.map((k) => (
        <Switch
          key={k}
          isSelected={f[k]}
          onChange={(on) =>
            set.mutate(
              { features: { [k]: on } },
              {
                onSuccess: () => notify.success(t(key("saved"))),
                onError: (e) => notify.danger(errorSentence(e)),
              },
            )
          }
        >
          <Switch.Content className="min-h-11 sm:min-h-8">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t(key(`academy.feature.${k}`))}</Label>
          </Switch.Content>
        </Switch>
      ))}
    </section>
  );
}
