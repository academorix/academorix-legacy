import { useT } from "@/lib/i18n";
import { Pencil } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { useState, type ReactNode } from "react";

import { Field, validateField } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { describeError } from "../refine/http-error";

/*
 * The `inline` tier: a one-field edit in a popover (rename, status toggle, tag) —
 * the same Field component every form uses, the same validation, `useCan` gating.
 * No drawer, no draft: it's one value.
 */
export function InlineEdit({
  field,
  value,
  onSave,
  resource,
  label,
  children,
}: {
  field: FormField<FormValues>;
  value: FieldValue;
  /** Resolve to close; throw to show the error in place. */
  onSave?: (value: FieldValue) => Promise<unknown>;
  /** Refine resource for `useCan({ action: "edit" })`. */
  resource: string;
  /** Accessible name of the trigger ("Rename U10 Falcons"). */
  label: string;
  /** What the trigger shows (the current value). */
  children: ReactNode;
}) {
  const t = useT();
  const can = useCan({ resource, action: "edit" });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FieldValue>(value);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!onSave || !can.data?.can) return <>{children}</>;

  const save = async () => {
    const msg = validateField(field, { [field.name]: draft } as FormValues);
    if (msg) return setError(msg);
    setBusy(true);
    try {
      await onSave(draft);
      setOpen(false);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      isOpen={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setDraft(value);
          setError(null);
        }
      }}
    >
      <Popover.Trigger>
        <Button
          aria-label={label}
          className="group -mx-1.5 h-auto px-1.5 py-0.5"
          size="sm"
          variant="ghost"
        >
          {children}
          <Pencil
            aria-hidden
            className="size-3.5 text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </Button>
      </Popover.Trigger>
      <Popover.Content className="w-72" placement="bottom start">
        <Popover.Dialog aria-label={label}>
          <form
            noValidate
            className="space-y-3 p-1"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Field
              error={error ?? undefined}
              field={field}
              value={draft}
              onBlur={() => undefined}
              onChange={(v) => {
                setDraft(v);
                setError(null);
              }}
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="tertiary" onPress={() => setOpen(false)}>
                {t("console.onb.banner.cancel")}
              </Button>
              <Button isPending={busy} size="sm" type="submit">
                {t("console.athletes.rosters.save")}
              </Button>
            </div>
          </form>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
