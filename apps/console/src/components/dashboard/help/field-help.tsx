import { CircleInfo } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

import { useOpenPageHelp } from "./page-help";
import { fieldHelpKey, type FieldHelpRef } from "./registry";

/*
 * FieldHelp — a small ⓘ beside a field label (or a flow step title) that opens a popover
 * with 1–3 sentences from `help.field.<flow>.<field>`, and an optional "Learn more" that
 * opens the page help drawer at the right tab and item. Fields opt in declaratively with
 * `help: fieldHelp(…)` on their FormField / FlowStep definition.
 */
export function FieldHelp({
  help,
  label,
  className,
}: {
  help: FieldHelpRef;
  /** The field's visible label — names the button ("Help: Age cut-off") and the popover. */
  label: string;
  className?: string;
}) {
  const { t } = useI18n();
  const openPage = useOpenPageHelp();
  const [isOpen, setOpen] = useState(false);
  const text = t.dynamic(fieldHelpKey(help), "");
  if (!text) return null;
  const learnMore = help.learnMore && openPage ? help.learnMore : null;
  return (
    <Popover isOpen={isOpen} onOpenChange={setOpen}>
      <Button
        isIconOnly
        aria-label={t("help.field.open", { field: label })}
        className={clsx("size-6 min-w-6 shrink-0 text-muted", className)}
        data-testid="field-help-button"
        size="sm"
        variant="ghost"
      >
        <CircleInfo aria-hidden className="size-3.5" />
      </Button>
      <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="top">
        <Popover.Dialog aria-label={label}>
          <Popover.Heading className="type-label">{label}</Popover.Heading>
          <p className="type-small mt-1 text-muted">{text}</p>
          {learnMore ? (
            <Button
              className="mt-2 -ms-2"
              size="sm"
              variant="ghost"
              onPress={() => {
                setOpen(false);
                openPage!(learnMore);
              }}
            >
              {t("help.field.learnMore")}
            </Button>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * Wraps a rendered field so its help button sits on the label row's end. The label itself
 * is rendered by the shared field control, so the button is placed over that row (and
 * the label gets end padding so long labels never run under it).
 */
export function WithFieldHelp({
  help,
  label,
  children,
}: {
  help?: FieldHelpRef;
  label: string;
  children: ReactNode;
}) {
  if (!help) return children;
  return (
    <div className="relative [&_label]:pe-7">
      {children}
      <div className="absolute -top-0.5 end-0">
        <FieldHelp help={help} label={label} />
      </div>
    </div>
  );
}
