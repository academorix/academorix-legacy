import { ArrowRight, ListCheck } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";
import { useNavigate } from "react-router";

import { SetupProgressBar, SetupStepList } from "@/components/dashboard/setup/setup-checklist";
import { useStepCopy } from "@/components/dashboard/setup/step-copy";
import { useSetup } from "@/components/dashboard/setup/use-setup";
import { useT } from "@/components/i18n/i18n";

import { OPEN_HELP_EVENT } from "../events";

/*
 * The set-up guide (R1-45, ui.md 5f): a floating card opened from the rail foot, not a Home card.
 * The checklist and its progress, the next step, a way to the Requirements page (what a provider or
 * the law requires) and to the Support centre. Shown only while the academy is in set-up mode.
 */
export function SetupGuideButton({ folded }: { folded: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const copy = useStepCopy();
  const { active, steps, progress, next } = useSetup();
  const [open, setOpen] = useState(false);
  if (!active) return null;
  const go = (to: string) => {
    setOpen(false);
    void navigate(to);
  };
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Button
        aria-label={t("console.setup.guide.open")}
        className={clsx(
          "flex min-h-9 w-full items-center gap-2 rounded-control px-2 text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus",
          folded && "justify-center px-0",
        )}
        data-testid="setup-guide-trigger"
        variant="ghost"
      >
        <ListCheck aria-hidden className="size-5 shrink-0 text-accent" />
        {folded ? null : (
          <span className="min-w-0 flex-1 truncate type-small font-semibold">
            {t("console.setup.guide.title")}
          </span>
        )}
        {folded ? null : (
          <span className="type-caption text-muted tabular-nums">
            {progress.done}/{progress.total}
          </span>
        )}
      </Button>
      <Popover.Content className="max-h-[80dvh] w-80 overflow-y-auto" placement="top start">
        <Popover.Dialog aria-label={t("console.setup.guide.title")} className="space-y-3 p-3">
          <h2 className="type-h4">{t("console.setup.guide.title")}</h2>
          <SetupProgressBar progress={progress} />
          {next ? (
            <Button
              className="w-full justify-between"
              variant="primary"
              onPress={() => go(next.link)}
            >
              <span className="truncate">
                {t("console.setup.guide.nextStep", { step: copy(next).title })}
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
            </Button>
          ) : null}
          <SetupStepList steps={steps} onNavigate={() => setOpen(false)} />
          <div className="flex flex-wrap gap-2 border-t border-separator pt-3">
            <Button size="sm" variant="secondary" onPress={() => go("/settings/requirements")}>
              {t("console.setup.guide.requirements")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                setOpen(false);
                window.dispatchEvent(new Event(OPEN_HELP_EVENT));
              }}
            >
              {t("console.setup.guide.support")}
            </Button>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
