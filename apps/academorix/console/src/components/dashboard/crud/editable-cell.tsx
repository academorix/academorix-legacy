import { ArrowUturnCcwLeft, Check, Pencil } from "@gravity-ui/icons";
import { Button, Input } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import {
  editOutcome,
  pickerStep,
  pickOutcome,
  SAVED_ROW_MS,
  scaleSteps,
  type EditOutcome,
} from "./list-layouts";
import type { InPlaceEdit } from "./types";

/** A change just saved: what to put back, while the row shows "Saved · Undo". */
interface SavedChange {
  previous: string;
  saved: unknown;
}

/**
 * A cell that can be changed where it stands (R1-34, board ListRows). Double-click, or the pencil
 * (Enter on it), opens the editor:
 * - `text` (default): a field; Enter saves, Esc puts it back, leaving the field saves like Enter.
 * - `scale` (a coach rating): a row of steps, `colour` (a bib): named swatches. A pick saves at
 *   once; the arrows, Home and End move along them; Esc or leaving puts it back.
 * The save goes through the list's own update (`edit.save`). The row then shows "Saved" with Undo
 * beside the value for a few seconds, and the toast carries Undo too; either puts it back once.
 * Only columns that declare a free or reversible edit are ever wrapped.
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
  const kind = edit.kind ?? "text";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState<SavedChange | null>(null);
  const closed = useRef(false);
  const opener = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const undone = useRef<SavedChange | null>(null);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      opener.current?.focus();
    }
  }, [editing]);

  // The inline "Saved · Undo" state fades after a few seconds; the toast keeps its own Undo.
  useEffect(() => {
    if (!justSaved) return;
    const id = window.setTimeout(() => setJustSaved(null), SAVED_ROW_MS);
    return () => window.clearTimeout(id);
  }, [justSaved]);

  const original = edit.value(row);
  const open = () => {
    closed.current = false;
    setDraft(original);
    setMessage(null);
    setJustSaved(null);
    setEditing(true);
  };
  const close = () => {
    closed.current = true;
    refocus.current = true;
    setEditing(false);
  };

  // One change is put back once, from the row or from the toast, whichever is pressed first.
  const undo = (change: SavedChange) => {
    if (undone.current === change) return;
    undone.current = change;
    setJustSaved(null);
    edit.undo(row, change.previous, change.saved).then(
      () => notify.info(t("console.lists.r134.undone")),
      (e: unknown) => notify.apiError(e),
    );
  };

  const commit = async (value: string) => {
    close();
    setSaving(true);
    try {
      const saved = await edit.save(row, value);
      const change: SavedChange = { previous: original, saved };
      setJustSaved(change);
      notify.success(edit.done?.(value) ?? t("console.lists.r134.saved"), {
        undo: { label: t("console.lists.r134.undoA11y"), onUndo: () => undo(change) },
      });
    } catch (e) {
      notify.apiError(e);
    } finally {
      setSaving(false);
    }
  };

  const settle = (out: EditOutcome) => {
    if (out.kind === "save") void commit(out.value);
    else if (out.kind === "cancel") close();
    else if (out.kind === "invalid") setMessage(out.message);
  };

  const act = (key: string) => {
    if (closed.current) return;
    settle(editOutcome(key, draft, original, edit.validate));
  };

  const pick = (value: string) => {
    if (closed.current) return;
    settle(pickOutcome(value, original));
  };

  if (editing && kind !== "text") {
    const choices =
      kind === "scale"
        ? scaleSteps(edit.scale).map((n) => ({ id: String(n), label: String(n), swatch: null }))
        : (edit.colours ?? []).map((c) => ({ id: c.id, label: c.label, swatch: c.swatch }));
    const max = kind === "scale" ? (choices[choices.length - 1]?.label ?? "") : "";
    return (
      <ChoicePicker
        choices={choices}
        label={edit.label(row)}
        optionLabel={(c) =>
          kind === "scale" ? t("console.lists.rows.scaleStep", { value: c.label, max }) : c.label
        }
        value={draft}
        onCancel={() => {
          if (!closed.current) close();
        }}
        onPick={pick}
      />
    );
  }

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
      className={clsx(
        "group/edit flex min-w-0 items-center gap-1",
        justSaved && "rounded-control bg-success-soft",
      )}
      data-saved={justSaved ? "true" : undefined}
      data-saving={saving ? "true" : undefined}
      onDoubleClick={(e) => {
        e.stopPropagation();
        open();
      }}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {justSaved ? (
        // Board ListRows: the changed row says Saved, with Undo beside it, until it fades.
        <span className="flex shrink-0 items-center gap-1" role="status">
          <span className="type-small inline-flex items-center gap-0.5 text-success">
            <Check aria-hidden className="size-3.5" />
            {t("console.lists.r134.saved")}
          </span>
          <Button
            aria-label={t("console.lists.rows.undoField", { field: edit.label(row) })}
            size="sm"
            variant="ghost"
            onPress={() => undo(justSaved)}
          >
            <ArrowUturnCcwLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
            {t("console.lists.rows.undo")}
          </Button>
        </span>
      ) : null}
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

interface Choice {
  id: string;
  label: string;
  /** A colour choice's CSS colour; null for a scale step. */
  swatch: string | null;
}

