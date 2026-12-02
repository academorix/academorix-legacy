import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { CONSOLE_TOPBAR_MAX, type ConsoleLayoutValue } from "@academorix/domain";
import { Button, Label, Radio, RadioGroup, Switch } from "@heroui/react";
import { useMemo, useState } from "react";

import { navItemById } from "@/components/dashboard/nav";
import { useCanOpen } from "@/functions/access.function";
import { useLabel, useT } from "@/components/i18n/i18n";

import { EmptyState } from "../../empty-state";
import { notify } from "../../notify";
import { useConsoleLayout } from "../rail/layout-data";
import {
  arrangeRows,
  layoutFromRows,
  movePage,
  moveSection,
  moveTopbar,
  setPageShown,
  toggleTopbar,
  type ArrangeSection,
} from "../rail/layout-model";
import { buildRail } from "../rail/rail-model";

import { SortableList } from "./sortable-list";

/*
 * Arrange (R1-24; plan decisions 22 and 29): the person's own rail and top bar. Sections and pages are
 * dragged (or moved with the keyboard) inside their own label and section; a switch hides a page
 * (Home, Activity and Data and privacy say why theirs is off-limits); the top bar holds at most six
 * places. Every change saves at once and can be undone. Owners and admins may also save the layout as
 * the default for a role (the server decides who may). Mounted by the settings page "arrange".
 */

interface Draft {
  rows: ArrangeSection[];
  topbar: string[];
}

