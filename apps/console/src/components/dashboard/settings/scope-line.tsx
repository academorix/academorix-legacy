import { useActiveScope, useAllOfLevel, useScopeLabel, useTenant } from "@academorix/tenancy";
import { useContext, useMemo, useRef, useState } from "react";

import { ArrowButton } from "@/components/platform/arrow-link";
import { useI18n } from "@/lib/i18n";

import { WorkspaceSwitcher } from "../workspace/workspace-switcher";
import { SettingsScopeContext } from "./scope";
import {
  scopeLineFor,
  type EditedTarget,
  type ScopeLine,
  type ScopeLineTarget,
} from "./scope-line-model";

/*
 * The quiet line under a settings page's title (ACA-2645), with "Change →". It names the scope the
 * page ACTUALLY edits, as the page declares it, never the raw header scope: a page that saves through
 * `useScopeKey(…, "scope")` declares `"settings-scope"` and the line names the settings scope the
 * shell resolved (an organization or a branch: the academy's first organization at "All", a team's
 * branch at a team); a framework page passes the selector it follows. Nothing else falls back to the
 * settings scope (r3): an academy-wide page says "Applies to the whole academy." in the header and
 * draws no line. Where the edited scope differs from the header the line says so ("Editing Elite
 * Sport organization · applies to this organization only, not to all of Elite"). While there is no
 * sentence to say (nothing resolved yet) it draws nothing at all, never a bare "Change". There is one
 * scope switcher, the header's: "Change" opens that same switcher, anchored here, never a second
 * picker. The level words are the academy's own (`useScopeLabel` / `useAllOfLevel`, AGENTS.md rule
 * 10); the server checks the scope again.
 */
export function ScopeEditingLine({ edited: declared }: { edited: ScopeLineTarget | null }) {
  const { t, locale } = useI18n();
  const { tenant } = useTenant();
  const { scope: active } = useActiveScope();
  const settings = useContext(SettingsScopeContext);
  const levelWord = useScopeLabel();
  const allOf = useAllOfLevel();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  // A page that saves through `useScopeKey(…, "scope")`: the settings scope the shell resolved.
  const coded = useMemo((): EditedTarget | null => {
    const s = settings?.scope;
    if (!s) return null;
    const peers = (settings?.scopes ?? []).flatMap((x) => (x.kind === s.kind ? [x.path] : []));
    return { kind: "node", name: s.name, path: s.path, type: s.kind, peers };
  }, [settings]);
  const edited = declared === "settings-scope" ? coded : declared;
  const line = edited
    ? scopeLineFor({
        academy: tenant?.name ?? t("common.academy"),
        header: active
          ? { name: active.name, path: active.path, level: levelWord(active.type) }
          : null,
        edited:
          edited.kind === "academy"
            ? edited
            : { ...edited, level: edited.type ? levelWord(edited.type) : "" },
        allBranches: allOf("branch", t("console.settings.scopeLine.everywhere")),
        locale,
      })
    : null;
  // No sentence to say: no line at all, never a bare "Change".
  if (!line) return null;
  return (
    <div
      className="type-small flex flex-wrap items-center gap-x-2 gap-y-1 text-muted"
      data-scope-line={line.id}
      data-testid="settings-scope-line"
    >
      <span className="bidi-name" dir="auto">
        {lineText(line, t)}
      </span>
      <span ref={anchor} className="inline-flex" data-testid="settings-scope-change">
        <ArrowButton
          aria-haspopup="dialog"
          aria-label={t("console.settings.scopeLine.changeA11y")}
          onPress={() => setOpen(true)}
        >
          {t("console.settings.scopeLine.change")}
        </ArrowButton>
      </span>
      <WorkspaceSwitcher anchor={anchor} isOpen={open} onOpenChange={setOpen} />
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];

function lineText(line: ScopeLine, t: Translate): string {
  switch (line.id) {
    case "all":
      return t("console.settings.scopeLine.editingAll", { academy: line.academy, all: line.all });
    case "node":
      return t("console.settings.scopeLine.editingNode", {
        academy: line.academy,
        name: line.name,
        level: line.level,
      });
    case "whole":
      return t("console.settings.scopeLine.editingWhole", {
        name: line.name,
        level: line.level,
        all: line.all,
      });
    case "only":
      return t("console.settings.scopeLine.editingOnly", {
        name: line.name,
        level: line.level,
        whole: line.whole,
      });
    case "above":
      return t("console.settings.scopeLine.editingAbove", {
        name: line.name,
        level: line.level,
        header: line.header,
        headerLevel: line.headerLevel,
      });
    case "academyAtNode":
      return t("console.settings.scopeLine.editingAcademyAtNode", {
        academy: line.academy,
        header: line.header,
        headerLevel: line.headerLevel,
      });
    case "other":
      return t("console.settings.scopeLine.editingOther", {
        name: line.name,
        level: line.level,
        header: line.header,
        headerLevel: line.headerLevel,
      });
  }
}
