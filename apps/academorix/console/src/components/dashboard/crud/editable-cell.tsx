import { Pencil } from "@gravity-ui/icons";
import { Button, Input } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { editOutcome } from "./list-layouts";
import type { InPlaceEdit } from "./types";

/**
 * A cell that can be changed where it stands (R1-34). Double-click, or the pencil (Enter on it),
 * opens a field; Enter saves, Esc puts it back, leaving the field saves like Enter. The save goes
 * through the list's own update (`edit.save`), and the toast carries Undo. Only columns that
 * declare a free or reversible edit are ever wrapped.
 */
export function EditableCell<T>({
  row,
  edit,
  children,
}: {
  row: T;
  edit: InPlaceEdit<T>;
  children: ReactNode;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const closed = useRef(false);
  const opener = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      opener.current?.focus();
    }
  }, [editing]);

  const original = edit.value(row);
  const open = () => {
    closed.current = false;
    setDraft(original);
    setMessage(null);
    setEditing(true);
  };
  const close = () => {
    closed.current = true;
    refocus.current = true;
    setEditing(false);
  };

  const commit = async (value: string) => {
    close();
    setSaving(true);
    try {
      const saved = await edit.save(row, value);
      notify.success(edit.done?.(value) ?? t("console.lists.r134.saved"), {
        undo: {
          label: t("console.lists.r134.undoA11y"),
          onUndo: () => {
            edit.undo(row, original, saved).then(
              () => notify.info(t("console.lists.r134.undone")),
              (e: unknown) => notify.apiError(e),
            );
          },
        },
      });
    } catch (e) {
      notify.apiError(e);
    } finally {
      setSaving(false);
    }
  };

  const act = (key: string) => {
    if (closed.current) return;
    const out = editOutcome(key, draft, original, edit.validate);
    if (out.kind === "save") void commit(out.value);
    else if (out.kind === "cancel") close();
    else if (out.kind === "invalid") setMessage(out.message);
  };

  if (editing) {
    return (
      <span className="flex min-w-0 flex-col gap-1">
        <Input
          autoFocus
          aria-invalid={message ? true : undefined}
          aria-label={edit.label(row)}
          className="w-full min-w-[10rem]"
          maxLength={edit.maxLength}
          value={draft}
          variant="secondary"
          onBlur={() => act("Blur")}
          onChange={(e) => {
            setDraft(e.target.value);
            setMessage(null);
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // The grid owns arrows, Space and type-ahead: a field in a cell keeps them to itself.
            e.stopPropagation();
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              act(e.key);
            }
          }}
        />
        {message ? (
          <span className="type-small text-danger" role="alert">
            {message}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <span
      className="group/edit flex min-w-0 items-center gap-1"
      data-saving={saving ? "true" : undefined}
      onDoubleClick={(e) => {
        e.stopPropagation();
        open();
      }}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <Button
        ref={opener}
        isIconOnly
        aria-label={t("console.lists.r134.edit", { field: edit.label(row) })}
        className="shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/edit:opacity-100"
        isDisabled={saving}
        size="sm"
        variant="ghost"
        onPress={open}
      >
        <Pencil aria-hidden className="size-3.5" />
      </Button>
    </span>
  );
}
