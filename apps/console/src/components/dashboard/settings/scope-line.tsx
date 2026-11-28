import { useActiveScope, useAllOfLevel, useScopeLabel, useTenant } from "@academorix/tenancy";
import { ArrowRight } from "@gravity-ui/icons";
import { useRef, useState } from "react";

import { useI18n } from "@/lib/i18n";

import { WorkspaceSwitcher } from "../workspace/workspace-switcher";
import { scopeLineWords } from "./scope-line-model";

/*
 * The quiet line under a settings page's title (ACA-2645): "Editing Elite Sport · all branches", or
 * the node the header shows ("Editing Elite Sport · Marina branch"), with "Change →". There is one
 * scope switcher, the header's: "Change" opens that same switcher (the academies, then where you
 * look), anchored here, never a second picker. The level words are the academy's own
 * (`useScopeLabel` / `useAllOfLevel`, AGENTS.md rule 10); the server checks the scope again.
 */
export function ScopeEditingLine() {
  const { t, locale } = useI18n();
  const { tenant } = useTenant();
  const { scope } = useActiveScope();
  const levelWord = useScopeLabel();
  const allOf = useAllOfLevel();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const words = scopeLineWords({
    academy: tenant?.name ?? t("common.academy"),
    node: scope ? { name: scope.name, level: levelWord(scope.type) } : null,
    allBranches: allOf("branch", t("console.settings.scopeLine.everywhere")),
    locale,
  });
  return (
    <div
      className="type-small flex flex-wrap items-center gap-x-2 gap-y-1 text-muted"
      data-testid="settings-scope-line"
    >
      <span className="bidi-name" dir="auto">
        {words.where
          ? t("console.settings.scopeLine.editingNode", {
              academy: words.academy,
              name: words.where.name,
              level: words.where.level,
            })
          : t("console.settings.scopeLine.editingAll", {
              academy: words.academy,
              all: words.all,
            })}
      </span>
      <button
        ref={anchor}
        aria-haspopup="dialog"
        aria-label={t("console.settings.scopeLine.changeA11y")}
        className="inline-flex min-h-6 items-center gap-1 rounded-control font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11"
        data-testid="settings-scope-change"
        type="button"
        onClick={() => setOpen(true)}
      >
        {t("console.settings.scopeLine.change")}
        <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
      </button>
      <WorkspaceSwitcher anchor={anchor} isOpen={open} onOpenChange={setOpen} />
    </div>
  );
}