/**
 * The picker of a scale or colour cell: one radio group, the current value checked and focused
 * first. A press picks; the arrows, Home and End move the focus along it; Enter or Space picks the
 * focused one; Esc, or focus leaving the group, puts the cell back unchanged.
 */
function ChoicePicker({
  choices,
  value,
  label,
  optionLabel,
  onPick,
  onCancel,
}: {
  choices: readonly Choice[];
  value: string;
  /** The group's accessible name ("Coach rating of Adam Saleh"). */
  label: string;
  optionLabel: (c: Choice) => string;
  onPick: (id: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const start = Math.max(
    0,
    choices.findIndex((c) => c.id === value),
  );
  const [focus, setFocus] = useState(start);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    refs.current[start]?.focus();
    // Focus the current value once, when the picker opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    // The grid owns arrows, Space and type-ahead: the picker keeps them to itself.
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
      return;
    }
    const rtl = e.currentTarget.closest("[dir]")?.getAttribute("dir") === "rtl";
    const next = pickerStep(e.key, focus, choices.length, rtl);
    if (next === null) return;
    e.preventDefault();
    setFocus(next);
    refs.current[next]?.focus();
  };

  return (
    <span
      aria-label={label}
      className="flex min-w-0 flex-wrap items-center gap-1"
      role="radiogroup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCancel();
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      {choices.map((c, i) => {
        const checked = c.id === value;
        return (
          <button
            key={c.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            aria-checked={checked}
            aria-label={optionLabel(c)}
            className={clsx(
              "inline-flex min-h-7 min-w-7 items-center justify-center gap-1 rounded-control border px-1.5 type-small outline-none focus-visible:ring-2 focus-visible:ring-focus",
              checked
                ? "border-accent bg-accent-soft font-semibold text-accent-soft-foreground"
                : "border-separator bg-surface hover:bg-surface-row-hover",
            )}
            role="radio"
            tabIndex={i === focus ? 0 : -1}
            title={optionLabel(c)}
            type="button"
            onClick={() => onPick(c.id)}
            // Keeps focus in the group on press (Safari does not focus a pressed button), so the
            // group's leave-to-cancel does not close it before the click lands.
            onMouseDown={(e) => e.preventDefault()}
          >
            {c.swatch ? (
              <>
                <span
                  aria-hidden
                  className="size-3.5 shrink-0 rounded-full border border-separator"
                  style={{ backgroundColor: c.swatch }}
                />
                <span>{c.label}</span>
              </>
            ) : (
              <bdi>{c.label}</bdi>
            )}
          </button>
        );
      })}
      {choices.length === 0 ? (
        <span className="type-small text-muted">{t("console.lists.rows.noChoices")}</span>
      ) : null}
    </span>
  );
}