export default function ArrangeScreen({
  initialRole,
}: {
  /** The role whose default is picked first (Settings › Layout's role rows); else the caller's. */
  initialRole?: string;
} = {}) {
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();
  const data = useConsoleLayout();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [roleFor, setRoleFor] = useState<string>(initialRole ?? data.role ?? "owner");

  const rail = useMemo(() => buildRail({ canOpen }), [canOpen]);
  const saved: Draft = useMemo(
    () => ({
      rows: arrangeRows(rail, data.layout),
      // The saved places the person may still open.
      topbar: (data.layout?.topbar ?? []).filter((id) => {
        const item = navItemById(id);
        return item !== undefined && canOpen(item.href);
      }),
    }),
    [rail, data.layout, canOpen],
  );
  const current = draft ?? saved;
  const full = current.topbar.length >= CONSOLE_TOPBAR_MAX;

  const pageName = (id: string) => {
    const item = navItemById(id);
    return item ? label("nav.item", id, item.label) : id;
  };
  const sectionName = (id: string) => t.dynamic(`nav.section.${id}`, id);

  const undoTo = (previous: ConsoleLayoutValue | null) => async () => {
    try {
      await (previous ? data.saveMine(previous) : data.clearMine());
    } catch (e) {
      notify.apiError(e);
    }
  };

  /** Show the change at once, save it, and offer Undo; a failed save puts the saved layout back. */
  const commit = (next: Draft) => {
    setDraft(next);
    const previous = data.own;
    data
      .saveMine(layoutFromRows(next.rows, next.topbar, data.own?.settings ?? []))
      .then(() =>
        notify.success(t("console.arrange.saved"), {
          undo: { label: t("console.arrange.undoA11y"), onUndo: () => void undoTo(previous)() },
        }),
      )
      .catch((e: unknown) => notify.apiError(e))
      .finally(() => setDraft(null));
  };

  const reset = () => {
    const previous = data.own;
    setDraft(null);
    data
      .clearMine()
      .then(() =>
        notify.success(t("console.arrange.resetDone"), {
          undo: { label: t("console.arrange.undoA11y"), onUndo: () => void undoTo(previous)() },
        }),
      )
      .catch((e: unknown) => notify.apiError(e));
  };

  const saveDefault = () => {
    const before = data.defaults;
    const next = {
      v: 1 as const,
      roles: {
        ...before.roles,
        [roleFor]: layoutFromRows(current.rows, current.topbar, data.layout?.settings ?? []),
      },
    };
    const role = t.dynamic(`console.shell.role.${roleFor}`, roleFor);
    data
      .writeDefaults(next)
      .then(() =>
        notify.success(t("console.arrange.defaultSaved", { role }), {
          undo: {
            label: t("console.arrange.undoDefaultA11y", { role }),
            onUndo: () => void data.writeDefaults(before).catch((e: unknown) => notify.apiError(e)),
          },
        }),
      )
      .catch((e: unknown) => notify.apiError(e));
  };

  if (current.rows.length === 0)
    return (
      <EmptyState title={t("console.arrange.empty.title")} why={t("console.arrange.empty.why")} />
    );

  const inTopbar = new Set(current.topbar);

  const pageRow = (page: ArrangeSection["pages"][number]) => {
    const name = pageName(page.id);
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1">
        <span className="min-w-0 flex-1 truncate type-small">{name}</span>
        {page.locked ? (
          <span className="type-small text-muted">{t("console.arrange.alwaysShown")}</span>
        ) : !page.shown ? (
          <span className="type-small text-muted">{t("console.arrange.hiddenTag")}</span>
        ) : null}
        <Switch
          aria-label={t("console.arrange.showPage", { name })}
          isDisabled={page.locked}
          isSelected={page.shown}
          size="sm"
          onChange={(on) => commit({ ...current, rows: setPageShown(current.rows, page.id, on) })}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
        <Switch
          aria-label={t("console.arrange.inTopbar", { name })}
          isDisabled={!inTopbar.has(page.id) && full}
          isSelected={inTopbar.has(page.id)}
          size="sm"
          onChange={() => commit({ ...current, topbar: toggleTopbar(current.topbar, page.id) })}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
      </div>
    );
  };

  const sectionRow = (section: ArrangeSection) => {
    const name = sectionName(section.id);
    return (
      <div className="flex flex-col gap-1 py-1">
        <p className="type-small font-semibold">{name}</p>
        <SortableList
          handleLabel={(page) => t("console.arrange.movePage", { name: page })}
          items={section.pages.map((p) => ({
            id: p.id,
            name: pageName(p.id),
            content: pageRow(p),
          }))}
          label={t("console.arrange.pagesOf", { name })}
          onMove={(id, overId) => commit({ ...current, rows: movePage(current.rows, id, overId) })}
        />
      </div>
    );
  };

  const placeRow = (id: string) => {
    const name = pageName(id);
    return (
      <div className="flex items-center gap-2 py-1">
        <span className="min-w-0 flex-1 truncate type-small">{name}</span>
        <Button
          aria-label={t("console.arrange.removePlace", { name })}
          size="sm"
          variant="ghost"
          onPress={() => commit({ ...current, topbar: toggleTopbar(current.topbar, id) })}
        >
          {t("console.arrange.remove")}
        </Button>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6" data-testid="arrange-screen">
      <p className="type-small text-muted">{t("console.arrange.intro")}</p>

      <section aria-labelledby="arrange-rail" className="flex flex-col gap-2">
        <h3 className="type-label" id="arrange-rail">
          {t("console.arrange.rail")}
        </h3>
        <SortableList
          handleLabel={(name) => t("console.arrange.moveSection", { name })}
          items={current.rows.map((r) => ({
            id: r.id,
            name: sectionName(r.id),
            content: sectionRow(r),
          }))}
          label={t("console.arrange.rail")}
          onMove={(id, overId) =>
            commit({ ...current, rows: moveSection(current.rows, id, overId) })
          }
        />
        <p className="type-small text-muted">{t("console.arrange.switches")}</p>
      </section>

      <section aria-labelledby="arrange-topbar" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="type-label" id="arrange-topbar">
            {t("console.arrange.topbar")}
          </h3>
          <span className="type-small text-muted">
            {t("console.arrange.topbarCount", {
              count: current.topbar.length,
              max: CONSOLE_TOPBAR_MAX,
            })}
          </span>
        </div>
        {current.topbar.length === 0 ? (
          <p className="type-small text-muted">{t("console.arrange.topbarEmpty")}</p>
        ) : (
          <SortableList
            handleLabel={(name) => t("console.arrange.movePlace", { name })}
            items={current.topbar.map((id) => ({ id, name: pageName(id), content: placeRow(id) }))}
            label={t("console.arrange.topbar")}
            onMove={(id, overId) =>
              commit({ ...current, topbar: moveTopbar(current.topbar, id, overId) })
            }
          />
        )}
        {full ? <p className="type-small text-muted">{t("console.arrange.topbarFull")}</p> : null}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button isDisabled={data.own === null || data.busy} variant="secondary" onPress={reset}>
          {t("console.arrange.reset")}
        </Button>
      </div>

      {data.canSetDefaults ? (
        <section aria-labelledby="arrange-defaults" className="flex flex-col gap-2">
          <h3 className="type-label" id="arrange-defaults">
            {t("console.arrange.defaults")}
          </h3>
          <p className="type-small text-muted">{t("console.arrange.defaultsBody")}</p>
          <RadioGroup
            className="flex flex-wrap gap-x-4 gap-y-1"
            orientation="horizontal"
            value={roleFor}
            onChange={setRoleFor}
          >
            <Label className="type-small">{t("console.arrange.defaultRole")}</Label>
            {CONSOLE_ROLE_KEYS.map((r) => (
              <Radio key={r} value={r}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t.dynamic(`console.shell.role.${r}`, r)}</Label>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          <div>
            <Button isDisabled={data.busy} variant="secondary" onPress={saveDefault}>
              {t("console.arrange.saveDefault", {
                role: t.dynamic(`console.shell.role.${roleFor}`, roleFor),
              })}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
